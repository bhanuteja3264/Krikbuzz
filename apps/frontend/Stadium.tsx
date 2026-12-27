function Floodlight({ x, y, size }: { x: number, y: number, size: number }) {
  return <g transform={`translate(${x} ${y}) scale(${size}) rotate(${x > 250 ? -12 : 12})`}>
    <path d="M-7 0 -14 220 H14 L7 0Z" fill="#092b40" stroke="#43819a" strokeWidth="2" />
    <rect x="-40" y="-19" width="80" height="38" rx="4" fill="#beddea" />
    {Array.from({ length: 32 }, (_, i) => <circle key={i} cx={i%8*10-35} cy={Math.floor(i/8)*9-13.5} r="4" fill="white"/>)}
    <circle r="107" fill="url(#glow)" />
  </g>
}

export function Stadium() {
  return <svg className="stadium" viewBox="0 0 500 680" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <radialGradient id="sky" cx=".65" cy=".76" r=".72">
        <stop stopColor="#287c92"/><stop offset=".47" stopColor="#0b4057"/><stop offset="1" stopColor="#081e33"/>
      </radialGradient>
      <radialGradient id="glow">
        <stop stopColor="white" stopOpacity=".85"/><stop offset=".32" stopColor="#a0efff" stopOpacity=".32"/><stop offset="1" stopColor="#7bcaff" stopOpacity="0"/>
      </radialGradient>
      <radialGradient id="ball" cx=".33" cy=".2" r=".84">
        <stop stopColor="#ff8d70"/><stop offset=".27" stopColor="#ff4a42"/><stop offset=".66" stopColor="#cf1730"/><stop offset=".9" stopColor="#771426"/><stop offset="1" stopColor="#f04d46"/>
      </radialGradient>
      <linearGradient id="grass" x2="0" y2="1">
        <stop stopColor="#53c993"/><stop offset=".45" stopColor="#19896c"/><stop offset="1" stopColor="#055b53"/>
      </linearGradient>
      <linearGradient id="trail" x2="1" y2="0">
        <stop stopColor="#46eeb5" stopOpacity="0"/><stop offset="1" stopColor="#71ffd1"/>
      </linearGradient>
      <pattern id="seats" width="49" height="18" patternUnits="userSpaceOnUse">
        {Array.from({ length: 24 }, (_, i) =>
          <circle key={i} cx={i*13%49} cy={i*i*7%17} r={i%3 === 1 ? 1.4 : .8}
            fill={['#f4d393','#86e1ea','#b8f1ff','#80ceff'][i%4]} opacity={.2+(i%7)/10} />)}
      </pattern>
    </defs>
    <rect width="500" height="680" fill="url(#sky)"/>
    {Array.from({ length: 65 }, (_, i) => <circle key={i} cx={i*83%500} cy={(i*i*3)%470} r={i%3*.45+.3} fill="#c5f8ff" opacity=".35"/>)}
    <path d="M0 386 350 559H0 M500 422 76 569H500" fill="#adedff" opacity=".06"/>
    <Floodlight x={44} y={390} size={.94}/><Floodlight x={452} y={436} size={.79}/>
    <Floodlight x={277} y={488} size={.45}/>
    <path d="M-20 441 Q250 590 520 459V680H-20Z" fill="#09233c" stroke="#77c4d0" strokeWidth="3"/>
    <path d="M-20 446 Q250 595 520 464V617H-20Z" fill="url(#seats)"/>
    {[0, 31].map(y => <g key={y} transform={'translate(0 '+ y +')'}>
      <path d="M-20 490 Q250 599 520 501" fill="none" stroke="#16495f" strokeWidth="11"/>
      <path d="M-20 485 Q250 594 520 496" fill="none" stroke="#76e5e0" strokeWidth="2"/>
    </g>)}
    <ellipse cx="250" cy="688" rx="496" ry="93" fill="url(#grass)" stroke="#c1ffde" strokeWidth="3"/>
    <path d="M230 596 0 649 V680H40L246 596H230M259 596 423 680H500V656L275 596Z" opacity=".12" fill="#073745"/>
    <ellipse cx="250" cy="689" rx="310" ry="77" stroke="#d9eeda" strokeWidth="1.4" fill="none"/>
    <path d="M239 624H261L290 672H210Z" fill="#dbbd82"/>
    <path d="M234 629H266 M211 664H289" stroke="white" strokeWidth="2"/>
    <path d="M73 524 Q164 437 339 363 M149 500 Q232 425 365 375 M91 469Q200 394 338 348" fill="none" stroke="url(#trail)" strokeWidth="2"/>
    <path d="M105 492 Q198 397 355 344L366 374 Q203 412 105 492" fill="url(#trail)" opacity=".42"/>
    <g transform="translate(357 348) rotate(35)">
      <circle r="63" fill="url(#ball)"/>
      <path d="M-63 0 Q0 -40 63 0" fill="none" stroke="#720f22" strokeWidth="4"/>
      {[-7,-3,3,7].map(y => <path key={y} d="M-62 0 Q0 -40 62 0" transform={`translate(0 ${y})`}
        fill="none" stroke="#ffe1c5" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 4"/>)}
    </g>
  </svg>
}

export function Brand() {
  return <aside className="brand">
    <Stadium />
    <div className="wordmark flex items-center gap-2">
      <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="17" fill="#64efbd"/>
        <path d="M5 29Q18 25 28 4 M9 32Q23 26 32 8" fill="none" stroke="#081e33" strokeWidth="2" strokeDasharray="3 2"/>
      </svg>
      Krikbuzz <span>LIVE</span>
    </div>
    <p className="slogan">Never miss<br/><em>a ball.</em></p>
  </aside>
}
