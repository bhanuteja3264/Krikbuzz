import { useEffect, useState } from 'react'
import { buckets, nextOver, type Bucket } from '../../../packages/cricket/predictions'
import type { Delivery } from '../../../packages/cricket/demo'

type Entry = {userId:string,name:string,points:number}
export function Predictions({ball}:{ball:Delivery}) {
  const base='/api/matches/'+ball.matchId
  const target = nextOver(ball)
  const key = [target.cycle,target.innings,target.over].join('-')
  const [receipt,setReceipt] = useState({key:'',message:''})
  const [busy,setBusy] = useState(false)
  const [entries,setEntries] = useState<Entry[]>()
  const [failed,setFailed] = useState(false)
  // Settlement commits before this over's final ball is broadcast.
  const completed = ball.state.done || (ball.legal && ball.ball===6)
  useEffect(()=>{
    const controller = new AbortController()
    fetch(base+'/leaderboard',{signal:controller.signal}).then(async r=>{
      if(!r.ok) throw Error()
      setEntries((await r.json()).leaderboard)
      setFailed(false)
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true)})
    return ()=>controller.abort()
  },[ball.cycle,ball.innings,ball.over,completed])
  async function predict(bucket:Bucket) {
    setBusy(true)
    try {
      const session = await fetch('/api/auth/refresh',{method:'POST'})
      if (session.status===401) throw Error('Sign in through My account to predict.')
      if (!session.ok) throw Error('Could not restore your session.')
      const {token} = await session.json()
      const response = await fetch(base+'/predictions',{method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({...target,bucket})})
      const data = await response.json()
      if (!response.ok) throw Error(data.error || 'Prediction unavailable.')
      setReceipt({key,message:'Prediction saved: '+bucket+' runs.'})
    } catch(e) {setReceipt({key,message:e instanceof Error ? e.message : 'Try again.'})}
    finally {setBusy(false)}
  }
  return <section className="deliveries predictions" aria-labelledby="prediction-title">
    <h2 id="prediction-title">Predict the next over</h2>
    {ball.test?.result?<p>Predictions closed. Match complete.</p>:<>
    <p>Match {target.cycle} · Innings {target.innings} · Over {target.over}</p>
    <p>Pick the runs total. Exact bucket earns 10 points, adjacent earns 3.</p>
    <div className="prediction-options" role="group" aria-label="Expected runs in the next over">
      {buckets.map(b=><button key={b} type="button" disabled={busy}
        aria-label={`Predict ${b} runs in the next over`}
        onClick={()=>void predict(b)}>{b} runs</button>)}
    </div>
    <p role="status">{receipt.key===key && receipt.message}</p></>}
    <h2 id="leaderboard-title">Fan leaderboard</h2><p>Points for this fixture</p>
    {failed ? <p role="alert">Leaderboard temporarily unavailable.</p> :
      !entries ? <p>Loading scores…</p> : !entries.length ? <p>No scored predictions yet.</p> :
      <ol>{entries.map((entry,i)=><li key={entry.userId}><span>{i+1}</span><strong>{entry.name}</strong><b>{entry.points} pts</b></li>)}</ol>}
  </section>
}
