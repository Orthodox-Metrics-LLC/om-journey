import { useEffect, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, MetricCard, nameOf, Notice, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
import type { FieldSpec } from '../ui'
import { MINISTRY_RECURRENCES, ministriesCsv, ministryEventDate } from './ministries'

function routeMinistry(path: string) { return path.match(/(?:^|\/)ministries\/(m\d+)(?:\/|$|\?)/)?.[1] ?? '' }
function openAssignment(row: ChmsRow) { return !['completed', 'cancelled', 'substituted'].includes(row.status) }

export default function MinistriesPage({ path = '' }: { path?: string }) {
  const { state, context, busy, command } = useChms()
  const [selectedId, setSelectedId] = useState(() => routeMinistry(path))
  const [search, setSearch] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [volunteerId, setVolunteerId] = useState('')
  const [assignmentId, setAssignmentId] = useState('')
  const [scheduleStatus, setScheduleStatus] = useState('all')
  const [localError, setLocalError] = useState('')
  const [localNotice, setLocalNotice] = useState('')
  const manager = can(context, 'ministries.manage')
  const creator = manager && context.role !== 'ministry_leader'
  const groups = state.collections.ministries
  const selected = groups.find(row => row.id === selectedId) ?? (routeMinistry(path) ? undefined : groups[0])
  const groupId = selected?.id ?? ''
  const volunteers = state.collections.volunteers
  const assignments = state.collections.assignments
  const applications = state.collections.ministryApplications
  const roster = volunteers.filter(row => row.ministryId === groupId)
  const groupAssignments = assignments.filter(row => row.ministryId === groupId).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id))
  const groupApplications = applications.filter(row => row.ministryId === groupId)
  const editingVolunteer = roster.find(row => row.id === volunteerId)
  const inspectingAssignment = groupAssignments.find(row => row.id === assignmentId)
  const selfView = !manager
  const scopeLabel = context.role === 'ministry_leader' ? 'Your led ministry only' : selfView ? 'Your own records only; not a parish-wide roster' : 'Authorized parish ministry records'
  const personLabel = (id: string) => {
    const person = state.collections.people.find(row => row.id === id)
    return person ? `${nameOf(person)} (${id})` : `Protected parish identity (${id})`
  }
  const allPeopleOptions = [{ value: '', label: 'Choose a parishioner' }, ...state.collections.people.filter(row => !row.status || ['active', 'visitor', 'catechumen'].includes(row.status)).map(row => ({ value: row.id, label: personLabel(row.id) }))]
  const rosterOptions = [{ value: '', label: 'Choose an active roster volunteer' }, ...roster.filter(row => row.status === 'active').map(row => ({ value: row.personId, label: personLabel(row.personId) }))]
  const events = state.collections.events.filter(row => !['cancelled', 'completed', 'archived', 'draft'].includes(row.status))
  const eventLabel = (id: string) => { const event = state.collections.events.find(row => row.id === id); return event ? `${nameOf(event)} (${id})` : `Protected event (${id})` }
  const mayRespond = (row: ChmsRow) => manager || row.personId === context.personId
  const submittedAlready = groupApplications.some(row => row.personId === context.personId && row.status === 'pending')
  const alreadyMember = roster.some(row => row.personId === context.personId && row.status === 'active')

  useEffect(() => { setSelectedId(routeMinistry(path)); setVolunteerId(''); setAssignmentId('') }, [path])
  useEffect(() => { setShowCreate(false); setVolunteerId(''); setAssignmentId(''); setLocalError(''); setLocalNotice(''); setSelectedId(routeMinistry(path)) }, [context.actorId, path])
  async function run(action: string, payload: Record<string, any>) {
    setLocalError(''); setLocalNotice('')
    try { const result = await command(action, payload); setLocalNotice(result.message); return result }
    catch (reason) { setLocalError(reason instanceof Error ? reason.message : 'The ministry action could not be saved.'); return undefined }
  }
  function choose(row: ChmsRow) { setSelectedId(row.id); setVolunteerId(''); setAssignmentId(''); setLocalError(''); setLocalNotice('') }
  const applicationFields: FieldSpec[] = [
    ...(manager ? [{ key: 'personId', label: 'Applicant', required: true, options: allPeopleOptions } satisfies FieldSpec] : []),
    { key: 'availability', label: 'Availability and service interests', kind: 'textarea', required: true, help: 'Describe days, times and any scheduling constraints. This is visible only to authorized ministry staff and you.' },
  ]
  const scheduleFields: FieldSpec[] = [
    { key: 'personId', label: 'Active roster volunteer', required: true, options: rosterOptions },
    { key: 'eventId', label: 'Shared parish event', required: true, options: [{ value: '', label: 'Choose a scheduled event' }, ...events.map(row => ({ value: row.id, label: `${nameOf(row)} — ${ministryEventDate(row, state.settings.timezone)} (${row.id})` }))] },
    { key: 'date', label: 'First assignment date', type: 'date', required: true, defaultValue: DEMO_DATE, help: 'Must match the selected event date. The local demo business date is November 4, 2026.' },
    { key: 'roleLabel', label: 'Service role', required: true },
    { key: 'recurrence', label: 'Assignment recurrence', required: true, defaultValue: 'none', options: MINISTRY_RECURRENCES.map(value => ({ value, label: value === 'none' ? 'One assignment' : value.charAt(0).toUpperCase() + value.slice(1) })) },
    { key: 'endDate', label: 'Last possible occurrence', type: 'date', help: 'Required for recurring assignments, within one year. Monthly schedules keep the original day, clamped to the month end.' },
  ]

  return <>
    <PageHeader title="Ministries & volunteers" subtitle="Shared parish teams, applications and service schedules. Changes save through the local parish API." context={scopeLabel}
      primaryAction={creator ? <Button onClick={() => setShowCreate(value => !value)}>{showCreate ? 'Close creation form' : 'Create ministry'}</Button> : undefined}
      secondaryActions={<DownloadButton filename="ministry-records.csv" content={() => ministriesCsv(state, context)}>Export authorized records</DownloadButton>} />
    <Grid>
      <MetricCard label="Visible ministries" value={groups.length} context={context.role === 'ministry_leader' ? 'Only your leadership scope' : 'From your authorized ministry catalog'} />
      <MetricCard label={selfView ? 'My active memberships' : 'Active roster memberships'} value={volunteers.filter(row => row.status === 'active').length} context={scopeLabel} />
      <MetricCard label={selfView ? 'My unconfirmed assignments' : 'Unconfirmed assignments'} value={assignments.filter(row => row.status === 'pending').length} context={`${assignments.filter(row => row.status === 'substitute_requested').length} substitute requests in your scope`} />
      <MetricCard label="Pending applications" value={applications.filter(row => row.status === 'pending').length} context={`${assignments.filter(row => row.present === true).length} present / ${assignments.filter(row => typeof row.present === 'boolean').length} attendance records in your scope`} />
    </Grid>
    {localError && <Notice tone="danger" onDismiss={() => setLocalError('')}>{localError}</Notice>}
    {localNotice && <Notice tone="success" onDismiss={() => setLocalNotice('')}>{localNotice}</Notice>}
    {showCreate && creator && <Panel title="Create a parish ministry">
      <ActionForm key={`create-${context.actorId}`} action="ministries.create" fields={[
        { key: 'name', label: 'Ministry name', required: true },
        { key: 'leaderPersonId', label: 'Ministry leader', required: true, options: allPeopleOptions },
        { key: 'description', label: 'Description and purpose', kind: 'textarea', required: true },
      ]} submitLabel="Create ministry and leader roster" onSuccess={result => { setSelectedId(result.record.id); setShowCreate(false) }} />
    </Panel>}
    <Panel title={context.role === 'ministry_leader' ? 'Your led ministry' : 'Ministry catalog'}>
      <Field label="Search ministries" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or description" />
      <DataTable rows={groups.filter(row => `${row.name} ${row.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))} onSelect={choose} columns={[
        { key: 'name', label: 'Ministry — open details' },
        { key: 'leaderPersonId', label: 'Leader', render: row => <PersonName id={row.leaderPersonId} /> },
        { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
        { key: 'roster', label: selfView ? 'My memberships' : 'Active roster', render: row => volunteers.filter(item => item.ministryId === row.id && item.status === 'active').length },
        { key: 'schedule', label: selfView ? 'My open assignments' : 'Open assignments', render: row => assignments.filter(item => item.ministryId === row.id && ['pending', 'accepted', 'substitute_requested'].includes(item.status)).length },
      ]} empty="No ministries match your search within the authorized scope." />
    </Panel>
    {!selected ? <Notice tone="warning">This ministry is unavailable in your current parish role. Choose an authorized ministry from the catalog.</Notice> : <>
      <Panel title={`${selected.name} — details`} action={<DownloadButton filename={`${selected.id}-roster-and-schedule.csv`} content={() => ministriesCsv(state, context, selected.id)}>Export this ministry</DownloadButton>}>
        <p>{selected.description}</p><p>Leader: <PersonName id={selected.leaderPersonId} /> · Ministry ID: {selected.id}</p>
        {selected.announcement && <Notice title="Ministry announcement">{selected.announcement}</Notice>}
        <h3>Document references</h3>
        {selected.documentReferences?.length ? <ul>{selected.documentReferences.map((doc: { label: string; reference: string }, index: number) => <li key={`${doc.reference}-${index}`}>{doc.label}: <code>{doc.reference}</code></li>)}</ul> : <p>No document references attached.</p>}
        <p>References identify existing parish/OM documents. This local module does not upload documents or connect to OM File Manager.</p>
        {manager && <ActionForm key={`details-${selected.id}-${context.actorId}-${selected.updatedAt}`} title="Edit ministry details" initialValues={{ id: selected.id, name: selected.name, description: selected.description, leaderPersonId: selected.leaderPersonId, announcement: selected.announcement, references: (selected.documentReferences ?? []).map((doc: { label: string; reference: string }) => `${doc.label} | ${doc.reference}`).join('\n') }} fields={[
          { key: 'name', label: 'Name', required: true },
          { key: 'description', label: 'Purpose', kind: 'textarea', required: true },
          ...(creator ? [{ key: 'leaderPersonId', label: 'Leader', required: true, options: allPeopleOptions } satisfies FieldSpec] : []),
          { key: 'announcement', label: 'Ministry announcement', kind: 'textarea', help: 'Saved to the ministry details; not an email/SMS send.' },
          { key: 'references', label: 'Document references', kind: 'textarea', help: 'One per line: Document label | Existing reference ID. At most ten. No remote URLs.' },
        ]} onSubmit={values => {
          const references = String(values.references ?? '').split(/\r?\n/).filter(line => line.trim()).map(line => { const separator = line.indexOf('|'); if (separator < 1) throw new Error('Each document line needs a label | reference ID.'); return { label: line.slice(0, separator).trim(), reference: line.slice(separator + 1).trim() } })
          return command('ministries.update', { id: selected.id, name: values.name, description: values.description, announcement: values.announcement, documentReferences: references, ...(creator ? { leaderPersonId: values.leaderPersonId } : {}) })
        }} submitLabel="Save ministry details" />}
      </Panel>
      <Grid>
        <Panel title={selfView ? 'Apply to this ministry' : 'Submit a volunteer application'}>
          {selfView && alreadyMember ? <p>You already have an active membership here. Update your availability in your roster record below.</p> : selfView && submittedAlready ? <p>Your application is awaiting ministry review. Its status is shown below.</p> : <ActionForm key={`apply-${selected.id}-${context.actorId}`} action="ministries.apply" initialValues={{ ministryId: selected.id, ...(!manager ? { personId: context.personId } : {}) }} fields={applicationFields} submitLabel="Submit application" />}
        </Panel>
        <Panel title={selfView ? 'My applications' : 'Application review'}>
          <DataTable rows={groupApplications} columns={[
            { key: 'personId', label: 'Applicant', render: row => <PersonName id={row.personId} /> },
            { key: 'availability', label: 'Availability' },
            { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
            { key: 'review', label: 'Review', render: row => manager && row.status === 'pending' ? <Actions>
              <Button size="sm" busy={busy} onClick={() => { void run('ministries.reviewApplication', { id: row.id, decision: 'approve' }) }}>Approve</Button>
              <Button size="sm" tone="secondary" busy={busy} onClick={() => { void run('ministries.reviewApplication', { id: row.id, decision: 'decline' }) }}>Decline</Button>
            </Actions> : row.reviewedDate || 'Awaiting leader review' },
          ]} empty="No applications in your authorized scope for this ministry." />
        </Panel>
      </Grid>
      <Panel title={selfView ? 'My volunteer records' : 'Ministry roster'}>
        <p>{selfView ? 'Only your own volunteer records are returned by the API.' : 'Use the parish identity links below; availability is ministry-scoped and not part of the public directory.'}</p>
        <DataTable rows={roster} onSelect={row => setVolunteerId(row.id)} columns={[
          { key: 'id', label: 'Volunteer record — edit availability' },
          { key: 'personId', label: 'Parishioner', render: row => <PersonName id={row.personId} /> },
          { key: 'roleLabel', label: 'Role' },
          { key: 'availability', label: 'Availability' },
          { key: 'status', label: 'Roster status', render: row => <StatusBadge value={row.status} /> },
          { key: 'action', label: 'Roster action', render: row => manager ? <Button size="sm" tone="secondary" busy={busy} onClick={() => { void run('ministries.roster', { id: row.id, status: row.status === 'active' ? 'inactive' : 'active' }) }}>{row.status === 'active' ? 'Make inactive' : 'Reactivate'}</Button> : 'Self-service availability only' },
        ]} empty="No volunteer records for this ministry in your permitted scope." />
        {editingVolunteer && <ActionForm key={`availability-${editingVolunteer.id}-${context.actorId}`} title={`Availability for ${personLabel(editingVolunteer.personId)}`} action="ministries.availability" initialValues={{ id: editingVolunteer.id, availability: editingVolunteer.availability }} fields={[{ key: 'availability', label: 'Availability', kind: 'textarea', required: true }]} submitLabel="Save availability" onSuccess={() => setVolunteerId('')} />}
      </Panel>
      {manager && <Panel title="Schedule shared-event ministry assignments">
        <p>Assignments use the shared event and parishioner IDs. Recurrence creates actual individual assignment records, not new calendar events. The service rejects date conflicts before saving the whole series.</p>
        {!roster.some(row => row.status === 'active') || !events.length ? <Notice tone="warning">Scheduling requires an active roster volunteer and a scheduled event visible to your role.</Notice> : <ActionForm key={`schedule-${selected.id}-${context.actorId}`} action="ministries.assign" initialValues={{ ministryId: selected.id }} fields={scheduleFields} submitLabel="Schedule assignments" />}
      </Panel>}
      <Panel title={selfView ? 'My service assignments' : 'Service assignments and attendance'}>
        <Field label="Assignment status filter" kind="select" value={scheduleStatus} onChange={event => setScheduleStatus(event.target.value)} options={['all', 'pending', 'accepted', 'declined', 'substitute_requested', 'substituted', 'completed', 'cancelled'].map(value => ({ value, label: value === 'all' ? 'All statuses' : value.replaceAll('_', ' ') }))} />
        <DataTable rows={groupAssignments.filter(row => scheduleStatus === 'all' || row.status === scheduleStatus)} onSelect={row => setAssignmentId(row.id)} columns={[
          { key: 'id', label: 'Assignment — details / substitute' },
          { key: 'date', label: 'Date' },
          { key: 'eventId', label: 'Shared event', render: row => eventLabel(row.eventId) },
          { key: 'personId', label: 'Volunteer', render: row => <PersonName id={row.personId} /> },
          { key: 'roleLabel', label: 'Service role' },
          { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
          { key: 'present', label: 'Attendance', render: row => row.present === true ? 'Present' : row.present === false ? 'Absent' : 'Not recorded' },
          { key: 'action', label: 'Actions', render: row => <Actions>
            {mayRespond(row) && ['pending', 'declined'].includes(row.status) && <Button size="sm" busy={busy} onClick={() => { void run('ministries.respond', { id: row.id, response: 'accept' }) }}>Accept</Button>}
            {mayRespond(row) && ['pending', 'accepted'].includes(row.status) && <Button size="sm" tone="secondary" busy={busy} onClick={() => { void run('ministries.respond', { id: row.id, response: 'decline' }) }}>Decline</Button>}
            {manager && row.status === 'accepted' && row.date <= DEMO_DATE && <><Button size="sm" busy={busy} onClick={() => { void run('ministries.attendance', { assignmentId: row.id, present: true }) }}>Present</Button><Button size="sm" tone="secondary" busy={busy} onClick={() => { void run('ministries.attendance', { assignmentId: row.id, present: false }) }}>Absent</Button></>}
            {manager && openAssignment(row) && <Button size="sm" tone="quiet" busy={busy} onClick={() => { void run('ministries.respond', { id: row.id, response: 'cancel' }) }}>Cancel assignment</Button>}
            {!openAssignment(row) && <span>Final record</span>}
          </Actions> },
        ]} empty="No assignments match this ministry and status within your scope." />
        {inspectingAssignment && <>
          <h3>Assignment {inspectingAssignment.id}</h3>
          <p>{eventLabel(inspectingAssignment.eventId)} · {inspectingAssignment.date} · {inspectingAssignment.roleLabel}. Recurrence: {inspectingAssignment.recurrence}; series: {inspectingAssignment.seriesId || 'Single assignment'}.</p>
          {inspectingAssignment.replacesAssignmentId && <p>Replacement for {inspectingAssignment.replacesAssignmentId}.</p>}
          {inspectingAssignment.replacementAssignmentId && <p>Replacement assignment: {inspectingAssignment.replacementAssignmentId}.</p>}
          {mayRespond(inspectingAssignment) && ['pending', 'accepted'].includes(inspectingAssignment.status) && <ActionForm key={`substitute-${inspectingAssignment.id}-${context.actorId}`} title="Request a substitute" action="ministries.respond" initialValues={{ id: inspectingAssignment.id, response: 'substitute' }} fields={manager ? [{ key: 'substitutePersonId', label: 'Suggested substitute (optional)', options: rosterOptions.filter(option => option.value !== inspectingAssignment.personId), help: 'The replacement must be an active volunteer in this ministry without a date conflict.' }] : []} submitLabel={manager ? 'Request ministry substitute review' : 'Ask the leader to find a substitute'} />}
          {inspectingAssignment.status === 'substitute_requested' && <>
            <p>Substitute requested. {inspectingAssignment.substitutePersonId ? `Suggested volunteer: ${personLabel(inspectingAssignment.substitutePersonId)}.` : 'The leader needs to choose a substitute.'}</p>
            {manager && <ActionForm key={`approve-substitute-${inspectingAssignment.id}-${context.actorId}`} title="Assign replacement volunteer" action="ministries.respond" initialValues={{ id: inspectingAssignment.id, response: 'approve_substitute', substitutePersonId: inspectingAssignment.substitutePersonId || '' }} fields={[{ key: 'substitutePersonId', label: 'Substitute volunteer', required: true, options: rosterOptions.filter(option => option.value !== inspectingAssignment.personId) }]} submitLabel="Approve substitute and create replacement" />}
            {manager && <Button tone="secondary" busy={busy} onClick={() => { void run('ministries.respond', { id: inspectingAssignment.id, response: 'reject_substitute' }) }}>Decline substitute request</Button>}
          </>}
        </>}
        <p>Attendance is final and may be recorded only for accepted assignments on or before the demo business date ({DEMO_DATE}). Future assignment attendance is not fabricated.</p>
      </Panel>
    </>}
  </>
}
