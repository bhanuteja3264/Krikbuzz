import { createHmac } from 'node:crypto'
import {
  AdminLinkProviderForUserCommand, CognitoIdentityProviderClient, ConfirmForgotPasswordCommand, ConfirmSignUpCommand,
  ForgotPasswordCommand, GetTokensFromRefreshTokenCommand, GetUserAttributeVerificationCodeCommand,
  InitiateAuthCommand, ResendConfirmationCodeCommand, RevokeTokenCommand, SignUpCommand,
  VerifyUserAttributeCommand, type AuthenticationResultType,
} from '@aws-sdk/client-cognito-identity-provider'
import { CognitoJwtVerifier } from 'aws-jwt-verify'
import type { Settings } from './config.ts'
import { ApiError, limited, unauthenticated } from './errors.ts'

export type Credentials = { email: string, password: string }
export type Identity = {
  sub: string, email: string, verified: boolean, name?: string, username?: string, hasProvider?: boolean
}
export type Session = { token: string, refresh?: string, identity: Identity }

export function cognito(config: Settings) {
  const { COGNITO_CLIENT_ID: clientId, COGNITO_CLIENT_SECRET: secret, COGNITO_USER_POOL_ID: userPoolId } = config
  const sdk = new CognitoIdentityProviderClient({ region: config.AWS_REGION, maxAttempts: 2 })
  const access = CognitoJwtVerifier.create({ clientId, userPoolId, tokenUse: 'access' })
  const id = CognitoJwtVerifier.create({ clientId, userPoolId, tokenUse: 'id' })
  const app = { ClientId: clientId, ClientSecret: secret }
  const account = (email: string) => ({
    ClientId: clientId, Username: email,
    SecretHash: createHmac('sha256', secret).update(email + clientId).digest('base64'),
  })

  async function verifyAccess(token: string) {
    try { return (await access.verify(token)).sub }
    catch { throw unauthenticated() }
  }

  async function session(tokens?: AuthenticationResultType, nonce?: string): Promise<Session> {
    if (!tokens?.AccessToken || !tokens.IdToken) throw unauthenticated()
    const sub = await verifyAccess(tokens.AccessToken)
    const claims = await id.verify(tokens.IdToken).catch(() => { throw unauthenticated() })
    if (claims.sub !== sub || typeof claims.email !== 'string' ||
      (nonce !== undefined && claims.nonce !== nonce)) throw unauthenticated()
    return {
      token: tokens.AccessToken, refresh: tokens.RefreshToken,
      identity: {
        sub, email: claims.email, verified: claims.email_verified === true,
        name: typeof claims.name === 'string' ? claims.name : undefined,
        username: typeof claims['cognito:username'] === 'string' ? claims['cognito:username'] : undefined,
        hasProvider: Array.isArray(claims.identities) && claims.identities.length > 0,
      },
    }
  }

  async function login({ email, password }: Credentials) {
    const flow = config.COGNITO_PASSWORD_FLOW
    const result = await sdk.send(new InitiateAuthCommand({
      ClientId: clientId, AuthFlow: flow,
      AuthParameters: {
        USERNAME: email, PASSWORD: password, SECRET_HASH: account(email).SecretHash,
        ...(flow === 'USER_AUTH' && { PREFERRED_CHALLENGE: 'PASSWORD' }),
      },
    }))
    return session(result.AuthenticationResult)
  }

  return {
    verifyAccess, login,
    async signup(data: Credentials & { name: string }) {
      const created = await sdk.send(new SignUpCommand({
        ...account(data.email), Password: data.password,
        UserAttributes: [{ Name: 'email', Value: data.email }, { Name: 'name', Value: data.name }],
      }))
      if (!created.UserConfirmed) throw confirmationRequired()
      return login(data)
    },
    async confirm(email: string, code: string) {
      await sdk.send(new ConfirmSignUpCommand({ ...account(email), ConfirmationCode: code }))
    },
    async resend(email: string) {
      await sdk.send(new ResendConfirmationCodeCommand(account(email)))
    },
    async forgot(email: string) {
      await sdk.send(new ForgotPasswordCommand(account(email)))
    },
    async reset(email: string, code: string, password: string) {
      await sdk.send(new ConfirmForgotPasswordCommand({
        ...account(email), Password: password, ConfirmationCode: code,
      }))
    },
    async sendVerification(token: string) {
      await sdk.send(new GetUserAttributeVerificationCodeCommand({ AccessToken: token, AttributeName: 'email' }))
    },
    async verifyEmail(token: string, code: string) {
      await sdk.send(new VerifyUserAttributeCommand({ AccessToken: token, AttributeName: 'email', Code: code }))
    },
    async refresh(refreshToken: string) {
      const result = await sdk.send(new GetTokensFromRefreshTokenCommand({ ...app, RefreshToken: refreshToken }))
      return session(result.AuthenticationResult)
    },
    async revoke(refreshToken: string) {
      await sdk.send(new RevokeTokenCommand({ ...app, Token: refreshToken }))
    },
    async linkGoogle(username: string, googleSubject: string) {
      await sdk.send(new AdminLinkProviderForUserCommand({
        UserPoolId: userPoolId,
        DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: username },
        SourceUser: { ProviderName: 'Google', ProviderAttributeName: 'Cognito_Subject', ProviderAttributeValue: googleSubject },
      }))
    },
    async google(code: string, verifier: string, nonce: string) {
      const response = await fetch(config.COGNITO_DOMAIN + '/oauth2/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Basic ' + Buffer.from(clientId + ':' + secret).toString('base64') },
        body: new URLSearchParams({
          code, redirect_uri: config.COGNITO_REDIRECT_URI, grant_type: 'authorization_code',
          client_id: clientId, code_verifier: verifier,
        }),
      })
      if (!response.ok) throw unauthenticated()
      const tokens = await response.json() as Record<string, string>
      return session({ AccessToken: tokens.access_token, IdToken: tokens.id_token,
        RefreshToken: tokens.refresh_token }, nonce)
    },
  }
}

export type IdentityProvider = ReturnType<typeof cognito>

function confirmationRequired() {
  return new ApiError(403, 'CONFIRM_EMAIL', 'Enter the signup code we sent you.')
}

export function providerError(error: unknown) {
  const name = error instanceof Error ? error.name : ''
  if (name === 'InvalidParameterException' && error instanceof Error &&
    /\bUSER_(?:PASSWORD_)?AUTH flow not enabled\b/i.test(error.message)) {
    return new ApiError(503, 'PASSWORD_FLOW_DISABLED', 'Password sign-in is disabled for this app. Contact the app administrator.')
  }
  switch (name) {
    case 'UserNotConfirmedException': return confirmationRequired()
    case 'UserNotFoundException':
    case 'NotAuthorizedException': return new ApiError(401, 'INVALID_LOGIN', 'Check your email and password or sign in again.')
    case 'UsernameExistsException': return new ApiError(409, 'SIGNUP_FAILED', 'Could not register. Try signing in or resetting your password.')
    case 'InvalidPasswordException': return new ApiError(400, 'PASSWORD_POLICY', 'Use a longer password with upper and lower case, a number and a symbol.')
    case 'CodeMismatchException':
    case 'ExpiredCodeException': return new ApiError(400, 'INVALID_CODE', 'This code is invalid or expired. Request a new one.')
    case 'TooManyRequestsException':
    case 'LimitExceededException': return limited()
    default: return new ApiError(503, 'UNAVAILABLE', 'Account service unavailable. Please try again later.')
  }
}
