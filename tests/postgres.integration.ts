import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { databaseUrl } from '../packages/database/config.ts'
import { connectDatabase } from '../packages/database/client.ts'
import { createApp } from '../apps/backend/app.ts'
import { accounts } from '../apps/backend/accounts.ts'
import { config, provider, signup } from './fixtures.ts'
import { registerPredictions, settleOver } from '../apps/backend/predictions/routes.ts'
import { matchStore } from '../apps/backend/matches/store.ts'
import { nextOver } from '../packages/cricket/predictions.ts'
import { deliver } from '../packages/cricket/demo.ts'
import { registerChat } from '../apps/backend/chat/routes.ts'

test('local database preserves identities and checks current roles, permissions and bans', async () => {
  const url = new URL(databaseUrl())
  assert.equal(url.host, '127.0.0.1:5433')
  assert.equal(url.pathname, '/krikbuzz')
  assert.equal(url.username, 'krikbuzz')
  assert.equal(url.search, '')
  const db = connectDatabase(url.href)
  const sub = 'test-' + randomUUID()
  const accountsDb = accounts(db)
  const app = createApp(config, provider(sub), accountsDb)
  registerPredictions(app,db,provider(sub),accountsDb)
  const headers = { authorization: 'Bearer access' }
  const subjects = [sub, 'test-' + randomUUID()]
  try {
    const result = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: signup })
    assert.equal(result.statusCode, 200)
    const { user } = result.json()
    const [latest] = await matchStore(db).recent()
    const targetOver = nextOver(latest)
    const predict = (payload:object) => app.inject({method:'POST',url:'/api/matches/demo/predictions',headers,payload})
    const pick = {...targetOver,bucket:'6-10'}
    const attempts = await Promise.all([predict(pick),predict(pick)])
    assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[201,409])
    if (latest) assert.equal((await predict({innings:latest.innings,over:latest.over,cycle:latest.cycle,bucket:'0-5'})).statusCode,409)
    // Exercise the production settlement query on an isolated over and remove its rows below.
    await db.$transaction(async tx=>{
      const ball = deliver(null,1,'6')
      ball.cycle = -1
      ball.ball = 6
      await tx.$executeRaw`CREATE TEMP TABLE match_balls (LIKE public.match_balls INCLUDING ALL) ON COMMIT DROP`
      await tx.$executeRaw`INSERT INTO match_balls VALUES ('demo',1,${JSON.stringify(ball)}::jsonb)`
      await tx.$executeRaw`INSERT INTO over_predictions VALUES ('demo',-1,1,1,${user.id}::uuid,'6-10',NULL)`
      await settleOver(tx,ball)
    })

    test('PostgreSQL chat persists accepted and blocked messages and applies the per-account limit', async () => {
      const db = connectDatabase()
      const firstSubject = 'chat-test-' + randomUUID()
      const secondSubject = 'chat-test-' + randomUUID()
      const accountsDb = accounts(db)
      const auth = provider()
      auth.verifyAccess = async token => token
      const first = await accountsDb.sync({
        sub: firstSubject, email: firstSubject + '@example.test', verified: false, name: 'Chat Fan',
      })
      const second = await accountsDb.sync({
        sub: secondSubject, email: secondSubject + '@example.test', verified: false, name: 'Other Fan',
      })
      await db.user.update({ where: { id: first.id }, data: { identityPreference: 'alias' } })
      const app = createApp(config, auth, accountsDb)
      const published: Array<{ id: string, text: string }> = []
      registerChat(app, db, auth, accountsDb, {
        blocked: async text => /abusive test/i.test(text),
      }, message => published.push(message))
      try {
        let latest = (await matchStore(db).recent())[0]
        for (let attempt = 0; latest?.state.done && latest.innings === 2 && attempt < 30; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 250))
          latest = (await matchStore(db).recent())[0]
        }
        assert.ok(latest && !(latest.state.done && latest.innings === 2), 'demo must be accepting posts')

        const post = (subject: string, text: string) => app.inject({
          method: 'POST', url: '/api/matches/demo/chat',
          headers: { authorization: 'Bearer ' + subject }, payload: { text },
        })
        const accepted = await post(firstSubject, 'A strong finish!')
        assert.equal(accepted.statusCode, 201)
        assert.equal(accepted.json().message.publicName, first.anonymousAlias)
        assert.equal(published[0].id, accepted.json().message.id)

        const abusive = await post(secondSubject, 'abusive test message')
        assert.equal(abusive.statusCode, 422)
        assert.equal((await db.chatMessage.findMany({ where: { userId: second.id } }))[0].moderationStatus, 'blocked')
        assert.equal(published.length, 1, 'blocked messages must not be published')
        assert.equal((await app.inject({ url: '/api/matches/demo/chat/moderation?status=blocked',
          headers: { authorization: 'Bearer ' + firstSubject } })).statusCode, 403)
        await db.user.update({ where: { id: second.id }, data: { role: 'admin' } })
        const review = await app.inject({ url: '/api/matches/demo/chat/moderation?status=blocked',
          headers: { authorization: 'Bearer ' + secondSubject } })
        assert.equal(review.statusCode, 200)
        assert.equal(review.json().messages[0].chatMutedUntil, null)
        assert.equal(review.json().messages[0].text, 'abusive test message')

        for (let index = 0; index < 4; index++) assert.equal((await post(firstSubject, `Over reaction ${index}`)).statusCode, 201)
        const limited = await post(firstSubject, 'Sixth rapid message')
        assert.equal(limited.statusCode, 429)
        assert.ok(limited.headers['retry-after'])
        assert.equal((await db.chatMessage.count({ where: { userId: first.id } })), 5)
      } finally {
        await app.close()
        await db.$executeRaw`DELETE FROM chat_post_limits WHERE user_id IN (${first.id}::uuid, ${second.id}::uuid)`
        await db.chatMessage.deleteMany({ where: { userId: { in: [first.id, second.id] } } })
        await db.user.deleteMany({ where: { id: { in: [first.id, second.id] } } })
        await db.$disconnect()
      }
    })
    const board = (await app.inject('/api/matches/demo/leaderboard')).json().leaderboard
    assert.equal(board.find((row:{userId:string})=>row.userId===user.id)?.points,10)
    assert.equal(user.role, 'fan')
    const target = await accountsDb.sync({ sub: subjects[1], email: signup.email, verified: true })
    assert.notEqual(target.id, user.id)
    await app.inject({ method: 'PATCH', url: '/api/auth/me', headers, payload: { identityPreference: 'alias' } })
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      payload: { email: signup.email, password: signup.password } })
    assert.equal(login.json().user.publicName, user.anonymousAlias)
    const grant = (enabled: boolean) => app.inject({ method: 'PATCH', headers, payload: { enabled },
      url: '/api/admin/users/' + target.id + '/moderation' })
    assert.equal((await grant(true)).statusCode, 403)
    await db.user.update({ where: { cognitoSubject: sub }, data: { role: 'admin' } })
    for (const enabled of [true, false]) {
      assert.equal((await grant(enabled)).statusCode, 200)
      const updated = await accountsDb.find(target.cognitoSubject)
      assert.equal(updated.canModerateChat, enabled)
      assert.equal(updated.role, 'fan')
    }
    assert.equal(await db.adminAudit.count({ where: { actorId: user.id } }), 2)
    await db.user.update({ where: { cognitoSubject: sub }, data: { status: 'banned' } })
    assert.equal((await app.inject({ url: '/api/auth/me', headers })).statusCode, 403)
    assert.equal((await grant(true)).statusCode, 403)
  } finally {
    await db.$executeRaw`DELETE FROM over_predictions WHERE user_id IN (SELECT id FROM users WHERE cognito_subject=${sub})`
    await app.close()
    await db.adminAudit.deleteMany({ where: { actor: { cognitoSubject: sub } } })
    await db.user.deleteMany({ where: { cognitoSubject: { in: subjects } } })
    await db.$disconnect()
  }
})
