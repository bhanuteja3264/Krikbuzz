import { createHash, randomBytes } from 'node:crypto'
import { JwtVerifier } from 'aws-jwt-verify'
import { z } from 'zod'
import type { User } from '../../packages/database/generated/client.ts'
import type { IdentityProvider } from './cognito.ts'
import { ApiError } from './errors.ts'

const lifetime = 5 * 60_000
const googleClaims = z.object({
  sub: z.string().min(1).max(255), email: z.email(), email_verified: z.literal(true),
  nonce: z.string(), iat: z.number(), exp: z.number(), azp: z.string().optional(),
})
type Proof = { username: string, email: string, nonce: string, issued: number }
type Verify = (credential: string) => Promise<unknown>

function googleVerifier(clientId: string): Verify {
  const verifier = JwtVerifier.create({
    issuer: 'https://accounts.google.com', audience: clientId,
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
  })
  return token => verifier.verify(token)
}

function expired() {
  return new ApiError(400, 'LINK_EXPIRED', 'This linking request has expired. Start again from your profile.')
}

// A pending proof belongs to one bearer session. A restart invalidates pending
// proofs. Multiple API instances will need a shared store with atomic consume.
export function googleLinks(clientId: string, auth: IdentityProvider, verify = googleVerifier(clientId)) {
  const pending = new Map<string, Proof>()
  const key = (token: string) => createHash('sha256').update(token).digest('base64url')
  const wrongAccount = () => new ApiError(403, 'ACCOUNT_MISMATCH', 'Use your verified email and password account.')
  return {
    async start(user: User, token: string, password: string) {
      if (!user.emailVerified) throw wrongAccount()
      const login = await auth.login({ email: user.email, password }).catch(error => {
        if (error instanceof Error && ['NotAuthorizedException', 'UserNotFoundException'].includes(error.name)) {
          throw new ApiError(403, 'PASSWORD_CHECK', 'Check your current password and try again.')
        }
        throw error
      })
      // This password check never replaces the active browser session.
      if (login.refresh) await auth.revoke(login.refresh)
      const identity = login.identity
      if (identity.sub !== user.cognitoSubject || !identity.verified || !identity.username ||
        identity.email.toLowerCase() !== user.email.toLowerCase()) throw wrongAccount()
      if (identity.hasProvider) throw new ApiError(409, 'ALREADY_LINKED', 'This profile already has a sign-in provider.')
      const issued = Date.now()
      for (const [id, proof] of pending) if (proof.issued + lifetime <= issued) pending.delete(id)
      if (pending.size >= 2000) throw new ApiError(429, 'LINK_BUSY', 'Please try again in a few minutes.')
      const nonce = randomBytes(32).toString('base64url')
      pending.set(key(token), { username: identity.username, email: identity.email.toLowerCase(), issued, nonce })
      return { nonce, clientId }
    },
    cancel(token: string) { pending.delete(key(token)) },
    async finish(user: User, token: string, credential: string) {
      const id = key(token)
      const proof = pending.get(id)
      pending.delete(id)
      if (!proof || proof.issued + lifetime <= Date.now()) throw expired()
      if (!user.emailVerified || user.email.toLowerCase() !== proof.email) throw wrongAccount()
      const result = googleClaims.safeParse(await verify(credential).catch(() => null))
      if (!result.success || result.data.nonce !== proof.nonce || result.data.exp <= Date.now() / 1000 ||
        result.data.iat < Math.floor(proof.issued / 1000) - 60 || result.data.iat > Date.now() / 1000 + 60 ||
        (result.data.azp && result.data.azp !== clientId)) {
        throw new ApiError(403, 'GOOGLE_PROOF', 'Google verification failed. Start again from your profile.')
      }
      // Cognito updates email from the provider during a federated login.
      if (result.data.email.toLowerCase() !== proof.email) {
        throw new ApiError(409, 'GOOGLE_EMAIL', 'Choose the Google account with the same verified email address.')
      }
      try { await auth.linkGoogle(proof.username, result.data.sub) }
      catch (error) {
        if (error instanceof Error && ['AliasExistsException', 'InvalidParameterException'].includes(error.name)) {
          throw new ApiError(409, 'LINK_CONFLICT', 'Could not link Google. Existing profiles must stay separate.')
        }
        throw error
      }
    },
  }
}
