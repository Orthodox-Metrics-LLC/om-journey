import { useState } from 'react'
import { useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { useMemorialStart } from '../member/CertificateHandoff'
import { Button, go } from '../ui'
import { dateLabel } from './details'
import { familyRemembrance } from './family-remembrance'

function Candle() {
  return <svg className="mf-candle" aria-hidden="true" viewBox="0 0 88 116" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M13 99V41a31 31 0 0 1 62 0v58" stroke="currentColor" opacity=".25"/>
    <circle cx="44" cy="37" r="22" fill="#efbb54" opacity=".13"/>
    <path d="M44 3v5M27 9l3 5M61 9l-3 5M20 20l4 3M68 20l-4 3" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M45 18c0 9-11 13-9 23 2 9 14 10 16-1 1-8-2-11-7-22Z" fill="#df9335"/>
    <path d="M45 30c-2 5-7 9-5 14 2 5 8 3 8-2 0-4-1-8-3-12Z" fill="#fff2b3"/>
    <path d="M44 43v13" stroke="#8d5621" strokeWidth="2"/>
    <path d="M35 51q9 3 18 0v47H35Z" fill="#e3b354"/>
    <path d="M35 51q5 1 10 1v46H35Z" fill="#f9d980"/>
    <path d="M35 52q9 3 18 0l-2 10q-1 4-3 0l-1-5-4-1-2 12q-2 3-3-1Z" fill="#fff1bd"/>
    <g stroke="currentColor" strokeWidth="1.5">
      <path d="M16 77q5 20 28 24 24-5 28-24M12 104h64M24 109h40"/>
      <path d="M28 94q-13 0-17-9 10 1 17 9Zm-5-6q-5-8 0-15 6 5 0 15Zm37 6q13 0 17-9-10 1-17 9Zm5-6q5-8 0-15-6 5 0 15Z" fill="currentColor" opacity=".7"/>
    </g>
  </svg>
}

export function Remember({person,busy}:{person:ChmsRow;busy:boolean}) {
  const start = useMemorialStart()
  const {context} = useChms()
  const allowed = can(context,'worship.read')
  const [choice,pick] = useState('')
  const suggestion = familyRemembrance(person)
  if (!suggestion) return null
  const {options,date,label,needsReview} = suggestion
  const name = options.find(item => item.name === choice)?.name || options[0]?.name || ''
  return <section className="mf-remember" aria-label="Family remembrance">
    <Candle/>
    <div>
      <h3>Memory eternal</h3>
      {!needsReview && <p>Reposed {dateLabel(person.deceasedDate)}</p>}
      {date ? <p><strong>{label} · {dateLabel(date)}</strong></p> :
        <p>The parish office can help you choose a date.</p>}
    </div>
    {allowed && <div className="mf-remembrance-request">
      {options.length > 1 && <fieldset>
        <legend>Name to use in prayer</legend>
        {options.map(option => <label key={option.name}>
          <input type="radio" name="prayerName" checked={option.name === name} onChange={() => pick(option.name)}/>
          <span><strong>{option.name}</strong><small>{option.label}</small></span>
        </label>)}
      </fieldset>}
      <p>You can edit the name and date before asking the parish.</p>
      <Button disabled={busy} onClick={() => go('/my-parish/requests/service', () => start(name,date))}>Request a memorial</Button>
    </div>}
  </section>
}
