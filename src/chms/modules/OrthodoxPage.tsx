import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import RequestRecords from '../heritage/RequestRecords'
import { RequestQueue } from '../worship/RequestQueue'
import FamilyReply from '../member/FamilyReply'
import ConnectMemorial from '../heritage/ConnectMemorial'
import { can, DEMO_DATE } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, go, Grid, Link, nameOf, Notice, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
import type { FieldSpec } from '../ui'
import { calendarRows, CALENDAR_DISCLAIMER, COUNCIL_POSITIONS, exportCalendar, exportCouncil, REFERENCE_TYPES, REQUEST_TYPES } from './orthodox'

const label = (value: string) => value.replaceAll('_', ' ').replace(/^./, ch => ch.toUpperCase())
const choices = (values: readonly string[]) => values.map(value => ({ value, label: label(value) }))
const choose = { value: '', label: 'Choose an option' }
const yesNo = [{ value: 'false', label: 'No — priest only' }, { value: 'true', label: 'Yes — explicitly share with own household' }]
const closed = ['completed', 'rejected', 'cancelled']
const dateLabel = (value?: string) => {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

function ReviewRequest({ request }: { request: ChmsRow }) {
  const { context, command } = useChms()
  const clergy = context.role === 'priest'
  const pending = ['submitted', 'triaged', 'information_requested'].includes(request.status)
  const allowed = pending ? ['triage', 'request_information', ...(clergy ? ['approve', 'reject'] : [])] : clergy && request.status === 'approved' ? ['schedule'] : clergy && request.status === 'scheduled' ? ['complete'] : []
  const [decision, setDecision] = useState(allowed[0] ?? '')
  const fields: FieldSpec[] = [
    ...(decision === 'request_information' ? [{key:'question', label:'Question for the family', required:true, kind:'textarea' as const,
      help:'The household will see this question and can reply from My Parish. Keep private review notes below.'}] : []),
    { key: 'notes', label: clergy ? 'Review reason — clergy decision notes remain priest-only' : 'Administrative triage notes — visible to queue staff, not the household', required: true, kind: 'textarea' },
    ...(['approve', 'schedule'].includes(decision) ? [{ key: 'scheduleDate', label: decision === 'schedule' ? 'Confirmed date — required' : 'Confirmed date — optional; leave empty for approval only', type: 'date', required: decision === 'schedule' }] : []),
  ]
  if (!allowed.length) return <Notice>This request is {label(request.status).toLowerCase()}.{!clergy && !closed.includes(request.status) ? ' The priest will handle the next step.' : ''}</Notice>
  return <>
    <p className="chms-intro">{clergy ? 'Add a date when approving to confirm the service in one step.' : 'Review the details for the priest or send a question to the household.'}</p>
    <Field label="Processing decision" kind="select" value={decision} options={choices(allowed)} onChange={event => setDecision(event.target.value)} />
    <ActionForm key={`${request.id}-${request.status}-${decision}`} fields={fields} onSubmit={values => command('orthodox.reviewRequest', { id: request.id, decision, notes: values.notes, ...(decision === 'request_information' ? {question:values.question} : {}), ...(['approve', 'schedule'].includes(decision) ? { scheduleDate: values.scheduleDate } : {}) })} submitLabel={clergy ? 'Save priest decision' : 'Save administrative triage'} />
  </>
}

function CouncilEditor({ record, onSaved }: { record?: ChmsRow; onSaved: () => void }) {
  const { state } = useChms()
  return <ActionForm key={record?.id ?? 'new-council-term'} title={record ? `Edit council term ${record.id}` : 'Add a council term'} action="orthodox.saveCouncilMember" initialValues={record ? { id: record.id, personId: record.personId, position: record.position, termStart: record.termStart, termEnd: record.termEnd, status: record.status, notes: record.notes } : { status: 'active', position: 'member', termStart: DEMO_DATE }} fields={[
    { key: 'personId', label: 'Parish person — existing terms cannot be reassigned', required: true, options: [choose, ...state.collections.people.filter(person => record ? person.id === record.personId : person.status === 'active').map(person => ({ value: person.id, label: `${nameOf(person)} (${person.id})` }))] },
    { key: 'position', label: 'Council position', required: true, options: choices(COUNCIL_POSITIONS) },
    { key: 'termStart', label: 'Term start', required: true, type: 'date' },
    { key: 'termEnd', label: 'Term end', required: true, type: 'date' },
    { key: 'status', label: 'Term status', required: true, options: choices(['active', 'inactive']) },
    { key: 'notes', label: 'Administrative roster notes', kind: 'textarea' },
  ]} submitLabel={record ? 'Save council term' : 'Add council term'} onSuccess={onSaved} />
}

export default function OrthodoxPage({ path = '' }: { path?: string }) {
  const { state, context, busy, command } = useChms()
  const clergy = context.role === 'priest'
  const queue = ['priest', 'administrator', 'secretary'].includes(context.role) && can(context, 'worship.read')
  const settingsEditor = ['priest', 'administrator'].includes(context.role)
  const current = path.split('/').filter(Boolean)[1] ?? ''
  const view = current === 'settings' ? 'calendar' : ['references','council','calendar','submit','notifications'].includes(current) ? current : 'requests'
  const selectedId = view === 'requests' && current !== 'requests' ? current : ''
  const [councilId, setCouncilId] = useState(''), [error, setError] = useState('')
  const requestDetail = useRef<HTMLElement>(null)
  useEffect(() => { setCouncilId(''); setError('') }, [path, context.role])
  useEffect(() => {
    if (view === 'requests' && selectedId) {
      requestDetail.current?.focus({ preventScroll: true })
      requestDetail.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
    }
  }, [selectedId, view])
  const people = state.collections.people
  const family = people.filter(person => person.id === context.personId || person.householdId === context.householdId && person.projection === 'family')
  const applicants = (queue ? people : family).filter(person => !['deceased', 'transferred'].includes(person.status))
  const requests = state.collections.worshipRequests
  const references = state.collections.sacramentalReferences
  const profileId = path.match(/^\/orthodox\/references\/([^/]+)\/?$/)?.[1]
  const referenceProfile = profileId ? people.find(person => person.id === profileId) : undefined
  const visibleReferences = profileId ? references.filter(row => row.personId === referenceProfile?.id) : references
  const revocable = visibleReferences.filter(row => row.status === 'linked')
  const council = state.collections.councilMembers
  const selected = requests.find(row => row.id === selectedId)
  const councilRecord = council.find(row => row.id === councilId)
  const notifications: ChmsRow[] = [...requests.map(record => ({ record, collection: 'worshipRequests' })), ...references.map(record => ({ record, collection: 'sacramentalReferences' }))].flatMap(({ record, collection }) => (record.notifications ?? []).map((notice: any) => ({ ...record, ...notice, recordId: record.id, collection })))
  const currentTerms = council.filter(row => row.status === 'active' && row.termStart <= DEMO_DATE && row.termEnd >= DEMO_DATE).length
  const unreadNotices = notifications.filter(row => !row.read).length
  const changeView = (section:string) => go(section === 'requests' ? '/orthodox' : '/orthodox/' + section)
  const sections = [
    {id:'requests', title:queue ? 'Requests' : 'My requests'},
    {id:'references', title:'OM Records'},
    {id:'calendar', title:'Calendar & settings'},
    {id:'council', title:'Parish council'},
    {id:'notifications', title:unreadNotices ? 'Notices ('+unreadNotices+')' : 'Notices'},
  ]
  if (!can(context, 'worship.read')) return <Notice tone="warning">Faith & Worship is unavailable for this role.</Notice>
  return <div key={context.role} className="worship-desk">
    <header className="worship-bar worship-title">
      <div><h1>Orthodox Faith &amp; Worship</h1>
        <p>{clergy ? 'Review requests, confirm services and manage parish records.' :
          queue ? 'Review new requests and prepare them for clergy.' : 'Follow your family’s requests and confirmed service dates.'}</p>
      </div>
      {view !== 'submit' ? <Button onClick={() => changeView('submit')}>Submit a parish request</Button>
        : <Button tone="secondary" onClick={() => changeView('requests')}>All requests</Button>}
    </header>
    <nav className="chms-section-tabs" aria-label="Orthodox workspace sections">
      {sections.map(section => <Button key={section.id} tone={view === section.id ? 'primary' : 'quiet'}
        aria-pressed={view === section.id} onClick={() => changeView(section.id)}>{section.title}</Button>)}
    </nav>
    <select className="worship-mobile-sections" aria-label="Orthodox workspace sections" value={view} onChange={event => changeView(event.target.value)}>
      {view === 'submit' && <option value="submit">Submit a parish request</option>}
      {sections.map(section => <option key={section.id} value={section.id}>{section.title}</option>)}
    </select>
    {error && <Notice tone="danger">{error}</Notice>}

    {view === 'submit' && <Grid>
      <Panel title="Submit an Orthodox administrative request">
        <p className="chms-intro">Choose the applicant and request type, then provide the date and administrative details for review.</p>
        {queue && <p className="chms-inline-note"><Link href="/remembrance">Prepare a memorial from a parish profile</Link> to check dates and grave locations.</p>}
        {!applicants.length && <Notice tone="warning">No eligible applicants are available in your permitted scope. Ask parish staff to check the applicant profile before submitting a request.</Notice>}
        <ActionForm action="orthodox.submitRequest" fields={[
          { key: 'type', label: 'Request type', required: true, options: [choose, ...choices(REQUEST_TYPES)] },
          { key: 'personId', label: queue ? 'Parish applicant' : 'Your own household applicant', required: true, options: [choose, ...applicants.map(person => ({ value: person.id, label: `${nameOf(person)} (${person.id})` }))], defaultValue: applicants.some(person => person.id === context.personId) ? context.personId : '' },
          { key: 'requestedDate', label: 'Requested date', required: true, type: 'date', defaultValue: DEMO_DATE, help: 'A preference for review, not a confirmed appointment.' },
          { key: 'names', label: 'Memorial or preparation names', kind: 'textarea', help: 'Required for memorial requests. Separate names with commas, semicolons or new lines; at most 50.' },
          { key: 'notes', label: 'Applicant administrative notes', kind: 'textarea', help: 'Visible to your household and authorized queue staff.' },
        ]} submitLabel="Submit request for review" onSuccess={result => { go('/orthodox/' + result.record.id) }} />
      </Panel>
      <Panel title="Before you submit">
        <Notice>A requested date is not a confirmed appointment. Provide administrative information only, not confession, pastoral-care case details or sacramental registry data. Names and fixtures in this demonstration are fictional.</Notice>
        <dl className="chms-definitions">
          <dt>Applicant</dt><dd>Select the living parish-connected person making the request. Memorial names belong in the separate names field.</dd>
          <dt>Review</dt><dd>Parish staff can triage the request. Approval, confirmed scheduling and completion remain with the priest.</dd>
          <dt>After submission</dt><dd>The request opens in the queue so you can follow its status and permitted workflow history.</dd>
          <dt>Local demonstration</dt><dd>Submitting saves a fictional request and local notices. It does not book a live appointment or send email or SMS.</dd>
        </dl>
      </Panel>
    </Grid>}

    <RequestQueue active={view === 'requests' && !selectedId} office={queue}/>
    {view === 'requests' && <>
      {selectedId && !selected && <Notice title="Request unavailable"><Link href="/orthodox">Return to requests</Link></Notice>}
      {selected && <section ref={requestDetail} className="worship-detail" tabIndex={-1} aria-label={`Request detail ${selected.id}`}>
        <Panel title={label(selected.type)} action={<StatusBadge value={selected.status}/>}>
          <div className="worship-bar">
            <div className="worship-subject">
              <Link href={'/people/'+selected.personId}><PersonName id={selected.personId}/></Link>
              <small>{selected.id}</small>
            </div>
            <Button tone="quiet" onClick={() => changeView('requests')}>Close request detail</Button>
          </div>
          <div className="worship-dates" aria-label="Request dates">
            <div><small>Requested date</small><strong>{dateLabel(selected.requestedDate)}</strong></div>
            <div className={selected.scheduleDate ? 'worship-confirmed' : ''}><small>Confirmed date</small><strong>{selected.scheduleDate ? dateLabel(selected.scheduleDate) : 'Not confirmed'}</strong></div>
          </div>
          <dl className="chms-definitions">
            <dt>Names</dt><dd>{(selected.names ?? []).join('; ') || 'None supplied'}</dd>
            <dt>Applicant notes</dt><dd>{selected.notes || 'None supplied'}</dd>
          </dl>
        </Panel>
        {selected.correspondence?.length > 0 && <Panel title="Family conversation">
          <FamilyReply key={selected.id} request={selected}/>
        </Panel>}
        {clergy && <RequestRecords key={'register-' + selected.id} request={selected}/>}
        {queue && selected.type === 'memorial' && <ConnectMemorial key={'memorial-' + selected.id} request={selected}/>}
        <div className={queue ? 'chms-grid' : undefined}>
          {queue && <Panel title={clergy ? 'Priest review' : 'Administrative triage'}><ReviewRequest key={`${selected.id}-${selected.status}-${context.role}`} request={selected} /></Panel>}
          <Panel title="Request history">
            <ol className="worship-history">
              {(selected.history ?? []).slice().reverse().map((entry:ChmsRow,index:number) => <li key={index}>
                <span aria-hidden="true"/>
                <div><b>{label(entry.decision)}</b>
                  <small>{dateLabel(entry.at.slice(0,10))} · {label(entry.to)}</small>
                  {entry.notes && <p>{entry.notes}</p>}
                </div>
              </li>)}
            </ol>
            {!selected.history?.length && <p>No actions recorded.</p>}
          </Panel>
        </div>
        {!closed.includes(selected.status) && (clergy || family.some(person => person.id === selected.personId)) && <details className="worship-withdraw"><summary>Withdraw request</summary><Panel title="Withdrawal">
          <p className="chms-inline-note">Cancellation closes this request and retains its history. It does not change an external appointment.</p>
          <ActionForm key={selected.id} title="Withdraw this request" action="orthodox.cancelRequest" initialValues={{ id: selected.id }} fields={[{ key: 'notes', label: 'Cancellation reason', required: true, kind: 'textarea' }]} submitLabel="Cancel request, retain history" />
        </Panel></details>}
      </section>}
    </>}

    {view === 'references' && <>
      <Panel title={profileId ? 'OM Records · ' + (referenceProfile ? nameOf(referenceProfile) : 'Unavailable profile') : 'Authorized OM Records profile connections'}
        action={profileId ? <Link href="/orthodox/references">All permitted links</Link> : <span className="chms-count">{visibleReferences.length} permitted</span>}>
        <p className="chms-intro">Journey keeps the reference and permission history. OM Records holds the official register. This demonstration uses fictional data.</p>
        {clergy && referenceProfile?.status === 'deceased' && <p><Link href={'/remembrance/' + referenceProfile.id}>Return to Remembrance</Link></p>}
        <DataTable rows={visibleReferences} columns={[
          { key: 'externalId', label: 'Authorized external identifier' },
          { key: 'personId', label: 'Connected profile', render: row => <Link href={`/people/${row.personId}`}><PersonName id={row.personId} /> — permitted profile</Link> },
          { key: 'recordSystem', label: 'Authority' },
          { key: 'type', label: 'Reference type', render: row => label(row.type) },
          { key: 'status', label: 'Access status', render: row => <StatusBadge value={row.status} /> },
          { key: 'visibleToFamily', label: 'Family sharing', render: row => row.visibleToFamily ? 'Explicitly shared' : 'Priest only' },
          ...(clergy ? [{ key: 'authorizationReason', label: 'Priest authorization reason' }] : []),
        ]} empty="No explicitly authorized references are visible to this role. Private reference records are not loaded." />
        {!visibleReferences.length && <div className="chms-empty-state"><h3>No authorized connections in this view</h3><p>{clergy ? 'Use the authorization form below to link a fictional opaque identifier to a parish person.' : 'Ask the priest about an authorized household connection. Private references are not loaded for this role.'}</p></div>}
      </Panel>
      {profileId && !referenceProfile ? null : clergy ? <Grid>
        <Panel title="Authorize a reference connection">
          <p className="chms-intro">Identify the parish person and reference, record the authorization reason, then explicitly choose whether to share with their own household.</p>
          <ActionForm key={profileId ?? 'all'} fields={[
            { key: 'personId', label: 'Parish person', required: true, defaultValue: referenceProfile?.id,
              ...(referenceProfile ? { options: [{ value: referenceProfile.id, label: nameOf(referenceProfile) }] } : { collection: 'people' as const }) },
            { key: 'recordSystem', label: 'Authoritative system', required: true, options: [{ value: 'OM Records', label: 'OM Records' }], defaultValue: 'OM Records' },
            { key: 'externalId', label: 'Opaque external identifier', required: true, help: 'Use a fictional identifier here. Real identifiers require verified authorization outside this demonstration.' },
            { key: 'type', label: 'Reference type', required: true, options: [choose, ...choices(REFERENCE_TYPES)] },
            { key: 'authorizationReason', label: 'Priest authorization reason', required: true, kind: 'textarea' },
            { key: 'visibleToFamily', label: 'Explicit household authorization', required: true, options: yesNo, defaultValue: 'false' },
          ]} onSubmit={values => command('orthodox.linkReference', { ...values, visibleToFamily: values.visibleToFamily === 'true' })} submitLabel="Authorize and link reference" />
        </Panel>
        <Panel title="Reference access controls">
          <p className="chms-intro">Revoking a connection removes Journey access and household sharing. The official OM Records data remains unchanged.</p>
          {revocable.length > 0 ? <ActionForm key={profileId ?? 'all'} title="Revoke Journey reference access" action="orthodox.revokeReference" fields={[
            { key: 'id', label: 'Linked reference', required: true, options: [choose, ...revocable.map(row => ({ value: row.id, label: nameOf(people.find(person => person.id === row.personId)) + ' · ' + label(row.type) + ' · ' + row.externalId }))] },
            { key: 'reason', label: 'Revocation reason', required: true, kind: 'textarea' },
          ]} submitLabel="Revoke reference access" /> : <p className="chms-inline-note">There are no linked references available to revoke.</p>}
        </Panel>
      </Grid> : <Notice>Only a priest may authorize or revoke sacramental reference connections. Secretaries cannot view restricted references; administrators do not inherit clergy authority. Own-household, explicitly family-visible identifiers may be viewed above.</Notice>}
    </>}

    {view === 'calendar' && <>
      <Panel title={`${state.settings.calendar === 'old' ? 'Old' : 'New'} calendar — sample administrative fixtures`} action={<DownloadButton filename={`orthodox-sample-calendar-${state.settings.calendar}.csv`} content={() => exportCalendar(state.settings.calendar)}>Export labeled sample calendar</DownloadButton>}>
        <Notice tone="warning" title="Not an authoritative liturgical calendar">{CALENDAR_DISCLAIMER}</Notice>
        <p className="chms-inline-note"><strong>Administrative jurisdiction label:</strong> {state.settings.jurisdiction}</p>
        <DataTable rows={calendarRows(state.settings.calendar)} columns={[
          { key: 'title', label: 'Sample item' },
          { key: 'kind', label: 'Kind', render: row => label(row.kind) },
          { key: 'start', label: 'Sample civil start', render: row => dateLabel(row.start) },
          { key: 'end', label: 'Sample civil end', render: row => dateLabel(row.end) },
          { key: 'names', label: 'Sample name-day names' },
        ]} />
      </Panel>
      {settingsEditor ? <Panel title="Save administrative settings">
        <p className="chms-intro">Choose the sample fixture convention and maintain the local jurisdiction label. This does not establish canonical affiliation or verify liturgical dates.</p>
        <ActionForm key={`settings-${state.revision}`} action="orthodox.saveSettings" initialValues={{ calendar: state.settings.calendar, jurisdiction: state.settings.jurisdiction }} fields={[
          { key: 'calendar', label: 'Calendar convention', required: true, options: [{ value: 'new', label: 'New calendar — sample fixture set' }, { value: 'old', label: 'Old calendar — sample fixture set' }] },
          { key: 'jurisdiction', label: 'Administrative jurisdiction label', required: true, help: 'A local label only; not a canonical affiliation or jurisdiction transfer.' },
        ]} submitLabel="Save calendar and jurisdiction label" />
      </Panel> : <Notice>Calendar settings are read-only for this role. The priest or parish administrator can change the administrative convention and label.</Notice>}
    </>}

    {view === 'council' && <>
      <Panel title="Parish council terms" action={<DownloadButton filename={`orthodox-council-${DEMO_DATE}.csv`} content={() => exportCouncil(council)}>Export permitted council roster</DownloadButton>}>
        <p className="chms-intro">{currentTerms} current terms covering {dateLabel(DEMO_DATE)} · {council.length} permitted roster records. Term dates and status are administrative records only.</p>
        <Notice>Roster terms are administrative records, not authentication grants, canonical appointments, election certification or meeting minutes. Staff can maintain terms; other roles see the active roster only.</Notice>
        <DataTable rows={council} columns={[
          { key: 'personId', label: 'Council member', render: row => <PersonName id={row.personId} /> },
          { key: 'position', label: 'Position', render: row => label(row.position) },
          { key: 'termStart', label: 'Term start', render: row => dateLabel(row.termStart) },
          { key: 'termEnd', label: 'Term end', render: row => dateLabel(row.termEnd) },
          { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
          ...(queue ? [{ key: 'edit', label: 'Manage term', render: (row: ChmsRow) => <Button tone="quiet" onClick={() => setCouncilId(row.id)}>Edit term</Button> }] : []),
        ]} empty="No council terms are available in your permitted roster." />
        {!council.length && <div className="chms-empty-state"><h3>No council terms to display</h3><p>{queue ? 'Use the council term form below to add an administrative roster record.' : 'Ask parish staff to check the active roster. This view does not show inactive terms.'}</p></div>}
      </Panel>
      {queue && <Grid>
        <Panel action={<Button tone="secondary" onClick={() => setCouncilId('')}>New council term</Button>}>
          {councilRecord && <div className="chms-identity"><strong><PersonName id={councilRecord.personId} /></strong><span className="chms-muted">{label(councilRecord.position)} · {councilRecord.id}</span></div>}
          <p className="chms-intro">{councilRecord ? 'Update the position, dates or status of this term. To assign another person, create a new term instead.' : 'Choose a parish person and position, then enter the term dates. Saving a roster term does not grant a user role.'}</p>
          <CouncilEditor record={councilRecord} onSaved={() => setCouncilId('')} />
        </Panel>
        <Panel title={councilRecord ? 'Term history' : 'Council term guidance'}>
          {councilRecord ? <DataTable rows={(councilRecord.history ?? []).map((entry: any, index: number) => ({ ...councilRecord, ...entry, notes: entry.notes, id: `${councilRecord.id}:${index}` }))} columns={[{ key: 'decision', label: 'Action', render: row => label(row.decision) }, { key: 'notes', label: 'Administrative notes' }]} empty="No saved term history is available for this record." /> : <dl className="chms-definitions">
            <dt>Eligibility</dt><dd>An active term requires an active adult parish member with a known valid birth date.</dd>
            <dt>Dates</dt><dd>The term end must be on or after its start. Active terms cannot overlap the same person or an officer position.</dd>
            <dt>Existing records</dt><dd>Choose Edit term in the roster to update a record and see its saved history.</dd>
            <dt>Authority</dt><dd>The parish service validates the term. This roster is not a canonical appointment or election certification.</dd>
          </dl>}
        </Panel>
      </Grid>}
    </>}

    {view === 'notifications' && <Panel title="Local Orthodox notification inbox" action={<span className="chms-count">{unreadNotices} unread / {notifications.length} permitted</span>}>
      <p className="chms-intro">Follow local workflow updates and mark notices read after reviewing them.</p>
      <Notice>These are persisted in-app workflow notices inside the Orthodox records. No email, SMS, external push or live parish message is sent. Notices and counts are limited to your role projection.</Notice>
      <DataTable rows={notifications} columns={[
        { key: 'recordId', label: 'Related record' },
        { key: 'message', label: 'Notice' },
        { key: 'read', label: 'Read state', render: row => row.read ? 'Read' : 'Unread' },
        { key: 'action', label: 'Action', render: row => row.read ? <span className="chms-muted">No action needed</span> : <Button tone="quiet" busy={busy} onClick={async () => { setError(''); try { await command('orthodox.readNotification', { collection: row.collection, id: row.recordId, notificationId: row.id }) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Notification could not be marked read.') } }}>Mark read</Button> },
      ]} empty="No local Orthodox notices are visible to this role." />
      {!notifications.length && <div className="chms-empty-state"><h3>No local notices yet</h3><p>Permitted request and reference updates will appear here. Review the request queue for current statuses.</p><Button tone="secondary" onClick={() => changeView('requests')}>View requests</Button></div>}
    </Panel>}
  </div>
}
