import { afterEach, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../apps/backend/app.ts'
import { registerChat } from '../apps/backend/chat/routes.ts'
import { moderationUnavailable, type ChatModeration } from '../apps/backend/chat/moderation.ts'
import { matchHub, type ChatEvent } from '../apps/backend/matches/hub.ts'
import { ApiError, unauthenticated } from '../apps/backend/errors.ts'
import { config, provider } from './fixtures.ts'
import type { PrismaClient } from '../packages/database/generated/client.ts'
import type { Delivery } from '../packages/cricket/demo.ts'

const ids = {
  fan: '10000000-0000-4000-8000-000000000001',
  other: '10000000-0000-4000-8000-000000000002',
  admin: '10000000-0000-4000-8000-000000000003',
}

function chatHarness() {
  const userRows: Array<{
    id: string, cognitoSubject: string, status: string, displayName: string, anonymousAlias: string,
    identityPreference: string, chatMutedUntil: Date | null, canModerateChat: boolean, role: string,
  }> = [
    {
      id: ids.fan, cognitoSubject: 'fan-one', status: 'active', displayName: 'Asha',
      anonymousAlias: 'Fan-111', identityPreference: 'alias', chatMutedUntil: null, canModerateChat: false,
      role: 'fan',
    },
    {
      id: ids.other, cognitoSubject: 'fan-two', status: 'active', displayName: 'Ravi',
      anonymousAlias: 'Fan-222', identityPreference: 'name', chatMutedUntil: null, canModerateChat: true,
      role: 'fan',
    },
    {
      id: ids.admin, cognitoSubject: 'admin-one', status: 'active', displayName: 'Admin',
      anonymousAlias: 'Staff-111', identityPreference: 'name', chatMutedUntil: null, canModerateChat: false,
      role: 'admin',
    },
  ]
  const usersBySubject = new Map(userRows.map(user => [user.cognitoSubject, user]))
  let latest: Delivery = {
    type: 'ball', matchId: 'demo', seq: 1, cycle: 1, innings: 1, over: 1, ball: 1,
    at: Date.now(), legal: true, runs: 0, batterRuns: 0, outcome: '0',
    batter: 'A. Kale', bowler: 'V. Nair', partner: 'R. Patel',
    commentary: 'Dot ball', state: { cycle: 1, innings: 1, runs: 0, wickets: 0, legalBalls: 1,
      striker: 0, partner: 1, next: 2, target: null, freeHit: false, done: false },
  }
  const messages: Array<Record<string, unknown>> = []
  const audits: Array<Record<string, unknown>> = []
  const limits: Array<{ userId: string, createdAt: number }> = []
  let nextId = 0
  const query = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    const sql = strings.join(' ')
    if (sql.includes('SELECT delivery FROM match_balls')) return [{ delivery: latest }]
    if (sql.includes('SELECT status, chat_muted_until FROM users')) {
      const user = [...usersBySubject.values()].find(item => item.id === values[0])
      return user ? [{ status: user.status, chat_muted_until: user.chatMutedUntil }] : []
    }
    if (sql.includes('SELECT count(*)::integer AS count')) {
      const recent = limits.filter(item => item.userId === values[0] && item.createdAt > Date.now() - 10_000)
      return [{ count: recent.length, retry_after: recent.length ? 10 : null }]
    }
    if (sql.includes('INSERT INTO chat_messages')) {
      const [matchId, cycle, userId, publicName, body, moderationStatus] = values
      const row = {
        id: `20000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
        match_id: matchId, cycle, user_id: userId, public_name: publicName, body, moderation_status: moderationStatus,
        created_at: new Date(),
      }
      messages.push(row)
      return [row]
    }
    if (sql.includes('FROM chat_messages')) {
      const cycle = values[1]
      const status = values[2] ?? 'approved'
      return messages.filter(row => row.match_id===values[0] && row.cycle === cycle && row.moderation_status === status)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) as unknown[]
    }
    throw Error('Unexpected mocked query: ' + sql)
  }
  const execute = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join(' ')
    if (sql.includes('INSERT INTO chat_post_limits')) {
      limits.push({ userId: String(values[0]), createdAt: Date.now() })
    }
    if (sql.includes('DELETE FROM chat_post_limits')) {
      for (let index = limits.length - 1; index >= 0; index--) {
        if (limits[index].userId === values[0] && limits[index].createdAt <= Date.now() - 10_000) limits.splice(index, 1)
      }
    }
    return 1
  }
  const tx = {
    $queryRaw: query,
    $executeRaw: execute,
    user: { updateMany: async () => ({ count: 1 }) },
    adminAudit: { create: async ({ data }: { data: Record<string, unknown> }) => { audits.push(data); return data } },
  }
  const db = {
    ...tx,
    $transaction: async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
  } as unknown as PrismaClient
  const auth = provider()
  auth.verifyAccess = async token => token
  const users = {
    async find(subject: string) {
      const user = usersBySubject.get(subject)
      if (!user) throw unauthenticated()
      if (user.status !== 'active') throw new ApiError(403, 'BANNED', 'This account has been suspended.')
      return user
    },
  }
  const published: ChatEvent[] = []
  const moderation: ChatModeration = {
    blocked: async text => /abusive/i.test(text),
  }
  const app = createApp(config, auth, users as never)
  registerChat(app, db, auth, users as never, moderation, message => published.push(message))
  const post = (subject: string, text: string) => app.inject({
    method: 'POST', url: '/api/matches/demo/chat', headers: { authorization: `Bearer ${subject}` }, payload: { text },
  })
  return { app, post, published, messages, audits, usersBySubject, moderation,
    getLatest: () => latest, setLatest: (ball: Delivery) => { latest = ball } }
}

afterEach(() => { vi.restoreAllMocks() })

it.each([false, true])('keeps messages in their original cycle when moderation overlaps rollover (blocked=%s)', async blocked => {
  const harness = chatHarness()
  harness.moderation.blocked = async () => {
    const latest = harness.getLatest()
    harness.setLatest({ ...latest, cycle: 2, state: { ...latest.state, cycle: 2 } })
    return blocked
  }
  try {
    const result = await harness.post('fan-one', 'Last delivery')
    expect(result.statusCode).toBe(blocked ? 422 : 409)
    expect(harness.published).toHaveLength(0)
    expect(harness.messages.map(message => message.cycle)).toEqual(blocked ? [1] : [])
  } finally { await harness.app.close() }
})

it('moderates before fan-out, snapshots the alias, returns 422, and rate-limits the sixth attempt', async () => {
  const harness = chatHarness()
  const { app, post, published, messages, audits } = harness
  try {
    const accepted = await post('fan-one', 'A great over!')
    expect(accepted.statusCode).toBe(201)
    expect(accepted.json().message.publicName).toBe('Fan-111')
    expect(published).toHaveLength(1)

    const abusive = await post('fan-two', 'An abusive message')
    expect(abusive.statusCode).toBe(422)
    expect(published).toHaveLength(1)
    expect(messages.some(message => message.moderation_status === 'blocked')).toBe(true)

    for (let index = 1; index < 5; index++) {
      expect((await post('fan-one', `Message ${index}`)).statusCode).toBe(201)
    }
    const limited = await post('fan-one', 'Sixth message')
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBeTruthy()
    expect(published).toHaveLength(5)

    const visible = await app.inject('/api/matches/demo/chat')
    expect(visible.json().messages.map((message: ChatEvent) => message.text)).not.toContain('An abusive message')
    const review = await app.inject({
      url: '/api/matches/demo/chat/moderation?status=blocked',
      headers: { authorization: 'Bearer fan-two' },
    })
    expect(review.statusCode).toBe(200)
    expect(review.json().messages[0]).toMatchObject({ text: 'An abusive message', moderationStatus: 'blocked' })
    expect((await app.inject({ url: '/api/matches/demo/chat/moderation?status=blocked',
      headers: { authorization: 'Bearer fan-one' } })).statusCode).toBe(403)

    const adminReview = await app.inject({ url: '/api/matches/demo/chat/moderation?status=blocked',
      headers: { authorization: 'Bearer admin-one' } })
    expect(adminReview.statusCode).toBe(200)
    const removal = await app.inject({
      method: 'DELETE', url: `/api/matches/demo/chat/${accepted.json().message.id}`,
      headers: { authorization: 'Bearer admin-one' },
    })
    expect(removal.statusCode).toBe(200)
    const mute = await app.inject({
      method: 'PATCH', url: `/api/moderation/users/${ids.fan}/chat-mute`,
      headers: { authorization: 'Bearer admin-one' },
      payload: { mutedUntil: new Date(Date.now() + 60_000).toISOString() },
    })
    expect(mute.statusCode).toBe(200)
    expect(audits.map(audit => audit.action)).toEqual(['remove_chat_message', 'mute_chat'])
  } finally { await app.close() }
})

it('fails closed on an unavailable moderation provider and checks bans and mutes', async () => {
  const harness = chatHarness()
  const unavailable: ChatModeration = { blocked: async () => { throw moderationUnavailable() } }
  const latest = {
    type: 'ball', matchId: 'demo', seq: 1, cycle: 1, innings: 1, over: 1, ball: 1, at: Date.now(),
    legal: true, runs: 0, batterRuns: 0, outcome: '0', batter: 'A', bowler: 'B', partner: 'C',
    commentary: '', state: { cycle: 1, innings: 1, runs: 0, wickets: 0, legalBalls: 1,
      striker: 0, partner: 1, next: 2, target: null, freeHit: false, done: false },
  }
  const transactionQuery = async (strings: TemplateStringsArray) => strings.join(' ').includes('SELECT delivery FROM match_balls')
    ? [{ delivery: latest }] : [{ count: 0, retry_after: null }]
  const db = {
    $queryRaw: async (strings: TemplateStringsArray) => transactionQuery(strings),
    $transaction: async (work: (tx: object) => Promise<unknown>) => work({
      $executeRaw: async () => 1,
      $queryRaw: transactionQuery,
    }),
    $executeRaw: async () => 0,
  } as unknown as PrismaClient
  const auth = provider()
  auth.verifyAccess = async token => token
  const users = harness.usersBySubject
  const accounts = {
    async find(subject: string) {
      const user = users.get(subject)
      if (!user) throw unauthenticated()
      if (user.status !== 'active') throw new ApiError(403, 'BANNED', 'This account has been suspended.')
      return user
    },
  }
  const app = createApp(config, auth, accounts as never)
  const published: ChatEvent[] = []
  registerChat(app, db, auth, accounts as never, unavailable, message => published.push(message))
  try {
    const post = (subject: string) => app.inject({
      method: 'POST', url: '/api/matches/demo/chat', headers: { authorization: `Bearer ${subject}` },
      payload: { text: 'Please retry me' },
    })
    const unavailableResponse = await post('fan-one')
    expect(unavailableResponse.statusCode).toBe(503)
    expect(unavailableResponse.headers['retry-after']).toBe('10')
    expect(published).toHaveLength(0)
    users.get('fan-one')!.status = 'banned'
    expect((await post('fan-one')).statusCode).toBe(403)
    users.get('fan-one')!.status = 'active'
    users.get('fan-one')!.chatMutedUntil = new Date(Date.now() + 60_000)
    expect((await post('fan-one')).json().code).toBe('CHAT_MUTED')
  } finally { await app.close() }
})

it('sends chat only to the same cycle without consuming ball sequence numbers', async () => {
  const app = createApp(config, provider(), {} as never)
  const hub = matchHub(app, async () => [])
  const address = await app.listen({ host: '127.0.0.1', port: 0 })
  const url = new URL(address)
  const one = new WebSocket(`ws://127.0.0.1:${url.port}/ws?matchId=demo&since=0&cycle=1`)
  const two = new WebSocket(`ws://127.0.0.1:${url.port}/ws?matchId=demo&since=0&cycle=1`)
  const events: Array<Array<Record<string, unknown>>> = [[], []]
  const clients = [one, two]
  const opened = clients.map(socket => new Promise<void>((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  }))
  clients.forEach((socket, index) => socket.on('message', data => events[index].push(JSON.parse(data.toString()))))
  try {
    await Promise.all(opened)
    await new Promise(resolve => setTimeout(resolve, 10))
    const message = (id: string, cycle: number): ChatEvent => ({
      type: 'chat', id, matchId: 'demo', cycle, publicName: 'Fan', text: 'Hello', createdAt: new Date().toISOString(),
    })
    hub.publishChat(message('chat-1', 1))
    const first = {
      type: 'ball', matchId: 'demo', seq: 1, cycle: 1, innings: 1, over: 1, ball: 1,
      at: Date.now(), legal: true, runs: 0, batterRuns: 0, outcome: '0',
      batter: 'A', bowler: 'B', partner: 'C', commentary: 'Dot',
      state: { cycle: 1, innings: 1, runs: 0, wickets: 0, legalBalls: 1,
        striker: 0, partner: 1, next: 2, target: null, freeHit: false, done: false },
    } as Delivery
    hub.publishBall(first)
    hub.publishChat(message('wrong-cycle', 2))
    const next = { ...first, seq: 2, cycle: 2, state: { ...first.state, cycle: 2 } }
    hub.publishBall(next)
    hub.publishChat(message('chat-2', 2))
    await vi.waitFor(() => {
      expect(events[0]).toHaveLength(4)
      expect(events[1]).toHaveLength(4)
    })
    for (const received of events) {
      expect(received.filter(event => event.type === 'ball').map(event => event.seq)).toEqual([1, 2])
      expect(received.filter(event => event.type === 'chat').map(event => event.id)).toEqual(['chat-1', 'chat-2'])
    }
  } finally {
    one.close()
    two.close()
    await app.close()
  }
})
