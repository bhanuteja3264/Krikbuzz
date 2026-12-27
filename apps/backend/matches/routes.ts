import {matchIds,matches,isMatch,type MatchId} from '../../../packages/cricket/matches.ts'
import {testWriter} from './india-test.ts'
import type {ChatEvent} from './hub.ts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import { oversLimit, type Delivery } from '../../../packages/cricket/demo.ts'
import type { IdentityProvider } from '../cognito.ts'
import type { Accounts } from '../accounts.ts'
import { ApiError } from '../errors.ts'
import { matchStore } from './store.ts'
import { registerMatchAdmin } from './admin.ts'
import { startSimulator } from './simulator.ts'
import { matchHub } from './hub.ts'
import { distributedHub } from './relay.ts'
import { createCommentaryPublisher, type CommentaryProvider } from './commentary.ts'

export async function registerMatches(
  app: FastifyInstance, db: PrismaClient, provider: CommentaryProvider | undefined,
  auth: IdentityProvider, users: Accounts,
  onDelivery?: (delivery: Delivery) => void,
  redisUrl?: string,
) {
  const rooms=new Map<MatchId,Awaited<ReturnType<typeof room>>>()
  async function room(id:MatchId){
    const store=matchStore(db,id)
    const local=matchHub(app,store.since,id)
    const hub=redisUrl?await distributedHub(app,local,store,redisUrl,id):local
    const commentary=createCommentaryPublisher(db,provider,hub.publishBall,hub.publishCommentary)
    const sync=id==='ind-nz-test'?await testWriter(db):null
    async function append(actorId?:string){
      if(sync){
        const history=await sync()
        for(const ball of history){
          if(Date.now()-ball.at<5000){
            commentary.onDelivery(ball)
            onDelivery?.(ball)
          } else {
            hub.publishBall(ball)
            if(ball.state.done)onDelivery?.(ball)
          }
        }
        return history.at(-1)
      }
      const ball=await store.appendIfDue(actorId?{force:true,actorId}:undefined)
      if(ball){
        commentary.onDelivery(ball)
        onDelivery?.(ball)
      }
      return ball
    }
    app.addHook('onClose',await startSimulator(async()=>{await append()}))
    app.addHook('onClose',commentary.close)
    return {store,append,hub}
  }
  for(const id of matchIds) rooms.set(id,await room(id))
  app.get('/api/matches',async()=>({
    matches:await Promise.all(matchIds.map(async id=>{
      const recent=await rooms.get(id)!.store.recent()
      const latest=recent[0]??null
      const {teams,format}=matches[id]
      return {id,teams,format,recent,latest,href:'/matches/'+id,
        source:id==='ind-nz-test'?'scripted-test':'simulator',
        status:latest?.test?.result?'completed':latest?.test?.interval?'break':'live',
        oversLimit:id==='ind-nz-test'?null:oversLimit}
    }))
  }))
  app.get<{Params:{id:string}}>('/api/matches/:id/balls',async req=>{
    const {id}=req.params
    if(!isMatch(id))throw new ApiError(404,'NO_MATCH','Match not found.')
    const {since}=z.object({since:z.coerce.number().int().min(0).max(2147483647).default(0)}).parse(req.query)
    return {balls:await rooms.get(id)!.store.since(since)}
  })
  app.get<{Params:{id:string}}>('/api/matches/:id/scorecard',async req=>{
    const {id}=req.params
    if(!isMatch(id))throw new ApiError(404,'NO_MATCH','Match not found.')
    const {cycle}=z.object({cycle:z.coerce.number().int().positive().max(2147483647)}).parse(req.query)
    const rows=await db.$queryRaw<{delivery:Delivery}[]>`SELECT DISTINCT ON ((delivery->>'innings')::int) delivery
      FROM match_balls WHERE match_id=${id} AND (delivery->>'cycle')::int=${cycle}
      ORDER BY (delivery->>'innings')::int,seq DESC`
    return {innings:rows.map(row=>row.delivery)}
  })
  registerMatchAdmin(app,auth,users,id=>rooms.get(id)!.store.recent(),(actor,id)=>rooms.get(id)!.append(actor))
  return (event:ChatEvent)=>rooms.get(event.matchId)?.hub.publishChat(event)
}
