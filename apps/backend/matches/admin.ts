import {isMatch,type MatchId} from '../../../packages/cricket/matches.ts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Accounts } from '../accounts.ts'
import type { IdentityProvider } from '../cognito.ts'
import { ApiError, unauthenticated } from '../errors.ts'
import type { Delivery } from '../../../packages/cricket/demo.ts'

type AdminUser = Awaited<ReturnType<Accounts['find']>>

async function currentUser(req: FastifyRequest, auth: IdentityProvider, users: Accounts): Promise<AdminUser> {
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
  if (!token) throw unauthenticated()
  return users.find(await auth.verifyAccess(token))
}

function dashboardState(ball: Delivery | undefined) {
  if (!ball) throw new ApiError(503, 'MATCH_NOT_READY', 'The live match is not ready yet.')
  return {
    matchId: ball.matchId,
    cycle: ball.cycle,
    innings: ball.innings,
    score: {
      runs: ball.state.runs,
      wickets: ball.state.wickets,
      legalBalls: ball.state.legalBalls,
      overs: `${Math.floor(ball.state.legalBalls / 6)}.${ball.state.legalBalls % 6}`,
      complete: ball.state.done,
    },
    latestBall: ball,
  }
}

export function registerMatchAdmin(
  app: FastifyInstance,
  auth: IdentityProvider,
  users: Accounts,
  recent: (id:MatchId) => Promise<Delivery[]>,
  simulate: (actorId: string,id:MatchId) => Promise<Delivery | undefined>,
) {
  app.get<{ Params: { id: string } }>('/api/admin/matches/:id', async req => {
    const user = await currentUser(req, auth, users)
    if (user.role !== 'admin') throw new ApiError(403, 'ADMIN_ONLY', 'Admin access required.')
    if (!isMatch(req.params.id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    return dashboardState((await recent(req.params.id))[0])
  })

  app.post<{ Params: { id: string } }>('/api/matches/:id/simulate', async req => {
    const user = await currentUser(req, auth, users)
    if (user.role !== 'admin') throw new ApiError(403, 'ADMIN_ONLY', 'Admin access required.')
    if (!isMatch(req.params.id)) throw new ApiError(404, 'NO_MATCH', 'Match not found.')
    if(req.params.id==='ind-nz-test')throw new ApiError(409,'SCHEDULED_TEST','Test deliveries follow the fixture clock.')
    const ball = await simulate(user.id,req.params.id)
    const latest = (await recent(req.params.id))[0]
    return { advanced: Boolean(ball), ...dashboardState(ball ?? latest) }
  })
}
