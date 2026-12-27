import { expect, it, vi } from 'vitest'
import { createApp } from '../apps/backend/app.ts'
import { registerMatchAdmin } from '../apps/backend/matches/admin.ts'
import { matchStore } from '../apps/backend/matches/store.ts'
import { ApiError, unauthenticated } from '../apps/backend/errors.ts'
import { config, provider } from './fixtures.ts'
import type { PrismaClient } from '../packages/database/generated/client.ts'
import { deliver, type Delivery } from '../packages/cricket/demo.ts'

const ids = {
  fan: '10000000-0000-4000-8000-000000000001',
  moderator: '10000000-0000-4000-8000-000000000002',
  admin: '10000000-0000-4000-8000-000000000003',
}

function staffHarness(recent: () => Promise<Delivery[]>, simulate: (actorId: string) => Promise<Delivery | undefined>) {
  const people = new Map([
    ['fan-token', { id: ids.fan, role: 'fan', canModerateChat: false, status: 'active' }],
    ['moderator-token', { id: ids.moderator, role: 'fan', canModerateChat: true, status: 'active' }],
    ['admin-token', { id: ids.admin, role: 'admin', canModerateChat: false, status: 'active' }],
  ])
  const auth = provider()
  auth.verifyAccess = async token => token
  const users = {
    async find(subject: string) {
      const person = people.get(subject)
      if (!person) throw unauthenticated()
      if (person.status !== 'active') throw new ApiError(403, 'BANNED', 'This account has been suspended.')
      return person
    },
  }
  const app = createApp(config, auth, users as never)
  registerMatchAdmin(app, auth, users as never, recent, simulate)
  const request = (url: string, method: 'GET' | 'POST', token?: string) => app.inject({
    method, url, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
  })
  return { app, request }
}

it('restricts dashboard and simulation to admins, while accepting the administrator bearer token', async () => {
  const ball = deliver(null, 1, '0')
  const simulate = vi.fn(async () => ball)
  const { app, request } = staffHarness(async () => [ball], simulate)
  try {
    expect((await request('/api/admin/matches/demo', 'GET')).statusCode).toBe(401)
    expect((await request('/api/matches/demo/simulate', 'POST')).statusCode).toBe(401)
    for (const token of ['fan-token', 'moderator-token']) {
      expect((await request('/api/admin/matches/demo', 'GET', token)).statusCode).toBe(403)
      expect((await request('/api/matches/demo/simulate', 'POST', token)).statusCode).toBe(403)
    }
    expect((await request('/api/admin/matches/demo', 'GET', 'admin-token')).json()).toMatchObject({
      matchId: 'demo', cycle: ball.cycle, innings: ball.innings, latestBall: { seq: 1 },
    })
    expect((await request('/api/matches/demo/simulate', 'POST', 'admin-token')).json())
      .toMatchObject({ advanced: true, latestBall: { seq: 1 } })
    expect(simulate).toHaveBeenCalledWith(ids.admin, "demo")
  } finally { await app.close() }
})

it('shares the simulator lock with automatic delivery and audits only successful manual changes', async () => {
  let latest:Delivery = deliver(null, 1, '0', Date.now() - 3000)
  let lockHeld = false
  let blockAutomatic = true
  let releaseAutomatic!: () => void
  let automaticEntered!: () => void
  const automaticGate = new Promise<void>(resolve => { releaseAutomatic = resolve })
  const enteredGate = new Promise<void>(resolve => { automaticEntered = resolve })
  const auditRows: Array<Record<string, unknown>> = []

  const db = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      if (strings.join(' ').includes('SELECT CASE WHEN commentary.source')) return [{ delivery: latest }]
      throw Error('Unexpected root query: ' + strings.join(' '))
    },
    $transaction: async (work: (tx: object) => Promise<unknown>) => {
      let ownsLock = false
      const tx = {
        $queryRaw: async (strings: TemplateStringsArray) => {
          const sql = strings.join(' ')
          if (sql.includes('pg_try_advisory_xact_lock')) {
            if (lockHeld) return [{ acquired: false }]
            lockHeld = true
            ownsLock = true
            return [{ acquired: true }]
          }
          if (sql.includes('SELECT delivery FROM match_balls')) {
            if (blockAutomatic) {
              blockAutomatic = false
              automaticEntered()
              await automaticGate
            }
            return [{ delivery: latest }]
          }
          throw Error('Unexpected transaction query: ' + sql)
        },
        $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          if (strings.join(' ').includes('INSERT INTO match_balls')) latest = JSON.parse(String(values[2])) as Delivery
          return 1
        },
        adminAudit: { create: async ({ data }: { data: Record<string, unknown> }) => { auditRows.push(data); return data } },
      }
      try { return await work(tx) }
      finally { if (ownsLock) lockHeld = false }
    },
  } as unknown as PrismaClient

  const store = matchStore(db)
  const simulate = (actorId: string) => store.appendIfDue({ force: true, actorId })
  const { app, request } = staffHarness(() => store.recent(), simulate)
  try {
    const automatic = store.appendIfDue()
    await enteredGate
    const concurrentManual = await request('/api/matches/demo/simulate', 'POST', 'admin-token')
    expect(concurrentManual.statusCode).toBe(200)
    expect(concurrentManual.json()).toMatchObject({ advanced: false, latestBall: { seq: 1 } })
    expect(auditRows).toHaveLength(0)

    releaseAutomatic()
    const automaticBall = await automatic
    expect(automaticBall?.seq).toBe(2)
    const manual = await request('/api/matches/demo/simulate', 'POST', 'admin-token')
    expect(manual.json()).toMatchObject({ advanced: true, latestBall: { seq: 3 } })
    expect(auditRows).toEqual([{
      actorId: ids.admin, targetId: 'demo', targetType: 'match', action: 'simulate_match',
    }])
  } finally {
    releaseAutomatic()
    await app.close()
  }
})
