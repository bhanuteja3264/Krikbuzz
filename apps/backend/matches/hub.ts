import {isMatch,type MatchId} from '../../../packages/cricket/matches.ts'
import type { FastifyInstance } from 'fastify'
import { WebSocket, WebSocketServer } from 'ws'
import type { Delivery } from '../../../packages/cricket/demo.ts'

export type ChatEvent = {
  type: 'chat'
  id: string
  matchId: MatchId
  cycle: number
  publicName: string
  text: string
  createdAt: string
}

export type CommentaryEvent = {
  type: 'commentary'
  matchId: MatchId
  cycle: number
  seq: number
  text: string
}

export function matchHub(app: FastifyInstance, since: (seq: number, limit: number) => Promise<Delivery[]>, matchId:MatchId="demo") {
  const hub = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  type Event = Delivery | ChatEvent | CommentaryEvent
  type Subscriber = { send: (event: Event) => void, cycle?: number }
  const subscribers = new Map<WebSocket, Subscriber>()
  app.server.on('upgrade', (req, socket, head) => {
    const url = URL.parse(req.url ?? '/', 'http://localhost')
    if (!url) { socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); return }
    const cursor = url.searchParams.get('since') ?? '0'
    const requested=url.searchParams.get('matchId')
    if(requested!==matchId && (matchId!=='demo'||isMatch(requested)))return
    const cycle = url.searchParams.get('cycle')
    if (url.pathname !== '/ws' || requested !== matchId ||
        !/^\d{1,10}$/.test(cursor) || Number(cursor) > 2147483647 ||
        (cycle !== null && (!/^\d{1,10}$/.test(cycle) || Number(cycle) < 1 || Number(cycle) > 2147483647))) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      return
    }
    hub.handleUpgrade(req, socket, head, ws => {
      let last = Number(cursor)
      let replaying = true
      const pending: Event[] = []
      let subscriber: Subscriber
      function send(ball: Delivery) {
        if (ws.readyState !== WebSocket.OPEN || ball.seq <= last) return
        if (ws.bufferedAmount > 1024 * 1024) { ws.close(1013, 'Reconnect to resume'); return }
        ws.send(JSON.stringify(ball))
        last = ball.seq
        subscriber.cycle = ball.cycle
      }
      function deliver(event: Event) {
        if (event.type !== 'ball' && subscriber.cycle !== event.cycle) return
        if (ws.readyState !== WebSocket.OPEN) return
        if (ws.bufferedAmount > 1024 * 1024) { ws.close(1013, 'Reconnect to resume'); return }
        ws.send(JSON.stringify(event))
      }
      subscriber = {
        cycle: cycle === null ? undefined : Number(cycle),
        send: event => {
          if (ws.readyState !== WebSocket.OPEN) return
          if (replaying && pending.length >= 512) { ws.close(1013, 'Reconnect to resume'); return }
          if (replaying) pending.push(event)
          else if (event.type === 'ball') send(event)
          else deliver(event)
        },
      }
      subscribers.set(ws, subscriber)
      ws.on('error', () => ws.terminate())
      ws.on('close', () => subscribers.delete(ws))
      async function replay() {
        const pageSize = 256
        while (ws.readyState === WebSocket.OPEN) {
          const history = await since(last, pageSize)
          for (const ball of history) send(ball)
          if (history.length < pageSize) break
        }
        for (const event of pending) {
          if (event.type === 'ball') send(event)
          else deliver(event)
        }
        pending.length = 0
        replaying = false
      }
      void replay().catch(() => ws.close(1011, 'Replay unavailable'))
    })
  })
  app.addHook('preClose', async () => {
    for (const ws of subscribers.keys()) ws.terminate()
    hub.close()
  })
  return {
    publishBall(ball: Delivery) { for (const subscriber of subscribers.values()) subscriber.send(ball) },
    publishChat(message: ChatEvent) { for (const subscriber of subscribers.values()) subscriber.send(message) },
    publishCommentary(message: CommentaryEvent) { for (const subscriber of subscribers.values()) subscriber.send(message) },
  }
}
