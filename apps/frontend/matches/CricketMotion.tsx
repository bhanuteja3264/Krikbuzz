import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { BowlingScene } from './BowlingScene'
import { Supporters } from './Supporters'
import './cricket-motion.css'
import './stadium.css'

function openingVisit() {
  const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if(navigation?.type==='reload')return true
  if(navigation?.type==='back_forward')return false
  return !document.referrer || new URL(document.referrer).origin!==location.origin
}

export function BowlingLoader({ready,label='Loading scorecard…'}:{ready:boolean,label?:string}) {
  const [opening,setOpening]=useState(()=>openingVisit()?1:0)

  useEffect(()=>{
    // Installed apps can return from the launcher without a new document.
    if(!matchMedia('(display-mode: standalone)').matches &&
      !(navigator as Navigator & {standalone?:boolean}).standalone)return
    let awayAt:number|undefined
    function resume(){
      if(document.hidden)awayAt=Date.now()
      else if(awayAt!==undefined){
        if(Date.now()-awayAt>=15_000)setOpening(n=>n+1)
        awayAt=undefined
      }
    }
    document.addEventListener('visibilitychange',resume)
    return ()=>document.removeEventListener('visibilitychange',resume)
  },[])

  useEffect(()=>{
    if(!opening)return
    const dismiss=()=>setOpening(0)
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer=setTimeout(dismiss,reduced?700:3300)
    window.addEventListener('keydown',dismiss)
    return ()=>{
      clearTimeout(timer)
      window.removeEventListener('keydown',dismiss)
    }
  },[opening])

  if(!opening)return ready?null:<span role="status">{label}</span>
  return createPortal(
    <button type="button" className="bowling-loader" aria-label="Skip intro" onClick={()=>setOpening(0)}>
      <span className="intro-title">Krikbuzz <em>Live</em></span>
      <span className="crowd-welcome" aria-hidden="true">
        <BowlingScene once/>
        <Supporters/>
        <b>Come on, team!</b>
      </span>
      <span className="intro-footer">
        <span className="loader-track" aria-hidden="true"><i/></span>
        Tap to skip
      </span>
    </button>,document.body,opening)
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
function StickerArt({sticker,attached=false}:{sticker:typeof stickers[number],attached?:boolean}) {
  return <span className={(attached?'chat-sticker ':'')+'sticker-art sticker-'+sticker.shape}
    role="img" aria-label={sticker.label+' sticker'} aria-hidden={!attached}>
    <small aria-hidden="true">{sticker.caption}</small><b aria-hidden="true">{sticker.mark}</b>
  </span>
}
export function MessageStickers({text}:{text:string}) {
  return <>{text.split(/(\[(?:6|4|W|Nb|Wd)\])/).map((part,i)=>{
    const sticker=stickers.find(item=>part==='['+item.mark+']')
    return sticker?<StickerArt key={i} sticker={sticker} attached/>:part
  })}</>
}
