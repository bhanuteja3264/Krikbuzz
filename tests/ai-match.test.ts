import { expect, it, vi } from 'vitest'
import { createApp } from '../apps/backend/app.ts'
import { registerAsk } from '../apps/backend/matches/ask.ts'
import {
  createCommentaryPublisher, type CommentaryEvent, type CommentaryProvider,
} from '../apps/backend/matches/commentary.ts'
import type { AskInterpreter } from '../apps/backend/matches/ask.ts'
import type { Delivery } from '../packages/cricket/demo.ts'
import { deliver } from '../packages/cricket/demo.ts'
import type { PrismaClient } from '../packages/database/generated/client.ts'
import { config, provider } from './fixtures.ts'

function batterBall(seq: number, cycle: number, innings: number, batter: string, batterRuns: number): Delivery {
  const ball = deliver(null, seq, '1')
  return {
    ...ball, cycle, innings, batter, batterRuns,
    state: { ...ball.state, cycle, innings },
  }
}

function askHarness(deliveries: Delivery[], currentCycle = 4, interpreter?: AskInterpreter) {
  const db = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(' ')
      if (sql.includes("SELECT (delivery->>'cycle')::integer AS cycle")) return [{ cycle: currentCycle }]
      const cycle = Number(values[1])
      const innings = values[2]
      const scores = new Map<string, number>()
      for (const ball of deliveries) {
        if (ball.cycle !== cycle || (innings !== null && ball.innings !== innings)) continue
        scores.set(ball.batter, (scores.get(ball.batter) ?? 0) + ball.batterRuns)
      }
      return [...scores].map(([batter, runs]) => ({ batter, runs }))
        .sort((a, b) => b.runs - a.runs || a.batter.localeCompare(b.batter))
    },
  } as unknown as PrismaClient
  const app = createApp(config, provider(), {} as never)
  registerAsk(app, db, interpreter)
  return app
}

it('answers tied top scorers from only the requested demo cycle deliveries', async () => {
  const app = askHarness([
    batterBall(10, 4, 1, 'A. Kale', 4),
    batterBall(11, 4, 1, 'R. Patel', 4),
    batterBall(12, 4, 2, 'S. Bhat', 3),
    batterBall(13, 3, 1, 'Out of cycle', 99),
  ])
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/matches/demo/ask',
      payload: { question: 'Who is the top scorer across the whole match?', cycle: 4 },
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      answer: 'A. Kale and R. Patel are tied as the top scorer in cycle 4 with 4 batter runs.',
      cycle: 4, source: 'stored-deliveries',
    })
    const explicitCycle = await app.inject({
      method: 'POST', url: '/api/matches/demo/ask',
      payload: { question: 'Who is the top scorer in cycle 4?' },
    })
    expect(explicitCycle.statusCode).toBe(200)
    expect(explicitCycle.json().cycle).toBe(4)
    const firstInnings = await app.inject({
      method: 'POST', url: '/api/matches/demo/ask',
      payload: { question: 'Who is the top scorer in the first innings?', cycle: 4 },
    })
    expect(firstInnings.statusCode).toBe(200)
    expect(firstInnings.json().answer).toBe(
      'A. Kale and R. Patel are tied as the top scorer in innings 1 of cycle 4 with 4 batter runs.',
    )
  } finally { await app.close() }
})

it('limits repeated Ask requests from the same client', async () => {
  const app = askHarness([batterBall(1, 4, 1, 'A. Kale', 1)])
  try {
    for (let count = 1; count <= 31; count++) {
      const response = await app.inject({
        method: 'POST', url: '/api/matches/demo/ask', payload: { question: 'Who is the top scorer?' },
      })
      expect(response.statusCode).toBe(count === 31 ? 429 : 200)
    }
  } finally { await app.close() }
})

