import { useState } from 'react'
import { regularAvailability, sameDuty } from './service'
import { assignmentReview } from '../modules/ministries'
import { ConfirmDialog } from '../../components/omj'
import { useChms } from '../api'
import { DEMO_DATE } from '../core'
import { assignmentPath, human } from '../home/day'
import { Button, Field, Link, Notice, Panel, StatusBadge } from '../ui'
import { canSchedule, mediumDate, needsCover, occupiesDate, openDuty, personName, type Duty, type MinistryDesk } from './desk'

export function AssignmentRecord({ duty, desk, changed }: { duty: Duty; desk: MinistryDesk; changed: (reason: unknown) => boolean }) {
  const { command, busy, context } = useChms()
  const [decision, choose] = useState('')
  const [error, fail] = useState('')
  const [suggested, suggest] = useState('')
  const { row, group, event, person } = duty
  const manager = desk.manager
  const open = openDuty(row) && row.present == null
  const past = row.date < DEMO_DATE
  const respond = open && group.status === 'active' && canSchedule(event) && (manager || row.personId === context.personId)
  const substitute = respond && manager && !past && ['pending', 'accepted'].includes(row.status)
  const attendance = manager && row.status === 'accepted' && row.date <= DEMO_DATE && !['cancelled', 'draft', 'archived'].includes(event.status)
  const previous = manager && desk.duties.find(item => sameDuty(item.row, row))
  const related = row.seriesId ? desk.duties.filter(item => item.row.seriesId === row.seriesId && item.row.id !== row.id) : []
  const volunteer = desk.volunteers.find(item => item.id === row.volunteerId)
  const available = desk.volunteers.filter(v => v.ministryId === group.id && v.status === 'active' &&
    v.personId !== row.personId && desk.people.has(v.personId) && !desk.duties.some(({row: other}) =>
      other.date === row.date && other.personId === v.personId && occupiesDate(other)))
  const nominee = available.find(v => v.personId === suggested)
  const labels: Record<string, string> = {
    present: 'Mark present', absent: 'Mark absent', cancel: 'Cancel assignment', accept: 'Record acceptance',
    decline: 'Record decline', substitute: 'Request review with nominee',
  }
  const submit = async () => {
    fail('')
    try {
      if (['present','absent'].includes(decision)) await command('ministries.attendance', { assignmentId: row.id, present: decision === 'present', ...assignmentReview(row) })
      else await command('ministries.respond', { id: row.id, response: decision, ...assignmentReview(row), ...(decision === 'substitute' ? { substitutePersonId: suggested } : {}) })
      choose('')
    } catch (reason) { if (!changed(reason)) fail(reason instanceof Error ? reason.message : 'Could not save this change.') }
  }
  const info = decision === 'cancel' ? 'Only this date will be cancelled. Its history will be retained.' :
    decision === 'substitute' ? personName(desk.people.get(suggested)) + ' will be suggested for review. A leader must still approve the replacement.' :
      ['present', 'absent'].includes(decision) ? 'Attendance is final once recorded.' : 'Save this response only after speaking with the volunteer.'
  return <Panel title="Assignment record" className="md-assignment">
    <p>{mediumDate(row.date)} · {row.recurrence === 'none' ? 'One assignment' : human(row.recurrence) + ' through ' + mediumDate(row.endDate)} · {row.id}</p>
    {volunteer && <div className="md-availability"><strong>{personName(person)} · Availability</strong><p>{regularAvailability(volunteer)}</p></div>}
    {previous && <Link href={assignmentPath(previous.row)}>Original assignment for {personName(previous.person)} →</Link>}
    {typeof row.present === 'boolean' && <StatusBadge value="completed" label={row.present ? 'Present' : 'Absent'}/>}
    {attendance && <div className="md-actions">
      <Button disabled={busy} onClick={() => choose('present')}>Present</Button>
      <Button tone="secondary" disabled={busy} onClick={() => choose('absent')}>Absent</Button>
    </div>}
    {respond && (past || event.status !== 'published') && row.status !== 'substitute_requested' && <div className="md-actions">
      {row.status !== 'accepted' && <Button tone="secondary" disabled={busy} onClick={() => choose('accept')}>Accept</Button>}
      {row.status !== 'declined' && <Button tone="secondary" disabled={busy} onClick={() => choose('decline')}>Decline</Button>}
    </div>}
    {substitute && available.length > 0 && <details>
      <summary>Suggest a substitute</summary>
      <Field label="Suggested substitute" kind="select" value={suggested} placeholder="Choose a volunteer" onChange={e => suggest(e.target.value)}
        options={available.map(v => ({ value: v.personId, label: personName(desk.people.get(v.personId)) }))}/>
      <div role="status">{nominee && <p>{regularAvailability(nominee)}</p>}</div>
      <Button tone="secondary" disabled={busy || !nominee} onClick={() => choose('substitute')}>Request substitute review</Button>
    </details>}
    {manager && needsCover(row) && duty.upcoming && <details>
      <summary>Check availability before choosing cover</summary>
      {available.map(v => <p key={v.id}><strong>{personName(desk.people.get(v.personId))}</strong> · {regularAvailability(v)}</p>)}
      {!available.length && <p>No other active, visible volunteers are free of scheduling conflicts in this view.</p>}
      <small>Eligibility and conflicts across all ministries are checked when you assign a replacement.</small>
    </details>}
    {related.length > 0 && <details>
      <summary>Other records in this series ({related.length})</summary>
      {related.map(item => <Link className="md-history" key={item.row.id} href={assignmentPath(item.row)}>
        <span>{mediumDate(item.row.date)} · {personName(item.person)}</span><StatusBadge size="sm" value={item.row.status}/>
      </Link>)}
    </details>}
    {manager && open && <Button tone="quiet" disabled={busy} onClick={() => choose('cancel')}>Cancel assignment</Button>}
    {error && !decision && <Notice tone="danger">{error}</Notice>}
    <ConfirmDialog open={!!decision} title={(labels[decision] ?? '') + '?'} intent={['cancel', 'absent', 'decline'].includes(decision) ? 'danger' : 'primary'}
      description={personName(person) + ' · ' + row.roleLabel + ' · ' + mediumDate(row.date) + '. ' + info}
      busy={busy} confirmLabel={labels[decision]} cancelLabel="Go back" onConfirm={submit} onCancel={() => { choose(''); fail('') }} error={error}/>
  </Panel>
}
