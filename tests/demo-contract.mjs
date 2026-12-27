import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import pg from 'pg'
import WebSocket from 'ws'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../packages/database/generated/client.ts'
import { databaseUrl } from '../packages/database/config.ts'
import { deliver } from '../packages/cricket/demo.ts'
import { createApp } from '../apps/backend/app.ts'
import { accounts } from '../apps/backend/accounts.ts'
import { registerMatches } from '../apps/backend/matches/routes.ts'
import { registerAsk } from '../apps/backend/matches/ask.ts'
import { registerIndiaTest } from '../apps/backend/matches/india-test.ts'
import { registerExtras } from '../apps/backend/matches/extras.ts'
import { recapWriter } from '../apps/backend/matches/recap.ts'
import { registerChat } from '../apps/backend/chat/routes.ts'
import { registerPredictions } from '../apps/backend/predictions/routes.ts'
import { config, provider, signup } from './fixtures.ts'

const connectionString = databaseUrl()
assert.ok(['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname))
const schema = 'contract_' + randomUUID().replaceAll('-', '')
const setup = new pg.Client({ connectionString })
await setup.connect()
const db = new PrismaClient({ adapter: new PrismaPg({
  connectionString, options: '-c search_path=' + schema,
}, { schema }) })
const auth = provider()
const users = accounts(db)
const app = createApp(config, auth, users)
let createdSchema = false
try {
  await setup.query('CREATE SCHEMA ' + schema)
  createdSchema = true
  await setup.query('SET search_path TO ' + schema)
  assert.equal((await db.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
  const migrations = new URL('../packages/database/migrations/', import.meta.url)
  for (const dir of (await readdir(migrations, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()) {
    await setup.query(await readFile(new URL(dir + '/migration.sql', migrations), 'utf8'))
  }
  const history = []
  let ball
  do {
    ball = deliver(ball?.state ?? null, history.length + 1, '1')
    history.push(ball)
  } while (history.length < 256 || !ball.state.done || ball.innings !== 2)
  const openingWide = deliver(ball.state, ball.seq + 1, 'Wd')
  history.push(openingWide)
  await setup.query("INSERT INTO match_balls SELECT 'demo', (b->>'seq')::integer, b FROM jsonb_array_elements($1::jsonb) b", [JSON.stringify(history)])
  registerPredictions(app, db, auth, users)
  registerIndiaTest(app, db)
  const extras = registerExtras(app, db, config, auth, users)
  const publish = await registerMatches(app, db, undefined, auth, users, extras)
  registerChat(app, db, auth, users, { blocked: async text => text === 'blocked fixture' }, publish)
  registerAsk(app, db)
  const origin = await app.listen({ host: '127.0.0.1', port: 0 })
  let token
  async function request(path, status, body) {
    const response = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(5000),
    })
    assert.equal(response.status, status, path)
    return response.json()
  }
  assert.deepEqual(await request('health', 200), { status: 'ok' })
  const testMatch = await request('matches/ind-nz-test', 200)
  assert.equal(testMatch.latest.seq,1)
  assert.equal((await request('matches/ind-nz-test/balls?since=0',200)).balls[0].matchId,'ind-nz-test')
  const fan = await request('auth/signup', 200, signup)
  assert.equal(fan.user.role, 'fan')
  const login = await request('auth/login', 200, { email: signup.email, password: signup.password })
  assert.equal(login.user.id, fan.user.id)
  token = login.token
  assert.ok(token)
  const match = 'matches/demo/'
  const catalog=(await request('matches',200)).matches
  assert.deepEqual(catalog.map(m=>m.id),['demo','five-over','ind-nz-test','coast-cup'])
  for(const id of ['ind-nz-test','five-over','coast-cup']){
    const base='matches/'+id+'/'
    const latest=catalog.find(m=>m.id===id).latest
    assert.equal(latest.matchId,id)
    assert.ok(latest.nextAt-latest.at>=20000 && latest.nextAt-latest.at<=(latest.outcome==='W'?65000:40000))
    assert.equal((await request(base+'scorecard?cycle=1',200)).innings[0].matchId,id)
    assert.equal((await request(base+'chat',200)).messages.length,0)
    await request(base+'chat',201,{text:'Hello '+id})
    assert.deepEqual((await request(base+'chat',200)).messages.map(m=>m.matchId),[id])
    await request(base+'predictions',201,{innings:1,over:2,bucket:'0-5'})
    assert.deepEqual((await request(base+'leaderboard',200)).leaderboard,[])
    const answer=await request(base+'ask',200,{question:'Who is the top scorer?'})
    assert.ok(answer.answer.includes(latest.batterRuns?latest.batter:'No batter has scored'))
    const ws=new WebSocket(origin.replace('http:','ws:')+'/ws?matchId='+id+'&since=0')
    try {
      const [packet]=await once(ws,'message',{signal:AbortSignal.timeout(4000)})
      assert.equal(JSON.parse(packet).matchId,id)
    } finally {ws.close()}
  }
  assert.equal((await request(match+'chat',200)).messages.length,0)
  const writer = recapWriter(db, config)
  try { await writer.write(ball) } finally { writer.close() }
  const {recap} = await request(match + 'recap', 200)
  assert.equal(recap.seq, ball.seq)
  assert.equal(recap.highlights.length, 3)
  assert.equal(recap.source, 'scorecard')
  assert.equal((await request(match + 'wicket-alerts', 200)).publicKey, null)
  const snapshot = (await request('matches', 200)).matches[0]
  assert.equal(snapshot.id, 'demo')
  assert.ok(snapshot.recent.some(ball => ball.seq === openingWide.seq && ball.at === openingWide.at && ball.outcome === 'Wd'))
  await request(match + 'simulate', 403, {})
  const pick = { innings: 1, over: 1, bucket: '6-10' }
  await request(match + 'predictions', 409, pick)
  pick.over = 2
  const duplicates = await Promise.all([1, 2].map(() => fetch(origin + '/api/' + match + 'predictions', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(pick),
  })))
  assert.deepEqual(duplicates.map(r => r.status).sort(), [201, 409])
  // A fresh cycle fixture lets us exercise a no-ball opener without clearing any rows.
  const openingNoBall = deliver(null, openingWide.seq + 100, 'Nb')
  openingNoBall.cycle = openingNoBall.state.cycle = openingWide.cycle + 1
  // Run the second fixture after the contiguous replay checks below.
  assert.ok(Array.isArray((await request(match + 'leaderboard', 200)).leaderboard))
  await request(match + 'chat', 201, { text: 'Good over!' })
  await request(match + 'chat', 422, { text: 'blocked fixture' })
  assert.equal(typeof (await request(match + 'ask', 200, { question: 'Who is the top scorer?' })).answer, 'string')
  const saved = (await request(match + 'balls?since=0', 200)).balls
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws?matchId=demo&since=0')
  try {
    await new Promise((resolve, reject) => {
      let cursor = 0
      const timer = setTimeout(() => reject(Error('Historical replay timed out')), 10000)
      socket.once('error', reject)
      socket.once('close', () => clearTimeout(timer))
      socket.on('message', bytes => {
        const event = JSON.parse(bytes.toString())
        if (event.type !== 'ball') return
        if (event.seq !== ++cursor) { reject(Error('Historical sequence gap')); return }
        if (cursor === saved.at(-1).seq) resolve()
      })
    })
  } finally { socket.close() }
  const load = spawn(process.execPath, ['scripts/check-live.mjs'], { stdio: 'inherit', env: { ...process.env, KRIKBUZZ_TEST_ORIGIN: origin } })
  assert.equal((await once(load, 'exit'))[0], 0)
  openingNoBall.at = Date.now()
  await setup.query("INSERT INTO match_balls VALUES ('demo', $1, $2)", [openingNoBall.seq, openingNoBall])
  await request(match + 'predictions', 409, { ...pick, over: 1, cycle: openingNoBall.cycle })
  await request(match + 'predictions', 201, { ...pick, cycle: openingNoBall.cycle })
  console.log('Simulator HTTP contracts and multi-page WebSocket replay passed.')
} finally {
  await app.close()
  await db.$disconnect()
  if (createdSchema) {
    await setup.query('ROLLBACK')
    await setup.query('DROP SCHEMA ' + schema + ' CASCADE')
  }
  await setup.end()
}
