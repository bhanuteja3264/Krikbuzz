const matchId=location.pathname.split('/').pop()
document.querySelector('a').href=location.pathname
const fixtures={'ind-nz-test':'India v New Zealand','five-over':'Bengaluru v Hyderabad','coast-cup':'Mumbai v Chennai',demo:'Competition simulator'}
if(matchId==='matches'){
  document.querySelector('#detail').textContent='Offline. Choose a match to open its last saved score.'
  for(const [id,name] of Object.entries(fixtures)){
    if(id==='demo')continue
    const p=document.createElement('p')
    const link=document.createElement('a')
    link.href='/matches/'+id
    link.textContent=name
    p.append(link)
    document.querySelector('main').append(p)
  }
} else fetch(matchId==='demo'?'/saved-score':'/saved-score/'+matchId).then(r => r.json()).then(ball => {
  document.querySelector('main p').textContent=fixtures[matchId]+' · Simulation'
  const state = ball.state
  document.querySelector('#score').textContent = state.runs + '/' + state.wickets
  document.querySelector('#detail').textContent = 'Match ' + ball.cycle + ' · Innings ' + ball.innings + ' · ' + Math.floor(state.legalBalls/6) + '.' + (state.legalBalls%6) + ' overs. Last delivery at ' + new Date(ball.at).toLocaleString() + '. ' + ball.commentary
}).catch(() => { document.querySelector('#detail').textContent = 'Open the match online once to save a score.' })
// An online event can fire during an offline navigation. Confirm reachability
// before reloading so a fixture selection cannot be interrupted.
window.addEventListener('online', async () => {
  try {
    const response=await fetch('/api/health',{cache:'no-store'})
    if(response.ok && (await response.json()).status==='ok') location.reload()
  } catch { /* Keep the local score visible. */ }
})
