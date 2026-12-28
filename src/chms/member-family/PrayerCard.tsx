import { useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useChms } from '../api'
import { Button, Link } from '../ui'
import { ChmsIcon } from '../ChmsApp'
import { useProtectDraft } from '../useProtectDraft'
import { useAccessRefresh } from '../useAccessRefresh'
import { useVerifiedPrint } from '../useVerifiedPrint'
import { chosenNames, extraNames, prayerHousehold, prayerSheets, sides, type Names, type Side } from './prayer-card'
import Ornament from '../worship/PrayerOrnament'
import './prayer-card.css'

const headings = { living:'For the living', departed:'For the departed' }

function Card({names,print=false}:{names:Names;print?:boolean}) {
  return <div className="prayer-leaf">
    <Ornament/>
    <div className="prayer-columns">
      {sides.map(side => <section key={side}>
        <h3>For the <span>{side}</span></h3>
        {names[side].length > 0 && <ul>{names[side].map((name,index) =>
          <li key={index}><bdi>{name}</bdi></li>)}</ul>}
        {!names[side].length && <div className="prayer-ruled" aria-hidden="true"><i/><i/><i/></div>}
      </section>)}
    </div>
    <div className="prayer-stem" aria-hidden="true"><i/></div>
    {print && <small>Personal prayer card · Parish demo</small>}
  </div>
}

export default function PrayerCard() {
  const {state, context, busy} = useChms()
  const roster = useMemo(() => prayerHousehold(state,context),[state,context])
  const current = JSON.stringify(roster)
  const [basis, review] = useState(current)
  const [chosen, choose] = useState(new Map<string,string>())
  const [extra, change] = useState({living:'',departed:''})
  const preview = useRef<HTMLElement>(null)
  const builder = useRef<HTMLElement>(null)
  const hint = useId()
  const changed = current !== basis
  const selected = changed ? new Map<string,string>() : chosen
  const names = chosenNames(roster, selected)
  const errors = {living:'',departed:''}
  for (const side of sides) {
    const additions = extraNames(extra[side])
    errors[side] = additions.error
    names[side].push(...additions.names)
  }
  const count = names.living.length + names.departed.length
  const { print, paper, sheet, checking, message } = useVerifiedPrint('/my-parish/family/prayer-card', {
    changed:'The family view changed. Check both lists before printing again.',
    unavailable:'We couldn’t verify your household. Reconnect and try printing again.',
  })
  useAccessRefresh('person',true,checking)
  const leaves = prayerSheets(names)
  const printable = count > 0 && !changed && !errors.living && !errors.departed && !busy
  useProtectDraft(!!(extra.living.trim() || extra.departed.trim()),checking,
    'Leave this card and clear the names you entered?')
  function setName(personId:string, name:string) {
    const next = new Map(selected)
    if (name) next.set(personId,name)
    else next.delete(personId)
    choose(next)
  }
  function jump(section: HTMLElement | null) {
    section?.focus({preventScroll:true})
    section?.scrollIntoView({block:'start'})
  }
  return <div className="prayer-card-page">
    <div className="prayer-tools">
      <Link href="/my-parish/family"><ChmsIcon name="prev"/>My family</Link>
      <button type="button" onClick={() => jump(preview.current)}>Preview card <ChmsIcon name="next"/></button>
    </div>
    <div className="prayer-workspace">
      <section ref={builder} className="prayer-builder" tabIndex={-1} aria-label="Edit prayer names">
        <h2>Names for prayer</h2>
        <p>Choose a first, church or baptismal name for each person you wish to include.</p>
        {changed && <div role="alert" className="prayer-change">
          <strong>Household details changed.</strong>
          <p>Check the current household and choose names again. Your typed names are still here.</p>
          <Button size="sm" tone="secondary" onClick={() => { choose(new Map()); review(current) }}>Review household</Button>
        </div>}
        {!changed && !!roster.length && <fieldset disabled={checking}>
          <legend className="omj-sr-only">Household names</legend>
          <div className="prayer-picker">
            <h3>My household</h3>
            <button type="button" onClick={() => choose(selected.size === roster.length
              ? new Map() : new Map(roster.map(row => [row.personId, selected.get(row.personId) || row.names[0].name])))}>
              {selected.size === roster.length ? 'Clear household' : 'Include all'}
            </button>
          </div>
          {roster.map((row,index) => {
            const value = selected.get(row.personId)
            const repeat = roster.some((item,i) => i !== index && row.display === item.display && row.side === item.side)
            const label = row.display + (repeat ? ' · Person ' + (index+1) : '')
            return <div key={row.personId} className="prayer-person">
              <label><input type="checkbox" checked={!!value}
                onChange={e => setName(row.personId,e.target.checked ? row.names[0].name : '')}/>
                <span>{label}<small>{row.side === 'departed' ? 'Departed' : 'Living'}</small></span>
              </label>
              {!!value && row.names.length > 1 && <select aria-label={'Prayer name for ' + label + ', ' + row.side} value={value}
                onChange={e => setName(row.personId,e.target.value)}>
                {row.names.map(option => <option value={option.name} key={option.name}>{option.name} · {option.label}</option>)}
              </select>}
            </div>
          })}
        </fieldset>}
        <details className="prayer-extra">
          <summary>Add other names</summary>
          <p id={hint}>Use a new line or a comma between names. Leaving this page clears the card.</p>
          <div>{sides.map(side => <label key={side}>
            {headings[side]}
            <textarea autoComplete="off" spellCheck={false} dir="auto" rows={3}
              aria-invalid={!!errors[side]} aria-describedby={hint + (errors[side] ? ' ' + hint + side : '')}
              disabled={checking} value={extra[side]} onChange={e => change({...extra,[side]:e.target.value})}/>
            {errors[side] && <span id={hint + side} role="alert">{errors[side]}</span>}
          </label>)}</div>
        </details>
      </section>
      <section ref={preview} className="prayer-preview" aria-label="Prayer card preview" tabIndex={-1}>
        <div className="prayer-mat">
          <Card names={names}/>
        </div>
        <div className="prayer-action">
          <button type="button" className="prayer-edit" onClick={() => jump(builder.current)}>Edit names</button>
          <strong role="status">{count ? count + (count === 1 ? ' name' : ' names') : 'No names selected'}</strong>
          <Button onClick={print} busy={checking} disabled={!printable}>Print card</Button>
        </div>
        {leaves.length > 1 && <p>Prints on {leaves.length} cards with both headings on each one.</p>}
        {message && <p role="alert">{message}</p>}
        {sides.some(side => errors[side]) && <p>Check the names under Add other names before printing.</p>}
        <p>This card stays on your device. Leaving the page clears it. Nothing is sent to the parish.</p>
      </section>
    </div>
    {sheet && printable && createPortal(<div className="prayer-sheet" ref={paper} data-verified="true">
      {leaves.map((leaf,index) => <Card key={index} names={leaf} print/>)}
    </div>, document.body)}
  </div>
}
