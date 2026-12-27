import {matchIds} from '../../../packages/cricket/matches.ts'
import type { FastifyInstance } from 'fastify'
import * as webpush from 'web-push'
import { z } from 'zod'
import type { Delivery } from '../../../packages/cricket/demo.ts'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import type { Settings } from '../config.ts'
import type { IdentityProvider } from '../cognito.ts'
import type { Accounts } from '../accounts.ts'
import { ApiError, unauthenticated } from '../errors.ts'
import { recapWriter } from './recap.ts'

const endpoint = z.url().max(2048).refine(value => {
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)$/.test(url.hostname)
})
const subscription = z.object({endpoint, keys:z.object({
  auth:z.string().regex(/^[\w-]{22}$/), p256dh:z.string().regex(/^[\w-]{87}$/),
})})

export function registerExtras(app: FastifyInstance, db: PrismaClient, config: Settings, auth: IdentityProvider, users: Accounts) {
  const recap = recapWriter(db, config)
  const tasks = new Set<Promise<void>>()
  const vapid = config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY && config.VAPID_SUBJECT ?
    {publicKey:config.VAPID_PUBLIC_KEY, privateKey:config.VAPID_PRIVATE_KEY, subject:config.VAPID_SUBJECT} : undefined
  for (const id of matchIds) {
    app.get('/api/matches/'+id+'/recap', async () => {
      const rows = await db.$queryRaw<{recap:unknown}[]>`SELECT recap FROM innings_recaps WHERE match_id=${id} ORDER BY seq DESC LIMIT 1`
      return {recap:rows[0]?.recap ?? null}
    })
    app.get('/api/matches/'+id+'/wicket-alerts', async () => ({publicKey:vapid?.publicKey ?? null}))
    app.delete('/api/matches/'+id+'/wicket-alerts', async req => {
      const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
      if (!token) throw unauthenticated()
      const user = await users.find(await auth.verifyAccess(token))
      const body = z.object({endpoint}).parse(req.body)
      await db.$executeRaw`DELETE FROM wicket_subscriptions WHERE match_id=${id} AND user_id=${user.id}::uuid AND endpoint=${body.endpoint}`
      return {ok:true}
    })
    app.post('/api/matches/'+id+'/wicket-alerts', async req => {
      const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
      if (!token) throw unauthenticated()
      const user = await users.find(await auth.verifyAccess(token))
      if (!vapid) throw new ApiError(503,'PUSH_UNAVAILABLE','Wicket alerts are unavailable.')
      const sub = subscription.parse(req.body)
      await db.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${user.id},1))`
        const [limit] = await tx.$queryRaw<{count:number}[]>`SELECT count(DISTINCT endpoint)::int AS count FROM wicket_subscriptions WHERE user_id=${user.id}::uuid AND endpoint<>${sub.endpoint}`
        if (limit.count >= 5) throw new ApiError(429,'DEVICE_LIMIT','Five devices are already subscribed.')
        await tx.$executeRaw`INSERT INTO wicket_subscriptions(match_id,endpoint,user_id,subscription)
          VALUES (${id},${sub.endpoint},${user.id}::uuid,${JSON.stringify(sub)}::jsonb) ON CONFLICT(match_id,endpoint) DO NOTHING`
      })
      return {ok:true}
    })
    app.post('/api/matches/'+id+'/wicket-alerts/status',async req=>{
      const token=/^Bearer (\S+)$/.exec(req.headers.authorization??'')?.[1]
      if(!token)throw unauthenticated()
      const user=await users.find(await auth.verifyAccess(token))
      const body=z.object({endpoint}).parse(req.body)
      const rows=await db.$queryRaw<unknown[]>`SELECT 1 FROM wicket_subscriptions WHERE match_id=${id} AND endpoint=${body.endpoint} AND user_id=${user.id}::uuid`
      return {subscribed:!!rows.length}
    })
  }
  async function notify(ball:Delivery) {
    if (!vapid) return
    const rows = await db.$queryRaw<{subscription:webpush.PushSubscription}[]>`SELECT subscription FROM wicket_subscriptions WHERE match_id=${ball.matchId}`
    const payload = JSON.stringify({title:'Wicket · ' + ball.state.runs + '/' + ball.state.wickets, body:ball.commentary, seq:ball.seq,matchId:ball.matchId})
    for (let i=0; i<rows.length; i+=10) {
      await Promise.all(rows.slice(i,i+10).map(async ({subscription:sub}) => {
        try { await webpush.sendNotification(sub,payload,{vapidDetails:vapid,TTL:60,timeout:5000}) }
        catch (err) {
          if (err instanceof webpush.WebPushError && [404,410].includes(err.statusCode)) {
            await db.$executeRaw`DELETE FROM wicket_subscriptions WHERE endpoint=${sub.endpoint}`
          }
        }
      }))
    }
  }
  app.addHook('onClose', async () => { await Promise.allSettled(tasks); recap.close() })
  return (ball:Delivery) => {
    const jobs = []
    if (ball.state.done) jobs.push(recap.write(ball))
    if (ball.outcome === 'W' && vapid && Date.now()-ball.at<5000) jobs.push(notify(ball))
    for (const job of jobs) {
      tasks.add(job)
      void job.catch(() => console.error('Match bonus update failed')).finally(() => tasks.delete(job))
    }
  }
}
