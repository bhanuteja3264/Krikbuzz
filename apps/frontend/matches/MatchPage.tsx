import { matches, type MatchId } from '../../../packages/cricket/matches'
import {playingXI} from '../../../packages/cricket/india-test'
import {MatchDetails} from './TestMatch'
import {Ground} from './Ground'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { overs, oversLimit, players, type Delivery } from '../../../packages/cricket/demo'
import './scorecard.css'
import { Predictions } from './Predictions'
import { BowlingLoader, MessageStickers, ReplayIntro, StickerTray } from './CricketMotion'
import { DeliveryMark, MatchExtras, VoiceQuestion } from './MatchExtras'

type ChatMessage = {
  type: 'chat'
  id: string
  matchId: MatchId
  cycle: number
  publicName: string
  text: string
  createdAt: string
}

type CommentaryUpdate = {
  type: 'commentary'
  matchId: MatchId
  cycle: number
  seq: number
  text: string
}

type ConnectionState = 'loading' | 'connecting' | 'live' | 'reconnecting'
const deliveryStaleAfterMs = 10_000

export function MatchPage({matchId}:{matchId:MatchId}) {
  const {teams}=matches[matchId]
  const base='/api/matches/'+matchId
  const test=matchId==='ind-nz-test'
  const [balls, setBalls] = useState<Delivery[]>([])
  const [motionSeq, setMotionSeq] = useState(0)
  const latestBall = balls[0]
  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/match-worker.js').catch(() => {})
  }, [])
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !latestBall) return
    let current = true
    navigator.serviceWorker.ready.then(reg => {
      if (current) reg.active?.postMessage({type:'save-score', ball:latestBall})
    }).catch(() => {})
    return () => { current = false }
  }, [latestBall])
  const [connectionState, setConnectionState] = useState<ConnectionState>('loading')
  const [deliveryDelayed, setDeliveryDelayed] = useState(false)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatText, setChatText] = useState('')
  const [attachments,setAttachments]=useState<string[]>([])
  const draft=[chatText.trim(),...attachments].filter(Boolean).join(' ')
  const [chatError, setChatError] = useState('')
  const [chatStatus, setChatStatus] = useState('')
  const [askQuestion, setAskQuestion] = useState('')
  const [askAnswer, setAskAnswer] = useState('')
  const [askError, setAskError] = useState('')
  const [asking, setAsking] = useState(false)
  const [token, setToken] = useState<string>()
  const [authLoading, setAuthLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const activeCycle = useRef<number | undefined>(undefined)
  useEffect(() => {
    document.title = teams.join(' v ')+' · Krikbuzz'
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let deliveryTimer: ReturnType<typeof setTimeout>
    let socket: WebSocket | undefined
    let cursor = 0
    let chatLoad: Promise<void> | undefined
    let chatLoadCycle: number | undefined
    function markDeliveryFresh(ball:Delivery) {
      setDeliveryDelayed(false)
      clearTimeout(deliveryTimer)
      if(ball.nextAt===null)return
      const wait=ball.nextAt?Math.max(0,ball.nextAt-Date.now())+deliveryStaleAfterMs:deliveryStaleAfterMs
      deliveryTimer = setTimeout(() => setDeliveryDelayed(true),wait)
    }
    async function loadChat(expectedCycle?: number) {
      if (chatLoad && expectedCycle === chatLoadCycle) return chatLoad
      const request = (async () => {
        const response = await fetch(base+'/chat', { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw Error()
        const result = await response.json() as { cycle: number, messages: ChatMessage[] }
        if (controller.signal.aborted || activeCycle.current !== expectedCycle ||
            (expectedCycle !== undefined && result.cycle !== expectedCycle)) return
        setChatMessages(previous => {
          const merged = new Map([...result.messages, ...previous].map(message => [message.id, message]))
          return [...merged.values()].filter(message => message.cycle === result.cycle)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-50)
        })
      })()
      chatLoad = request
      chatLoadCycle = expectedCycle
      void request.then(
        () => { if (chatLoad === request) chatLoad = undefined },
        () => { if (chatLoad === request) chatLoad = undefined },
      )
      return request
    }
    function connect() {
      if (controller.signal.aborted) return
      setConnectionState('connecting')
      const url = new URL('/ws', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.search = new URLSearchParams({
        matchId, since:String(cursor), cycle:String(activeCycle.current ?? 1),
      }).toString()
      socket = new WebSocket(url)
      socket.onopen = () => {
        setConnectionState('live')
        void loadChat(activeCycle.current).catch(() => setChatError('Could not load recent chat. Reconnecting…'))
      }
      socket.onerror = () => setConnectionState('reconnecting')
      socket.onmessage = event => {
        let message: Delivery | ChatMessage | CommentaryUpdate
        try { message = JSON.parse(event.data) as Delivery | ChatMessage | CommentaryUpdate }
        catch { socket?.close(); return }
        if (message.matchId!==matchId)return
        if (message.type === 'chat') {
          if (message.cycle !== activeCycle.current) return
          setChatMessages(previous => previous.some(item => item.id === message.id) ? previous :
            [...previous, message].slice(-50))
          return
        }
        if (message.type === 'commentary') {
          if (message.cycle !== activeCycle.current) return
          setBalls(previous => previous.map(ball => ball.seq === message.seq
            ? { ...ball, commentary: message.text } : ball))
          return
        }
        const ball = message
        if (ball.type !== 'ball' || ball.seq <= cursor) return
        if (ball.seq !== cursor + 1) {
          setConnectionState('reconnecting')
          socket?.close()
          return
        }
        cursor = ball.seq
        if (Math.abs(Date.now() - ball.at) < 3000) setMotionSeq(ball.seq)
        markDeliveryFresh(ball)
        setBalls(previous => [ball,...previous].slice(0,12))
        if (activeCycle.current !== ball.cycle) {
          activeCycle.current = ball.cycle
          setChatMessages([])
          void loadChat(ball.cycle).catch(() => setChatError('Could not load recent chat. Reconnecting…'))
        }
      }
      socket.onclose = () => {
        if (!controller.signal.aborted) {
          setConnectionState('reconnecting')
          timer = setTimeout(connect, 1000)
        }
      }
    }
    const handleOffline = () => {
      setConnectionState('reconnecting')
      socket?.close()
    }
    window.addEventListener('offline', handleOffline)
    async function update() {
      try {
        const response = await fetch('/api/matches', { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw Error()
        const data = await response.json()
        const recent = data.matches.find((m: { id: string }) => m.id === matchId)?.recent
        if (!Array.isArray(recent)) throw Error()
        setBalls(recent)
        cursor = recent[0]?.seq ?? 0
        activeCycle.current = recent[0]?.cycle
        if (recent[0]) markDeliveryFresh(recent[0])
        setConnectionState('connecting')
        connect()
        void loadChat(activeCycle.current).catch(() => setChatError('Could not load recent chat. Reconnecting…'))
        return
      } catch { if (!controller.signal.aborted) setConnectionState('reconnecting') }
      if (!controller.signal.aborted) timer = setTimeout(update, 1000)
    }
    void update()
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deliveryTimer)
      window.removeEventListener('offline', handleOffline)
      socket?.close()
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/auth/refresh', { method: 'POST', signal: controller.signal })
      .then(async response => {
        if (!response.ok) {
          if (response.status !== 401) throw Error()
          return
        }
        const session = await response.json() as { token: string }
        setToken(session.token)
      })
      .catch(() => setChatError('Could not check your sign-in. Please refresh before sending.'))
      .finally(() => setAuthLoading(false))
    return () => controller.abort()
  }, [])

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft
    if (!text || sending) return
    if (!token) {
      setChatError('Sign in to send a chat message.')
      return
    }
    setSending(true)
    setChatError('')
    setChatStatus('Checking your message…')
    try {
      let bearer = token
      let response = await fetch(base+'/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bearer },
        body: JSON.stringify({ text }),
      })
      if (response.status === 401) {
        const refreshed = await fetch('/api/auth/refresh', { method: 'POST' })
        if (refreshed.ok) {
          bearer = (await refreshed.json() as { token: string }).token
          setToken(bearer)
          response = await fetch(base+'/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bearer },
            body: JSON.stringify({ text }),
          })
        }
      }
      const result = await response.json() as { message?: ChatMessage, error?: string }
      if (!response.ok) throw Error(result.error || 'Your message could not be sent. Please try again.')
      const message = result.message
      if (message && message.cycle === activeCycle.current) {
        setChatMessages(previous => previous.some(item => item.id === message.id) ? previous :
          [...previous, message].slice(-50))
      }
      setChatText('')
      setAttachments([])
      setChatStatus('Message sent.')
    } catch (reason) {
      setChatStatus('')
      setChatError(reason instanceof Error ? reason.message : 'Your message could not be sent. Please try again.')
    } finally { setSending(false) }
  }

  async function askMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = askQuestion.trim()
    if (!question || asking) return
    setAsking(true)
    setAskError('')
    setAskAnswer('')
    try {
      const response = await fetch(base+'/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, cycle: activeCycle.current }),
      })
      const result = await response.json() as { answer?: string, error?: string }
      if (!response.ok) throw Error(result.error || 'The match could not answer that right now.')
      if (!result.answer) throw Error('The match did not return an answer.')
      setAskAnswer(result.answer)
    } catch (reason) {
      setAskError(reason instanceof Error ? reason.message : 'The match could not answer that right now.')
    } finally { setAsking(false) }
  }

  const s = balls[0]?.state
  const detail=latestBall?.test
  const lineup=detail&&playingXI[detail.side]
  const active = !s || s.done ? undefined : (lineup ? {batter:lineup[s.striker],partner:lineup[s.partner],bowler:latestBall.bowler} : players(s,matchId))
  const remaining = s && oversLimit*6-s.legalBalls
  const connectionText = deliveryDelayed
    ? `${connectionState === 'live' ? 'Connection is open' : 'Reconnecting'}. Updates are delayed. Showing the last received score.`
    : connectionState === 'live' ? 'Live connection'
      : connectionState === 'reconnecting' ? 'Connection interrupted. Reconnecting; showing the last received score.'
        : connectionState === 'connecting' ? 'Connecting to the live match...'
          : 'Loading the live match...'
  return <div className="match-backdrop"><main className="match-centre">
    <a className="skip-link" href="#match-score">Skip to live score</a>
    <header className="match-header"><strong>Krikbuzz Live</strong><a href="/matches">Matches</a><a href="/">{token?'My account':'Sign in'}</a></header>
    <section id="match-score" className={test?"score test-hero":"score"} aria-labelledby="match-score-title" tabIndex={-1}>
      <div className="simulation-heading">
        <p className="match-label">{test?'SIMULATED TEST · FIVE DAYS SCHEDULED':'5 overs per side · Simulation'}</p>
        {s && <ReplayIntro/>}
      </div>
      <h1 id="match-score-title">{teams.join(test?' v ':' vs ')}</h1>
      <p className={`connection-status connection-${deliveryDelayed ? 'delayed' : connectionState}`}
        role="status" aria-live="polite" aria-atomic="true">
        <span aria-hidden="true">●</span> Connection: {connectionText}
      </p>
      <BowlingLoader ready={!!s}/>
      {s &&
        <><p>{detail?'Day '+detail.day+' · '+detail.side:teams[s.innings-1]} · Innings {s.innings}{!test && ' · Match '+s.cycle}</p>
          <div className="score-total">{s.runs}/{s.wickets} <small>({overs(s.legalBalls)} ov)</small></div>
          <p className="current-over"><strong>Current over</strong> · {overs(s.legalBalls)} {!test&&'of '+oversLimit}</p>
          <p>Run rate {s.legalBalls ? (6*s.runs/s.legalBalls).toFixed(2) : '—'}
          {s.target !== null && <> · Target {s.target}{!test && !s.done && remaining ? ' · Required rate '+(6*(s.target-s.runs)/remaining).toFixed(2) : ''}</>}</p>
          {detail?.result?<p>{detail.result}</p>:detail?.interval?<p>{detail.interval}</p>:s.done ? <p>{s.innings===1 ? 'Innings complete' : s.runs===s.target!-1 ? 'Match tied' : teams[s.runs>=s.target! ? 1 : 0]+' win'}</p> :
            <p>Batting · {active?.batter} &amp; {active?.partner}<br/>Bowling · {active?.bowler}</p>}
          {s.freeHit && !s.done && <p className="next-ball">Free hit coming up</p>}
          {test&&<small>90 overs per full day</small>}
        </>}
    </section>
    <section className="latest-delivery" aria-labelledby="latest-delivery-title">
      <h2 id="latest-delivery-title">Latest delivery</h2>
      {latestBall && <DeliveryMark key={latestBall.seq} outcome={latestBall.outcome} animate={motionSeq === latestBall.seq}/>}
      {balls[0] ? <>
        <p>{balls[0].over-1}.{balls[0].ball} · {balls[0].bowler} to {balls[0].batter}<span className="sr-only"> Sequence {balls[0].seq}</span></p>
        <strong>{balls[0].commentary.replace(balls[0].bowler+' to '+balls[0].batter+', ','')}</strong>
        <p>Score after delivery: {balls[0].state.runs}/{balls[0].state.wickets}</p>
      </> : <p>Waiting for the first delivery...</p>}
    </section>
    <nav className="match-sections" aria-label="Match sections">
      <a href="#match-score">Live</a>
      {latestBall&&<><a href="#innings-scores">Scores</a><a href="#prediction-title">Predict</a></>}
      <a href="#ask-title">Ask</a><a href="#chat-title">Chat</a><a href="#ball-feed-title">Balls</a>
    </nav>
    {latestBall && <Ground key={latestBall.seq} ball={latestBall} live={motionSeq===latestBall.seq}/>}
    {latestBall && <MatchDetails ball={latestBall}/>}
    {balls[0] && <Predictions ball={balls[0]}/>}
    <MatchExtras matchId={matchId} ball={latestBall} token={token}/>
    <section className="ask-match" aria-labelledby="ask-title">
      <h2 id="ask-title">Ask the match</h2>
      <p>Answers come from stored deliveries. Try “Who is the top scorer?”</p>
      <form onSubmit={askMatch} aria-busy={asking}>
        <label htmlFor="match-question">Your question</label>
        <VoiceQuestion onText={setAskQuestion}/>
        <div className="ask-compose">
          <input id="match-question" value={askQuestion} maxLength={280} required
            onChange={event => {
              setAskQuestion(event.target.value)
              setAskError('')
              setAskAnswer('')
            }} placeholder="Ask about this match…" />
          <button type="submit" disabled={asking || !askQuestion.trim()}>
            {asking ? 'Checking…' : 'Ask'}
          </button>
        </div>
      </form>
      {askAnswer && <p className="ask-answer" role="status">{askAnswer}</p>}
      {askError && <p className="ask-error" role="alert">{askError}</p>}
    </section>
    <section className="fan-chat" aria-labelledby="chat-title">
      <header className="chat-heading"><div><h2 id="chat-title">Fan chat</h2>
        <p>Keep it respectful. Messages are moderated before they appear.</p></div>
        <span>{chatMessages.length} recent</span></header>
      <ol className="chat-messages" aria-live="polite" aria-relevant="additions text">
        {chatMessages.length === 0 ? <li className="chat-empty">No messages yet. Start the conversation.</li> :
          chatMessages.map(message => <li key={message.id}>
            <strong>{message.publicName}</strong><p><MessageStickers text={message.text}/></p>
            <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
          </li>)}
      </ol>
      <form className="chat-form" onSubmit={sendMessage}>
        <label htmlFor="chat-message">Message</label>
        <StickerTray onPick={value=>{
          if(sending)return
          if(draft.length+value.length+1>500){setChatError('Shorten the message to attach another sticker.');return}
          setChatError('')
          setAttachments(old=>[...old,value])
        }}/>
        {attachments.length>0 && <div className="sticker-draft" role="group" aria-label="Attached stickers">
          {attachments.map((value,i)=><button key={i} type="button" disabled={sending}
            onClick={()=>setAttachments(old=>old.filter((_,index)=>index!==i))}>
            <span className="sr-only">Remove </span><MessageStickers text={value}/><span aria-hidden="true">×</span>
          </button>)}
        </div>}
        <div className="chat-compose">
          <input id="chat-message" value={chatText} maxLength={500-attachments.reduce((n,item)=>n+item.length+1,0)}
            required={!attachments.length} disabled={sending}
            onChange={event => setChatText(event.target.value)} placeholder="Share a thought…" />
          <button type="submit" disabled={!token || authLoading || sending || !draft}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
        {!token && !authLoading && <p className="chat-signin"><a href="/">Sign in</a> to send messages and stickers.</p>}
        {chatStatus && <p className="chat-status" role="status">{chatStatus}</p>}
        {chatError && <p className="chat-error" role="alert">{chatError}</p>}
      </form>
    </section>
    <section className="deliveries" aria-labelledby="ball-feed-title"><h2 id="ball-feed-title">Ball by ball</h2><ol>{balls.map(b=><li key={b.seq} data-seq={b.seq}>
      <span className="ball-mark">{b.outcome}</span><div><strong>{b.commentary}</strong><p>Match {b.cycle} · Innings {b.innings} · Over {b.over}, ball {b.ball}</p></div>
      <b>{b.state.runs}/{b.state.wickets}</b>
    </li>)}</ol></section>
  </main></div>
}
