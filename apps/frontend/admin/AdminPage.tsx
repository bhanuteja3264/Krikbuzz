import {matchIds,matches,isMatch,type MatchId} from '../../../packages/cricket/matches'
const selected=new URLSearchParams(location.search).get('match')
const matchId=isMatch(selected)?selected:'demo'
import { useEffect, useRef, useState } from 'react'
import type { Delivery } from '../../../packages/cricket/demo'
import './admin.css'

type Session = {
  token: string
  user: { role: string, canModerateChat: boolean }
}

type Dashboard = {
  advanced?: boolean
  matchId: MatchId
  cycle: number
  innings: number
  score: { runs: number, wickets: number, legalBalls: number, overs: string, complete: boolean }
  latestBall: Delivery
}

type ReviewMessage = {
  id: string
  cycle: number
  publicName: string
  text: string
  createdAt: string
  userId: string
  moderationStatus: 'approved' | 'blocked' | 'removed'
  chatMutedUntil: string | null
}

type StatusFilter = 'all' | ReviewMessage['moderationStatus']

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json() as { error?: string }
  if (!response.ok) throw Error(body.error || 'The request could not be completed.')
  return body as T
}

export function AdminPage() {
  const [session, setSession] = useState<Session>()
  const sessionRef = useRef<Session | undefined>(undefined)
  const [checkingSession, setCheckingSession] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [dashboard, setDashboard] = useState<Dashboard>()
  const [messages, setMessages] = useState<ReviewMessage[]>([])
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  async function refreshSession() {
    const response = await fetch('/api/auth/refresh', { method: 'POST' })
    if (!response.ok) throw Error(response.status === 401
      ? 'Sign in to access staff tools.' : 'Could not verify your staff access.')
    const fresh = await response.json() as Session
    sessionRef.current = fresh
    setSession(fresh)
    return fresh
  }

  async function api<T>(url: string, init: RequestInit = {}) {
    let active = sessionRef.current
    if (!active) throw Error('Sign in to access staff tools.')
    async function send(token: string) {
      const headers = new Headers(init.headers)
      headers.set('Authorization', 'Bearer ' + token)
      return fetch(url, { ...init, headers })
    }
    let response = await send(active.token)
    if (response.status === 401) {
      active = await refreshSession()
      response = await send(active.token)
    }
    return responseJson<T>(response)
  }

  async function loadDashboard() {
    const result = await api<Dashboard>('/api/admin/matches/'+matchId)
    setDashboard(result)
  }

  async function loadMessages() {
    const params = new URLSearchParams()
    if (filter !== 'all') params.set('status', filter)
    const queryString = params.toString()
    const query = queryString ? '?' + queryString : ''
    const result = await api<{ messages: ReviewMessage[] }>(`/api/matches/${matchId}/chat/moderation${query}`)
    setMessages(result.messages)
  }

  useEffect(() => {
    document.title = 'Staff dashboard · Krikbuzz Live'
    void refreshSession()
      .catch(reason => setSessionError(reason instanceof Error ? reason.message : 'Could not verify your access.'))
      .finally(() => setCheckingSession(false))
  }, [])

  const isAdmin = session?.user.role === 'admin'
  const canModerate = isAdmin || session?.user.canModerateChat === true

  useEffect(() => {
    if (!isAdmin) return
    let active = true
    const update = async () => {
      try {
        const result = await api<Dashboard>('/api/admin/matches/'+matchId)
        if (active) {
          setDashboard(result)
          setError('')
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not load match status.')
      }
    }
    void update()
    const timer = setInterval(() => { void update() }, 2000)
    return () => { active = false; clearInterval(timer) }
  }, [isAdmin, session?.token])

  useEffect(() => {
    if (!canModerate) return
    void loadMessages().catch(reason => setError(reason instanceof Error ? reason.message : 'Could not load moderation review.'))
  }, [canModerate, filter, session?.token])

  async function simulate() {
    setBusy('simulate')
    setError('')
    setStatus('')
    try {
      const result = await api<Dashboard>('/api/matches/'+matchId+'/simulate', { method: 'POST' })
      setDashboard(result)
      setStatus(result.advanced
        ? 'Manual delivery added.'
        : 'A delivery was already being processed; no duplicate was added.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not simulate a delivery.')
    } finally { setBusy('') }
  }

  async function removeMessage(message: ReviewMessage) {
    setBusy('remove-' + message.id)
    setError('')
    setStatus('')
    try {
      await api(`/api/matches/${matchId}/chat/${encodeURIComponent(message.id)}`, { method: 'DELETE' })
      await loadMessages()
      setStatus('Message removed and audit recorded.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove the message.')
    } finally { setBusy('') }
  }

  async function setMute(message: ReviewMessage, hours: number | null) {
    setBusy('mute-' + message.userId)
    setError('')
    setStatus('')
    const mutedUntil = hours === null ? null : new Date(Date.now() + hours * 60 * 60 * 1000).toISOString()
    try {
      await api(`/api/moderation/users/${encodeURIComponent(message.userId)}/chat-mute`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mutedUntil }),
      })
      await loadMessages()
      setStatus(hours === null ? 'Chat mute removed and audit recorded.'
        : `Chat muted for ${hours === 1 ? '1 hour' : `${hours} hours`} and audit recorded.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update the chat restriction.')
    } finally { setBusy('') }
  }

  return <main className="admin-page">
    <header className="admin-header">
      <a href="/" className="admin-brand">Krikbuzz Live · Staff</a>
      <nav aria-label="Staff navigation">
        <a href={"/matches/"+matchId}>Live match</a>
        <a href="/">Account</a>
      </nav>
    </header>
    <div className="admin-content">
      <h1>Staff dashboard</h1>
      <label className="admin-filter">Match
        <select value={matchId} onChange={e=>location.assign('/admin?match='+e.target.value)}>
          {matchIds.map(id=><option key={id} value={id}>{matches[id].teams.join(' v ')}{id==='demo'?' (judge feed)':''}</option>)}
        </select>
      </label>
      {checkingSession ? <p role="status">Checking your sign-in...</p> :
        !session ? <section className="admin-notice" role="alert">
          {sessionError || 'Sign in to continue.'} <a href="/">Go to sign in</a>
        </section> :
          !isAdmin && !canModerate ? <section className="admin-notice" role="alert">
            Admin or chat moderator access is required. <a href="/">Return to your account</a>
          </section> : <>
            <p className="admin-access">Signed in · {isAdmin ? 'Administrator' : 'Chat moderator'}</p>
            {error && <p className="admin-error" role="alert">{error}</p>}
            {status && <p className="admin-status" role="status">{status}</p>}
            {isAdmin && <section className="admin-card" aria-labelledby="match-status-title">
              <div className="admin-section-heading">
                <div>
                  <h2 id="match-status-title">Demo match</h2>
                  <p>Live status refreshes automatically.</p>
                </div>
                <button type="button" onClick={simulate} disabled={matchId==="ind-nz-test" || busy !== ''}>
                  {matchId==='ind-nz-test'?'Scheduled deliveries':busy === 'simulate' ? 'Simulating…' : 'Simulate one delivery'}
                </button>
              </div>
              {!dashboard ? <p role="status">Loading match state...</p> : <>
                <dl className="admin-score">
                  <div><dt>Cycle</dt><dd>{dashboard.cycle}</dd></div>
                  <div><dt>Innings</dt><dd>{dashboard.innings}</dd></div>
                  <div><dt>Score</dt><dd>{dashboard.score.runs}/{dashboard.score.wickets}</dd></div>
                  <div><dt>Overs</dt><dd>{dashboard.score.overs}</dd></div>
                </dl>
                <div className="admin-latest">
                  <h3>Latest ball · sequence {dashboard.latestBall.seq}</h3>
                  <p>Over {dashboard.latestBall.over}, ball {dashboard.latestBall.ball} · {dashboard.latestBall.outcome}</p>
                  <p>{dashboard.latestBall.bowler} to {dashboard.latestBall.batter}</p>
                  <strong>{dashboard.latestBall.commentary}</strong>
                </div>
              </>}
            </section>}
            {canModerate && <section className="admin-card" aria-labelledby="moderation-title">
              <div className="admin-section-heading">
                <div>
                  <h2 id="moderation-title">Chat moderation</h2>
                  <p>Review messages, remove approved posts, and manage chat mutes.</p>
                </div>
                <label className="admin-filter">Review status
                  <select value={filter} onChange={event => setFilter(event.target.value as StatusFilter)}>
                    <option value="all">All</option>
                    <option value="blocked">Blocked</option>
                    <option value="approved">Approved</option>
                    <option value="removed">Removed</option>
                  </select>
                </label>
              </div>
              {messages.length === 0 ? <p className="admin-empty">No messages match this filter.</p> :
                <ol className="moderation-list">{messages.map(message => <li key={message.id}>
                  <div className="moderation-message">
                    <div className="moderation-meta">
                      <strong>{message.publicName}</strong>
                      <span>{message.moderationStatus} · cycle {message.cycle}</span>
                      <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
                    </div>
                    <p>{message.text}</p>
                    <p className="mute-state">{message.chatMutedUntil &&
                      Date.parse(message.chatMutedUntil) > Date.now()
                      ? `Muted until ${new Date(message.chatMutedUntil).toLocaleString()}`
                      : 'Not currently muted'}</p>
                    <div className="moderation-actions">
                      {message.moderationStatus === 'approved' && <button type="button"
                        aria-label={`Remove ${message.publicName}'s message`}
                        disabled={busy !== ''} onClick={() => void removeMessage(message)}>
                        {busy === 'remove-' + message.id ? 'Removing…' : 'Remove message'}
                      </button>}
                      {message.chatMutedUntil && Date.parse(message.chatMutedUntil) > Date.now()
                        ? <button type="button" disabled={busy !== ''}
                          aria-label={`Unmute ${message.publicName}`}
                          onClick={() => void setMute(message, null)}>Unmute user</button>
                        : <><button type="button" disabled={busy !== ''}
                            aria-label={`Mute ${message.publicName} for 1 hour`}
                            onClick={() => void setMute(message, 1)}>Mute for 1 hour</button>
                          <button type="button" disabled={busy !== ''}
                            aria-label={`Mute ${message.publicName} for 24 hours`}
                            onClick={() => void setMute(message, 24)}>Mute for 24 hours</button></>}
                    </div>
                  </div>
                </li>)}</ol>}
            </section>}
          </>}
    </div>
  </main>
}
