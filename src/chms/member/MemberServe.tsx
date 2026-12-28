import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { OfferedService, VolunteerOpenings } from '../ministries/VolunteerOpenings'
import { postedRoles } from '../ministries/openings'
import { useProtectDraft } from '../useProtectDraft'
import { activityTerms } from '../ministries/activities'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { portalApplicationPayload, portalSummary } from '../modules/portal'
import { currentDuties } from './member-week'
import { MemberEventLink, useEventReturn } from './EventBreadcrumb'
import { Invitation } from './MemberHome'

interface Draft { group: string; original: string; value: string }
const discard = () => window.confirm('Discard your availability changes?')
const matches = (row: ChmsRow, term: string) => matchesSearch(term,[row.name,row.description,row.announcement,activityTerms(row),
  ...postedRoles(row).flatMap(position => position.available && position.remaining ? [position.roleLabel,position.description] : [])])
const focus = (element?: HTMLElement | null) => {
  if (!element) return
  element.focus({preventScroll:true})
  element.scrollIntoView({block:'center'})
}

export default function MemberServe() {
  const {state,context,command,busy} = useChms()
  const summary = portalSummary(state,context)
  const origin = useEventReturn()
  const [query,search] = useState(origin?.query ?? '')
  const [draft,edit] = useState<Draft | null>(null)
  const [error,problem] = useState('')
  const attempt = useRef({signature:'',key:''})
  const finder = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLFormElement>(null)
  const groups = state.collections.ministries.filter(row => row.status === 'active')
  const active = new Map(summary.volunteers.filter(row => row.status === 'active').map(row => [row.ministryId,row]))
  const pending = new Map(summary.applications.filter(row => row.status === 'pending').map(row => [row.ministryId,row]))
  const duties = currentDuties(summary,state.collections.events,state.settings.timezone,true)
  const history = summary.assignments.filter(row => !duties.some(item => item.row.id === row.id)).reverse()
  const results = groups.filter(row => matches(row,query))
  const visible = results.filter(row => !active.has(row.id) && !pending.has(row.id))
  const known = results.filter(row => pending.has(row.id) || active.has(row.id))
  const pinned = groups.find(row => row.id === draft?.group && !active.has(row.id) && !visible.includes(row))
  const dirty = draft !== null && draft.value !== draft.original

  // There is one editor for this whole page. Changing a search must never
  // leave an invisible form with its own unsaved-changes dialog.
  useProtectDraft(dirty,dirty && busy,'Discard your availability changes?')
  useEffect(() => {
    if (draft?.group) focus(editor.current?.querySelector('textarea'))
  },[draft?.group])
  const show = (group: ChmsRow, application = false) => {
    const target = application ? '[data-application]' : '[data-team]'
    const item = Array.from(document.querySelectorAll<HTMLElement>('.member-serve ' + target))
      .find(node => (application ? node.dataset.application : node.dataset.team) === group.id)
    focus(item?.querySelector<HTMLElement>('textarea,button') ?? item)
  }
  const close = () => {
    if (busy || dirty && !discard()) return false
    edit(null)
    problem('')
    attempt.current = {signature:'',key:''}
    return true
  }
  const submit = async (group:ChmsRow, volunteer?:ChmsRow) => {
    if (!draft || draft.group !== group.id || !dirty || busy) return
    problem('')
    try {
      const payload = volunteer ? { id:volunteer.id, availability:draft.value.trim() } :
        portalApplicationPayload(state,context,{ministryId:group.id,availability:draft.value})
      const signature = JSON.stringify(payload)
      if (attempt.current.signature !== signature) attempt.current = {signature,key:requestId()}
      await command(volunteer ? 'ministries.availability' : 'ministries.apply', payload, attempt.current.key)
      attempt.current = {signature:'',key:''}
      edit(null)
      requestAnimationFrame(() => show(group,!volunteer))
    } catch (reason) { problem(reason instanceof Error ? reason.message : 'Could not save your availability.') }
  }
  const offer = (group:ChmsRow) => {
    const volunteer = active.get(group.id)
    const initial = volunteer?.availability ?? ''
    return <article key={group.id} className="member-offer" data-team={group.id}>
      <div className="member-row"><h3 id={'serve-team-' + group.id}>{group.name}</h3>
        {volunteer && <StatusBadge label="On the team" tone="success"/>}
        {pinned === group && <StatusBadge label="Offer in progress"/>}
      </div>
      <p>{group.description}</p>
      {group.announcement && <p className="chms-inline-note">{group.announcement}</p>}
      {draft?.group === group.id ? <form ref={editor} onSubmit={e => { e.preventDefault(); void submit(group,volunteer) }}>
        <Field label="When can you help?" value={draft.value} kind="textarea" required maxLength={1000} disabled={busy}
          help={volunteer ? 'Your ministry leader can use this when scheduling future duties.' : 'Share your availability or a skill you’d like to offer. This goes to the ministry leader for review.'}
          placeholder="For example, two Sundays each month after Liturgy." onChange={e => edit({...draft,value:e.target.value})}/>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="member-buttons">
          <Button type="submit" disabled={!draft.value.trim() || !dirty} busy={busy}>{volunteer ? 'Save availability' : 'Submit ministry application'}</Button>
          <Button tone="quiet" disabled={busy} onClick={() => { if (close()) requestAnimationFrame(() => show(group)) }}>Cancel</Button>
        </div>
      </form> : <>
        {volunteer && <p className="member-availability"><strong>My availability</strong> {initial}</p>}
        <Button tone="secondary" disabled={busy} aria-describedby={'serve-team-' + group.id} onClick={() => {
          if (close()) edit({group:group.id,original:initial,value:initial})
          else focus(editor.current?.querySelector('textarea'))
        }}>{volunteer ? 'Update availability' : 'Offer to help'}</Button>
      </>}
    </article>
  }

  return <>
    {!query.trim() && <VolunteerOpenings beforeOffer={close}/>}
    <div className="member-columns member-serve">
    <div>
      <Panel title="My assignments" action={<Button tone="quiet" onClick={() => focus(finder.current?.querySelector('input'))}>Find a ministry</Button>}>
        {duties.map(({row,event}) => <Invitation key={row.id} row={row} event={event} query={query}/>)}
        {!duties.length && <p>You have no upcoming service assignments.</p>}
        <div className="member-serve-links"><Link href="/my-parish/events">My plans</Link></div>
        {history.length > 0 && <details><summary>Other assignments ({history.length})</summary>
          {history.map(row => <MemberEventLink key={row.id} className="member-duty-link" eventId={row.eventId} assignment={row} query={query}>
            <strong>{row.roleLabel} · {dayText(row.date,{dateStyle:'medium'})}</strong><StatusBadge value={row.status}/></MemberEventLink>)}
        </details>}
      </Panel>
      {active.size > 0 && <Panel title="My ministries">
        {groups.filter(row => active.has(row.id)).map(offer)}
      </Panel>}
      {summary.applications.length > 0 && <Panel title="My applications">
        {summary.applications.slice().reverse().map(row => <article className="member-booking" key={row.id} tabIndex={-1} data-application={row.ministryId}>
          <div className="member-row"><strong>{nameOf(state.collections.ministries.find(group => group.id === row.ministryId))}</strong>
            <StatusBadge value={row.status} label={row.status === 'pending' ? 'Awaiting review' : undefined}/></div>
          <OfferedService row={row}/>
          <p>{row.availability}</p>
          {row.status === 'pending' && <small>Your offer is awaiting review. No dates are booked.</small>}
        </article>)}
      </Panel>}
    </div>
    <div ref={finder} className="member-ministry-search">
      <Panel title="Find a ministry">
        <p>Have an hour to give? Tell a team when you’re free. You’ll choose which invitations to accept.</p>
        <Field label="Search ministries" type="search" placeholder="Try hospitality or bread" value={query} onChange={e => search(e.target.value)}/>
        <div className="member-count">
          <span role="status">{visible.length} {visible.length === 1 ? 'ministry' : 'ministries'} to explore</span>
          {query && <Button tone="quiet" aria-label="Clear ministry search" onClick={() => { search(''); focus(finder.current?.querySelector('input')) }}>Clear</Button>}
        </div>
        {query.trim() && <VolunteerOpenings query={query} beforeOffer={close}/>}
        {query.trim() && known.map(row => <button type="button" className="member-team-match" key={row.id}
          onClick={() => show(row,pending.has(row.id))}>
          <span><strong>{row.name}</strong><small>{pending.has(row.id) ? 'Awaiting review · My applications' : 'On the team · My ministries'}</small></span>
          <span aria-hidden="true">→</span>
        </button>)}
        {!results.length && <p>No ministries match this search. Try a name or activity.</p>}
        {(pinned ? [pinned, ...visible] : visible).map(offer)}
      </Panel>
    </div>
    </div>
  </>
}
