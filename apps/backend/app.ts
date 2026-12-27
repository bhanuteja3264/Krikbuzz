import { createHash, createHmac, randomBytes } from 'node:crypto'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import { z } from 'zod'
import { profile, type Accounts } from './accounts.ts'
import { providerError, type IdentityProvider, type Session } from './cognito.ts'
import type { Settings } from './config.ts'
import { ApiError, unauthenticated } from './errors.ts'
import { authLimiter } from './throttle.ts'
import { googleLinks } from './link-google.ts'

const email = z.email().max(254).toLowerCase()
const password = z.string().min(1).max(256)
const name = z.string().trim().min(1).max(60).regex(/^[^\p{Cc}]+$/u)
const code = z.string().trim().regex(/^\d{6,8}$/)
const address = z.strictObject({ email })
const credentials = address.extend({ password })
const registration = credentials.extend({ name, password: password.min(8) })
const confirmation = address.extend({ code })
const changes = z.strictObject({
  name: name.optional(), identityPreference: z.enum(['alias', 'name']).optional(),
}).refine(data => Object.keys(data).length > 0)
const random = () => randomBytes(32).toString('base64url')
const ok = { ok: true }

export function createApp(config: Settings, auth: IdentityProvider, accounts: Accounts) {
  // Compose exposes only Caddy. Direct API deployments ignore forwarded addresses.
  const app = Fastify({ bodyLimit: 8192, logger: false,
    trustProxy: config.BEHIND_CADDY === 'true' ? (_address: string, hop: number) => hop === 0 : false })
  const limit = authLimiter()
  const links = config.GOOGLE_LINK_CLIENT_ID && googleLinks(config.GOOGLE_LINK_CLIENT_ID, auth)
  const origin = config.WEB_ORIGIN
  const options = { httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax' as const, path: '/api/auth' }
  const key = createHmac('sha256', config.COGNITO_CLIENT_SECRET).update('oauth-state').digest('hex')
  app.register(cookie, { secret: key })
  app.register(helmet, { referrerPolicy: { policy: 'no-referrer' } })

  app.setErrorHandler((err, req, reply) => {
    const badBody = err instanceof Error && 'statusCode' in err && [400, 413, 415].includes(Number(err.statusCode))
    const error = err instanceof ApiError ? err :
      err instanceof z.ZodError || badBody ? new ApiError(400, 'INVALID_INPUT', 'Check your details and try again.') :
        providerError(err)
    if (error.status >= 500) console.error('Account request failed', req.id, err instanceof Error ? err.name : 'Unknown')
    reply.code(error.status).send({ code: error.code, error: error.message })
  })

  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (req.method === 'GET' && req.routeOptions.url === '/api/health') return
    if (req.method !== 'GET') {
      const cookieAction = ['/api/auth/refresh', '/api/auth/logout'].includes(req.routeOptions.url ?? '')
      if ((cookieAction || req.headers.origin !== undefined) && req.headers.origin !== origin) {
        throw new ApiError(403, 'ORIGIN', 'Unrecognized origin.')
      }
    }
    if (req.routeOptions.url?.startsWith('/api/auth/')) limit('ip:' + req.ip, 180)
  })

  function throttle(req: FastifyRequest, identifier: string) {
    limit(req.routeOptions.url + ':' + identifier, 8)
  }

  async function current(req: FastifyRequest) {
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (!token) throw unauthenticated()
    const user = await accounts.find(await auth.verifyAccess(token))
    return { user, token }
  }

  async function issue(reply: FastifyReply, session: Session) {
    const user = await accounts.sync(session.identity)
    if (session.refresh) reply.setCookie('kb_refresh', session.refresh, options)
    const canLink = links && user.emailVerified && !session.identity.hasProvider
    return { token: session.token, user: { ...profile(user), ...(canLink && { canLinkGoogle: true }) } }
  }

  app.get('/api/health', async (_req,reply) => {
    reply.header('X-Server-Time-Ms',Date.now())
    return {status:'ok'}
  })
  app.post('/api/auth/signup', async (req, reply) => {
    const data = registration.parse(req.body)
    throttle(req, data.email)
    return issue(reply, await auth.signup(data))
  })
  app.post('/api/auth/login', async (req, reply) => {
    const data = credentials.parse(req.body)
    throttle(req, data.email)
    return issue(reply, await auth.login(data))
  })
  app.post('/api/auth/refresh', async (req, reply) => {
    const token = req.cookies.kb_refresh
    if (!token) throw unauthenticated()
    try { return await issue(reply, await auth.refresh(token)) }
    catch (err) {
      if (err instanceof ApiError || (err instanceof Error && err.name === 'NotAuthorizedException')) {
        reply.clearCookie('kb_refresh', options)
      }
      throw err
    }
  })
  app.post('/api/auth/logout', async (req, reply) => {
    reply.clearCookie('kb_refresh', options)
    const accessToken = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (accessToken && links) links.cancel(accessToken)
    if (req.cookies.kb_refresh) await auth.revoke(req.cookies.kb_refresh)
    return ok
  })
  app.get('/api/auth/me', async req => ({ user: profile((await current(req)).user) }))
  app.patch('/api/auth/me', async req => {
    const { user } = await current(req)
    const data = changes.parse(req.body)
    return { user: profile(await accounts.edit(user.id, {
      displayName: data.name, identityPreference: data.identityPreference,
    })) }
  })
  app.patch('/api/admin/users/:id/moderation', async req => {
    const { user } = await current(req)
    if (user.role !== 'admin') throw new ApiError(403, 'ADMIN_ONLY', 'Admin access required.')
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(req.body)
    return accounts.moderate(user.id, id, enabled)
  })
  app.post('/api/auth/confirm', async req => {
    const data = confirmation.parse(req.body)
    throttle(req, data.email)
    await auth.confirm(data.email, data.code)
    return ok
  })
  for (const action of ['resend', 'forgot'] as const) {
    app.post('/api/auth/' + action, async req => {
      const { email } = address.parse(req.body)
      throttle(req, email)
      try { await auth[action](email) }
      catch (err) {
        // Return the same response for unknown, already confirmed and unverified addresses.
        if (!(err instanceof Error) || !['UserNotFoundException', 'InvalidParameterException',
          'NotAuthorizedException'].includes(err.name)) throw err
      }
      return ok
    })
  }
  app.post('/api/auth/reset', async req => {
    const data = confirmation.extend({ password: password.min(8) }).parse(req.body)
    throttle(req, data.email)
    await auth.reset(data.email, data.code, data.password)
    return ok
  })
  app.post('/api/auth/verification', async req => {
    const { user, token } = await current(req)
    throttle(req, user.id)
    await auth.sendVerification(token)
    return ok
  })
  app.post('/api/auth/verify', async req => {
    const { user, token } = await current(req)
    throttle(req, user.id)
    await auth.verifyEmail(token, z.strictObject({ code }).parse(req.body).code)
    return ok
  })

  if (links) {
    app.post('/api/auth/link/google/start', async req => {
      const { user, token } = await current(req)
      throttle(req, user.id)
      const data = z.strictObject({ password, consent: z.literal(true) }).parse(req.body)
      return links.start(user, token, data.password)
    })
    app.post('/api/auth/link/google/finish', async req => {
      const { user, token } = await current(req)
      throttle(req, user.id)
      const { credential } = z.strictObject({ credential: z.string().min(1).max(7000) }).parse(req.body)
      await links.finish(user, token, credential)
      return ok
    })
    app.post('/api/auth/link/google/cancel', async req => {
      links.cancel((await current(req)).token)
      return ok
    })
  }

  app.get('/api/auth/google', async (_req, reply) => {
    const state = random(), nonce = random(), verifier = random()
    const flow = JSON.stringify({ state, nonce, verifier, expires: Date.now() + 600_000 })
    reply.setCookie('kb_flow', flow, { ...options, signed: true, maxAge: 600 })
    const params = new URLSearchParams({
      client_id: config.COGNITO_CLIENT_ID, redirect_uri: config.COGNITO_REDIRECT_URI,
      identity_provider: 'Google', response_type: 'code', scope: 'openid email profile',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256', state, nonce,
    })
    return reply.redirect(config.COGNITO_DOMAIN + '/oauth2/authorize?' + params)
  })
  app.get('/api/auth/callback', async (req, reply) => {
    reply.clearCookie('kb_flow', options)
    const failed = origin + '/?auth=failed'
    const cookie = req.unsignCookie(req.cookies.kb_flow ?? '')
    if (!cookie.valid) return reply.redirect(failed)
    const flow = JSON.parse(cookie.value)
    const query = z.object({ code: z.string().min(1), state: z.string() }).safeParse(req.query)
    if (!query.success || query.data.state !== flow.state || flow.expires <= Date.now()) return reply.redirect(failed)
    try {
      const session = await auth.google(query.data.code, flow.verifier, flow.nonce)
      if (!session.refresh) throw unauthenticated()
      await issue(reply, session)
      return reply.redirect(origin + '/')
    } catch { return reply.redirect(failed) }
  })
  return app
}
