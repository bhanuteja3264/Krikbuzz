import { afterEach, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { createApp } from '../apps/backend/app.ts'
import { config, provider, signup } from './fixtures.ts'
import { handler } from '../infra/cognito/pre-signup/index.mjs'

function setup(linking = false, behindCaddy = false) {
  const auth = provider()
  const fan = {
    id: 'b9628d68-b556-4a15-be24-03e1672b1e17', email: signup.email, cognitoSubject: 'fake-sub',
    displayName: 'Asha', role: 'fan', anonymousAlias: 'Fan-123', emailVerified: false, canModerateChat: false,
    identityPreference: 'name', status: 'active', createdAt: new Date(), chatMutedUntil: null,
  }
  const accounts = {
    sync: async () => fan, find: async () => fan, edit: async () => fan,
    moderate: async () => ({ id: fan.id, canModerateChat: true }),
  }
  const app = createApp({ ...config, BEHIND_CADDY: behindCaddy ? 'true' : 'false',
    ...(linking && { GOOGLE_LINK_CLIENT_ID: 'test.apps.googleusercontent.com' }) }, auth, accounts)
  const post = (name: string, payload = {}, headers = {}) =>
    app.inject({ method: 'POST', url: '/api/auth/' + name, payload, headers })
  return { app, post, auth, fan }
}

afterEach(() => { vi.unstubAllEnvs() })

it('uses only the nearest proxy address for client limits, and ignores forwarding on direct connections', async () => {
  for (const proxy of [false,true]) {
    const {app}=setup(false,proxy)
    app.get('/test-address', req => ({ip:req.ip}))
    const result=await app.inject({url:'/test-address',remoteAddress:'127.0.0.1',
      headers:{'x-forwarded-for':'192.0.2.11, 198.51.100.5'}})
    expect(result.json().ip).toBe(proxy?'198.51.100.5':'127.0.0.1')
    await app.close()
  }
})

it('keeps linking opt-in and rejects missing consent or a client-supplied destination', async () => {
  const disabled = setup()
  const headers = { authorization: 'Bearer access' }
  const path = 'link/google/start'
  const form = { password: signup.password, consent: true }
  expect((await disabled.post(path, form, headers)).statusCode).toBe(404)
  await disabled.app.close()
  const { app, post, auth, fan } = setup(true)
  const login = vi.spyOn(auth, 'login')
  expect((await post(path, form)).statusCode).toBe(401)
  expect((await post(path, form, headers)).statusCode).toBe(403)
  fan.emailVerified = true
  expect((await post(path, { ...form, consent: false }, headers)).statusCode).toBe(400)
  expect((await post(path, { ...form, username: 'someone' }, headers)).statusCode).toBe(400)
  expect(login).not.toHaveBeenCalled()
  await app.close()
})

it('serves health and returns a usable bearer token with a limited profile', async () => {
  const { app, post } = setup()
  expect((await app.inject('/api/health')).json()).toEqual({ status: 'ok' })
  const result = await post('signup', signup)
  expect(result.statusCode).toBe(200)
  expect(result.json().user).toMatchObject({ role: 'fan', publicName: 'Asha' })
  expect(result.body).not.toMatch(/cognitoSubject|password|refresh/)
  expect(result.headers['set-cookie']).toMatch(/HttpOnly.*SameSite=Lax/)
  const me = await app.inject({ url: '/api/auth/me', headers: { authorization: 'Bearer ' + result.json().token } })
  expect(me.json().user).toEqual(result.json().user)
  expect((await app.inject('/api/auth/me')).statusCode).toBe(401)
  expect((await post('login', { email: signup.email, password: signup.password })).json()).toEqual(result.json())
  await app.close()
})

it('rejects role injection, invalid tokens, and unauthorized moderator grants', async () => {
  const { app, post, fan } = setup()
  expect((await post('signup', { ...signup, role: 'admin' })).statusCode).toBe(400)
  const url = '/api/admin/users/' + fan.id + '/moderation'
  for (const [token, expected] of [['bad', 401], ['access', 403]]) {
    const response = await app.inject({ method: 'PATCH', url,
      headers: { authorization: 'Bearer ' + token }, payload: { enabled: true } })
    expect(response.statusCode).toBe(expected)
  }
  await app.close()
})

it('requires an allowed origin for cookies and revokes the refresh token at logout', async () => {
  const { app, auth, post } = setup()
  const revoke = vi.spyOn(auth, 'revoke')
  const headers = { cookie: 'kb_refresh=refresh', origin: config.WEB_ORIGIN }
  expect((await post('refresh', {}, { cookie: headers.cookie })).statusCode).toBe(403)
  expect((await post('logout', {}, { ...headers, origin: 'https://other.test' })).statusCode).toBe(403)
  expect((await post('refresh', {}, headers)).json().token).toBe('access')
  expect((await post('logout', {}, headers)).headers['set-cookie']).toMatch(/Max-Age=0|1970/)
  expect(revoke).toHaveBeenCalledWith('refresh')
  await app.close()
})

it('checks signed Google state before exchange and binds PKCE and nonce', async () => {
  const { app, auth } = setup()
  const google = vi.spyOn(auth, 'google')
  const start = await app.inject('/api/auth/google')
  const params = new URL(String(start.headers.location)).searchParams
  const headers = { cookie: String(start.headers['set-cookie']).split(';')[0] }
  const callback = (state: string) => app.inject({ url: '/api/auth/callback?code=abc&state=' + state, headers })
  expect((await callback('fake')).headers.location).toContain('failed')
  expect(google).not.toHaveBeenCalled()
  const end = await callback(params.get('state')!)
  expect(end.headers.location).toBe(config.WEB_ORIGIN + '/')
  const [code, verifier, nonce] = google.mock.calls[0]
  expect(code).toBe('abc')
  expect(nonce).toBe(params.get('nonce'))
  expect(createHash('sha256').update(verifier).digest('base64url')).toBe(params.get('code_challenge'))
  await app.close()
})

it('throttles recovery and keeps unknown addresses private', async () => {
  const { app, auth, post } = setup()
  auth.forgot = async () => { throw Object.assign(new Error('private'), { name: 'UserNotFoundException' }) }
  for (let i = 0; i < 9; i++) {
    const r = await post('forgot', { email: signup.email })
    expect(r.statusCode).toBe(i === 8 ? 429 : 200)
    expect(r.body).not.toContain('private')
  }
  await app.close()
})

it('confirms only native signup on the intended client and never verifies ownership', async () => {
  vi.stubEnv('COGNITO_CLIENT_ID', 'client')
  vi.stubEnv('COGNITO_USER_POOL_ID', 'pool')
  const event = { userPoolId: 'pool', callerContext: { clientId: 'client' }, triggerSource: 'PreSignUp_SignUp' }
  for (const other of [{ userPoolId: 'other' }, { callerContext: { clientId: 'other' } },
    { triggerSource: 'PreSignUp_ExternalProvider' }]) {
    expect((await handler({ ...event, ...other, response: {} })).response).toEqual({})
  }
  expect((await handler({ ...event, response: {} })).response).toEqual({ autoConfirmUser: true, autoVerifyEmail: false })
})
