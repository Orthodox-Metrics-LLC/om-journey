import ServiceAssignment from '../home/ServiceAssignment'
import { useEffect, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, Link, nameOf, Notice, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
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
  const filteredGroups = groups.filter(row => `${row.name} ${row.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  const filteredAssignments = groupAssignments.filter(row => scheduleStatus === 'all' || row.status === scheduleStatus)
  const activeRoster = roster.filter(row => row.status === 'active')
  const pendingApplications = groupApplications.filter(row => row.status === 'pending')
  const pendingAssignments = groupAssignments.filter(row => row.status === 'pending')
  const substituteRequests = groupAssignments.filter(row => row.status === 'substitute_requested')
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

  useEffect(() => {
    setShowCreate(false); setVolunteerId(''); setLocalError(''); setLocalNotice('')
    setSelectedId(routeMinistry(path))
    setAssignmentId(''); setScheduleStatus('all')
  }, [context.actorId, path])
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

  const linked = path.match(/^\/ministries\/([^/]+)\/assignments\/([^/]+)$/)
  if (linked) return <ServiceAssignment key={path} ministryId={linked[1]} assignmentId={linked[2]}/>

  return <>
    <PageHeader title="Ministries & volunteers" subtitle="Coordinate parish teams, review applications and prepare service schedules. Changes save through the local parish API." context={scopeLabel}
      breadcrumb={<nav className="chms-breadcrumb" aria-label="Breadcrumb"><Link href="/parish">Parish</Link><span aria-hidden="true">/</span><span aria-current="page">Ministries & volunteers</span></nav>}
      primaryAction={creator ? <Button onClick={() => setShowCreate(value => !value)} aria-expanded={showCreate} aria-controls="ministry-creation">{showCreate ? 'Close creation form' : 'Create ministry'}</Button> : undefined}
      secondaryActions={<DownloadButton filename="ministry-records.csv" content={() => ministriesCsv(state, context)}>Export authorized records</DownloadButton>} />
    <div className="chms-summary-strip" aria-label="Authorized ministry summary">
      <div className="chms-summary-item"><span>Visible ministries</span><strong>{groups.length}</strong><span>{context.role === 'ministry_leader' ? 'Only your leadership scope' : 'Authorized ministry catalog'}</span></div>
      <div className="chms-summary-item"><span>{selfView ? 'My active memberships' : 'Active roster memberships'}</span><strong>{volunteers.filter(row => row.status === 'active').length}</strong><span>{selfView ? 'Your own volunteer records' : 'In your authorized scope'}</span></div>
      <div className="chms-summary-item"><span>{selfView ? 'My unconfirmed assignments' : 'Unconfirmed assignments'}</span><strong>{assignments.filter(row => row.status === 'pending').length}</strong><span>{assignments.filter(row => row.status === 'substitute_requested').length} substitute requests in your scope</span></div>
      <div className="chms-summary-item"><span>Pending applications</span><strong>{applications.filter(row => row.status === 'pending').length}</strong><span>{selfView ? 'Your applications awaiting review' : 'Awaiting ministry review'}</span></div>
    </div>
    {localError && <Notice tone="danger" onDismiss={() => setLocalError('')}>{localError}</Notice>}
    {localNotice && <Notice tone="success" onDismiss={() => setLocalNotice('')}>{localNotice}</Notice>}
    {showCreate && creator && <div id="ministry-creation"><Panel title="Create a parish ministry">
      <p className="chms-intro">Give the team a clear purpose and choose its leader. Creating the ministry also adds the leader to its active roster.</p>
      <ActionForm key={`create-${context.actorId}`} action="ministries.create" fields={[
        { key: 'name', label: 'Ministry name', required: true },
        { key: 'leaderPersonId', label: 'Ministry leader', required: true, options: allPeopleOptions },
        { key: 'description', label: 'Description and purpose', kind: 'textarea', required: true },
      ]} submitLabel="Create ministry and leader roster" onSuccess={result => { setSelectedId(result.record.id); setShowCreate(false) }} />
    </Panel></div>}
    <div id="ministry-catalog"><Panel title={context.role === 'ministry_leader' ? 'Your led ministry' : 'Ministry catalog'} action={<span className="chms-count">{filteredGroups.length} of {groups.length} visible</span>}>
      <div className="chms-toolbar">
        <Field label="Search ministries" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or description" />
        {search && <Button tone="secondary" onClick={() => setSearch('')}>Clear search</Button>}
      </div>
      <p className="chms-intro">Open a ministry name to work with its applications, volunteer availability and service assignments below.</p>
      <DataTable rows={filteredGroups} onSelect={choose} columns={[
        { key: 'name', label: 'Ministry — open details', render: row => <div className="chms-identity"><button type="button" className="chms-text-button" aria-pressed={selected?.id === row.id} onClick={() => choose(row)}>{row.name}</button><span className="chms-muted">{row.description}</span>{selected?.id === row.id && <span className="chms-count">Selected</span>}</div> },
        { key: 'leaderPersonId', label: 'Leader', render: row => <PersonName id={row.leaderPersonId} /> },
        { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
        { key: 'roster', label: selfView ? 'My memberships' : 'Active roster', render: row => volunteers.filter(item => item.ministryId === row.id && item.status === 'active').length },
        { key: 'schedule', label: selfView ? 'My open assignments' : 'Open assignments', render: row => assignments.filter(item => item.ministryId === row.id && ['pending', 'accepted', 'substitute_requested'].includes(item.status)).length },
      ]} empty="No ministries match your search within the authorized scope." />
      {!filteredGroups.length && <div className="chms-empty-state"><p>{search ? 'Clear the search or try a shorter ministry name.' : creator ? 'Use Create ministry above to set up a team and its leader.' : 'Only ministries available to your current parish role appear here.'} {search && selected && 'Your current ministry details remain available below.'}</p></div>}
    </Panel></div>
    {!selected ? <Notice tone="warning">This ministry is unavailable in your current parish role. Choose an authorized ministry from the catalog.</Notice> : <>
      <div id="ministry-overview"><Panel title={`${selected.name} — details`} action={<DownloadButton filename={`${selected.id}-roster-and-schedule.csv`} content={() => ministriesCsv(state, context, selected.id)}>Export this ministry</DownloadButton>}>
        <nav className="chms-breadcrumb" aria-label="Selected ministry"><a href="#ministry-catalog">Ministry catalog</a><span aria-hidden="true">/</span><span aria-current="location">{selected.name}</span></nav>
        <div className="chms-identity"><p>{selected.description}</p><span className="chms-muted">Leader: <PersonName id={selected.leaderPersonId} /> · Ministry ID: {selected.id}</span></div>
        {selected.announcement && <Notice title="Ministry announcement">{selected.announcement}</Notice>}
        <div className="chms-summary-strip" aria-label={`${selected.name} summary`}>
          <div className="chms-summary-item"><span>{selfView ? 'My active memberships here' : 'Active volunteers here'}</span><strong>{activeRoster.length}</strong><span>{roster.length} volunteer records in this ministry</span></div>
          <div className="chms-summary-item"><span>Applications awaiting review</span><strong>{pendingApplications.length}</strong><span>{groupApplications.length} applications in this ministry</span></div>
          <div className="chms-summary-item"><span>Assignments awaiting confirmation</span><strong>{pendingAssignments.length}</strong><span>{substituteRequests.length} substitute requests in this ministry</span></div>
        </div>
        <nav className="chms-toolbar" aria-label="Ministry sections"><a href="#ministry-applications">Applications</a><a href="#ministry-roster">Volunteer roster</a><a href="#ministry-assignments">Service assignments</a><a href="#ministry-documents">{manager ? 'Details & documents' : 'Document references'}</a></nav>
        <p className="chms-inline-note">{selfView ? 'Counts and records below are limited to your own service in this ministry, not its full roster.' : 'Counts and records below are limited to this ministry within your authorized scope.'}</p>
      </Panel></div>
      <div id="ministry-applications"><Grid>
        <Panel title={selfView ? 'Apply to this ministry' : 'Submit a volunteer application'}>
          <p className="chms-intro">{selfView ? 'Share when you can serve so the ministry leader can review your application.' : 'Record a parishioner’s service interests and availability before adding them to the roster.'}</p>
          {selfView && alreadyMember ? <div className="chms-empty-state"><p>You already have an active membership here. Update your availability in your roster record below.</p><a href="#ministry-roster">Go to my volunteer record</a></div> : selfView && submittedAlready ? <div className="chms-empty-state"><p>Your application is awaiting ministry review. Its status is shown below.</p></div> : <ActionForm key={`apply-${selected.id}-${context.actorId}`} action="ministries.apply" initialValues={{ ministryId: selected.id, ...(!manager ? { personId: context.personId } : {}) }} fields={applicationFields} submitLabel="Submit application" />}
        </Panel>
        <Panel title={selfView ? 'My applications' : 'Application review'} action={<span className="chms-count">{pendingApplications.length} pending</span>}>
          <p className="chms-intro">{selfView ? 'Track the ministry leader’s review here.' : 'Approval adds or reactivates the volunteer on this ministry’s roster with the availability supplied.'}</p>
          <DataTable rows={groupApplications} columns={[
            { key: 'personId', label: 'Applicant', render: row => <PersonName id={row.personId} /> },
            { key: 'availability', label: 'Availability' },
            { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
            { key: 'review', label: 'Review', render: row => manager && row.status === 'pending' ? <Actions>
              <Button size="sm" busy={busy} onClick={() => { void run('ministries.reviewApplication', { id: row.id, decision: 'approve' }) }}>Approve</Button>
              <Button size="sm" tone="secondary" busy={busy} onClick={() => { void run('ministries.reviewApplication', { id: row.id, decision: 'decline' }) }}>Decline</Button>
            </Actions> : row.reviewedDate || 'Awaiting leader review' },
          ]} empty="No applications in your authorized scope for this ministry." />
          {!groupApplications.length && <p className="chms-inline-note">Submitted applications will appear here for ministry review.</p>}
        </Panel>
      </Grid></div>
      <div id="ministry-roster"><Panel title={selfView ? 'My volunteer records' : 'Ministry roster'} action={<span className="chms-count">{activeRoster.length} active · {roster.length} total</span>}>
        <p className="chms-intro">{selfView ? 'Only your own volunteer records are returned by the API.' : 'Names use existing parish identities; availability is ministry-scoped and not part of the public directory.'}</p>
        <p className="chms-inline-note">Select a volunteer record ID to edit availability. {manager && 'Resolve open assignments before making a volunteer inactive; a ministry leader must be replaced first.'}</p>
        <DataTable rows={roster} onSelect={row => setVolunteerId(row.id)} columns={[
          { key: 'id', label: 'Volunteer record — edit availability', render: row => <button type="button" className="chms-text-button" aria-pressed={editingVolunteer?.id === row.id} onClick={() => setVolunteerId(row.id)}>{row.id}</button> },
          { key: 'personId', label: 'Parishioner', render: row => <PersonName id={row.personId} /> },
          { key: 'roleLabel', label: 'Role' },
          { key: 'availability', label: 'Availability' },
          { key: 'status', label: 'Roster status', render: row => <StatusBadge value={row.status} /> },
          { key: 'action', label: 'Roster action', render: row => manager ? <Button size="sm" tone="secondary" busy={busy} onClick={() => { void run('ministries.roster', { id: row.id, status: row.status === 'active' ? 'inactive' : 'active' }) }}>{row.status === 'active' ? 'Make inactive' : 'Reactivate'}</Button> : 'Self-service availability only' },
        ]} empty="No volunteer records for this ministry in your permitted scope." />
        {!roster.length && <div className="chms-empty-state"><p>{manager ? 'Approve a volunteer application to add a member before scheduling service.' : 'An approved application creates your volunteer record here.'}</p><a href="#ministry-applications">{manager ? 'Go to volunteer applications' : 'Go to my ministry application'}</a></div>}
        {editingVolunteer && <section className="chms-panel" aria-label="Selected volunteer availability">
          <div className="chms-toolbar"><span className="chms-count">Volunteer record {editingVolunteer.id}</span><Button tone="quiet" onClick={() => setVolunteerId('')}>Close availability editor</Button></div>
          <ActionForm key={`availability-${editingVolunteer.id}-${context.actorId}`} title={`Availability for ${personLabel(editingVolunteer.personId)}`} action="ministries.availability" initialValues={{ id: editingVolunteer.id, availability: editingVolunteer.availability }} fields={[{ key: 'availability', label: 'Availability', kind: 'textarea', required: true }]} submitLabel="Save availability" onSuccess={() => setVolunteerId('')} />
        </section>}
      </Panel></div>
      <div id="ministry-assignments">
        {manager && <Panel title="Schedule shared-event ministry assignments">
          <p className="chms-intro">Choose an active volunteer and a shared event, then set the service role and dates.</p>
          <p className="chms-inline-note">Assignments use the shared event and parishioner IDs. Recurrence creates actual individual assignment records, not new calendar events. The service rejects date conflicts before saving the whole series.</p>
          {!roster.some(row => row.status === 'active') || !events.length ? <Notice tone="warning">Scheduling requires an active roster volunteer and a scheduled event visible to your role.</Notice> : <ActionForm key={`schedule-${selected.id}-${context.actorId}`} action="ministries.assign" initialValues={{ ministryId: selected.id }} fields={scheduleFields} submitLabel="Schedule assignments" />}
          {!activeRoster.length && <p className="chms-inline-note"><a href="#ministry-applications">Review applications</a> to add an active volunteer to the roster.</p>}
          {!events.length && <p className="chms-inline-note">No scheduled events are visible to your role. Ask an authorized parish event operator to prepare the shared event.</p>}
        </Panel>}
        <Panel title={selfView ? 'My service assignments' : 'Service assignments and attendance'} action={<span className="chms-count">{filteredAssignments.length} of {groupAssignments.length} assignments</span>}>
          <div className="chms-toolbar">
            <Field label="Assignment status filter" kind="select" value={scheduleStatus} onChange={event => setScheduleStatus(event.target.value)} options={['all', 'pending', 'accepted', 'declined', 'substitute_requested', 'substituted', 'completed', 'cancelled'].map(value => ({ value, label: value === 'all' ? 'All statuses' : value.replaceAll('_', ' ') }))} />
            {scheduleStatus !== 'all' && <Button tone="secondary" onClick={() => setScheduleStatus('all')}>Show all assignments</Button>}
          </div>
          <p className="chms-intro">Confirm or decline service in the list. Open an assignment ID for its series details and substitute requests.</p>
          <DataTable rows={filteredAssignments} onSelect={row => setAssignmentId(row.id)} columns={[
            { key: 'id', label: 'Assignment — details / substitute', render: row => <button type="button" className="chms-text-button" aria-pressed={inspectingAssignment?.id === row.id} onClick={() => setAssignmentId(row.id)}>{row.id}</button> },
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
              {!openAssignment(row) && <span className="chms-muted">Final record</span>}
            </Actions> },
          ]} empty="No assignments match this ministry and status within your scope." />
          {!filteredAssignments.length && <div className="chms-empty-state"><p>{groupAssignments.length ? 'Choose All statuses to see the ministry’s other assignments.' : manager ? 'Schedule service above once an active volunteer and shared event are available.' : 'Assignments from your ministry leader will appear here for you to confirm.'}</p></div>}
          {inspectingAssignment && <section className="chms-panel" aria-label={`Assignment ${inspectingAssignment.id} details`}>
            <div className="chms-toolbar"><div className="chms-identity"><h3>Assignment {inspectingAssignment.id}</h3><span className="chms-muted"><PersonName id={inspectingAssignment.personId} /> · {inspectingAssignment.roleLabel}</span></div><StatusBadge value={inspectingAssignment.status} /><Button tone="quiet" onClick={() => setAssignmentId('')}>Close assignment details</Button></div>
            <p>{eventLabel(inspectingAssignment.eventId)} · {inspectingAssignment.date} · {inspectingAssignment.roleLabel}. Recurrence: {inspectingAssignment.recurrence}; series: {inspectingAssignment.seriesId || 'Single assignment'}.</p>
            {inspectingAssignment.replacesAssignmentId && <p>Replacement for {inspectingAssignment.replacesAssignmentId}.</p>}
            {inspectingAssignment.replacementAssignmentId && <p>Replacement assignment: {inspectingAssignment.replacementAssignmentId}.</p>}
            {mayRespond(inspectingAssignment) && ['pending', 'accepted'].includes(inspectingAssignment.status) && <ActionForm key={`substitute-${inspectingAssignment.id}-${context.actorId}`} title="Request a substitute" action="ministries.respond" initialValues={{ id: inspectingAssignment.id, response: 'substitute' }} fields={manager ? [{ key: 'substitutePersonId', label: 'Suggested substitute (optional)', options: rosterOptions.filter(option => option.value !== inspectingAssignment.personId), help: 'The replacement must be an active volunteer in this ministry without a date conflict.' }] : []} submitLabel={manager ? 'Request ministry substitute review' : 'Ask the leader to find a substitute'} />}
            {inspectingAssignment.status === 'substitute_requested' && <>
              <p>Substitute requested. {inspectingAssignment.substitutePersonId ? `Suggested volunteer: ${personLabel(inspectingAssignment.substitutePersonId)}.` : 'The leader needs to choose a substitute.'}</p>
              {manager && <ActionForm key={`approve-substitute-${inspectingAssignment.id}-${context.actorId}`} title="Assign replacement volunteer" action="ministries.respond" initialValues={{ id: inspectingAssignment.id, response: 'approve_substitute', substitutePersonId: inspectingAssignment.substitutePersonId || '' }} fields={[{ key: 'substitutePersonId', label: 'Substitute volunteer', required: true, options: rosterOptions.filter(option => option.value !== inspectingAssignment.personId) }]} submitLabel="Approve substitute and create replacement" />}
              {manager && <Button tone="secondary" busy={busy} onClick={() => { void run('ministries.respond', { id: inspectingAssignment.id, response: 'reject_substitute' }) }}>Decline substitute request</Button>}
            </>}
          </section>}
          <p className="chms-inline-note">Attendance is final and may be recorded only for accepted assignments on or before the demo business date ({DEMO_DATE}). Future assignment attendance is not fabricated.</p>
          <p className="chms-inline-note">{assignments.filter(row => row.present === true).length} present / {assignments.filter(row => typeof row.present === 'boolean').length} attendance records across your authorized scope.</p>
        </Panel>
      </div>
      <div id="ministry-documents"><Panel title={manager ? 'Ministry details & document references' : 'Document references'}>
        {selected.documentReferences?.length ? <ul>{selected.documentReferences.map((doc: { label: string; reference: string }, index: number) => <li key={`${doc.reference}-${index}`}><strong>{doc.label}</strong>: <code>{doc.reference}</code></li>)}</ul> : <p className="chms-muted">No document references attached.</p>}
        <p className="chms-inline-note">References identify existing parish/OM documents. This local module does not upload documents or connect to OM File Manager.</p>
        {manager && <>
          <p className="chms-intro">Maintain the team’s purpose, announcement and existing document references. Announcements are saved locally, not sent as email or SMS.</p>
          <ActionForm key={`details-${selected.id}-${context.actorId}-${selected.updatedAt}`} title="Edit ministry details" initialValues={{ id: selected.id, name: selected.name, description: selected.description, leaderPersonId: selected.leaderPersonId, announcement: selected.announcement, references: (selected.documentReferences ?? []).map((doc: { label: string; reference: string }) => `${doc.label} | ${doc.reference}`).join('\n') }} fields={[
            { key: 'name', label: 'Name', required: true },
            { key: 'description', label: 'Purpose', kind: 'textarea', required: true },
            ...(creator ? [{ key: 'leaderPersonId', label: 'Leader', required: true, options: allPeopleOptions } satisfies FieldSpec] : []),
            { key: 'announcement', label: 'Ministry announcement', kind: 'textarea', help: 'Saved to the ministry details; not an email/SMS send.' },
            { key: 'references', label: 'Document references', kind: 'textarea', help: 'One per line: Document label | Existing reference ID. At most ten. No remote URLs.' },
          ]} onSubmit={values => {
            const references = String(values.references ?? '').split(/\r?\n/).filter(line => line.trim()).map(line => { const separator = line.indexOf('|'); if (separator < 1) throw new Error('Each document line needs a label | reference ID.'); return { label: line.slice(0, separator).trim(), reference: line.slice(separator + 1).trim() } })
            return command('ministries.update', { id: selected.id, name: values.name, description: values.description, announcement: values.announcement, documentReferences: references, ...(creator ? { leaderPersonId: values.leaderPersonId } : {}) })
          }} submitLabel="Save ministry details" />
        </>}
      </Panel></div>
    </>}
  </>
}
