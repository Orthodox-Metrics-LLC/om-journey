import { useId, useState } from 'react'
import { awaitingReplacement, personalCoverUpdate, regularAvailability, sameDuty } from '../ministries/service'
import { AssignmentRecord } from '../ministries/AssignmentRecord'
import { useAssignmentChange } from '../ministries/AssignmentChange'
import { ministryTab, occupiesDate, type Duty, type MinistryDesk } from '../ministries/desk'
import { assignmentReview } from '../modules/ministries'
import { useChms } from '../api'
import { EventBreadcrumb } from '../member/EventBreadcrumb'
import { DEMO_DATE } from '../core'
import { Actions, Button, Field, Link, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
import { dayText, clockText, eventSpan } from '../modules/event-calendar'
import { assignmentPath, comingSunday, personLabel } from './day'

export default function ServiceAssignment({ duty, desk }: { duty: Duty; desk: MinistryDesk }) {
  const { state, context, command, busy, refresh } = useChms()
  const c = state.collections
  const { row, group: ministry, event } = duty
  const { change, changed } = useAssignmentChange()
  const availabilityId = useId()
  const [nominee, pick] = useState('')
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState('')
  const reviewId = useId()
  const questionId = reviewId + '-question'
  function review(reply: 'accept' | 'decline' | '') {
    if (busy) return
    // The two sets of buttons replace one another. Focus the question first,
    // then the exact control that opened it when the volunteer cancels.
    const target = reply ? reviewId : reviewId + '-' + confirm
    setConfirm(reply)
    requestAnimationFrame(() => {
      const node = document.getElementById(target)
      node?.focus({preventScroll:true})
      node?.scrollIntoView({block:'center'})
    })
  }
  const manager = desk.manager
  const own = row.personId === context.personId
  const originalDate = eventSpan(event, state.settings.timezone).first
  const when = originalDate === row.date ? clockText(event.start, state.settings.timezone) + ' parish time' : 'Recurring assignment · confirm time with the ministry leader'
  const family = context.role === 'parishioner'
  const isSunday = new Date(row.date + 'T12:00:00Z').getUTCDay() === 0
  const open = event.status === 'published' && row.date >= DEMO_DATE && ministry.status === 'active'
  const cover = ['substitute_requested', 'declined'].includes(row.status)
  const status = row.status
  const busyPeople = new Set(c.assignments.filter(item => item.date === row.date && occupiesDate(item)).map(item => item.personId))
  const choices = manager && open && cover ? desk.volunteers.filter(volunteer => volunteer.ministryId === ministry.id && volunteer.status === 'active' &&
    volunteer.personId !== row.personId && !busyPeople.has(volunteer.personId) && desk.people.has(volunteer.personId)) : []
  const selected = choices.find(volunteer => volunteer.personId === nominee)
  const days = (Date.parse(row.date) - Date.parse(DEMO_DATE)) / 86_400_000
  const replacement = manager && c.assignments.find(item => sameDuty(row, item))
  const update = own && personalCoverUpdate(row)
  const respond = async (response: string, substitutePersonId?: string) => {
    setFailed(false)
    try {
      await command('ministries.respond', {id: row.id, response, ...assignmentReview(row), ...(substitutePersonId ? {substitutePersonId} : {})})
      setConfirm('')
    } catch (reason) { if (!changed(reason)) setFailed(true) }
  }
  return <><div className="parish-assignment">
    <PageHeader title={row.roleLabel} subtitle={dayText(row.date, { dateStyle: 'full' }) + ' · ' + when}
      breadcrumb={<nav aria-label="Breadcrumb" className="chms-breadcrumb">{own ? <EventBreadcrumb eventId={row.eventId} assignmentId={row.id}/> : <Link href="/parish">Parish home</Link>} / <Link href={'/ministries/' + ministry.id}>{ministry.name}</Link></nav>}
      />
    {change || <Panel title={event.title} action={<StatusBadge value={row.status}/>}>
      <div className="parish-volunteer"><strong><PersonName id={row.personId}/></strong><span>{ministry.name}</span></div>
      {open && (own || manager) && ['pending','accepted','declined'].includes(status) && <>
        {!own && <p>{status === 'declined' ? 'Only record an acceptance if the volunteer has changed their reply.' :
          'Record the volunteer’s response after speaking with them.'}</p>}
        {confirm ? <div className="chms-inline-note" id={reviewId} role="group" tabIndex={-1}
          aria-labelledby={questionId} onKeyDown={e => { if (e.key === 'Escape') review('') }}>
          <p id={questionId}>{confirm === 'accept' ? 'Confirm this assignment' : 'Record a decline'} for <PersonName id={row.personId}/>?</p>
          <Actions>
            <Button aria-describedby={questionId} busy={busy} onClick={() => void respond(confirm)}>Save response</Button>
            <Button aria-describedby={questionId} disabled={busy} tone="quiet" onClick={() => review('')}>Cancel</Button>
          </Actions>
        </div> : <Actions>
          {status !== 'accepted' && <Button id={reviewId+'-accept'} tone={status === 'declined' && manager ? 'secondary' : 'primary'} disabled={busy}
            onClick={() => own ? void respond('accept') : review('accept')}>{own ? 'I can serve' : 'Record acceptance'}</Button>}
          {status !== 'declined' && <Button id={reviewId+'-decline'} disabled={busy} tone="secondary" onClick={() => review('decline')}>{own ? 'I can’t serve' : 'Record decline'}</Button>}
          {status !== 'declined' && <Button tone="quiet" busy={busy} onClick={() => void respond('substitute')}>Request a substitute</Button>}
        </Actions>}
      </>}
      {cover && open && manager && <div className="parish-cover">
        <h3>Find cover</h3>
        <p>Anyone already scheduled in your view is excluded. The replacement still needs to confirm.</p>
        {choices.length ? <Field kind="select" label="Replacement volunteer" value={selected?.personId ?? ''} placeholder="Choose a volunteer"
          options={choices.map(volunteer => ({ value: volunteer.personId, label: personLabel(desk.people.get(volunteer.personId)) +
            (row.substitutePersonId === volunteer.personId ? ' · suggested' : '') }))} disabled={busy} onChange={e => pick(e.target.value)}/>
          : <p>No other active volunteers are free of visible conflicts.</p>}
        <div role="status" aria-atomic="true" id={availabilityId}>
          {selected && <div className="md-availability md-cover-choice">
            <strong>{personLabel(desk.people.get(selected.personId))} · Availability</strong>
            <p>{regularAvailability(selected)}</p>
            <small>{dayText(row.date,{weekday:'short',month:'short',day:'numeric'})} · {days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days + ' days away'}</small>
          </div>}
        </div>
        <Actions>
          {choices.length > 0 && <Button disabled={!selected} aria-describedby={selected ? availabilityId : undefined} busy={busy}
            onClick={() => selected && void respond(status === 'declined' ? 'cover_decline' : 'approve_substitute', selected.personId)}>Assign replacement</Button>}
          {status === 'substitute_requested' && <Button tone="secondary" disabled={busy} onClick={() => void respond('reject_substitute')}>Keep original assignment</Button>}
        </Actions>
      </div>}
      {update && <div role="status" className="chms-inline-note"><strong>{update.title}</strong><p>{update.detail}</p></div>}
      {manager && awaitingReplacement(row) && <p className="chms-inline-note">Replacement awaiting reply. Confirm with the volunteer before counting this duty as covered.</p>}
      {replacement && <div className="chms-inline-note">
        <strong>{awaitingReplacement(replacement) ? 'Replacement awaiting reply' : replacement.status === 'accepted' ? 'Replacement accepted' : 'Replacement status'}</strong>
        <p><Link href={assignmentPath(replacement)}>Open replacement for <PersonName id={replacement.personId}/></Link> · <StatusBadge value={replacement.status}/></p>
      </div>}
      {failed && <Button tone="secondary" onClick={() => void refresh().then(() => {setFailed(false); setConfirm(''); pick('')}).catch(() => {})}>Refresh assignment</Button>}
      <div className="parish-foot">
        <Link href={'/events/' + event.id}>{originalDate === row.date ? 'Event details' : 'Original event'}</Link>
        {family ? row.date === comingSunday() && <Link href="/my-parish/events/sunday">Sunday plan</Link> :
          isSunday && row.date >= DEMO_DATE && <Link href={'/parish/sunday/' + row.date}>Sunday plan</Link>}
        {manager ? <Link href={ministryTab(ministry.id,'volunteers')}>Ministry roster</Link> :
          <Link href="/my-parish/serve#my-ministries">My ministries</Link>}
      </div>
    </Panel>}
  </div>
  {!change && <AssignmentRecord desk={desk} duty={duty} changed={changed}/>}
  </>
}
