function Supporter({shirt,skin,hair,style}:{shirt:string,skin:string,hair:string,style:'cap'|'curls'|'bun'}) {
  return <g className={'fan '+style}>
    {style==='bun' && <circle cy="-49" r="13" fill={hair}/>}
    {style==='curls' && [-17,0,17].map(x=><circle key={x} cx={x} cy={x?-34:-44} r="14" fill={hair}/>)}
    {[-1,1].map(side=><g key={side} transform={'scale('+side+' 1)'}>
      <g className="raised-arm">
        <path d="M14 18L41-7L48-40" stroke={skin} strokeWidth="12" strokeLinecap="round" fill="none"/>
        <path d="M13 19L33 1" stroke={shirt} strokeWidth="20"/>
        <path d="M21 9L33 21" stroke="#fff" strokeWidth="4"/>
        <path d="M39-24L51-22" stroke="#ffbb2e" strokeWidth="6"/>
        <path fill={skin} d="M42-35L37-47Q37-51 42-49L44-46L45-56Q48-59 50-56L58-51L54-38L51-34Z"/>
      </g>
    </g>)}
    <path fill={shirt} d="M-24 49L-26 10Q-23 1 0-2Q23 1 26 10L24 49Z"/>
    <path d="M-22 32L0 42L22 32M-19 27L0 35L19 27" stroke="white" opacity=".5" fill="none"/>
    <path d="M-10 0L0 9L10 0" stroke="#fff" strokeWidth="4" fill="none"/>
    <circle cy="-24" r="25" fill={hair}/>
    <path d="M-21-30Q-11-28 0-38Q8-31 21-30V-18C21 10-21 10-21-18Z" fill={skin}/>
    {style==='cap' && <path d="M-26-30Q-25-60 2-53Q18-51 24-39L36-35Q39-31 34-30Z" fill={shirt}/>}
    <path d="M-14-19Q-10-26-6-19M6-19Q10-26 14-19" stroke="#201932" strokeWidth="3.5" strokeLinecap="round" fill="none"/>
    <path d="M-9-14H9C8 0-8 0-9-14" fill="#501434"/>
    <path d="M-8-14H8L6-11H-6Z" fill="#fff"/>
    <path d="M-19-14L-14-11M19-14L14-11" stroke="#ffef94" strokeWidth="3"/>
  </g>
}

export function Supporters(){
  return <svg className="crowd" viewBox="0 0 440 172" aria-hidden="true">
    <path d="M0 90Q220 14 440 90V172H0Z" fill="#061836" opacity=".68"/>
    <g transform="translate(115 147) rotate(-11)"><Supporter shirt="#fa713d" skin="#db804f" hair="#281632" style="bun"/></g>
    <g transform="translate(323 149) rotate(12)"><Supporter shirt="#2bc695" skin="#9d563c" hair="#160f25" style="curls"/></g>
    <g transform="translate(220 132)"><Supporter shirt="#307eff" skin="#ffb674" hair="#111835" style="cap"/></g>
    {[46,390].map((x,i)=><g key={x} transform={'translate('+x+' 79) rotate('+(i?14:-14)+')'}>
      <rect width="46" height="50" x="-23" y="-25" rx="6" fill={i?'#fcdf4b':'#ecfff5'} stroke="#102543" strokeWidth="3"/>
      <text fontSize="42" fontWeight="950" y="15" textAnchor="middle" fill="#11244b">{i?6:4}</text>
    </g>)}
    {Array.from({length:22},(_,i)=><g key={i} transform={'translate('+(12+i*20)+' '+(10+(37*i)%40)+')'}>
      <rect className="confetti" width="6" height="12" fill={['#ff5f43','#ffe458','#60faff','#fff'][i%4]} style={{animationDelay:-(i%7)*.13+'s'}}/>
    </g>)}
  </svg>
}