it('answers standard scorer queries directly even with a provider that refuses them', async () => {
  const interpreter:AskInterpreter={interpret:vi.fn(async()=>({
    metric:'unsupported' as const,scope:'other' as const,cycle:null,innings:null,
  }))}
  const app=askHarness([batterBall(1,4,1,'A. Kale',4),batterBall(2,4,2,'R. Patel',6)],4,interpreter)
  try {
    for(const [question,expected] of [
      ['Who is the top scorer?','R. Patel'],
      ['Who scored the most runs in this match?','R. Patel'],
      ['Who is the top scorer in the first innings?','A. Kale'],
    ]) {
      const response=await app.inject({method:'POST',url:'/api/matches/demo/ask',payload:{question}})
      expect(response.statusCode).toBe(200)
      expect(response.json().answer).toContain(expected)
    }
    expect(interpreter.interpret).not.toHaveBeenCalled()
  } finally {await app.close()}
})

it('uses the interpreter for supported paraphrases while grounding names and runs in stored rows', async () => {
  const interpreter: AskInterpreter = {
    interpret: vi.fn(async () => ({
      metric: 'top_scorer' as const, scope: 'current_demo_cycle' as const, cycle: null, innings: null,
    })),
  }
  const app = askHarness([
    batterBall(10, 4, 1, 'A. Kale', 4),
    batterBall(11, 4, 1, 'R. Patel', 4),
    batterBall(12, 4, 2, 'S. Bhat', 3),
  ], 4, interpreter)
  try {
    const response = await app.inject({
      method: 'POST', url: '/api/matches/demo/ask',
      payload: { question: 'Which batter accumulated the greatest number of batter runs in this match?', cycle: 4 },
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      answer: 'A. Kale and R. Patel are tied as the top scorer in cycle 4 with 4 batter runs.',
      source: 'stored-deliveries',
    })
    expect(interpreter.interpret).toHaveBeenCalledWith(
      'Which batter accumulated the greatest number of batter runs in this match?',
    )
  } finally { await app.close() }
})

it('refuses historical and future scopes instead of returning the current demo leader', async () => {
  const interpreter: AskInterpreter = {
    interpret: vi.fn(async () => ({
      metric: 'top_scorer' as const, scope: 'current_demo_cycle' as const, cycle: null, innings: null,
    })),
  }
  const app = askHarness([batterBall(10, 4, 1, 'A. Kale', 99)], 4, interpreter)
  try {
    for (const question of [
      'Who scored the most runs at the 2019 Cricket World Cup?',
      'Who will score the most runs tomorrow?',
    ]) {
      const response = await app.inject({
        method: 'POST', url: '/api/matches/demo/ask', payload: { question, cycle: 4 },
      })
      expect(response.statusCode).toBe(422)
      expect(response.json().code).toBe('QUESTION_UNSUPPORTED')
      expect(response.json().answer).toBeUndefined()
    }
    expect(interpreter.interpret).not.toHaveBeenCalled()
  } finally { await app.close() }
})

it('refuses last-over scope with both fallback parsing and an interpreter that drops it', async () => {
  const interpreter: AskInterpreter = {
    interpret: vi.fn(async () => ({
      metric: 'top_scorer' as const, scope: 'current_demo_cycle' as const, cycle: null, innings: null,
    })),
  }
  const deliveries = [batterBall(10, 4, 1, 'A. Kale', 99)]
  const question = 'Who is the top scorer in the last over?'
  const fallbackApp = askHarness(deliveries)
  const interpretedApp = askHarness(deliveries, 4, interpreter)
  try {
    const fallbackResponse = await fallbackApp.inject({
      method: 'POST', url: '/api/matches/demo/ask', payload: { question, cycle: 4 },
    })
    const interpretedResponse = await interpretedApp.inject({
      method: 'POST', url: '/api/matches/demo/ask', payload: { question, cycle: 4 },
    })
    expect(fallbackResponse.statusCode).toBe(422)
    expect(interpretedResponse.statusCode).toBe(422)
    expect(interpretedResponse.json().code).toBe('QUESTION_UNSUPPORTED')
    expect(interpreter.interpret).not.toHaveBeenCalled()
  } finally {
    await fallbackApp.close()
    await interpretedApp.close()
  }
})

