import { useEffect, useState } from 'react'
import { BowlingScene } from './BowlingScene'
import { Supporters } from './Supporters'
import { RotateCcw } from 'lucide-react'
import './cricket-motion.css'
import './stadium.css'

export function BowlingLoader({ready,label='Loading scorecard…'}:{ready:boolean,label?:string}) {
  const [firstVisit]=useState(()=>!document.cookie.split('; ').includes('kb-cheer=seen'))
  const [started]=useState(()=>performance.now())
  if(ready)return firstVisit?<Welcome started={started}/>:null
  return <div className="bowling-loader" role="status">
    <BowlingScene/>
    <span className="loader-track" aria-hidden="true"><i/></span>
    <span>{label}</span>
  </div>
}

export function ReplayIntro(){
  const [play,setPlay]=useState(0)
  return <>
    <button className="replay-intro" type="button" onClick={()=>setPlay(n=>n+1)}>
      <RotateCcw size={14} aria-hidden="true"/> Replay intro
    </button>
    {play>0 && <Welcome key={play}/>}
  </>
}

function Welcome({started}:{started?:number}) {
  // Finish the loader's first delivery in the corner without holding back the score.
  const [elapsed]=useState(()=>started===undefined?0:performance.now()-started)
  const [wait]=useState(()=>matchMedia('(prefers-reduced-motion: no-preference)').matches
    ? Math.max(0,1640-elapsed):0)
  const [show,setShow]=useState(true)
  useEffect(()=>{
    if(!show)return
    document.cookie='kb-cheer=seen; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')
    const dismiss=()=>setShow(false)
    const timer=setTimeout(dismiss,wait+2250)
    window.addEventListener('pointerdown',dismiss)
    window.addEventListener('keydown',dismiss)
    return ()=>{
      clearTimeout(timer)
      window.removeEventListener('pointerdown',dismiss)
      window.removeEventListener('keydown',dismiss)
    }
  },[wait,show])
  if(!show)return null
  return <aside className={'crowd-welcome'+(wait?' with-delivery':'')} aria-hidden="true"
    style={{'--wait':wait+'ms'} as React.CSSProperties}>
    <BowlingScene once elapsed={elapsed}/>
    <Supporters/>
    <b>Come on, team!</b>
  </aside>
}

export const stickers=[
  {mark:'6',label:'Six',caption:'MAX!',shape:'six'},
  {mark:'4',label:'Four',caption:'BOUNDARY',shape:'four'},
  {mark:'W',label:'Wicket',caption:'BOWLED!',shape:'wicket'},
  {mark:'Nb',label:'No-ball',caption:'EXTRA',shape:'noball'},
  {mark:'Wd',label:'Wide',caption:'EXTRA',shape:'wide'},
] as const
export function StickerTray({onPick}:{onPick:(value:string)=>void}) {
  return <div className="sticker-tray" role="group" aria-label="Attach a cricket sticker">
    <span className="sticker-hint">Quick stickers</span>
    {stickers.map(sticker=><button key={sticker.mark} type="button" aria-label={'Attach '+sticker.label+' sticker'} onClick={()=>onPick('['+sticker.mark+']')}>
      <StickerArt sticker={sticker}/><span className="sticker-label">{sticker.label}</span>
    </button>)}
  </div>
}
function StickerArt({sticker}:{sticker:typeof stickers[number]}) {
  return <span className={'sticker-art sticker-'+sticker.shape} aria-hidden="true">
    <small>{sticker.caption}</small><b>{sticker.mark}</b>
  </span>
}
export function MessageStickers({text}:{text:string}) {
  return <>{text.split(/(\[(?:6|4|W|Nb|Wd)\])/).map((part,i)=>{
    const sticker=stickers.find(item=>part==='['+item.mark+']')
    return sticker?<strong className={'chat-sticker sticker-art sticker-'+sticker.shape} key={i} role="img" aria-label={sticker.label+' sticker'}>
      <small aria-hidden="true">{sticker.caption}</small><b aria-hidden="true">{sticker.mark}</b>
    </strong>:part
  })}</>
}
