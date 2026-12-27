import {matches,isMatch,type MatchId} from '../../../packages/cricket/matches.ts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Prisma, PrismaClient } from '../../../packages/database/generated/client.ts'
import type { IdentityProvider } from '../cognito.ts'
import type { Accounts } from '../accounts.ts'
import { ApiError, unauthenticated } from '../errors.ts'
import type { ChatModeration } from './moderation.ts'
import type { ChatEvent } from '../matches/hub.ts'

type DeliveryRow = { delivery: { cycle: number, innings: number, state: { done: boolean } } }
type MessageRow = {
  id: string, match_id: MatchId, cycle: number, public_name: string, body: string,
  moderation_status: 'approved' | 'blocked' | 'removed', created_at: Date, user_id: string,
  chat_muted_until?: Date | null
}

const messageBody = z.strictObject({
  text: z.string().trim().min(1).max(500).refine(value => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)),
})
const moderationFilter = z.object({
  status: z.enum(['approved', 'blocked', 'removed']).optional(),
  cycle: z.coerce.number().int().positive().optional(),
})

function publicMessage(row: MessageRow): ChatEvent {
  return {
    type: 'chat', id: row.id, matchId: row.match_id, cycle: row.cycle,
    publicName: row.public_name, text: row.body, createdAt: row.created_at.toISOString(),
  }
}

async function latestDelivery(db: PrismaClient | Prisma.TransactionClient,id:MatchId) {
  const [row] = await db.$queryRaw<DeliveryRow[]>`
    SELECT delivery FROM match_balls WHERE match_id=${id} ORDER BY seq DESC LIMIT 1
  `
  if (!row) throw new ApiError(503, 'MATCH_NOT_READY', 'The live match is not ready yet.')
  return row.delivery
}

