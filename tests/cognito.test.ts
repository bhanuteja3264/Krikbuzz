import { createHmac } from 'node:crypto'
import { CognitoIdentityProviderClient, RevokeTokenCommand } from '@aws-sdk/client-cognito-identity-provider'
import { afterEach, expect, it, vi } from 'vitest'
import { cognito, providerError } from '../apps/backend/cognito.ts'
import { settings } from '../apps/backend/config.ts'
import { config, signup } from './fixtures.ts'

afterEach(() => { vi.restoreAllMocks() })

it('sends the session refresh token to Cognito for revocation with the configured client', async () => {
  const send = vi.spyOn(CognitoIdentityProviderClient.prototype, 'send').mockImplementation(async () => ({}))
  await cognito(config).revoke('test-refresh-token')
  expect(send).toHaveBeenCalledOnce()
  const request = send.mock.calls[0][0]
  expect(request).toBeInstanceOf(RevokeTokenCommand)
  expect(request.input).toEqual({
    ClientId: config.COGNITO_CLIENT_ID, ClientSecret: config.COGNITO_CLIENT_SECRET, Token: 'test-refresh-token',
  })
})

it.each([
  [undefined, 'USER_AUTH'],
  ['USER_PASSWORD_AUTH', 'USER_PASSWORD_AUTH'],
] as const)('uses the correct Cognito password request for setting %s', async (setting, expected) => {
  const client = settings.parse({ ...config, COGNITO_PASSWORD_FLOW: setting })
  const rejection = Object.assign(new Error('Incorrect username or password.'), { name: 'NotAuthorizedException' })
  const send = vi.spyOn(CognitoIdentityProviderClient.prototype, 'send').mockRejectedValue(rejection)
  await expect(cognito(client).login(signup)).rejects.toBe(rejection)
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0][0].input).toEqual({
    ClientId: config.COGNITO_CLIENT_ID, AuthFlow: expected,
    AuthParameters: {
      USERNAME: signup.email, PASSWORD: signup.password,
      SECRET_HASH: createHmac('sha256', config.COGNITO_CLIENT_SECRET)
        .update(signup.email + config.COGNITO_CLIENT_ID).digest('base64'),
      ...(expected === 'USER_AUTH' && { PREFERRED_CHALLENGE: 'PASSWORD' }),
    },
  })
  expect(providerError(rejection).status).toBe(401)
})

it('distinguishes a disabled client flow from an unrelated provider error', () => {
  const disabled = Object.assign(new Error('USER_PASSWORD_AUTH flow not enabled for this client'), {
    name: 'InvalidParameterException',
  })
  expect(providerError(disabled)).toMatchObject({ status: 503, code: 'PASSWORD_FLOW_DISABLED' })
  expect(providerError(Object.assign(new Error('other'), { name: disabled.name })).code).toBe('UNAVAILABLE')
})
