import { randomBytes } from 'node:crypto'
import type { PrismaClient, User } from '../../packages/database/generated/client.ts'
import type { Identity } from './cognito.ts'
import { ApiError, unauthenticated } from './errors.ts'

function active(user: User | null) {
  if (!user) throw unauthenticated()
  if (user.status !== 'active') throw new ApiError(403, 'BANNED', 'This account has been suspended.')
  return user
}

export function profile(user: User) {
  const { id, displayName, email, emailVerified, anonymousAlias, identityPreference, role, canModerateChat } = user
  return { id, name: displayName, email, emailVerified, anonymousAlias, identityPreference,
    publicName: identityPreference === 'alias' ? anonymousAlias : displayName, role, canModerateChat }
}

export function accounts(db: PrismaClient) {
  return {
    async sync(identity: Identity) {
      const { sub: cognitoSubject, email, verified: emailVerified } = identity
      return active(await db.user.upsert({
        where: { cognitoSubject },
        create: {
          cognitoSubject, email, emailVerified,
          displayName: identity.name?.trim().slice(0, 60) || 'Cricket fan',
          anonymousAlias: 'Fan-' + randomBytes(6).toString('hex'),
        },
        update: { email, emailVerified },
      }))
    },
    async find(cognitoSubject: string) {
      return active(await db.user.findUnique({ where: { cognitoSubject } }))
    },
    async edit(id: string, data: { displayName?: string, identityPreference?: string }) {
      return active(await db.user.update({ where: { id }, data }))
    },
    async moderate(actorId: string, targetId: string, enabled: boolean) {
      return db.$transaction(async tx => {
        const actor = active(await tx.user.findUnique({ where: { id: actorId } }))
        if (actor.role !== 'admin') throw new ApiError(403, 'ADMIN_ONLY', 'Admin access required.')
        const changed = await tx.user.updateMany({
          where: { id: targetId }, data: { canModerateChat: enabled },
        })
        if (!changed.count) throw new ApiError(404, 'NO_USER', 'Account not found.')
        await tx.adminAudit.create({ data: {
          actorId, targetId, targetType: 'user',
          action: enabled ? 'grant_chat_moderation' : 'revoke_chat_moderation',
        } })
        return { id: targetId, canModerateChat: enabled }
      })
    },
  }
}

export type Accounts = ReturnType<typeof accounts>
