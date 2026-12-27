import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import type { Delivery } from '../../../packages/cricket/demo.ts'
import {matches} from '../../../packages/cricket/matches.ts'
import { overs } from '../../../packages/cricket/demo.ts'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import type { Settings } from '../config.ts'
import {modelClient} from '../model-quota.ts'

export function inningsFacts(balls: Delivery[]) {
  const last = balls.at(-1)!
  const scores = new Map<string, number>()
  let boundaries = 0
  let extras = 0
  for (const ball of balls) {
    scores.set(ball.batter, (scores.get(ball.batter) ?? 0) + ball.batterRuns)
    if (ball.batterRuns === 4 || ball.batterRuns === 6) boundaries++
    extras += ball.runs - ball.batterRuns
  }
  const best = Math.max(...scores.values())
  const leaders = [...scores].filter(([,runs]) => runs === best).map(([name]) => name)
  return {
    cycle: last.cycle, innings: last.innings, seq: last.seq,
    title: (last.test?.side ?? matches[last.matchId].teams[last.innings - 1]) + ' finished on ' + last.state.runs + '/' + last.state.wickets + ' in ' + overs(last.state.legalBalls) + ' overs.',
    facts: [
      best ? leaders.join(' and ') + ' led the scoring with ' + best + ' runs.' : 'No runs came off the bat.',
      'Boundaries hit: ' + boundaries + '.',
      'Extras contributed ' + extras + ' runs.',
      'Wickets lost: ' + last.state.wickets + '.',
    ],
  }
}

export function recapWriter(db: PrismaClient, config: Settings) {
  const modelId = config.BEDROCK_COMMENTARY_MODEL_ID
  const client = modelId && modelClient(config,db)
  return {
    close() { if (client) client.destroy() },
    async write(last: Delivery) {
      const rows = await db.$queryRaw<{delivery: Delivery}[]>`
        SELECT delivery FROM match_balls WHERE match_id=${last.matchId} AND (delivery->>'cycle')::int=${last.cycle}
        AND (delivery->>'innings')::int=${last.innings} AND seq<=${last.seq} ORDER BY seq`
      if (!rows.length) return
      const { facts, ...summary } = inningsFacts(rows.map(row => row.delivery))
      let indices = [0,1,2]
      let source = 'scorecard'
      // The accelerated fixture completes hundreds of innings a day.
      if (client && modelId && (config.AI_DAILY_CALL_LIMIT===undefined || last.matchId!=='demo')) {
        try {
          const response = await client.send(new ConverseCommand({ modelId,
            system: [{text:'Select the three most informative distinct facts for the innings recap, strongest first. Return only a JSON array of three zero-based indices.'}],
            messages: [{ role:'user', content:[{text:JSON.stringify(facts)}] }], inferenceConfig:{maxTokens:24, temperature:0},
          }), {abortSignal:AbortSignal.timeout(5000)})
          const chosen = JSON.parse(response.output?.message?.content?.[0]?.text ?? 'null')
          if (Array.isArray(chosen) && chosen.length === 3 && new Set(chosen).size === 3 && chosen.every(i => Number.isInteger(i) && i >= 0 && i < facts.length)) {
            indices = chosen
            source = 'ai'
          }
        } catch { console.warn('Innings recap used scorecard highlights') }
      }
      const recap = { ...summary, source, highlights: indices.map(i => facts[i]) }
      await db.$executeRaw`INSERT INTO innings_recaps(match_id,seq,recap) VALUES (${last.matchId},${last.seq},${JSON.stringify(recap)}::jsonb) ON CONFLICT DO NOTHING`
    },
  }
}
