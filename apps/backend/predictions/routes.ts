import {matchIds,matches} from '../../../packages/cricket/matches.ts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { PrismaClient, Prisma } from '../../../packages/database/generated/client.ts'
import type { Delivery } from '../../../packages/cricket/demo.ts'
import { buckets, nextOver, pointsFor } from '../../../packages/cricket/predictions.ts'
import type { IdentityProvider } from '../cognito.ts'
import type { Accounts } from '../accounts.ts'
import { ApiError, unauthenticated } from '../errors.ts'

export async function settleOver(tx: Prisma.TransactionClient, ball: Delivery) {
  if (!(ball.state.done || (ball.legal && ball.ball === 6))) return
  const [result] = await tx.$queryRaw<{runs:number}[]>`SELECT sum((delivery->>'runs')::integer)::integer AS runs
    FROM match_balls WHERE match_id=${ball.matchId} AND (delivery->>'cycle')::integer=${ball.cycle}
    AND (delivery->>'innings')::integer=${ball.innings} AND (delivery->>'over')::integer=${ball.over}`
  for (const bucket of buckets) {
    await tx.$executeRaw`UPDATE over_predictions SET points=${pointsFor(bucket,result.runs)}
      WHERE match_id=${ball.matchId} AND cycle=${ball.cycle} AND innings=${ball.innings} AND over_no=${ball.over}
      AND bucket=${bucket} AND points IS NULL`
  }
  if (ball.state.done) await tx.$executeRaw`DELETE FROM over_predictions WHERE match_id=${ball.matchId}
    AND cycle=${ball.cycle} AND innings=${ball.innings} AND over_no>${ball.over} AND points IS NULL`
}

export function registerPredictions(app:FastifyInstance, db:PrismaClient, auth:IdentityProvider, users:Accounts) {
  for (const id of matchIds) {
    const body = z.strictObject({innings:z.number().int().min(1).max(id==='ind-nz-test'?4:2), over:z.number().int().positive(),
      bucket:z.enum(buckets), cycle:z.number().int().positive().optional()})
    app.post('/api/matches/'+id+'/predictions',async (req,reply) => {
      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
      if (!token) throw unauthenticated()
      const user = await users.find(await auth.verifyAccess(token))
      const p = body.parse(req.body)
      const accepted = await db.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${matches[id].lock}::bigint)`
        const [last] = await tx.$queryRaw<{delivery:Delivery}[]>`SELECT delivery FROM match_balls WHERE match_id=${id} ORDER BY seq DESC LIMIT 1`
        const next = nextOver(last?.delivery)
        if (last?.delivery.test?.result || p.innings!==next.innings || p.over!==next.over || (p.cycle!==undefined && p.cycle!==next.cycle))
          throw new ApiError(409,'OVER_LOCKED','That over is closed. Choose the next available over.')
        const inserted = await tx.$executeRaw`INSERT INTO over_predictions(match_id,cycle,innings,over_no,user_id,bucket)
          VALUES (${id},${next.cycle},${p.innings},${p.over},${user.id}::uuid,${p.bucket}) ON CONFLICT DO NOTHING`
        if (!inserted) throw new ApiError(409,'DUPLICATE','You already predicted this over.')
        return {...next,bucket:p.bucket}
      })
      return reply.code(201).send({prediction:accepted})
    })
    app.get('/api/matches/'+id+'/leaderboard',async () => ({
      leaderboard:await db.$queryRaw`SELECT u.id AS "userId", CASE WHEN u.identity_preference='alias' THEN u.anonymous_alias ELSE u.display_name END AS name,
        sum(p.points)::integer AS points FROM over_predictions p JOIN users u ON u.id=p.user_id
        WHERE p.match_id=${id} AND p.points IS NOT NULL GROUP BY u.id ORDER BY points DESC,u.id LIMIT 100`
    }))
  }
}
