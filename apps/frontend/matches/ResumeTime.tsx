import type {Delivery} from '../../../packages/cricket/demo'

const inIndia = new Intl.DateTimeFormat('en-IN', {
  timeZone:'Asia/Kolkata', day:'numeric', month:'short',
  hour:'numeric', minute:'2-digit', second:'2-digit', hour12:true,
})

export function ResumeTime({ball}:{ball?:Delivery|null}) {
  if (!ball?.nextAt || ball.test?.result || !(ball.test?.interval || ball.state.done)) return null
  const label = ball.test?.interval==='Stumps' ? 'Day '+(ball.test.day+1) :
    !ball.test && ball.innings===2 ? 'Next match' : 'Play resumes'
  return <span className="resume-time">{label} · <time dateTime={new Date(ball.nextAt).toISOString()}>
    {inIndia.format(ball.nextAt)} IST
  </time></span>
}
