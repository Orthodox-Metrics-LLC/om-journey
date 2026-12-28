import { useId } from 'react'

// The hills fade into the season banner so that its title can reflow independently.
export function WinterChapel() {
  const id = useId()
  const star = id + '-star', fir = id + '-fir', sky = id + '-sky', dome = id + '-dome'
  return <svg aria-hidden="true" className="season-chapel" viewBox="0 0 480 200" preserveAspectRatio="xMaxYMax meet">
    <defs>
      <linearGradient id={sky} x1="0" y1=".5" x2="1" y2=".5">
        <stop stopColor="#142d4a" stopOpacity="0"/><stop offset="1" stopColor="#377197"/>
      </linearGradient>
      <linearGradient id={dome} x1="0" x2="1">
        <stop stopColor="#e3ab5a"/><stop offset=".45" stopColor="#ffdf96"/><stop offset="1" stopColor="#b57b43"/>
      </linearGradient>
      <path id={star} d="M0-9 1.4-1.6 7 0 1.4 1.5 0 9 -1.2 1.6 -7 0 -1.2-1.6Z"/>
      <g id={fir}>
        <path d="M-3 2V-15H3V2ZM0-79 13-48 8-50 18-29 12-30 24-7Q0-1-24-7L-12-31-18-29-8-50-13-48Z"/>
        <path d="M0-79-4-59 4-61-6-54-13-48ZM-9-48-13-35-5-39-18-29ZM-13-28-17-15-7-17-24-7Z" fill="#b8d7df" opacity=".78"/>
      </g>
    </defs>
    <path d="M0 0H480V200H0Z" fill={'url(#'+sky+')'}/>
    <g fill="#ffdc93">
      <circle cx="196" cy="51" r="21" opacity=".1"/>
      <use href={'#'+star} transform="translate(196 51) scale(2.5 3.7)"/>
      <use href={'#'+star} transform="translate(196 51) rotate(45) scale(1.7)"/>
      {[[93,70],[138,28],[181,102],[233,84],[261,24],[371,37],[441,70],[410,18]].map(([x,y]) =>
        <use key={x} href={'#'+star} transform={'translate('+x+' '+y+') scale(.7)'}/>)}
    </g>
    <g fill="#d8f4ff">{Array.from({length:50},(_,i) =>
      <circle key={i} cx={81 + i*89%392} cy={6 + i*i*11%126} r={i%3 === 0 ? 1.2 : .6}/>)}</g>
    <path d="M18 190 137 107 169 126 246 85 342 148 432 94 480 122V200H18" fill="#547996"/>
    <path d="M178 122 246 85 301 122 249 102 252 109 230 103ZM376 128 432 94 477 121 437 109 441 114 428 110" fill="#d4e9ef"/>
    <path d="M65 175Q200 117 275 131T480 115V200H70Z" fill="#315d75"/>
    <path d="M20 200Q234 136 376 146L480 160V200Z" fill="#aacbd9"/>
    <g fill="#21425a">
      {[[122,176,.55],[144,173,.78],[164,169,.59],[212,157,.45],[394,149,.93],[419,150,.67],[471,148,1.12]].map(([x,y,n]) =>
        <use key={x} href={'#'+fir} transform={'translate('+x+' '+y+') scale('+n+')'}/>)}
    </g>
    <g transform="translate(313 157)">
      <path d="M0-126V-95M-7-118H7M-5-123H5M-4-111 4-114" fill="none" stroke="#ffe2a0" strokeWidth="2.2"/>
      <path d="M-23-67Q-22-94 0-101Q22-93 23-67Z" fill={'url(#'+dome+')'}/>
      <path d="M0-100Q-10-87-9-68M0-100Q9-85 9-68" stroke="#ae7736" opacity=".6" fill="none"/>
      <path fill="#f5deb0" d="M-23-69H23V-27H-23Z"/>
      <path fill="#c79463" d="M10-69H23V-27H10Z"/>
      <path d="M-26-67H26" stroke="#744134" strokeWidth="4"/>
      {[-15,0,15].map(x => <path key={x} d="M-3-47V-58A3 3 0 0 1 3-58V-47Z" transform={'translate('+x+')'} fill="#ffe894" stroke="#77422b" strokeWidth="2"/>)}
      <path d="M-60 1V-28H-40V-35H9V-24H51V1" fill="#fae5bb"/>
      <path d="M9 1V-36L31-52 53-35V1" fill="#c99971"/>
      <path d="M-67-27 -40-43H-30L-12-55H31L60-30H9L-12-44-33-27Z" fill="#7d4341"/>
      <path d="M-67-27 -40-43H-30L-12-55H31L43-44H-8L-30-38-40-36Z" fill="#f5fbfa"/>
      {[-48,-26,3,20,37].map(x => <path key={x} d="M-3-8V-18A3 3 0 0 1 3-18V-8Z" transform={'translate('+x+')'} fill="#ffdb70" stroke="#935035" strokeWidth="2.4"/>)}
      <path d="M-18 1V-17A7 7 0 0 1-4-17V1Z" fill="#714439" stroke="#a26449" strokeWidth="2"/>
    </g>
    <path d="M0 200Q237 140 388 163L480 157V200Z" fill="#e6f0ef"/>
    <path d="M302 157Q240 177 291 180T324 200H369Q389 177 304 174T304 157" fill="#adcbd9"/>
    <path d="M0 200Q134 143 297 200M323 200Q405 150 480 168V200Z" fill="#6992ae"/>
    <g fill="#103449">
      <use href={'#'+fir} transform="translate(397 187) scale(1.06)"/>
      <use href={'#'+fir} transform="translate(450 201) scale(1.55)"/>
      <use href={'#'+fir} transform="translate(194 191) scale(.81)"/>
    </g>
  </svg>
}
