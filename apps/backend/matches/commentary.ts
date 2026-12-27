import {describePlay} from '../../../packages/cricket/play.ts'
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { z } from 'zod'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import type { Delivery } from '../../../packages/cricket/demo.ts'
import type { Settings } from '../config.ts'
import {modelClient} from '../model-quota.ts'

export type CommentaryEvent = {
  type: 'commentary'
  matchId: Delivery['matchId']
  cycle: number
  seq: number
  text: string
}

export type CommentaryProvider = {
  minIntervalMs?: number
  generate(delivery: Delivery): Promise<string>
  close?: () => void
}

const cueIds = [
  'dot_batter', 'dot_bowler', 'runs_batter', 'runs_bowler',
  'four_batter', 'four_bowler', 'six_batter', 'six_bowler',
  'wicket_batter', 'wicket_bowler', 'wide_batter', 'wide_bowler',
  'no_ball_batter', 'no_ball_bowler', 'bye_batter', 'bye_bowler',
  'leg_bye_batter', 'leg_bye_bowler',
] as const
type CueId = typeof cueIds[number]

const cueSchema = z.strictObject({ cue: z.enum(cueIds) })
const choicesByOutcome = {
  '0': ['dot_batter', 'dot_bowler'],
  '1': ['runs_batter', 'runs_bowler'],
  '2': ['runs_batter', 'runs_bowler'],
  '3': ['runs_batter', 'runs_bowler'],
  '4': ['four_batter', 'four_bowler'],
  '6': ['six_batter', 'six_bowler'],
  W: ['wicket_batter', 'wicket_bowler'],
  Wd: ['wide_batter', 'wide_bowler'],
  Nb: ['no_ball_batter', 'no_ball_bowler'],
  B: ['bye_batter', 'bye_bowler'],
  Lb: ['leg_bye_batter', 'leg_bye_bowler'],
} satisfies Record<Delivery['outcome'], readonly CueId[]>

function choicesFor(delivery: Delivery) {
  return choicesByOutcome[delivery.outcome]
}

function renderCue(cue: CueId, delivery: Delivery) {
  if(delivery.play)return describePlay({...delivery,play:delivery.play},cue.endsWith('_batter')?'batter':'bowler')
  const runs = delivery.runs
  const runWord = runs === 1 ? 'run' : 'runs'
  const batterRuns = delivery.batterRuns
  const batterRunWord = batterRuns === 1 ? 'run' : 'runs'
  const templates: Record<CueId, string> = {
    dot_batter: `${delivery.batter} faces ${delivery.bowler}; no run.`,
    dot_bowler: `${delivery.bowler} to ${delivery.batter}; no run.`,
    runs_batter: `${delivery.batter} adds ${batterRuns} ${batterRunWord} off ${delivery.bowler}.`,
    runs_bowler: `${delivery.bowler} concedes ${runs} ${runWord} to ${delivery.batter}.`,
    four_batter: `${delivery.batter} reaches the boundary for ${batterRuns} ${batterRunWord} off ${delivery.bowler}.`,
    four_bowler: `${delivery.bowler} concedes a boundary to ${delivery.batter} for ${batterRuns} ${batterRunWord}.`,
    six_batter: `${delivery.batter} sends it over the boundary for ${batterRuns} ${batterRunWord} off ${delivery.bowler}.`,
    six_bowler: `${delivery.bowler} concedes a six to ${delivery.batter} for ${batterRuns} ${batterRunWord}.`,
    wicket_batter: `${delivery.batter} is out to ${delivery.bowler}.`,
    wicket_bowler: `${delivery.bowler} dismisses ${delivery.batter}.`,
    wide_batter: `${delivery.batter} gets ${runs} extra ${runWord}; ${delivery.bowler} bowls a wide.`,
    wide_bowler: `${delivery.bowler} bowls a wide; ${runs} extra ${runWord} added.`,
    no_ball_batter: `${delivery.batter} gets ${runs} extra ${runWord}; ${delivery.bowler} bowls a no-ball.`,
    no_ball_bowler: `${delivery.bowler} bowls a no-ball; ${runs} extra ${runWord} added.`,
    bye_batter: `${delivery.batter} gets ${runs} ${runWord} as byes.`,
    bye_bowler: `${runs} ${runWord} added as byes off ${delivery.bowler}.`,
    leg_bye_batter: `${delivery.batter} gets ${runs} ${runWord} as leg byes.`,
    leg_bye_bowler: `${runs} ${runWord} added as leg byes off ${delivery.bowler}.`,
  }
  return templates[cue]
}

function renderValidatedCue(raw: string, delivery: Delivery) {
  const parsed = cueSchema.safeParse(JSON.parse(raw))
  if (!parsed.success || !choicesFor(delivery).some(choice => choice === parsed.data.cue)) {
    throw Error('Commentary model selected an unsupported delivery cue.')
  }
  return renderCue(parsed.data.cue, delivery)
}

