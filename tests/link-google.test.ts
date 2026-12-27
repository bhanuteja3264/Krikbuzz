import { afterEach, expect, it, vi } from 'vitest'
import { AdminLinkProviderForUserCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider'
import { googleLinks } from '../apps/backend/link-google.ts'
import { cognito } from '../apps/backend/cognito.ts'
import { provider, signup, config } from './fixtures.ts'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const fan = {
  id: 'local-id', cognitoSubject: 'native-sub', email: signup.email, emailVerified: true,
  role: 'fan', status: 'active', createdAt: new Date(), displayName: signup.name, anonymousAlias: 'Fan-X',
  identityPreference: 'name', canModerateChat: false, chatMutedUntil: null,
}

function setup() {
  const auth = provider()
  const identity = { username: 'native-user', sub: fan.cognitoSubject, email: fan.email, verified: true, hasProvider: false }
  auth.login = vi.fn(async () => ({ token: 'new', identity, refresh: 'temporary' }))
  const revoke = vi.spyOn(auth, 'revoke')
  const link = vi.spyOn(auth, 'linkGoogle')
  const verify = vi.fn(async (credential: string) => {
    if (credential !== 'valid') throw Error('Invalid signature')
    return claims
  })
  const now = Math.floor(Date.now() / 1000)
  const claims = { nonce: '', iat: now, exp: now + 3600, email: fan.email, email_verified: true, sub: 'google-123' }
  const links = googleLinks('client', auth, verify)
  async function start() {
    const challenge = await links.start(fan, 'session', 'password')
    claims.nonce = challenge.nonce
  }
  return { link, revoke, identity, claims, start, links }
}

it('requires a fresh password check, a matching verified Google identity and a single-use session', async () => {
  const { links, start, link, revoke } = setup()
  await start()
  expect(revoke).toHaveBeenCalledWith('temporary')
  await expect(links.finish(fan, 'other-session', 'valid')).rejects.toMatchObject({ code: 'LINK_EXPIRED' })
  expect(link).not.toHaveBeenCalled()
  await links.finish(fan, 'session', 'valid')
  expect(link).toHaveBeenCalledWith('native-user', 'google-123')
  await expect(links.finish(fan, 'session', 'valid')).rejects.toMatchObject({ code: 'LINK_EXPIRED' })
  expect(link).toHaveBeenCalledOnce()
})

it.each([{ verified: false }, { sub: 'different-user' }, { hasProvider: true }, { username: undefined }])(
  'blocks ineligible Cognito identities %o', async change => {
    const { link, identity, start } = setup()
    Object.assign(identity, change)
    await expect(start()).rejects.toMatchObject({ status: expect.any(Number) })
    expect(link).not.toHaveBeenCalled()
  })

it.each([{ email: 'another@example.test' }, { nonce: 'wrong' }, { exp: 1 }, { azp: 'another-client' },
  { email_verified: false }, { iat: 1 }])('rejects mismatched or stale Google proof %o', async change => {
  const { start, link, links, claims } = setup()
  await start()
  Object.assign(claims, change)
  await expect(links.finish(fan, 'session', 'valid')).rejects.toMatchObject({ status: expect.any(Number) })
  expect(link).not.toHaveBeenCalled()
})

it('rejects invalid signatures, cancelled attempts and expired requests', async () => {
  vi.useFakeTimers()
  const { start, link, links } = setup()
  await start()
  await expect(links.finish(fan, 'session', 'invalid')).rejects.toMatchObject({ code: 'GOOGLE_PROOF' })
  await start()
  links.cancel('session')
  await expect(links.finish(fan, 'session', 'valid')).rejects.toMatchObject({ code: 'LINK_EXPIRED' })
  await start()
  vi.advanceTimersByTime(300_001)
  await expect(links.finish(fan, 'session', 'valid')).rejects.toMatchObject({ code: 'LINK_EXPIRED' })
  expect(link).not.toHaveBeenCalled()
})

it('sends only the verified unique identifiers to Cognito and never deletes a conflicting profile', async () => {
  const conflict = Object.assign(new Error('Already used'), { name: 'InvalidParameterException' })
  const send = vi.spyOn(CognitoIdentityProviderClient.prototype, 'send').mockRejectedValue(conflict)
  await expect(cognito(config).linkGoogle('native-user', 'google-123')).rejects.toBe(conflict)
  expect(send).toHaveBeenCalledOnce()
  const command = send.mock.calls[0][0]
  expect(command).toBeInstanceOf(AdminLinkProviderForUserCommand)
  expect(command.input).toEqual({
    UserPoolId: config.COGNITO_USER_POOL_ID,
    DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'native-user' },
    SourceUser: { ProviderName: 'Google', ProviderAttributeName: 'Cognito_Subject', ProviderAttributeValue: 'google-123' },
  })
})
