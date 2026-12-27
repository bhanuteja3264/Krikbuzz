import {useEffect,useState} from 'react'
import {playingXI} from '../../../packages/cricket/india-test'
import {fiveSquads,squads,overs,type Delivery} from '../../../packages/cricket/demo'
import {matches} from '../../../packages/cricket/matches'

export function MatchDetails({ball}:{ball:Delivery}){
  const {matchId,cycle,innings}=ball
  const {teams}=matches[matchId]
  const lineup=matchId==='five-over'?fiveSquads:squads
  const xi=matchId==='ind-nz-test'?Object.values(playingXI):lineup
  const [past,setPast]=useState<Delivery[]>([])
  useEffect(()=>{
    if(innings===1)return
    const controller=new AbortController()
    fetch('/api/matches/'+matchId+'/scorecard?cycle='+cycle,{signal:controller.signal})
      .then(async response=>{if(response.ok)setPast((await response.json()).innings??[])})
      .catch(()=>{})
    return ()=>controller.abort()
  },[matchId,cycle,innings])
  return <section className="test-card match-details">
    <h2 id="innings-scores">Innings scores</h2>
    {[...past.filter(b=>b.cycle===cycle && b.innings<innings),ball].map(b=>
      <div className="test-row" key={b.innings}>
        <span>{b.test?.side??teams[b.innings-1]} · Innings {b.innings}</span>
        <b>{b.state.runs}/{b.state.wickets}{b.test?.declared?' dec':''} ({overs(b.state.legalBalls)})</b>
      </div>)}
    <details><summary>Playing XIs</summary>
      <div className="test-lineups">{teams.map((team,i)=><div key={team}>
        <h3>{team}</h3><ol>{xi[i].map(name=><li key={name}>{name}</li>)}</ol>
      </div>)}</div>
    </details>
  </section>
}
