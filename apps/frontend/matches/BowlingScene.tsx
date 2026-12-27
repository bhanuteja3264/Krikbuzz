import { useLayoutEffect, useId, useRef } from 'react'
import { playDelivery } from './playDelivery'

function FastBowler() {
  const leg = (near:boolean) => <g data-part={near?'front':'back'}>
    <path d="M0 0L0 23" stroke={near?'#338bff':'#1652ba'} strokeWidth="13"/>
    <path d="M-4 0V23" stroke="#ffbe42" strokeWidth="2"/>
    <g transform="translate(0 23)">
      <g data-part={near?'shin':'calf'}>
        <path d="M0 0L0 20" stroke={near?'#196ee1':'#103787'} strokeWidth="10"/>
        <path fill="#f7fffa" d="M-5 18L5 18Q6 21 12 22L12 26H-6Z"/>
        <path d="M-6 26H12" stroke="#ff803c" strokeWidth="2"/>
      </g>
    </g>
  </g>
  const arm = (bowling:boolean) => <g transform="translate(0 -31)">
    <g data-part={bowling?'arm':'lead'}>
      <path d="M0 0V18" stroke={bowling?'#258fff':'#0c429f'} strokeWidth="11"/>
      <path d="M-5 14H5" stroke="#ffbb4a" strokeWidth="3"/>
      <g transform="translate(0 18)">
        <g data-part={bowling?'wrist':'elbow'}>
          <path d="M0 0V19" stroke={bowling?'#ee995a':'#bf623a'} strokeWidth="7"/>
          <path d="M-4 13H4" stroke="#fff" strokeWidth="4"/>
          <circle cy="20" r="5" fill="#ffa765"/>
          {bowling && <circle data-part="grip" cy="22" r="6" fill="#ff343b" stroke="white"/>}
        </g>
      </g>
    </g>
  </g>
  return <g className="fast-bowler" strokeLinecap="round">
    <ellipse data-part="shadow" rx="36" ry="4" fill="#381e40" opacity=".38"/>
    <g data-part="hips">
      {leg(false)}{leg(true)}
      <g data-part="body">
        {arm(false)}
        <path fill="#ffa463" d="M-5-30V-45H5V-30Z"/>
        <path fill="#1976eb" d="M-9 4Q-7-7-13-29Q-13-38 0-38L11-33L8 3Z"/>
        <path fill="#073991" d="M-10 3L-12-26L0-5L8-2V4Z"/>
        <path fill="#ff9e32" d="M-12-32Q-7-39 0-38L11-33V-27Z"/>
        <path fill="#ffb679" d="M-8-48Q-7-61 7-54L9-48L12-44L9-43Q10-35 0-39Z"/>
        <path fill="#081a34" d="M-8-41Q-17-56-6-58Q1-62 11-57L8-51L0-50L-1-45L-4-47L-4-42Z"/>
        <circle cx="5" cy="-47" r="1" fill="#182440"/>
        {arm(true)}
      </g>
    </g>
  </g>
}