export function bedrockCommentary(config: Settings, db?: PrismaClient): CommentaryProvider | undefined {
  if (!config.BEDROCK_COMMENTARY_MODEL_ID) return
  const client = modelClient(config,db)
  return {
    minIntervalMs:config.AI_DAILY_CALL_LIMIT===undefined?0:40*60_000,
    close: () => client.destroy(),
    async generate(delivery) {
      const choices = choicesFor(delivery)
      const evidence = {
        innings: delivery.innings,
        over: delivery.over,
        ball: delivery.ball,
        batter: delivery.batter,
        bowler: delivery.bowler,
        outcome: delivery.outcome,
        runs: delivery.runs,
        batterRuns: delivery.batterRuns,
        legal: delivery.legal,
        scoreAfter: { runs: delivery.state.runs, wickets: delivery.state.wickets },
        play: delivery.play, freeHitDelivery: delivery.freeHitDelivery,
        allowedCues: choices,
      }
      const result = await client.send(new ConverseCommand({
        modelId: config.BEDROCK_COMMENTARY_MODEL_ID,
        system: [{ text: 'Choose exactly one allowedCues value for the supplied delivery. Return only a JSON object in the form {"cue":"<allowed value>"}. Do not write commentary, names, numbers, or any other claims.' }],
        messages: [{ role: 'user', content: [{ text: JSON.stringify(evidence) }] }],
        inferenceConfig: { maxTokens: 32, temperature: 0 },
      }), { abortSignal: AbortSignal.timeout(5000) })
      const text = result.output?.message?.content?.find(part => 'text' in part)?.text
      if (typeof text !== 'string') throw Error('Commentary model returned no text.')
      return text
    },
  }
}

export function createCommentaryPublisher(
  db: PrismaClient,
  provider: CommentaryProvider | undefined,
  publishBall: (delivery: Delivery) => void,
  publishCommentary: (event: CommentaryEvent) => void,
) {
  const maxConcurrent = 2
  let nextModelAt=0
  let inFlight = 0
  const pending = new Set<Promise<void>>()
  const stats = { requests: 0, generated: 0, fallbacks: 0, providerErrors: 0, storageErrors: 0 }
  const report = setInterval(() => {
    console.info('AI commentary usage', { ...stats, inFlight })
    stats.requests = 0
    stats.generated = 0
    stats.fallbacks = 0
    stats.providerErrors = 0
    stats.storageErrors = 0
  }, 60_000)
  report.unref()

  function track(task: Promise<void>) {
    pending.add(task)
    void task.then(() => pending.delete(task), () => pending.delete(task))
  }

  function save(delivery: Delivery, text: string, source: 'ai' | 'fallback') {
    return db.$executeRaw`
      INSERT INTO ball_commentary(match_id, seq, cycle, text, source)
      VALUES (${delivery.matchId}, ${delivery.seq}, ${delivery.cycle}, ${text}, ${source})
      ON CONFLICT (match_id, seq) DO UPDATE
      SET cycle=EXCLUDED.cycle, text=EXCLUDED.text, source=EXCLUDED.source, created_at=now()
    `
  }

  function onDelivery(delivery: Delivery) {
    publishBall(delivery)
    if (!provider || inFlight >= maxConcurrent || Date.now()<nextModelAt) {
      stats.fallbacks++
      const task = save(delivery, delivery.commentary, 'fallback')
        .then(() => undefined)
        .catch(error => {
          stats.storageErrors++
          console.error('AI commentary fallback could not be stored', error instanceof Error ? error.name : 'Unknown')
        })
      track(task)
      return
    }

    inFlight++
    nextModelAt=Date.now()+(provider.minIntervalMs??0)
    stats.requests++
    const task = (async () => {
      let text = delivery.commentary
      let source: 'ai' | 'fallback' = 'fallback'
      try {
        text = renderValidatedCue(await provider.generate(delivery), delivery)
        source = 'ai'
      } catch (error) {
        stats.providerErrors++
        console.error('AI commentary unavailable; using delivery fallback', error instanceof Error ? error.name : 'Unknown')
      }
      if (source === 'fallback') stats.fallbacks++
      try {
        await save(delivery, text, source)
      } catch (error) {
        stats.storageErrors++
        console.error('AI commentary could not be stored', error instanceof Error ? error.name : 'Unknown')
        return
      }
      if (source === 'ai') {
        stats.generated++
        publishCommentary({
          type: 'commentary', matchId: delivery.matchId, cycle: delivery.cycle, seq: delivery.seq, text,
        })
      }
    })().finally(() => { inFlight-- })
    track(task)
  }

  return {
    onDelivery,
    async close() {
      clearInterval(report)
      await Promise.allSettled(pending)
      provider?.close?.()
    },
  }
}
