import { useEffect, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, Link, MetricCard, nameOf, Notice, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
import type { FieldSpec } from '../ui'
import { calendarRows, CALENDAR_DISCLAIMER, COUNCIL_POSITIONS, exportCalendar, exportCouncil, exportRequests, REFERENCE_TYPES, REQUEST_STATUSES, REQUEST_TYPES } from './orthodox'

const label = (value: string) => value.replaceAll('_', ' ').replace(/^./, ch => ch.toUpperCase())
const choices = (values: readonly string[]) => values.map(value => ({ value, label: label(value) }))
const choose = { value: '', label: 'Choose an option' }
const yesNo = [{ value: 'false', label: 'No — priest only' }, { value: 'true', label: 'Yes — explicitly share with own household' }]
const closed = ['completed', 'rejected', 'cancelled']
function ReviewRequest({ request }: { request: ChmsRow }) {
  const { context, command } = useChms()
  const clergy = context.role === 'priest'
  const pending = ['submitted', 'triaged', 'information_requested'].includes(request.status)
  const allowed = pending ? ['triage', 'request_information', ...(clergy ? ['approve', 'reject'] : [])] : clergy && request.status === 'approved' ? ['schedule'] : clergy && request.status === 'scheduled' ? ['complete'] : []
  const [decision, setDecision] = useState(allowed[0] ?? '')
  const fields: FieldSpec[] = [
    { key: 'notes', label: clergy ? 'Review reason — clergy decision notes remain priest-only' : 'Administrative triage notes — visible to queue staff, not the household', required: true, kind: 'textarea' },
    ...(['approve', 'schedule'].includes(decision) ? [{ key: 'scheduleDate', label: decision === 'schedule' ? 'Confirmed date — required' : 'Confirmed date — optional; leave empty for approval only', type: 'date', required: decision === 'schedule' }] : []),
  ]
  if (!allowed.length) return <Notice>This request is {label(request.status).toLowerCase()}.{!clergy && !closed.includes(request.status) ? ' Further ecclesiastical processing requires the priest.' : ''}</Notice>
  return <>
    <Field label="Processing decision" kind="select" value={decision} options={choices(allowed)} onChange={event => setDecision(event.target.value)} />
    <ActionForm key={`${request.id}-${request.status}-${decision}`} title={clergy ? 'Commit a priest review decision' : 'Administer the queue without ecclesiastical approval'} fields={fields} onSubmit={values => command('orthodox.reviewRequest', { id: request.id, decision, notes: values.notes, ...(['approve', 'schedule'].includes(decision) ? { scheduleDate: values.scheduleDate } : {}) })} submitLabel={clergy ? 'Save priest decision' : 'Save administrative triage'} />
  </>
}
function CouncilEditor({ record, onSaved }: { record?: ChmsRow; onSaved: () => void }) {
  const { state } = useChms()
  return <ActionForm key={record?.id ?? 'new-council-term'} title={record ? `Edit council term ${record.id}` : 'Add a council term'} action="orthodox.saveCouncilMember" initialValues={record ? { id: record.id, personId: record.personId, position: record.position, termStart: record.termStart, termEnd: record.termEnd, status: record.status, notes: record.notes } : { status: 'active', position: 'member', termStart: DEMO_DATE }} fields={[
    { key: 'personId', label: 'Parish person — existing terms cannot be reassigned', required: true, options: [choose, ...state.collections.people.filter(person => record ? person.id === record.personId : person.status === 'active').map(person => ({ value: person.id, label: `${nameOf(person)} (${person.id})` }))] },
    { key: 'position', label: 'Council position', required: true, options: choices(COUNCIL_POSITIONS) },
    { key: 'termStart', label: 'Term start', required: true, type: 'date' }, { key: 'termEnd', label: 'Term end', required: true, type: 'date' },
    { key: 'status', label: 'Term status', required: true, options: choices(['active', 'inactive']) }, { key: 'notes', label: 'Administrative roster notes', kind: 'textarea' },
  ]} submitLabel={record ? 'Save council term' : 'Add council term'} onSuccess={onSaved} />
}
export default function OrthodoxPage({ path = '' }: { path?: string }) {
  const { state, context, busy, command } = useChms()
  const clergy = context.role === 'priest'
  const queue = ['priest', 'administrator', 'secretary'].includes(context.role) && can(context, 'worship.read')
  const settingsEditor = ['priest', 'administrator'].includes(context.role)
  const initialView = () => path.includes('reference') ? 'references' : path.includes('council') ? 'council' : path.includes('calendar') || path.includes('settings') ? 'calendar' : path.includes('submit') ? 'submit' : 'requests'
  const [view, setView] = useState(initialView), [selectedId, setSelected] = useState(''), [councilId, setCouncilId] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState(''), [type, setType] = useState(''), [error, setError] = useState('')
  useEffect(() => { setView(initialView()); setSelected(''); setCouncilId(''); setSearch(''); setStatus(''); setType(''); setError('') }, [path, context.role])
  const people = state.collections.people
  const family = people.filter(person => person.id === context.personId || person.householdId === context.householdId && person.projection === 'family')
  const applicants = (queue ? people : family).filter(person => !['deceased', 'transferred'].includes(person.status))
  const requests = state.collections.worshipRequests
  const references = state.collections.sacramentalReferences
  const council = state.collections.councilMembers
  const filtered = requests.filter(row => (!status || row.status === status) && (!type || row.type === type) && (!search.trim() || [row.id, row.type, ...(row.names ?? []), nameOf(people.find(person => person.id === row.personId))].join(' ').toLowerCase().includes(search.trim().toLowerCase())))
  const selected = requests.find(row => row.id === selectedId)
  const councilRecord = council.find(row => row.id === councilId)
  const notifications: ChmsRow[] = [...requests.map(record => ({ record, collection: 'worshipRequests' })), ...references.map(record => ({ record, collection: 'sacramentalReferences' }))].flatMap(({ record, collection }) => (record.notifications ?? []).map((notice: any) => ({ ...notice, tenantId: record.tenantId, createdAt: notice.at, updatedAt: notice.at, recordId: record.id, collection })))
  const changeView = (next: string) => { setView(next); setSelected(''); setError('') }
  if (!can(context, 'worship.read')) return <Notice tone="warning">This workspace requires worship read access. Command authorization is enforced by the parish service.</Notice>
  return <div key={context.role}>
    <PageHeader title="Orthodox Faith & Worship" subtitle="Administrative parish requests and authorized profile references. OM Records remains authoritative for official sacramental records." context={`${clergy ? 'Priest: clergy review and authorized links' : queue ? 'Administrative queue: no independent ecclesiastical decisions' : 'Own-household requests and explicitly family-visible references'} · Fictional local demonstration`} primaryAction={<Button onClick={() => changeView('submit')}>Submit a parish request</Button>} secondaryActions={<DownloadButton filename={`orthodox-requests-${DEMO_DATE}.csv`} content={() => exportRequests(filtered)}>Export permitted requests</DownloadButton>} />
    <Grid>
      <MetricCard label="Awaiting review" value={requests.filter(row => ['submitted', 'triaged', 'information_requested'].includes(row.status)).length} context="Undecided requests visible to your role" />
      <MetricCard label="Confirmed requests" value={requests.filter(row => row.status === 'scheduled').length} context="Persisted priest-approved scheduled requests" />
      <MetricCard label="Authorized references" value={references.filter(row => row.status === 'linked').length} context="Only identifiers permitted in your projection" />
      <MetricCard label="Current council terms" value={council.filter(row => row.status === 'active' && row.termStart <= DEMO_DATE && row.termEnd >= DEMO_DATE).length} context={`Active terms covering ${DEMO_DATE}; roster does not grant roles`} />
    </Grid>
    <Actions>{[{ id: 'requests', title: queue ? 'Parish request queue' : 'My household requests' }, { id: 'submit', title: 'Submit request' }, { id: 'references', title: 'OM Records references' }, { id: 'calendar', title: 'Sample calendar & settings' }, { id: 'council', title: 'Parish council' }, { id: 'notifications', title: `Local notices (${notifications.filter(row => !row.read).length} unread)` }].map(tab => <Button key={tab.id} tone={view === tab.id ? 'primary' : 'quiet'} aria-pressed={view === tab.id} onClick={() => changeView(tab.id)}>{tab.title}</Button>)}</Actions>
    {error && <Notice tone="danger">{error}</Notice>}
    {view === 'submit' && <Panel title="Submit an Orthodox administrative request"><Notice>A requested date is not a confirmed appointment. Provide administrative information only, not confession, pastoral-care case details or sacramental registry data. Names and fixtures in this demonstration are fictional.</Notice>
      <ActionForm action="orthodox.submitRequest" fields={[
        { key: 'type', label: 'Request type', required: true, options: [choose, ...choices(REQUEST_TYPES)] },
        { key: 'personId', label: queue ? 'Parish applicant' : 'Your own household applicant', required: true, options: [choose, ...applicants.map(person => ({ value: person.id, label: `${nameOf(person)} (${person.id})` }))], defaultValue: applicants.some(person => person.id === context.personId) ? context.personId : '' },
        { key: 'requestedDate', label: 'Requested date', required: true, type: 'date', defaultValue: DEMO_DATE },
        { key: 'names', label: 'Memorial or preparation names', kind: 'textarea', help: 'Required for memorial requests. Separate names with commas, semicolons or new lines; at most 50.' },
        { key: 'notes', label: 'Applicant administrative notes', kind: 'textarea', help: 'Visible to your household and authorized queue staff.' },
      ]} submitLabel="Submit request for review" onSuccess={result => { setSelected(result.record.id); setView('requests') }} />
    </Panel>}
    {view === 'requests' && <Panel title={queue ? 'Parish request queue' : 'My household requests'}>
      {!clergy && queue && <Notice title="Clergy boundary">You may triage and request information. Approval, rejection, confirmed scheduling and completion require the priest, including when the administrator has wildcard permissions.</Notice>}
      <div className="chms-form-grid"><Field label="Search request ID, type, applicant or memorial names" value={search} onChange={event => setSearch(event.target.value)} /><Field label="Workflow status" kind="select" value={status} options={[{ value: '', label: 'All permitted statuses' }, ...choices(REQUEST_STATUSES)]} onChange={event => setStatus(event.target.value)} /><Field label="Request type" kind="select" value={type} options={[{ value: '', label: 'All request types' }, ...choices(REQUEST_TYPES)]} onChange={event => setType(event.target.value)} /></div>
      <DataTable rows={filtered} onSelect={row => setSelected(row.id)} columns={[{ key: 'id', label: 'Open request' }, { key: 'type', label: 'Type', render: row => label(row.type) }, { key: 'personId', label: 'Applicant', render: row => <PersonName id={row.personId} /> }, { key: 'requestedDate', label: 'Requested date' }, { key: 'scheduleDate', label: 'Confirmed date' }, { key: 'status', label: 'Workflow', render: row => <StatusBadge value={row.status} /> }]} empty="No requests match your permitted scope and filters." />
      {selected && <section><h3>{label(selected.type)} — {selected.id}</h3><Actions><Link href={`/people/${selected.personId}`}>Open permitted applicant profile</Link><Button tone="quiet" onClick={() => setSelected('')}>Close request detail</Button></Actions><p><strong>Names:</strong> {(selected.names ?? []).join('; ') || 'None supplied'}</p><p><strong>Applicant notes:</strong> {selected.notes || 'None supplied'}</p>
        <h3>Persisted workflow history</h3><DataTable rows={(selected.history ?? []).map((entry: any, index: number) => ({ ...entry, id: `${selected.id}:history:${index}`, tenantId: selected.tenantId, createdAt: entry.at, updatedAt: entry.at }))} columns={[{ key: 'at', label: 'Demo time' }, { key: 'decision', label: 'Action', render: row => label(row.decision) }, { key: 'from', label: 'From' }, { key: 'to', label: 'To' }, { key: 'notes', label: 'Permitted review notes' }]} />
        {queue && <ReviewRequest key={`${selected.id}-${selected.status}-${context.role}`} request={selected} />}
        {!closed.includes(selected.status) && (clergy || family.some(person => person.id === selected.personId)) && <ActionForm title="Withdraw this request" action="orthodox.cancelRequest" initialValues={{ id: selected.id }} fields={[{ key: 'notes', label: 'Cancellation reason', required: true, kind: 'textarea' }]} submitLabel="Cancel request, retain history" />}
      </section>}
    </Panel>}
    {view === 'references' && <>
      <Panel title="Authorized OM Records profile connections"><Notice title="Reference-only boundary">Journey stores an opaque identifier, type and authorization metadata. It does not store or retrieve sacramental dates, locations, celebrants, register pages or certificate contents. No live OM Records integration is configured.</Notice>
        <DataTable rows={references} columns={[{ key: 'externalId', label: 'Authorized external identifier' }, { key: 'personId', label: 'Connected profile', render: row => <Link href={`/people/${row.personId}`}><PersonName id={row.personId} /> — permitted profile</Link> }, { key: 'recordSystem', label: 'Authority' }, { key: 'type', label: 'Reference type' }, { key: 'status', label: 'Access status', render: row => <StatusBadge value={row.status} /> }, { key: 'visibleToFamily', label: 'Family sharing', render: row => row.visibleToFamily ? 'Explicitly shared' : 'Priest only' }, ...(clergy ? [{ key: 'authorizationReason', label: 'Priest authorization reason' }] : [])]} empty="No explicitly authorized references are visible to this role. Private reference records are not loaded." />
      </Panel>
      {clergy ? <Panel title="Authorize a reference connection"><ActionForm fields={[
        { key: 'personId', label: 'Parish person', required: true, collection: 'people' },
        { key: 'recordSystem', label: 'Authoritative system', required: true, options: [{ value: 'OM Records', label: 'OM Records' }], defaultValue: 'OM Records' },
        { key: 'externalId', label: 'Opaque external identifier', required: true, help: 'Use a fictional identifier here. Real identifiers require verified authorization outside this demonstration.' },
        { key: 'type', label: 'Reference type', required: true, options: [choose, ...choices(REFERENCE_TYPES)] },
        { key: 'authorizationReason', label: 'Priest authorization reason', required: true, kind: 'textarea' },
        { key: 'visibleToFamily', label: 'Explicit household authorization', required: true, options: yesNo, defaultValue: 'false' },
      ]} onSubmit={values => command('orthodox.linkReference', { ...values, visibleToFamily: values.visibleToFamily === 'true' })} submitLabel="Authorize and link reference" />
        {references.some(row => row.status === 'linked') && <ActionForm title="Revoke Journey reference access" action="orthodox.revokeReference" fields={[{ key: 'id', label: 'Linked reference', required: true, options: [choose, ...references.filter(row => row.status === 'linked').map(row => ({ value: row.id, label: `${row.externalId} (${row.id})` }))] }, { key: 'reason', label: 'Revocation reason', required: true, kind: 'textarea' }]} submitLabel="Revoke reference access" />}
      </Panel> : <Notice>Only a priest may authorize or revoke sacramental reference connections. Secretaries cannot view restricted references; administrators do not inherit clergy authority. Own-household, explicitly family-visible identifiers may be viewed above.</Notice>}
    </>}
    {view === 'calendar' && <>
      <Panel title={`${state.settings.calendar === 'old' ? 'Old' : 'New'} calendar — sample administrative fixtures`} action={<DownloadButton filename={`orthodox-sample-calendar-${state.settings.calendar}.csv`} content={() => exportCalendar(state.settings.calendar)}>Export labeled sample calendar</DownloadButton>}>
        <Notice tone="warning" title="Not an authoritative liturgical calendar">{CALENDAR_DISCLAIMER}</Notice><p><strong>Administrative jurisdiction label:</strong> {state.settings.jurisdiction}</p>
        <DataTable rows={calendarRows(state.settings.calendar)} columns={[{ key: 'title', label: 'Sample item' }, { key: 'kind', label: 'Kind', render: row => label(row.kind) }, { key: 'start', label: 'Sample civil start' }, { key: 'end', label: 'Sample civil end' }, { key: 'names', label: 'Sample name-day names' }]} />
      </Panel>
      {settingsEditor ? <Panel title="Save administrative settings"><ActionForm key={`settings-${state.revision}`} action="orthodox.saveSettings" initialValues={{ calendar: state.settings.calendar, jurisdiction: state.settings.jurisdiction }} fields={[{ key: 'calendar', label: 'Calendar convention', required: true, options: [{ value: 'new', label: 'New calendar — sample fixture set' }, { value: 'old', label: 'Old calendar — sample fixture set' }] }, { key: 'jurisdiction', label: 'Administrative jurisdiction label', required: true, help: 'A local label only; not a canonical affiliation or jurisdiction transfer.' }]} submitLabel="Save calendar and jurisdiction label" /></Panel> : <Notice>Calendar settings are read-only for this role. The priest or parish administrator can change the administrative convention and label.</Notice>}
    </>}
    {view === 'council' && <Panel title="Parish council terms" action={<DownloadButton filename={`orthodox-council-${DEMO_DATE}.csv`} content={() => exportCouncil(council)}>Export permitted council roster</DownloadButton>}>
      <Notice>Roster terms are administrative records, not authentication grants, canonical appointments, election certification or meeting minutes. Staff can maintain terms; other roles see the active roster only.</Notice>
      <DataTable rows={council} columns={[{ key: 'personId', label: 'Council member', render: row => <PersonName id={row.personId} /> }, { key: 'position', label: 'Position', render: row => label(row.position) }, { key: 'termStart', label: 'Term start' }, { key: 'termEnd', label: 'Term end' }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }, ...(queue ? [{ key: 'edit', label: 'Manage term', render: (row: ChmsRow) => <Button tone="quiet" onClick={() => setCouncilId(row.id)}>Edit term</Button> }] : [])]} />
      {queue && <><Actions><Button tone="secondary" onClick={() => setCouncilId('')}>New council term</Button></Actions><CouncilEditor record={councilRecord} onSaved={() => setCouncilId('')} />{councilRecord && <><h3>Term history</h3><DataTable rows={(councilRecord.history ?? []).map((entry: any, index: number) => ({ ...entry, id: `${councilRecord.id}:${index}`, tenantId: councilRecord.tenantId, createdAt: entry.at, updatedAt: entry.at }))} columns={[{ key: 'at', label: 'Demo time' }, { key: 'decision', label: 'Action' }, { key: 'notes', label: 'Administrative notes' }]} /></>}</>}
    </Panel>}
    {view === 'notifications' && <Panel title="Local Orthodox notification inbox"><Notice>These are persisted in-app workflow notices inside the Orthodox records. No email, SMS, external push or live parish message is sent. Notices and counts are limited to your role projection.</Notice>
      <DataTable rows={notifications} columns={[{ key: 'at', label: 'Demo time' }, { key: 'recordId', label: 'Related record' }, { key: 'message', label: 'Notice' }, { key: 'read', label: 'Read state', render: row => row.read ? 'Read' : 'Unread' }, { key: 'action', label: 'Action', render: row => row.read ? 'No action needed' : <Button tone="quiet" busy={busy} onClick={async () => { setError(''); try { await command('orthodox.readNotification', { collection: row.collection, id: row.recordId, notificationId: row.id }) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Notification could not be marked read.') } }}>Mark read</Button> }]} empty="No local Orthodox notices are visible to this role." />
    </Panel>}
  </div>
}
