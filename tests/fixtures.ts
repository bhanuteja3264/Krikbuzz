import type { IdentityProvider, Session } from '../apps/backend/cognito.ts'
import { unauthenticated } from '../apps/backend/errors.ts'
import type { Settings } from '../apps/backend/config.ts'

export const config: Settings = {
  WEB_ORIGIN: 'http://localhost:5173', PORT: 3000, AWS_REGION: 'ap-south-1',
  COGNITO_CLIENT_ID: 'test-client', COGNITO_CLIENT_SECRET: 'only-used-in-tests',
  COGNITO_PASSWORD_FLOW: 'USER_AUTH',
  COGNITO_DOMAIN: 'https://auth.example.test', COGNITO_USER_POOL_ID: 'ap-south-1_example',
  COGNITO_REDIRECT_URI: 'http://localhost:3000/api/auth/callback',
}
export const signup = { email: 'user@example.test', name: 'Asha', password: 'ExamplePass7!' }

export function provider(sub = 'fake-sub'): IdentityProvider {
  const session: Session = { token: 'access', refresh: 'refresh',
    identity: { sub, email: signup.email, verified: false, name: signup.name } }
  const noop = async () => {}
  return {
    signup: async () => session, google: async () => session, login: async () => session,
    confirm: noop, reset: noop, resend: noop, forgot: noop, sendVerification: noop, verifyEmail: noop, revoke: noop, linkGoogle: noop,
    refresh: async token => {
      if (token !== 'refresh') throw unauthenticated()
      return session
    },
    verifyAccess: async token => {
      if (token !== 'access') throw unauthenticated()
      return sub
    },
  }
}
