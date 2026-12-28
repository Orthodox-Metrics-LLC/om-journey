import { useId } from 'react'

// A small, theme-aware parish panorama. Local IDs keep the artwork reusable.
export default function ParishLandscape() {
  const id = useId()
  const ref = (key: string) => 'url(#' + id + key + ')'
  const trees = (points: number[][]) => points.map(([x, y, s], index) =>
    <use key={index} href={'#' + id + 'tree'} transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'} />)
  return <svg aria-hidden="true" className="parish-landscape" viewBox="0 0 660 236" preserveAspectRatio="xMaxYMax meet">
    <defs>
      <linearGradient id={id + 'far'} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--ridge)" /><stop offset="1" stopColor="var(--sky)" />
      </linearGradient>
      <linearGradient id={id + 'gilt'}>
        <stop stopColor="#ba742b"/><stop offset=".29" stopColor="#ffcf62"/><stop offset=".45" stopColor="#ffe3a1"/>
        <stop offset=".64" stopColor="#dda03a"/><stop offset="1" stopColor="#a46530"/>
      </linearGradient>
      <linearGradient id={id + 'lake'} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--water)"/><stop offset="1" stopColor="var(--ridge)"/>
      </linearGradient>
      <g id={id + 'tree'}>
        <path fill="var(--pine)" d="M-1 1v-11C-10-16-5-50 0-62 3-51 10-24 4-13L1-9V1Z"/>
        <path fill="var(--pineLight)" d="M0-62Q-1-41 0-12C-7-17-5-40 0-62Z"/>
      </g>
      <g id={id + 'cross'} stroke="var(--ink)" strokeWidth="1.55" strokeLinecap="round">
        <path d="M0 1v-17m-4.5 6h9m-7-4h5M-3-6l6 2"/>
        <circle cy="-1" r="1.2" fill="currentColor"/>
      </g>
      <path id={id + 'window'} d="M0 0v-13q3-8 6 0V0Z" fill="var(--pane)" />
      <pattern id={id + 'tiles'} width="6" height="4" patternUnits="userSpaceOnUse">
        <path d="M0 0q3 5 6 0" fill="none" stroke="#752d18" strokeOpacity=".25" strokeWidth=".8"/>
      </pattern>
    </defs>
    <circle cx="307" cy="113" r="81" fill="var(--sun)" opacity=".11"/>
    <circle cx="307" cy="113" r="67" fill="var(--sun)" opacity=".24"/>
    <circle cx="307" cy="113" r="53" fill="var(--sun)"/>
    <g stroke="var(--sun)" strokeWidth="1" opacity=".6">
      {Array.from({length: 21}, (_, i) => <path key={i} transform={'rotate(' + (i * 7 - 81) + ' 307 113)'} d={'M307 30v-' + (i % 3 === 0 ? 13 : 6)}/>)}
    </g>
    <g fill="var(--cloud)" opacity=".8">
      <path d="M85 105h182l-50-4q-10-12-27-9c-12-18-50-4-49 6l-17 2-6 3Z"/>
      <path d="M501 66h155l-17-4-15-1q-9-13-23-7-20-23-45 1-15-5-23 7Z"/>
      <path d="M198 125h130l-23-3-11-2q-9-6-21-3l-45 6Z"/>
    </g>
    <path fill={ref('far')} d="m0 161 65-18 31-3 58-17 51 17 25-3 77 19 118-22 38 3 74-10 47-26 25 5 51-19v99H0Z"/>
    <path fill="var(--ridge)" d="M0 170q68-26 113-17 48-25 98-6l87 20 69-6 41-4 106-9 58-14 35-10 53-19v82H0Z"/>
    <path fill={ref('lake')} d="M0 172h660v64H0Z"/>
    <path fill="var(--sun)" opacity=".67" d="M260 174h83l-46 3 35 2-23 2 13 1-47 2 16-4-21-1 27-3ZM292 189h26l-22 2Zm-95-7h43l-35 1Z"/>
    <path d="m128 195 92-1m29-6h-34m48 5h37m-205 10h55m138-5h-23" stroke="var(--cloud)" strokeWidth="1.5"/>
    <g fill="none" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round">
      <path d="M172 58q8-1 12 5 2-9 11-12m9 23q6 0 9 5 2-7 9-9m-72 7q4-1 7 2 1-5 7-7"/>
    </g>
    <path fill="var(--mid)" d="M0 148q72-1 121 19l103 9-128 3-96 24Zm298 36q46-7 69-24l57 8 82-19 90 1 64-23v77Z"/>
    <path fill="var(--land)" d="M188 236Q318 179 425 180q106-13 235-55v111Z"/>
    {trees([[356,184,.85],[367,185,1.1],[380,188,.7],[390,188,1.44],[400,180,.95],[524,182,1.42],[536,180,1],[587,166,1.4],[600,176,1.65],[626,178,1.08]])}
    <g stroke="var(--ink)" strokeWidth=".8" strokeLinejoin="round">
      <path fill="var(--shade)" d="M488 131h54v49h-54z"/>
      <path fill="var(--roof)" d="M481 129h55l10 10h-64z"/>
      <path fill="var(--wall)" d="M441 125h63v59h-63z"/>
      <path fill="var(--shade)" d="M482 125h24v60h-24z"/>
      <path fill="var(--wall)" d="M430 126V86l9-8h37l10 9v39Z"/>
      <path fill="var(--shade)" d="M468 85h18v41h-18z"/>
      {[434,445,457,470,479].map(x => <use href={'#'+id+'window'} key={x} x={x} y="111"/>)}
      <use href={'#'+id+'cross'} x="458" y="45"/>
      <path fill={ref('gilt')} d="M426 86c-1-27 24-25 32-42 9 17 33 15 32 42Z"/>
      <path fill="none" stroke="#995821" opacity=".55" d="M458 45q-17 19-16 40m16-40q17 19 16 40m-16-40v40"/>
      <path fill="var(--roof)" d="M425 84h66v5h-66zM398 135l33-24h47l35 25Z"/>
      <path fill={ref('tiles')} d="M398 135l33-24h47l35 25Z"/>
      <path fill="var(--wall)" d="M402 135h105v49H402z"/>
      <path fill="var(--shade)" d="M473 135h34v49h-34z"/>
      <path fill="var(--wall)" d="M412 185v-42c0-37 53-37 53 0v42Z"/>
      <path fill="none" stroke="var(--roof)" strokeWidth="5" d="M410 144c0-42 57-42 57 0"/>
      <path fill="var(--ink)" d="M429 185v-23a10 10 0 1 1 20 0v23Z"/>
      <path fill="none" stroke="var(--roof)" strokeWidth="3" d="M424 185v-24c0-19 30-19 30 0v24"/>
      <circle cx="439" cy="135" r="6" fill="var(--pane)"/>
      <path stroke="#ddb160" strokeWidth="1.3" d="M433 135h12m-6-6v12"/>
      {[416,456,479,491,513,525].map(x => <use href={'#'+id+'window'} key={x} x={x} y="171"/>)}
      <path fill="var(--wall)" d="M548 177v-68h25v65Z"/>
      <path fill="var(--shade)" d="M566 111h8v65h-8z"/>
      <use href={'#'+id+'cross'} transform="translate(560 85) scale(.8)"/>
      <path fill={ref('gilt')} d="M546 109q0-12 14-23 15 11 15 23Z"/>
      <use href={'#'+id+'window'} x="554" y="132"/>
      <path fill="var(--roof)" d="M545 107h31v5h-31zm0 27h31v4h-31Z"/>
    </g>
    <path fill="var(--grass)" d="M145 236q131-58 294-51l40-2 181-34v87Z"/>
    <path fill="var(--track)" d="M434 184q-61 8-34 16 19 5-22 14l-82 22h48q110-26 74-38-16-6 27-14Z"/>
    <path fill="var(--mid)" d="M415 236q43-29 89-41l47-14q72-27 109-21v76Z"/>
    {trees([[314,213,1.14],[327,206,.78],[297,216,.87],[505,218,1.02],[518,212,.68],[580,206,1.26],[615,187,2.05],[639,187,1.35]])}
    <path fill="var(--pineLight)" d="M225 228q24-31 48-16 11-24 26-4 47-12 55 10l-73 18H104Zm231 8q20-50 48-25 17-36 52-13 18-48 50-31 35-36 54-21v90Z"/>
    <path fill="var(--pine)" d="M512 236q10-24 37-20 10-27 39-18 35-28 72-22v60ZM0 208q76-30 131-4 51-14 103 17l50 15H0Z"/>
    <g stroke="#f4c466" strokeWidth="1.6" strokeLinecap="round" opacity=".87">
      {[0,1,2,3,4,5,6,7,8,9,10].map(i=><path key={i} d={'M'+(544+10*i)+' '+(231-(i*11)%23)+'l3-4m-7 0-1-3'}/>)}
    </g>
  </svg>
}