async function checkPostLimit(db: PrismaClient, userId: string) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`
    await tx.$executeRaw`DELETE FROM chat_post_limits
      WHERE user_id=${userId}::uuid AND created_at <= now() - interval '10 seconds'`
    const [window] = await tx.$queryRaw<{ count: number, retry_after: number | null }[]>`
      SELECT count(*)::integer AS count,
        ceil(extract(epoch FROM (min(created_at) + interval '10 seconds' - now())))::integer AS retry_after
      FROM chat_post_limits WHERE user_id=${userId}::uuid
    `
    if (window.count >= 5) return window.retry_after ?? 10
    await tx.$executeRaw`INSERT INTO chat_post_limits(user_id) VALUES (${userId}::uuid)`
    return null
  })
}

export function registerChat(
  app: FastifyInstance, db: PrismaClient, auth: IdentityProvider, users: Accounts,
  moderation: ChatModeration, publish: (message: ChatEvent) => void,
) {
  app.get<{ Params: { id: string } }>('/api/matches/:id/chat', async req => {
    const {id}=req.params
    if (!isMatch(id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    const cycle = (await latestDelivery(db,id)).cycle
    const rows = await db.$queryRaw<MessageRow[]>`
      SELECT id, match_id, cycle, public_name, body, moderation_status, created_at, user_id
      FROM chat_messages
      WHERE match_id=${id} AND cycle=${cycle} AND moderation_status='approved'
      ORDER BY created_at DESC, id DESC LIMIT 50
    `
    return { cycle, messages: rows.reverse().map(publicMessage) }
  })

  app.post<{ Params: { id: string } }>('/api/matches/:id/chat', async (req, reply) => {
    const {id}=req.params
    if (!isMatch(id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (!token) throw unauthenticated()
    const user = await users.find(await auth.verifyAccess(token))
    const { text } = messageBody.parse(req.body)
    if (user.chatMutedUntil && user.chatMutedUntil.getTime() > Date.now()) {
      throw new ApiError(403, 'CHAT_MUTED', `Chat is muted until ${user.chatMutedUntil.toISOString()}.`)
    }

    const initial = await latestDelivery(db,id)
    if (initial.state.done && initial.innings === (id==='ind-nz-test'?4:2)) {
      throw new ApiError(409, 'MATCH_CYCLE_ENDED', 'This match cycle has ended. Wait for the next demo cycle.')
    }

    const retryAfter = await checkPostLimit(db, user.id)
    if (retryAfter !== null) {
      reply.header('Retry-After', String(Math.max(1, retryAfter)))
      return reply.code(429).send({
        code: 'CHAT_RATE_LIMIT',
        error: `You can send five messages every 10 seconds. Try again in ${Math.max(1, retryAfter)} seconds.`,
      })
    }

    let blocked: boolean
    try { blocked = await moderation.blocked(text) }
    catch (error) {
      if (error instanceof ApiError && error.code === 'MODERATION_UNAVAILABLE') reply.header('Retry-After', '10')
      throw error
    }
    const identity = user.identityPreference === 'alias' ? user.anonymousAlias : user.displayName
    const stored = await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${matches[id].lock}::bigint)`
      const [currentUser] = await tx.$queryRaw<{ status: string, chat_muted_until: Date | null }[]>`
        SELECT status, chat_muted_until FROM users WHERE id=${user.id}::uuid FOR UPDATE
      `
      if (!currentUser || currentUser.status !== 'active') {
        throw new ApiError(403, 'BANNED', 'This account has been suspended.')
      }
      if (currentUser.chat_muted_until && currentUser.chat_muted_until.getTime() > Date.now()) {
        throw new ApiError(403, 'CHAT_MUTED', `Chat is muted until ${currentUser.chat_muted_until.toISOString()}.`)
      }
      const latest = await latestDelivery(tx,id)
      const ended = latest.cycle !== initial.cycle || (latest.state.done && latest.innings === (id==='ind-nz-test'?4:2))
      if (ended && !blocked) return { ended: true as const }
      const status = blocked ? 'blocked' : 'approved'
      const [row] = await tx.$queryRaw<MessageRow[]>`
        INSERT INTO chat_messages(match_id, cycle, user_id, public_name, body, moderation_status)
        VALUES (${id}, ${initial.cycle}, ${user.id}::uuid, ${identity}, ${text}, ${status})
        RETURNING id, match_id, cycle, public_name, body, moderation_status, created_at, user_id
      `
      return { ended: false as const, row }
    })
    if (stored.ended) {
      throw new ApiError(409, 'MATCH_CYCLE_ENDED', 'This match cycle has ended. Wait for the next demo cycle.')
    }
    if (blocked) {
      throw new ApiError(422, 'CHAT_REJECTED', 'That message was blocked by the chat guidelines.')
    }
    const message = publicMessage(stored.row)
    publish(message)
    return reply.code(201).send({ message })
  })

  app.get<{ Params: { id: string } }>('/api/matches/:id/chat/moderation', async req => {
    const {id}=req.params
    if (!isMatch(id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (!token) throw unauthenticated()
    const moderator = await users.find(await auth.verifyAccess(token))
    if (!moderator.canModerateChat && moderator.role !== 'admin') {
      throw new ApiError(403, 'MODERATOR_ONLY', 'Chat moderator access required.')
    }
    const filter = moderationFilter.parse(req.query)
    const cycle = filter.cycle ?? (await latestDelivery(db,id)).cycle
    const rows = await db.$queryRaw<MessageRow[]>`
      SELECT message.id, message.match_id, message.cycle, message.public_name, message.body,
        message.moderation_status, message.created_at, message.user_id, account.chat_muted_until
      FROM chat_messages AS message JOIN users AS account ON account.id=message.user_id
      WHERE message.match_id=${id} AND message.cycle=${cycle}
        AND (${filter.status ?? null}::text IS NULL OR message.moderation_status=${filter.status ?? null})
      ORDER BY message.created_at DESC, message.id DESC LIMIT 100
    `
    return { messages: rows.map(row => ({
      ...publicMessage(row), userId: row.user_id, moderationStatus: row.moderation_status,
      chatMutedUntil: row.chat_muted_until?.toISOString() ?? null,
    })) }
  })

  app.delete<{ Params: { id: string, messageId: string } }>('/api/matches/:id/chat/:messageId', async req => {
    const {id}=req.params
    if (!isMatch(id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (!token) throw unauthenticated()
    const moderator = await users.find(await auth.verifyAccess(token))
    if (!moderator.canModerateChat && moderator.role !== 'admin') {
      throw new ApiError(403, 'MODERATOR_ONLY', 'Chat moderator access required.')
    }
    const { messageId } = z.object({ messageId: z.uuid() }).parse(req.params)
    await db.$transaction(async tx => {
      const result = await tx.$executeRaw`UPDATE chat_messages SET moderation_status='removed', removed_at=now()
        WHERE id=${messageId}::uuid AND match_id=${id} AND moderation_status='approved'`
      if (!result) throw new ApiError(404, 'NO_MESSAGE', 'Chat message not found.')
      await tx.adminAudit.create({ data: {
        actorId: moderator.id, targetId: messageId, targetType: 'chat_message', action: 'remove_chat_message',
      } })
    })
    return { ok: true }
  })

  app.patch<{ Params: { id: string } }>('/api/moderation/users/:id/chat-mute', async req => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (!token) throw unauthenticated()
    const moderator = await users.find(await auth.verifyAccess(token))
    if (!moderator.canModerateChat && moderator.role !== 'admin') {
      throw new ApiError(403, 'MODERATOR_ONLY', 'Chat moderator access required.')
    }
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const { mutedUntil } = z.strictObject({
      mutedUntil: z.iso.datetime().nullable(),
    }).parse(req.body)
    const until = mutedUntil === null ? null : new Date(mutedUntil)
    if (until && until.getTime() <= Date.now()) throw new ApiError(400, 'INVALID_MUTE', 'Choose a future mute expiration.')
    await db.$transaction(async tx => {
      const changed = await tx.user.updateMany({ where: { id }, data: { chatMutedUntil: until } })
      if (!changed.count) throw new ApiError(404, 'NO_USER', 'Account not found.')
      await tx.adminAudit.create({ data: {
        actorId: moderator.id, targetId: id, targetType: 'user',
        action: until ? 'mute_chat' : 'unmute_chat',
      } })
    })
    return { id, chatMutedUntil: until }
  })

  const retention = setInterval(() => {
    void purgeExpiredChat(db).catch(error => {
      console.error('Chat retention cleanup failed', error instanceof Error ? error.name : 'Unknown')
    })
  }, 24 * 60 * 60 * 1000)
  retention.unref()
  void purgeExpiredChat(db).catch(error => {
    console.error('Chat retention cleanup failed', error instanceof Error ? error.name : 'Unknown')
  })
  app.addHook('onClose', async () => {
    clearInterval(retention)
    moderation.close?.()
  })
}

export async function purgeExpiredChat(db: PrismaClient) {
  return db.$executeRaw`
    DELETE FROM chat_messages AS message
    USING (
      SELECT match_id,(delivery->>'cycle')::integer AS cycle,
        max(to_timestamp(((delivery->>'at')::bigint)::double precision / 1000)) AS ended_at
      FROM match_balls
      WHERE (delivery->'state'->>'done')::boolean = true
        AND (delivery->>'innings')::integer = CASE WHEN match_id='ind-nz-test' THEN 4 ELSE 2 END
      GROUP BY match_id,(delivery->>'cycle')::integer
    ) AS completed
    WHERE message.match_id=completed.match_id AND message.cycle=completed.cycle
      AND completed.ended_at <= now() - interval '30 days'
  `
}