export function BowlingScene({once=false,elapsed=0}:{once?:boolean,elapsed?:number}) {
  const id=useId()
  const scene=useRef<SVGSVGElement>(null)
  useLayoutEffect(()=>{
    const root=scene.current!
    const motion=matchMedia('(prefers-reduced-motion: no-preference)')
    let stop: (()=>void) | undefined
    const start=()=>{
      stop?.()
      stop=playDelivery(root, motion.matches, once, elapsed)
    }
    start()
    motion.addEventListener('change',start)
    return ()=>{stop?.();motion.removeEventListener('change',start)}
  },[once,elapsed])
  const paint=(name:string)=>'url(#'+id+name+')'
  return <svg className="bowling-lane" ref={scene} aria-hidden="true" viewBox="0 0 440 172">
    <defs>
      <linearGradient id={id+'sky'} x2="0" y2="1">
        <stop stopColor="#061531"/><stop offset=".56" stopColor="#16458b"/>
        <stop offset="1" stopColor="#f69979"/>
      </linearGradient>
      <linearGradient id={id+'turf'} x2="0" y2="1">
        <stop stopColor="#79db83"/><stop offset="1" stopColor="#04694b"/>
      </linearGradient>
      <radialGradient id={id+'glow'}>
        <stop stopColor="white"/><stop offset="1" stopColor="#68eaff" stopOpacity="0"/>
      </radialGradient>
      <pattern id={id+'crowd'} width="34" height="11" patternUnits="userSpaceOnUse">
        <rect width="34" height="11" fill="#112955"/>
        <path d="M1 3H5M11 8H15M25 3H29" stroke="#4976a5" strokeWidth="3"/>
        <path d="M6 8H8M19 3H21" stroke="#a2dbef" strokeWidth="2"/>
        <path d="M29 8H32M10 3H13" stroke="#ffbf60" strokeWidth="2"/>
      </pattern>
    </defs>
    <path fill={paint('sky')} d="M0 0H440V109H0Z"/>
    <path d="M0 24L166 85H248L440 18V33L286 91H163L0 41" fill="#96faff" opacity=".08"/>
    {[38,402].map(x=><g key={x} transform={'translate('+x+' 26) rotate('+(x<220?14:-14)+')'}>
      <path d="M0 0V56" stroke="#153462" strokeWidth="6"/>
      <circle r="56" fill={paint('glow')} opacity=".8"/>
      <path d="M-23-6H24M-23 1H24M-23 8H24" fill="none" stroke="#fff" strokeWidth="5" strokeDasharray="5 2"/>
    </g>)}
    <path fill={paint('crowd')} d="M0 54Q220 103 440 54V109H0Z"/>
    <path d="M0 52Q220 101 440 52" fill="none" stroke="#9bedff" strokeWidth="2"/>
    <path d="M0 74Q220 108 440 74" fill="none" stroke="#0b2051" strokeWidth="6"/>
    <path d="M0 74Q220 108 440 74" fill="none" stroke="#5788fd" strokeWidth="2" strokeDasharray="26 10"/>
    <path fill={paint('turf')} d="M0 103Q220 98 440 103V172H0Z"/>
    <path d="M0 110H440M0 165H440" stroke="#093" opacity=".3" strokeWidth="10"/>
    <path d="M27 121H396L435 152H5Z" fill="#e6b470"/>
    <path d="M23 128H405L425 145H11Z" fill="#f7d397"/>
    <path d="M132 121L123 152M333 121L344 152M368 121L381 152" stroke="white" strokeWidth="3"/>
    <FastBowler/>
    <ellipse cx="380" cy="139" rx="28" ry="4" fill="#775133" opacity=".35"/>
    <g transform="translate(375 138)">
      {[-12,0,12].map(x=><g key={x} transform={'translate('+x+' 0)'}>
        <g data-part={'stump'+x}>
          <rect x="-3.5" y="-54" width="7" height="54" rx="2" fill="#ffe998" stroke="#773e27"/>
          <path d="M0-33V-12" stroke="#dc3924" strokeWidth="6"/>
          <path d="M0-31V-15" stroke="white" strokeDasharray="2 2" strokeWidth="3"/>
        </g>
      </g>)}
      {[-6,6].map(x=><g key={x} transform={'translate('+x+' -55)'}>
        <path data-part={'bail'+x} d="M-7 0H7" stroke="#ff7630" strokeWidth="5" strokeLinecap="round"/>
      </g>)}
    </g>
    <g data-part="impact" fill="none" stroke="#fff8a5">
      <circle r="24" strokeWidth="3"/>
      <path d="M0-36V-61M0 36V57M-36 0H-55M36 0H61M26 26L42 42M-26-26L-39-39M26-26L45-45M-26 26L-42 42" strokeWidth="5" strokeLinecap="round"/>
    </g>
    <g data-part="flight">
      <path d="M-68 0L0-5V5Z" fill="#ffce5a" opacity=".75"/>
      <path d="M-49 0H-3" stroke="#fffdd5" strokeWidth="3"/>
      <g data-part="spin">
        <circle r="8" fill="#fa3337" stroke="white" strokeWidth="1.6"/>
        <path d="M-4-6Q4-1-3 7M0-7Q7 0 1 7" fill="none" stroke="white" strokeDasharray="2 1"/>
      </g>
    </g>
  </svg>
}
