import { isMatch } from '../../../packages/cricket/matches.ts'
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import { teams } from '../../../packages/cricket/demo.ts'
import type { Settings } from '../config.ts'
import {modelClient} from '../model-quota.ts'
import { ApiError } from '../errors.ts'
import { authLimiter } from '../throttle.ts'

const requestBody = z.strictObject({
  question: z.string().trim().min(1).max(280),
  cycle: z.number().int().positive().max(2147483647).optional(),
})

const askIntentSchema = z.strictObject({
  metric: z.enum(['top_scorer', 'unsupported']),
  scope: z.enum(['current_demo_cycle', 'demo_cycle', 'historical', 'future', 'other']),
  cycle: z.number().int().positive().nullable(),
  innings: z.union([z.literal(1), z.literal(2),z.literal(3),z.literal(4)]).nullable(),
})

type AskIntent = z.infer<typeof askIntentSchema>
export type AskInterpreter = {
  interpret(question: string): Promise<AskIntent>
  close?: () => void
}

const topScorerQuestion = /\b(?:top\s+(?:run\s+)?scorer|highest\s+(?:run\s+)?scorer|most\s+(?:batter\s+)?runs?|who\s+(?:has\s+)?scored\s+(?:the\s+)?most|leading\s+(?:run\s+)?scorer|who(?:'s| is)\s+leading\s+(?:(?:the|in\s+the)\s+)?(?:(?:run|batter)\s+)?(?:scoring|scorer))\b/i
const historicalScope = /\b(?:world\s+cup|world\s+championship|ipl|ashes|historical|yesterday|last\s+(?:match|night|season|tournament|competition|edition|year)|previous|past|in\s+(?:19|20)\d{2})\b/i
const futureScope = /\b(?:tomorrow|next\s+(?:game|match|cycle|week|month|year|over)|upcoming|future|predict(?:ion|ed)?|forecast|will\s+(?:score|win|happen|be))\b/i
const otherMatchScope = /\b(?:another|other)\s+match\b|\b(?:vs\.?|versus|against)\b/i
const unsupportedOverScope = /\b(?:over\s+\d+|\d+(?:st|nd|rd|th)?\s+over|(?:the\s+)?(?:last|previous|final|first|next|current|this)[-\s]+over|(?:per|each)\s+over)\b/i

function inningsIn(question: string): 1 | 2 | 3 | 4 | null {
  if (/\b(?:first|1st)\s+innings\b|\binnings?\s*(?:1|one)\b/i.test(question)) return 1
  if (/\b(?:second|2nd)\s+innings\b|\binnings?\s*(?:2|two)\b/i.test(question)) return 2
  if (/\b(?:third|3rd)\s+innings\b|\binnings?\s*(?:3|three)\b/i.test(question)) return 3
  if (/\b(?:fourth|4th)\s+innings\b|\binnings?\s*(?:4|four)\b/i.test(question)) return 4
  return null
}

function explicitCycleIn(question: string): number | null {
  const found = /\bcycle\s+(\d+)\b/i.exec(question)
  if (!found) return null
  const cycle = Number(found[1])
  return Number.isSafeInteger(cycle) && cycle > 0 ? cycle : null
}

function fallbackIntent(question: string): AskIntent {
  if (historicalScope.test(question)) {
    return { metric: 'unsupported', scope: 'historical', cycle: null, innings: null }
  }
  if (futureScope.test(question)) {
    return { metric: 'unsupported', scope: 'future', cycle: null, innings: null }
  }
  if (otherMatchScope.test(question)) {
    return { metric: 'unsupported', scope: 'other', cycle: null, innings: null }
  }
  const cycle = explicitCycleIn(question)
  const metric = topScorerQuestion.test(question) ? 'top_scorer' : 'unsupported'
  return {
    metric,
    scope: cycle === null ? 'current_demo_cycle' : 'demo_cycle',
    cycle,
    innings: inningsIn(question),
  }
}

// A direct question has an unambiguous SQL scope. Reserve the interpreter for paraphrases.
function directScorerQuery(question:string) {
  const q=question.toLowerCase().replace(/[?!.]+$/,'').replace(/\s+/g,' ').trim()
  const core=q.replace(/ (?:in|for|of|across) (?:(?:this|the) )?(?:(?:whole |current )?match|cycle [1-9]\d{0,8}|(?:first|second|third|fourth|1st|2nd|3rd|4th) innings|innings [1-4])$/,'')
  return /^(?:(?:who is|who's) (?:the )?)?(?:top|highest|leading) (?:run )?scorer$/.test(core) ||
    /^who (?:has scored|has|scored) (?:the )?most (?:batter )?runs$/.test(core)
}

function hasUnsupportedScope(question: string) {
  const asksAboutSpecificTeam = teams.some(team => question.toLocaleLowerCase().includes(team.toLocaleLowerCase()))
  return historicalScope.test(question) || futureScope.test(question) || otherMatchScope.test(question) ||
    unsupportedOverScope.test(question) || asksAboutSpecificTeam || /\b(?:India|New Zealand|Bengaluru|Hyderabad)\b/i.test(question)
}

function intentMatchesQuestion(intent: AskIntent, question: string) {
  const cycle = explicitCycleIn(question)
  if (intent.innings !== inningsIn(question)) return false
  if (cycle === null) return intent.scope === 'current_demo_cycle' && intent.cycle === null
  return intent.scope === 'demo_cycle' && intent.cycle === cycle
}

export function bedrockAsk(config: Settings, db?: PrismaClient): AskInterpreter | undefined {
  if (!config.BEDROCK_COMMENTARY_MODEL_ID) return
  const client = modelClient(config,db,'ask')
  return {
    close: () => client.destroy(),
    async interpret(question) {
      const result = await client.send(new ConverseCommand({
        modelId: config.BEDROCK_COMMENTARY_MODEL_ID!,
        system: [{
          text: 'Interpret the complete question only. Return one JSON object with exactly these keys: metric, scope, cycle, innings. metric is top_scorer only for a question asking which batter has the most batter runs; otherwise unsupported. scope is current_demo_cycle only for the live simulated demo match, demo_cycle only when the question explicitly names a demo cycle number, historical for a past event/tournament/season, future for a prediction or future time, and other for another match, an over/ball sub-scope, or any unanswerable scope. Never broaden a sub-scope to the whole match. Never map historical or future questions to the current demo. cycle is the explicitly named positive cycle number only for demo_cycle, otherwise null. innings is 1, 2, 3 or 4 only when explicitly requested, otherwise null. Do not return names, statistics, or an answer.',
        }],
        messages: [{ role: 'user', content: [{ text: question }] }],
        inferenceConfig: { maxTokens: 100, temperature: 0 },
      }), { abortSignal: AbortSignal.timeout(5000) })
      const text = result.output?.message?.content?.find(part => 'text' in part)?.text
      if (typeof text !== 'string') throw Error('Ask interpreter returned no structured intent.')
      const json = text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
      return askIntentSchema.parse(JSON.parse(json))
    },
  }
}

type ScorerRow = { batter: string, runs: number | string }

export function topScorerAnswer(rows: ScorerRow[], cycle: number, innings: number | null) {
  if (!rows.length) {
    throw new ApiError(503, 'MATCH_DATA_UNAVAILABLE', 'No stored deliveries are available for that cycle or innings.')
  }
  const high = Number(rows[0].runs)
  const leaders = rows.filter(row => Number(row.runs) === high).map(row => row.batter).sort()
  const scope = innings === null ? `cycle ${cycle}` : `innings ${innings} of cycle ${cycle}`
  if (high === 0) return `No batter has scored a run in ${scope} yet.`
  const names = leaders.length === 1 ? leaders[0] : leaders.join(' and ')
  return `${names} ${leaders.length === 1 ? 'is' : 'are'} ${leaders.length === 1 ? 'the' : 'tied as the'} top scorer in ${scope} with ${high} batter runs.`
}

export function registerAsk(app: FastifyInstance, db: PrismaClient, interpreter?: AskInterpreter) {
  const limit = authLimiter()
  let activeInterpretations = 0
  if (interpreter?.close) app.addHook('onClose', interpreter.close)
  app.post<{ Params: { id: string } }>('/api/matches/:id/ask', async req => {
    if (!isMatch(req.params.id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    const { question, cycle: requestedCycle } = requestBody.parse(req.body)
    limit(req.ip, 30)
    if (hasUnsupportedScope(question) || (req.params.id!=='ind-nz-test' && (inningsIn(question)??0)>2)) {
      throw new ApiError(422, 'QUESTION_UNSUPPORTED', 'I can only answer questions about stored match, cycle, or innings statistics.')
    }

    let intent = fallbackIntent(question)
    if (interpreter && !directScorerQuery(question) && activeInterpretations < 4) {
      activeInterpretations++
      try {
        const interpreted = askIntentSchema.parse(await interpreter.interpret(question))
        if (intentMatchesQuestion(interpreted, question)) {
          intent = interpreted
          console.info('Ask question interpreted by Bedrock')
        } else if (interpreted.scope !== 'historical' && interpreted.scope !== 'future' && interpreted.scope !== 'other') {
          intent = { metric: 'unsupported', scope: 'other', cycle: null, innings: null }
        } else {
          intent = interpreted
        }
      } catch (error) {
        console.warn('Ask interpreter unavailable; using grounded parser', error instanceof Error ? error.name : 'Unknown')
      } finally {
        activeInterpretations--
      }
    }
    if (intent.metric !== 'top_scorer' ||
        !['current_demo_cycle', 'demo_cycle'].includes(intent.scope)) {
      throw new ApiError(422, 'QUESTION_UNSUPPORTED', 'I can only answer questions supported by stored match statistics.')
    }

    const [latest] = await db.$queryRaw<{ cycle: number }[]>`
      SELECT (delivery->>'cycle')::integer AS cycle
      FROM match_balls WHERE match_id=${req.params.id} ORDER BY seq DESC LIMIT 1
    `
    if (!latest) throw new ApiError(503, 'MATCH_DATA_UNAVAILABLE', 'Stored match data is temporarily unavailable.')
    const cycle = intent.scope === 'demo_cycle'
      ? intent.cycle!
      : requestedCycle ?? latest.cycle
    const innings = intent.innings
    const rows = await db.$queryRaw<ScorerRow[]>`
      SELECT delivery->>'batter' AS batter,
        SUM((delivery->>'batterRuns')::integer)::integer AS runs
      FROM match_balls
      WHERE match_id=${req.params.id} AND (delivery->>'cycle')::integer=${cycle}
        AND (${innings}::integer IS NULL OR (delivery->>'innings')::integer=${innings})
      GROUP BY delivery->>'batter'
      ORDER BY runs DESC, batter ASC
    `
    return {
      answer: topScorerAnswer(rows, cycle, innings),
      cycle, innings, source: 'stored-deliveries',
    }
  })
}
