import { useEffect, useRef, useState } from 'react'
import type { Delivery } from '../../../packages/cricket/demo'
import { Mic, Bell } from 'lucide-react'

export function DeliveryMark({ outcome, animate }: {outcome:Delivery['outcome'], animate:boolean}) {
  const wicket = outcome === 'W'
  const extra = ['Wd','Nb','Lb','B'].includes(outcome)
  const label = wicket ? 'Wicket' : extra ? '+1 ' + outcome : outcome === '0' ? 'Dot' : '+' + outcome
  const kind = wicket ? 'wicket' : extra || outcome === '0' ? 'quiet' : 'strike'
  return <span aria-hidden="true" data-outcome={outcome} className={'delivery-mark '+kind+(animate?' moving':'')}>
    <svg className="mark-field" viewBox="0 0 68 44" strokeLinecap="round">
      {wicket ? <>
        {[21,30,39].map(x=><path key={x} className={x===21?'off-stump':''} d={'M'+x+' 10v28'} stroke="#ffe093" strokeWidth="5"/>)}
        <path className="bail" d="M18 7h12" stroke="#fff" strokeWidth="4"/>
        <path className="second-bail" d="M31 7h11" stroke="#fff" strokeWidth="4"/>
      </> : !extra && <g className="willow">
        <path d="M22 5V16" stroke="#193446" strokeWidth="5"/>
        <rect x="16" y="14" width="12" height="26" rx="3" fill="#ffda83" stroke="#975328" strokeWidth="1.5"/>
        <path d="M19 19H25M19 23H25" stroke="#e95b32" strokeWidth="3"/>
      </g>}
      <path className="contact" d="M32 18v-7M39 21l6-6M42 28h10M40 35l5 4M23 22l-6-6" stroke="#ffd563" strokeWidth="3"/>
      <g className="cherry">
        <circle cx="52" cy="17" r="7" fill="#f63643" stroke="white" strokeWidth="1.5"/>
        <path d="M50 11Q55 17 50 23" fill="none" stroke="white" strokeWidth="1.6" strokeDasharray="1 2"/>
      </g>
    </svg>
    <b>{label}</b>
  </span>
}

type Recognition = {
  lang:string, start():void, abort():void,
  onresult:((event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null,
  onerror:(()=>void)|null, onend:(()=>void)|null,
}
export function VoiceQuestion({onText}:{onText:(text:string)=>void}) {
  const browser = window as Window & {SpeechRecognition?:new()=>Recognition, webkitSpeechRecognition?:new()=>Recognition}
  const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  const ref = useRef<Recognition|null>(null)
  const [status,setStatus] = useState('')
  useEffect(() => () => { if(ref.current){ref.current.onend=null;ref.current.onerror=null;ref.current.onresult=null;ref.current.abort()} },[])
  if (!Engine) return null
  function dictate() {
    if (!Engine || ref.current) return
    const engine = new Engine()
    ref.current = engine
    engine.lang = 'en-IN'
    engine.onresult = e => { onText(e.results[0][0].transcript.slice(0,280)); setStatus('Review your question, then choose Ask.') }
    engine.onerror = () => setStatus('Voice input unavailable. Type your question.')
    engine.onend = () => { ref.current=null; setStatus(value=>value==='Listening…'?'':value) }
    try { setStatus('Listening…'); engine.start() } catch {ref.current=null;setStatus('Voice input unavailable. Type your question.')}
  }
  return <><button type="button" className="match-utility" onClick={dictate} disabled={status==='Listening…'}><Mic size={16}/> Dictate question</button><span role="status">{status}</span></>
}

type Recap = {seq:number,cycle:number,innings:number,title:string,highlights:string[]}
export function MatchExtras({matchId,ball,token}:{matchId:Delivery['matchId'],ball?:Delivery,token?:string}) {
  const base='/api/matches/'+matchId
  const [recap,setRecap] = useState<Recap|null>(null)
  const [key,setKey] = useState('')
  const [subscribed,setSubscribed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const done = ball?.state.done ? ball.seq : undefined
  const [ended,setEnded] = useState<number>()
  useEffect(()=>{ if(done) setEnded(done) },[done])
  useEffect(()=>{
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return
    const cancel = new AbortController()
    fetch(base+'/wicket-alerts',{signal:cancel.signal}).then(r=>r.json()).then(r=>setKey(r.publicKey||'')).catch(()=>{})
    navigator.serviceWorker.getRegistration().then(r=>r?.pushManager.getSubscription()).then(async sub=>{
      if(!sub||!token)return
      const res=await fetch(base+'/wicket-alerts/status',{method:'POST',signal:cancel.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({endpoint:sub.endpoint})})
      if(res.ok)setSubscribed((await res.json()).subscribed)
    }).catch(()=>{})
    return ()=>cancel.abort()
  },[token,base])
  useEffect(()=>{
    const cancel = new AbortController()
    let timer:ReturnType<typeof setTimeout>
    let tries=0
    async function read() {
      try {
        const res=await fetch(base+'/recap',{signal:cancel.signal})
        if (!res.ok) return
        const data=await res.json()
        setRecap(data.recap)
        if(ended && (!data.recap || data.recap.seq < ended) && ++tries<6) timer=setTimeout(read,2000)
      } catch { /* The next innings boundary retries. */ }
    }
    void read()
    return ()=>{cancel.abort();clearTimeout(timer)}
  },[ended])
  async function toggle() {
    setBusy(true)
    try {
      const reg=await navigator.serviceWorker.register('/match-worker.js')
      await navigator.serviceWorker.ready
      const current=await reg.pushManager.getSubscription()
      if (current && subscribed) {
        const response = await fetch(base+'/wicket-alerts',{method:'DELETE',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({endpoint:current.endpoint})})
        if (!response.ok) throw Error()
        // Other fixtures can share this browser's subscription.
        setSubscribed(false);setStatus('Wicket alerts switched off.')
      } else {
        const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
        const sub=current ?? await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes})
        const res=await fetch(base+'/wicket-alerts',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(sub)})
        if(!res.ok){if(!current)await sub.unsubscribe();throw Error()}
        setSubscribed(true);setStatus('Wicket alerts enabled.')
      }
    } catch {setStatus('Could not change wicket alerts. Check browser permissions and sign-in.')}
    finally {setBusy(false)}
  }
  return <>{recap && <section className="latest-delivery"><h2>Innings recap</h2><p>Match {recap.cycle} · Innings {recap.innings}</p><strong>{recap.title}</strong><ul>{recap.highlights.map(h=><li key={h}>{h}</li>)}</ul></section>}
    {key && token && <div><button className="match-utility" type="button" onClick={toggle} disabled={busy}><Bell size={16}/>{subscribed?'Turn off wicket alerts':'Get wicket alerts'}</button><span role="status">{status}</span></div>}</>
}
