import { useState } from 'react'
import { awaitingReplacement, personalCoverUpdate, sameDuty } from '../ministries/service'
import { AssignmentRecord } from '../ministries/AssignmentRecord'
import { useAssignmentChange } from '../ministries/AssignmentChange'
import type { Duty, MinistryDesk } from '../ministries/desk'
import { assignmentReview } from '../modules/ministries'
import { useChms } from '../api'
import { EventBreadcrumb } from '../member/EventBreadcrumb'
import { DEMO_DATE } from '../core'
import { Actions, Button, Field, Link, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
import { dayText, clockText, eventSpan } from '../modules/event-calendar'
import { assignmentPath, personLabel } from './day'

export default function ServiceAssignment({ duty, desk }: { duty: Duty; desk: MinistryDesk }) {
  const { state, context, command, busy, refresh } = useChms()
  const c = state.collections
  const { row, group: ministry, event } = duty
  const { change, changed } = useAssignmentChange()
  const [nominee, pick] = useState('')
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState('')
  const manager = desk.manager
  const own = row.personId === context.personId
  const originalDate = eventSpan(event, state.settings.timezone).first
  const when = originalDate === row.date ? clockText(event.start, state.settings.timezone) + ' parish time' : 'Recurring assignment · confirm time with the ministry leader'
  const isSunday = new Date(row.date + 'T12:00:00Z').getUTCDay() === 0
  const open = event.status === 'published' && row.date >= DEMO_DATE && ministry.status === 'active'
  const cover = ['substitute_requested', 'declined'].includes(row.status)
  const status = row.status
  const busyPeople = new Set(c.assignments.filter(item => item.date === row.date && !['declined', 'substituted', 'cancelled'].includes(item.status)).map(item => item.personId))
  const people = new Map(c.people.map(person => [person.id, person]))
  const choices = c.volunteers.filter(volunteer => volunteer.ministryId === ministry.id && volunteer.status === 'active' &&
    volunteer.personId !== row.personId && !busyPeople.has(volunteer.personId) && people.has(volunteer.personId))
    .map(volunteer => ({value: volunteer.personId, label: personLabel(people.get(volunteer.personId)) + (row.substitutePersonId === volunteer.personId ? ' · suggested' : '')}))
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
        {!own && <p>Record the volunteer’s response after speaking with them.</p>}
        {confirm ? <div className="chms-inline-note">
          <p>{confirm === 'accept' ? 'Confirm this assignment' : 'Record a decline'} for <PersonName id={row.personId}/>?</p>
          <Actions><Button busy={busy} onClick={() => void respond(confirm)}>Save response</Button><Button disabled={busy} tone="quiet" onClick={() => setConfirm('')}>Cancel</Button></Actions>
        </div> : <Actions>
          {status !== 'accepted' && <Button disabled={busy} onClick={() => own ? void respond('accept') : setConfirm('accept')}>{own ? 'I can serve' : 'Record acceptance'}</Button>}
          {status !== 'declined' && <Button disabled={busy} tone="secondary" onClick={() => setConfirm('decline')}>{own ? 'I can’t serve' : 'Record decline'}</Button>}
          {status !== 'declined' && <Button tone="quiet" busy={busy} onClick={() => void respond('substitute')}>Request a substitute</Button>}
        </Actions>}
      </>}
      {cover && open && manager && <div className="parish-cover">
        <h3>Find cover</h3>
        <p>Choose an active volunteer. Anyone already scheduled in your view is excluded. The replacement will still need to confirm.</p>
        {choices.length ? <Field kind="select" label="Replacement volunteer" value={nominee} options={[{value:'', label:'Choose a volunteer'}, ...choices]} onChange={e => pick(e.target.value)}/>
          : <p>No available volunteers in this roster.</p>}
        <Actions>
          {choices.length > 0 && <Button disabled={!choices.some(item => item.value === nominee)} busy={busy} onClick={() => void respond(status === 'declined' ? 'cover_decline' : 'approve_substitute', nominee)}>Assign replacement</Button>}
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
        {isSunday && row.date >= DEMO_DATE && <Link href={'/parish/sunday/' + row.date}>Sunday plan</Link>}
        <Link href={'/ministries/' + ministry.id}>Ministry roster</Link>
      </div>
    </Panel>}
  </div>
  {!change && <AssignmentRecord desk={desk} duty={duty} changed={changed}/>}
  </>
}
