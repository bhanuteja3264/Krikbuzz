import {useEffect,useState} from 'react'
import {ArrowRight, ChevronRight, RefreshCw} from 'lucide-react'
import {isMatch,matches,type MatchId} from '../../../packages/cricket/matches'
import {overs,type Delivery} from '../../../packages/cricket/demo'
import {BowlingLoader} from './CricketMotion'
import {ResumeTime} from './ResumeTime'
import './matches.css'

type Fixture={id:MatchId,latest:Delivery|null}
const order:MatchId[]=['ind-nz-test','five-over','coast-cup']
const badges:Partial<Record<MatchId,string[]>>={
  'ind-nz-test':['IND','NZ'],
  'five-over':['BLR','HYD'],
  'coast-cup':['MUM','CHE'],
}
function MatchCard({fixture:{id,latest}}:{fixture:Fixture}){
  const {teams,format}=matches[id]
  const test=latest?.test
  const state=latest?.state
  const side=test?.side??teams[(latest?.innings??1)-1]
  const status=latest?.matchId!=='ind-nz-test'&&state?.done?'Innings break':test?.result?'Final':test?.interval||(!state?'Starting':'Live')
  const result=test?.result??(state?.done && state.innings===2 && !test ?
    state.runs===state.target!-1?'Match tied':teams[state.runs>=state.target!?1:0]+' win':null)
  return <a href={'/matches/'+id} className={'fixture fixture-'+id}>
    <div className="fixture-top">
      <span>{format}{test?' · Day '+test.day:''}</span>
      <b>{result?'Final':status}</b>
    </div>
    {teams.map((name,index)=><div key={name} className="fixture-team">
      <span aria-hidden="true">{badges[id]?.[index]}</span>
      <strong>{name}</strong>
      {state && side===name && <b>{state.runs}/{state.wickets} <small>({overs(state.legalBalls)})</small></b>}
    </div>)}
    <div className="fixture-foot"><span>{result||(!state?'Waiting for play':state.target?
      (state.target-state.runs)+' runs needed':state.done?'Innings complete':'Innings '+state.innings+' · '+side+' batting')}
      <ResumeTime ball={latest}/></span>
      <ChevronRight size={20} aria-hidden="true"/>
    </div>
  </a>
}

export function MatchesPage(){
  const [signedIn,setSignedIn]=useState(false)
  const [fixtures,setFixtures]=useState<Fixture[]>()
  const [failed,setFailed]=useState(false)
  const [filter,setFilter]=useState('All')
  useEffect(()=>{
    document.title='Matches · Krikbuzz Live'
    if('serviceWorker' in navigator)void navigator.serviceWorker.register('/match-worker.js').catch(()=>{})
    const controller=new AbortController()
    void fetch('/api/auth/refresh',{method:'POST',signal:controller.signal})
      .then(async response=>{if(response.ok && (await response.json()).token)setSignedIn(true)})
      .catch(()=>{})
    let timer:ReturnType<typeof setTimeout>
    const streams=new Map<MatchId,WebSocket>()
    function follow({id,latest}:Fixture){
      if(latest?.test?.result)return
      const url=new URL('/ws',location.href)
      url.protocol=location.protocol==='https:'?'wss:':'ws:'
      url.search=new URLSearchParams({matchId:id,since:String(latest?.seq??0)}).toString()
      const stream=new WebSocket(url)
      streams.set(id,stream)
      let cursor=latest?.seq??0
      stream.onmessage=event=>{
        if(streams.get(id)!==stream)return
        let ball:Delivery
        try {ball=JSON.parse(event.data)}catch{stream.close();return}
        if(ball.type!=='ball'||ball.matchId!==id||ball.seq<=cursor)return
        if(ball.seq!==cursor+1){stream.close();return}
        cursor=ball.seq
        setFixtures(list=>list?.map(f=>f.id===id?{id,latest:ball}:f))
      }
      stream.onclose=()=>{
        if(controller.signal.aborted||streams.get(id)!==stream)return
        for(const socket of streams.values())socket.close()
        streams.clear()
        setFailed(true)
        timer=setTimeout(refresh,2000)
      }
    }
    async function refresh(){
      try{
        const res=await fetch('/api/matches',{signal:controller.signal,cache:'no-store'})
        if(!res.ok)throw Error()
        const data=await res.json()
        if(controller.signal.aborted)return
        const list:Fixture[]=data.matches.filter((entry:Fixture)=>isMatch(entry.id)&&order.includes(entry.id))
        setFixtures(list.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)))
        setFailed(false)
        list.forEach(follow)
        return
      }catch{if(!controller.signal.aborted)setFailed(true)}
      if(!controller.signal.aborted)timer=setTimeout(refresh,4000)
    }
    void refresh()
    return ()=>{
      controller.abort()
      clearTimeout(timer)
      for(const socket of streams.values())socket.close()
    }
  },[])
  const visible=fixtures?.filter(({id})=>filter==='All'||matches[id].format===filter)
  return <div className="match-backdrop"><main className="fixture-list">
    <header><strong>Krikbuzz Live</strong><a href="/">{signedIn?'My account':'Sign in'} <ArrowRight size={16} aria-hidden="true"/></a></header>
    <div className="matches-title">
      <h1>Matches</h1>
      <button type="button" onClick={()=>location.reload()}><RefreshCw size={16} aria-hidden="true"/> Refresh</button>
    </div>
    <p>Simulated cricket · Choose a match to follow live</p>
    <div role="group" aria-label="Filter matches" className="fixture-filters">
      {['All','Test','5 overs'].map(label=><button type="button" key={label} aria-pressed={label===filter} onClick={()=>setFilter(label)}>{label}</button>)}
    </div>
    {failed&&<p role="status">Scores delayed. Trying again…</p>}
    <BowlingLoader ready={!!fixtures||failed}/>
    <div className="fixture-grid">{visible?.map(fixture=><MatchCard key={fixture.id} fixture={fixture}/>)}</div>
    {visible?.length===0&&<p>No matches in this format yet.</p>}
  </main></div>
}
