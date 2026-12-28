import { useEffect, useId, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { dayText, eventSpan, matchesSearch } from '../modules/event-calendar'
import { portalApplicationPayload } from '../modules/portal'
import { Button, Field, Link, Notice } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import { activityTerms } from './activities'
import { needed, offerDetails, openings, roleTime, type Listing } from './openings'
import './volunteer-openings.css'

export function OfferedService({row}:{row:ChmsRow}) {
  const {state} = useChms()
  if (!row.openingId) return null
  const detail = offerDetails(state,row)
  return detail ? <div className="op-reference">
    <strong>{detail.position.roleLabel} · {detail.event.title}</strong>
    <small>{roleTime(detail.event,state.settings.timezone)}</small>
  </div> : <small>The original service listing is no longer available.</small>
}

const question = 'Discard your note to the ministry leader?'
function Offer({listing,close}:{listing:Listing;close:()=>void}) {
  const {state,context,busy,command} = useChms()
  const {event,team,position} = listing
  const [note,change] = useState('')
  const [error,fail] = useState('')
  const title = useId()
  const box = useRef<HTMLDialogElement>(null)
  const attempt = useRef({signature:'',key:''})
  const when = roleTime(event,state.settings.timezone)
  const current = openings(state,team.id).find(item => item.position.id === position.id)
  const active = state.collections.volunteers.some(row =>
    row.ministryId === team.id && row.personId === context.personId && row.status === 'active')
  useProtectDraft(!!note,busy,question)
  useEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    dialog.focus({preventScroll:true})
    return () => dialog.close()
  },[])
  function dismiss() { box.current?.close(); close() }
  function cancel() { if (!busy && (!note || window.confirm(question))) dismiss() }
  async function send() {
    if (busy || !current) return
    fail('')
    try {
      const payload = portalApplicationPayload(state,context,{
        ministryId:team.id, openingId:position.id, availability:note.trim() || 'Available for this service only.',
      })
      const signature = JSON.stringify(payload)
      if (attempt.current.signature !== signature) attempt.current = {signature,key:requestId()}
      await command('ministries.apply',payload,attempt.current.key)
      dismiss()
    } catch (reason) { fail(reason instanceof Error ? reason.message : 'Could not save your offer. Try again.') }
  }
  return <dialog tabIndex={-1} className="op-dialog" ref={box} aria-labelledby={title} onCancel={e => { e.preventDefault(); cancel() }}>
    <form onSubmit={e => { e.preventDefault(); void send() }}>
      <small>{team.name} · Offer to help</small>
      <h2 id={title}>{position.roleLabel}</h2>
      <div className="op-reference"><strong>{event.title}</strong><small>{when}</small></div>
      {position.description && <p>{position.description}</p>}
      <p>{active ? 'Your usual availability stays the same.' : 'If approved, you’ll join this ministry’s roster.'}
        {' '}You’ll still choose whether to accept the invitation in My Parish.</p>
      <Field kind="textarea" label="Note to the leader (optional)" rows={2} maxLength={1000} value={note} disabled={busy}
        help="Visible to you and authorized ministry staff." onChange={e => change(e.target.value)}/>
      {!current && <Notice tone="warning">This place is no longer available.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="op-actions">
        <Button type="submit" busy={busy} disabled={!current}>Submit offer</Button>
        <Button type="button" tone="quiet" disabled={busy} onClick={cancel}>Cancel</Button>
      </div>
    </form>
  </dialog>
}

export function VolunteerOpenings({teamId,query = '',beforeOffer,eventId}:{
  teamId?:string; query?:string; beforeOffer?:()=>boolean; eventId?:string
}) {
  const {state,context,busy} = useChms()
  const [choice,pick] = useState<Listing>()
  const [showAll,expand] = useState(false)
  const title = useId()
  const zone = state.settings.timezone
  if (!can(context,'portal.self')) return null
  const offers = state.collections.ministryApplications.filter(row => row.personId === context.personId)
  const booked = new Set(state.collections.assignments.filter(row => row.personId === context.personId &&
    !['declined','substituted','cancelled'].includes(row.status)).map(row => row.date))
  const roles = openings(state,teamId).filter(({team,position,event}) => (!eventId || event.id === eventId) &&
    matchesSearch(query,[team.name,team.description,activityTerms(team),position.roleLabel,position.description,event.title]))
  if (!roles.length && !choice) return null
  return <section className="op-list" aria-labelledby={title}>
    <div className="op-heading"><h2 id={title}>Help with one service</h2><small>Parish time · {zone.replaceAll('_',' ')}</small></div>
    <div className="op-grid">{roles.slice(0,showAll ? undefined : 3).map(item => {
      const {team,position,event} = item
      const day = eventSpan(event,zone).first
      const offered = offers.find(row => row.openingId === position.id && row.ministryId === team.id)
      return <article key={position.id} className="op-role">
        <div className="op-heading">
          <span className="op-day" aria-hidden="true"><small>{dayText(day,{month:'short'})}</small>{Number(day.slice(-2))}</span>
          <div><small>{team.name}</small><h3 id={title+position.id}>{position.roleLabel}</h3></div>
        </div>
        <strong>{event.title}</strong><small>{roleTime(event,zone)}</small>
        {position.description && <p>{position.description}</p>}
        <div className="op-heading op-foot">
          {offered ? <Link href="/my-parish/serve">{offered.status === 'pending' ? 'Awaiting review' : 'View my response'} →</Link> :
            booked.has(day) ? <Link href="/my-parish/serve">Already serving this day →</Link> :
            <Button tone="secondary" disabled={busy} aria-describedby={title+position.id}
              onClick={() => { if (!beforeOffer || beforeOffer()) pick(item) }}>I can help</Button>}
          <small>{needed(position.remaining)}</small>
        </div>
      </article>
    })}</div>
    {roles.length > 3 && <Button tone="quiet" aria-expanded={showAll} onClick={() => expand(!showAll)}>
      {showAll ? 'Show fewer' : 'See all ' + roles.length + ' roles'}</Button>}
    {choice && <Offer listing={choice} close={() => pick(undefined)}/>}
  </section>
}
