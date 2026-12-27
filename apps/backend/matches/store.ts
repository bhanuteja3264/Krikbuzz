import {matches,type MatchId} from '../../../packages/cricket/matches.ts'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import { deliver, type Delivery } from '../../../packages/cricket/demo.ts'
import { settleOver } from '../predictions/routes.ts'
type Row = { delivery: Delivery }
type AppendOptions = { force?: boolean, actorId?: string }

export function matchStore(db: PrismaClient, matchId:MatchId='demo') {
  return {
    async appendIfDue({ force = false, actorId }: AppendOptions = {}) {
      return db.$transaction(async tx => {
        const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`SELECT pg_try_advisory_xact_lock(${matches[matchId].lock}::bigint) AS acquired`
        if (!lock.acquired) return
        const [row] = await tx.$queryRaw<Row[]>`SELECT delivery FROM match_balls WHERE match_id=${matchId} ORDER BY seq DESC LIMIT 1`
        const previous = row?.delivery
        const now=Date.now()
        if (!force && previous && now < (previous.nextAt ?? previous.at + 1800)) return
        const ball:Delivery = deliver(previous?.state ?? null, (previous?.seq ?? 0) + 1,undefined,now,matchId)
        if (matchId!=='demo') {
          // Allow the sides to change ends, replace a batter or return for a chase.
          const pause=ball.state.done ? 5*60_000 : ball.legal && ball.ball===6 ? 35_000 : ball.outcome==='W' ? 25_000 : 0
          ball.nextAt=now+20_000+Math.floor(Math.random()*19_001)+pause
        }
        await tx.$executeRaw`INSERT INTO match_balls(match_id,seq,delivery) VALUES (${matchId},${ball.seq},${JSON.stringify(ball)}::jsonb)`
        await settleOver(tx, ball)
        if (actorId) {
          await tx.adminAudit.create({ data: {
            actorId, targetId: matchId, targetType: 'match', action: 'simulate_match',
          } })
        }
        return ball
      })
    },
    async recent() {
      const rows = await db.$queryRaw<Row[]>`
        SELECT CASE WHEN commentary.source='ai'
          THEN jsonb_set(ball.delivery, '{commentary}', to_jsonb(commentary.text), true)
          ELSE ball.delivery END AS delivery
        FROM match_balls AS ball
        LEFT JOIN ball_commentary AS commentary USING (match_id, seq)
        WHERE ball.match_id=${matchId} ORDER BY ball.seq DESC LIMIT 12
      `
      return rows.map(row => row.delivery)
    },
    async since(seq: number, limit: number | null = null) {
      const rows = await db.$queryRaw<Row[]>`
        SELECT CASE WHEN commentary.source='ai'
          THEN jsonb_set(ball.delivery, '{commentary}', to_jsonb(commentary.text), true)
          ELSE ball.delivery END AS delivery
        FROM match_balls AS ball
        LEFT JOIN ball_commentary AS commentary USING (match_id, seq)
        WHERE ball.match_id=${matchId} AND ball.seq>${seq} ORDER BY ball.seq LIMIT ${limit}::integer
      `
      return rows.map(row => row.delivery)
    },
  }
}
