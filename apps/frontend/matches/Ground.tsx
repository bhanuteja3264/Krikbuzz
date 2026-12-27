import {useState} from 'react'
import {RotateCcw} from 'lucide-react'
import type {Delivery} from '../../../packages/cricket/demo'
import './ground.css'

// A normalized batter's view. Coordinates are on the boundary ellipse,
// with the striker at the lower crease and the bowler at the top.
const targets:Record<string,[number,number]>={
  'fine leg':[107,234], 'square leg':[34,150],midwicket:[42,86],
  'mid-on':[116,26],'long-on':[124,23],straight:[180,14],
  'long-off':[237,23],'extra cover':[289,50],cover:[318,86],
  point:[327,150],'backward point':[303,194],third:[259,231],
  pitch:[180,134],stumps:[180,159],'outside off':[193,182],'down leg':[168,182],
}
const fielders=[[125,61],[94,96],[57,154],[102,198],[177,180],[200,175],[274,153],[286,93],[230,49]]
function Fielder({x,y,kit='#fff'}:{x:number,y:number,kit?:string}){
  return <g transform={'translate('+x+' '+y+')'}>
    <ellipse cy="4" cx="2" rx="6" ry="2" fill="#032c29" opacity=".48"/>
    <rect x="-4" y="-3" width="8" height="7" rx="2" fill={kit}/>
    <circle cy="-4" r="3" fill="#112b3c" stroke="white" strokeWidth=".7"/>
  </g>
}

export function Ground({ball,live}:{ball:Delivery,live:boolean}){
  const [replay,setReplay]=useState(0)
  const zone=ball.play?.zone
  if(!zone || !targets[zone])return null
  const [x,y]=targets[zone]
  const keeper=['Wd','W','B'].includes(ball.outcome)
  const end=keeper||zone==='pitch'?1:ball.outcome==='6'?1.09:
    ball.outcome==='4'?1:ball.outcome==='3'?.97:ball.outcome==='2'?.84:ball.outcome==='0'||ball.outcome==='Nb'?.42:.66
  const dx=(x-180)*end,dy=(y-158)*end
  const trail='M180 158 Q'+(180+dx*.46)+' '+(158+dy*.5-(ball.outcome==='6'?34:0))+' '+(180+dx)+' '+(158+dy)
  const side=x<155?'Leg side':x>205?'Off side':x===180?'Straight':x<180?'Leg side':'Off side'
  const label=side+' · '+zone
  return <section className="ground" aria-label="Delivery replay">
    <div className="ground-head"><h2>Shot map</h2>
      <button type="button" onClick={()=>setReplay(v=>v+1)}><RotateCcw size={14} aria-hidden="true"/>Replay ball</button>
    </div>
    <svg viewBox="0 0 360 268" role="img" aria-label={label}>
      <defs>
        <pattern id="grass" width="32" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(-23)">
          <rect width="32" height="32" fill="#16815b"/><rect width="16" height="32" fill="#1a9062"/>
        </pattern>
        <radialGradient id="shade"><stop stopColor="#88ff83" stopOpacity=".28"/><stop offset="1" stopColor="#003424" stopOpacity=".28"/></radialGradient>
      </defs>
      <ellipse cx="180" cy="132" rx="166" ry="127" fill="#174c48" stroke="#436e69" strokeWidth="5" strokeDasharray="1 4"/>
      <ellipse cx="180" cy="132" rx="154" ry="119" fill="url(#grass)" stroke="#c7ffe5" strokeWidth="2"/>
      <ellipse cx="180" cy="132" rx="154" ry="119" fill="url(#shade)"/>
      <rect x="105" y="54" width="150" height="157" rx="73" fill="none" stroke="#d1ffe2" opacity=".65" strokeDasharray="3 5"/>
      <path d="M180 16V248" stroke="#fff" opacity=".18" strokeDasharray="4 5"/>
      <rect x="170" y="95" width="20" height="73" rx="1" fill="#d8b77b"/>
      <path d="M170 101H190M170 108H190M170 155H190M170 162H190" stroke="#fff" strokeWidth="1.5"/>
      <g textAnchor="middle" fill="#e3ffd3" fontWeight="850" fontSize="10" letterSpacing="1.4">
        <text x="93" y="132">LEG SIDE</text><text x="266" y="132">OFF SIDE</text>
      </g>
      {fielders.map(([x,y])=><Fielder key={x} x={x} y={y}/>)}
      <Fielder x={180} y={95}/><Fielder x={186} y={112} kit="#4dd9ff"/><Fielder x={174} y={157} kit="#4dd9ff"/>
      <path d="M180 97V158" stroke="#fff" opacity=".65" strokeDasharray="3 3"/>
      <g key={replay} className={live||replay?'ball-in-play':''}>
        <path className="shot-line" pathLength="1" d={trail} fill="none" stroke="#ffeb66" strokeWidth="2.6" strokeLinecap="round"/>
        <g className="ball-end" transform={'translate('+(180+dx)+' '+(158+dy)+')'}>
          <circle className="landing" r="9" fill="none" stroke="#fff593" strokeWidth="1.6"/>
          <circle r="4.7" fill="#ff403a" stroke="white" strokeWidth="1.7"/>
        </g>
        <circle className="shot-ball" r="4.6" fill="#ff403a" stroke="white" strokeWidth="1.8"
          style={{offsetPath:'path("M180 97 L180 158 '+trail.slice(9)+'")'}}/>
      </g>
    </svg>
    <p>{label}</p>
  </section>
}