it('refuses unsupported questions and reports unavailable delivery data', async () => {
  const app = askHarness([])
  try {
    const missing = await app.inject({
      method: 'POST', url: '/api/matches/demo/ask', payload: { question: 'Who is the top scorer?', cycle: 4 },
    })
    expect(missing.statusCode).toBe(503)
    expect(missing.json().code).toBe('MATCH_DATA_UNAVAILABLE')
    const unsupported = await app.inject({
      method: 'POST', url: '/api/matches/demo/ask', payload: { question: 'What will happen next over?' },
    })
    expect(unsupported.statusCode).toBe(422)
    expect(unsupported.json().code).toBe('QUESTION_UNSUPPORTED')
  } finally { await app.close() }
})

it('publishes the ball synchronously and records deterministic fallback on model outage', async () => {
  const saved: Array<{ seq: number, source: string, text: string }> = []
  const db = {
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (strings.join(' ').includes('INSERT INTO ball_commentary')) {
        saved.push({ seq: Number(values[1]), text: String(values[3]), source: String(values[4]) })
      }
      return 1
    },
  } as unknown as PrismaClient
  const ball = deliver(null, 21, '4')
  let rejectGeneration!: (error: Error) => void
  const pendingGeneration = new Promise<string>((_, reject) => { rejectGeneration = reject })
  const commentary: CommentaryProvider = { generate: vi.fn(() => pendingGeneration) }
  const balls: Delivery[] = []
  const updates: CommentaryEvent[] = []
  const publisher = createCommentaryPublisher(db, commentary, item => balls.push(item), item => updates.push(item))
  try {
    publisher.onDelivery(ball)
    expect(balls).toEqual([ball])
    expect(commentary.generate).toHaveBeenCalledWith(ball)
    rejectGeneration(new Error('simulated provider outage'))
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toMatchObject({ seq: 21, source: 'fallback', text: ball.commentary })
    expect(updates).toEqual([])
  } finally { await publisher.close() }
})

it('publishes generated commentary as a separate non-sequenced update', async () => {
  const db = {
    $executeRaw: async () => 1,
  } as unknown as PrismaClient
  const ball = deliver(null, 22, 'W')
  const generated = JSON.stringify({ cue: 'wicket_bowler' })
  const provider: CommentaryProvider = { generate: vi.fn(async () => generated) }
  const balls: Delivery[] = []
  const updates: CommentaryEvent[] = []
  const publisher = createCommentaryPublisher(db, provider, item => balls.push(item), item => updates.push(item))
  try {
    publisher.onDelivery(ball)
    expect(balls).toEqual([ball])
    await vi.waitFor(() => expect(updates).toHaveLength(1))
    expect(updates[0]).toMatchObject({
      type: 'commentary', seq: 22, cycle: ball.cycle,
      text: expect.stringContaining(`${ball.bowler} to ${ball.batter}, OUT! Bowled!`),
    })
  } finally { await publisher.close() }
})

it('keeps the factual fallback visible when model output invents a score or selects an impossible cue', async () => {
  for (const [seq, generated] of [
    [23, 'Six runs! The score is 999.'],
    [24, JSON.stringify({ cue: 'six_batter' })],
  ] as const) {
    const saved: Array<{ source: string, text: string }> = []
    const db = {
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        if (strings.join(' ').includes('INSERT INTO ball_commentary')) {
          saved.push({ text: String(values[3]), source: String(values[4]) })
        }
        return 1
      },
    } as unknown as PrismaClient
    const ball = deliver(null, seq, '0')
    const commentary: CommentaryProvider = { generate: vi.fn(async () => generated) }
    const balls: Delivery[] = []
    const updates: CommentaryEvent[] = []
    const publisher = createCommentaryPublisher(db, commentary, item => balls.push(item), item => updates.push(item))
    try {
      publisher.onDelivery(ball)
      expect(balls).toEqual([ball])
      expect(balls[0].commentary).toBe(ball.commentary)
      await vi.waitFor(() => expect(saved).toHaveLength(1))
      expect(saved[0]).toEqual({ source: 'fallback', text: ball.commentary })
      expect(updates).toEqual([])
    } finally { await publisher.close() }
  }
})
