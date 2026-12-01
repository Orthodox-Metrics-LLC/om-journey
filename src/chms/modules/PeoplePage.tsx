import { useEffect, useMemo, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, moneyCents, usd } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, Link, MetricCard, nameOf, Notice, PageHeader, Panel } from '../ui'
import type { FieldSpec } from '../ui'
import { exportPeople, IMPORT_FIELDS, parsePeopleCsv, PERSON_STATUSES, RELATIONSHIP_KINDS, validatePhoto } from './people'
import type { ImportReview } from './people'
import { exportDirectoryWorkbook, readDirectoryWorkbook, type DirectorySheet } from '../people-excel'
import { download } from '../ui'
import { safeCsv } from '../core'
import { exactSum } from '../management-report'

const choices = (values: readonly string[]) => values.map(value => ({ value, label: value.replaceAll('_', ' ').replace(/^./, ch => ch.toUpperCase()) }))
const statusChoices = choices(PERSON_STATUSES)
const yesNo = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]
const identityFields: FieldSpec[] = [
  { key: 'firstName', label: 'First name', required: true }, { key: 'lastName', label: 'Last name', required: true },
  { key: 'email', label: 'Email', type: 'email' }, { key: 'phone', label: 'Phone', type: 'tel' },
  { key: 'ecclesiasticalName', label: 'Ecclesiastical name' }, { key: 'baptismalName', label: 'Baptismal name' },
  { key: 'birthDate', label: 'Birth date', type: 'date' }, { key: 'address', label: 'Postal address' },
]
const memberFields: FieldSpec[] = [...identityFields, { key: 'status', label: 'Membership status', options: statusChoices, defaultValue: 'active' }, { key: 'deceasedDate', label: 'Deceased date — required only for deceased status', type: 'date' }, { key: 'transferParish', label: 'Transfer destination parish — required for transferred status' }]
function totalGiving(records: ChmsRow[]): number {
  return exactSum(records.map(row => {
    const cents = Number.isSafeInteger(row.amountCents) ? row.amountCents : typeof row.amount === 'string' ? moneyCents(row.amount, true) : 0
    return cents
  }))
}
function PhotoForm({ person }: { person: ChmsRow }) {
  const { command, busy } = useChms()
  const [photo, setPhoto] = useState(person.photoDataUrl ?? ''), [error, setError] = useState(''), [saved, setSaved] = useState('')
  return <form className="chms-form" onSubmit={async event => { event.preventDefault(); setError(''); setSaved(''); try { const result = await command('people.savePerson', { id: person.id, photoDataUrl: validatePhoto(photo) }); setSaved(result.message) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Photo could not be saved.') } }}>
    <h3>Profile photo</h3>
    {photo && <img src={photo} alt={`Profile of ${nameOf(person)}`} width={112} height={112} style={{ objectFit: 'cover', borderRadius: 12 }} />}
    <Field kind="file" label="Upload a PNG, JPEG or WebP photo" accept="image/png,image/jpeg,image/webp" help="Local upload only, at most 512 KiB. SVG and remote image URLs are not accepted." onChange={event => {
      setError(''); const file = (event.target as HTMLInputElement).files?.[0]; if (!file) return
      if (file.size > 524288) { setError('Photo must be at most 512 KiB.'); return }
      const reader = new FileReader(); reader.onerror = () => setError('File could not be read.'); reader.onload = () => { try { setPhoto(validatePhoto(reader.result)) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Invalid image.') } }; reader.readAsDataURL(file)
    }} />
    {error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}
    <Actions><Button type="submit" busy={busy}>Save photo</Button><Button tone="quiet" onClick={() => { setPhoto(''); setSaved('') }} disabled={busy}>Clear photo selection</Button></Actions>
  </form>
}
function ExcelExportButton({ people }: { people: ChmsRow[] }) {
  const [working, setWorking] = useState(false), [error, setError] = useState('')
  return <><Button tone="secondary" busy={working} onClick={async () => { setWorking(true); setError(''); try { download(`people-${DEMO_DATE}.xlsx`, await exportDirectoryWorkbook(people)) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Excel export failed.') } finally { setWorking(false) } }}>Export filtered Excel</Button>{error && <Notice tone="danger">{error}</Notice>}</>
}
function ImportPanel() {
  const { command, busy, state, context } = useChms()
  const [csv, setCsv] = useState('firstName,lastName,email,householdName\n'), [inputRows, setInputRows] = useState<Record<string, any>[]>([]), [mapping, setMapping] = useState<Record<string, string>>({}), [review, setReview] = useState<ImportReview[]>([]), [error, setError] = useState(''), [saved, setSaved] = useState('')
  const [approval, setApproval] = useState(false)
  const [worksheets, setWorksheets] = useState<DirectorySheet[]>([]), [worksheet, setWorksheet] = useState('0')
  const loadRows = (parsed: Record<string, string>[]) => { setInputRows(parsed); setMapping(Object.fromEntries(IMPORT_FIELDS.map(key => [key, Object.hasOwn(parsed[0], key) ? key : '']))); const columns = Object.keys(parsed[0]); setCsv(safeCsv([columns, ...parsed.map(row => columns.map(key => row[key]))])); setError('') }
  const columns = inputRows.length ? Object.keys(inputRows[0]) : []
  const invalidate = () => { setReview([]); setApproval(false); setSaved('') }
  const parse = () => { setError(''); invalidate(); try { const parsed = parsePeopleCsv(csv); if (!parsed.length) throw new Error('CSV has no data rows.'); setInputRows(parsed); setMapping(Object.fromEntries(IMPORT_FIELDS.map(key => [key, Object.hasOwn(parsed[0], key) ? key : '']))) } catch (reason) { setInputRows([]); setError(reason instanceof Error ? reason.message : 'Could not parse CSV.') } }
  return <Panel title="Import and reconcile the directory">
    <Notice title="Local CSV and Excel import">Read a CSV or real Excel .xlsx workbook, choose a worksheet, map columns, review every row, then explicitly commit only a clean batch. Duplicates are never auto-created or auto-merged. Files stay local. Up to 500 people; 2 MB compressed and 15 MB expanded. Formula cells are rejected; legacy .xls must be saved as .xlsx first.</Notice>
    <Field kind="file" label="Read local CSV or Excel workbook" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => { const file = (event.target as HTMLInputElement).files?.[0]; if (!file) return; event.currentTarget.value = ''; invalidate(); setInputRows([]); setWorksheets([]); setWorksheet('0'); setError(''); if (file.size > 2000000) { setError('Directory file must be at most 2 MB.'); return } void (async () => { try { if (/\.xlsx$/i.test(file.name)) { const sheets = await readDirectoryWorkbook(await file.arrayBuffer()); setWorksheets(sheets); loadRows(sheets[0].rows) } else if (/\.csv$/i.test(file.name)) setCsv(await file.text()); else throw new Error('Use .csv or .xlsx; save legacy .xls as .xlsx first.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not read local file.') } })() }} />
    {worksheets.length > 0 && <Field kind="select" label="Excel worksheet" value={worksheet} options={worksheets.map((sheet, index) => ({ value: String(index), label: `${sheet.name} — ${sheet.rows.length} rows` }))} onChange={event => { setWorksheet(event.target.value); invalidate(); loadRows(worksheets[Number(event.target.value)].rows) }} />}
    <Field kind="textarea" label="CSV with header row" value={csv} rows={7} onChange={event => { setCsv(event.target.value); setInputRows([]); setWorksheets([]); invalidate() }} help="Comma-separated UTF-8 data; quoted commas and newlines are supported. Up to 500 people per batch." />
    <Actions><Button tone="secondary" onClick={parse} disabled={busy}>Parse and map columns</Button><DownloadButton filename="people-import-template.csv" content={'firstName,lastName,email,phone,householdName,ecclesiasticalName,baptismalName,birthDate,status,address,tags\r\nFictional,Newfamily,fictional.new@example.invalid,202-555-0199,Newfamily household,Anna,Anna,1990-01-01,active,Demo address,Visitor\r\n'}>Download CSV template</DownloadButton></Actions>
    {columns.length > 0 && <><h3>Column mapping — {inputRows.length} rows</h3><div className="chms-form-grid">{IMPORT_FIELDS.map(key => <Field key={key} kind="select" label={key} value={mapping[key] ?? ''} options={[{ value: '', label: 'Not mapped' }, ...columns.map(column => ({ value: column, label: column }))]} onChange={event => { setMapping({ ...mapping, [key]: event.target.value }); invalidate() }} />)}</div>
      <Button busy={busy} onClick={async () => { setError(''); setSaved(''); try { const result = await command('people.import', { rows: inputRows, mapping, reviewOnly: true }); setReview(result.review); setApproval(false); setSaved(result.message) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Review failed.') } }}>Review duplicates and validation</Button></>}
    {review.length > 0 && <>
      <h3>Review: {review.filter(row => row.status === 'ready').length} ready, {review.filter(row => row.status === 'duplicate').length} duplicates, {review.filter(row => row.status === 'invalid').length} invalid</h3>
      <DataTable rows={review.map(item => ({ ...item, id: `review-${item.index}`, tenantId: context.tenantId, createdAt: '', updatedAt: '', rowNumber: item.index + 1, name: item.normalized ? `${item.normalized.firstName} ${item.normalized.lastName}` : 'Invalid row', candidates: item.candidateIds.map(id => nameOf(state.collections.people.find(person => person.id === id)) === '—' ? id : `${nameOf(state.collections.people.find(person => person.id === id))} (${id})`).join(', ') }))} columns={[{ key: 'rowNumber', label: 'Row' }, { key: 'name', label: 'Person' }, { key: 'status', label: 'Review' }, { key: 'candidates', label: 'Possible duplicate records' }, { key: 'error', label: 'Validation error' }]} />
      {review.some(item => item.status !== 'ready') ? <Notice tone="warning">Edit the CSV to resolve invalid or duplicate rows and run review again. Use the staff-approved merge form below for two existing records; no duplicate is silently skipped.</Notice> : <form onSubmit={async event => { event.preventDefault(); if (!approval) return; setError(''); try { const result = await command('people.import', { rows: inputRows, mapping, reviewOnly: false }); setSaved(result.message); setReview([]); setInputRows([]); setApproval(false) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Import failed.') } }}><label><input type="checkbox" checked={approval} onChange={event => setApproval(event.target.checked)} /> I reviewed this batch and approve creating these people.</label><Actions><Button type="submit" busy={busy} disabled={!approval}>Commit reviewed import</Button></Actions></form>}
    </>}
    {error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}
  </Panel>
}
function MergePanel() {
  const { state, command, context, busy } = useChms()
  const [sourceId, setSource] = useState(''), [targetId, setTarget] = useState(''), [reason, setReason] = useState(''), [approved, setApproved] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState('')
  if (!['administrator', 'priest'].includes(context.role)) return <Notice>Only an administrator or priest can approve a record merge. Other staff can perform CSV duplicate review.</Notice>
  const options = [{ value: '', label: 'Choose a person' }, ...state.collections.people.map(person => ({ value: person.id, label: `${nameOf(person)} (${person.id})` }))]
  return <Panel title="Approve a duplicate-person merge"><Notice tone="warning">The source person is removed, target identity/contact/consent are retained, and person references across all local ChMS collections are rewritten. Original operations and external OM Records are not modified. Review both profiles before approving.</Notice>
    <form className="chms-form" onSubmit={async event => { event.preventDefault(); setError(''); setSaved(''); if (!approved) return; try { const result = await command('people.merge', { sourceId, targetId, reason }); setSaved(result.message); setSource(''); setTarget(''); setApproved(false); setReason('') } catch (error) { setError(error instanceof Error ? error.message : 'Merge failed.') } }}>
      <div className="chms-form-grid"><Field kind="select" label="Source duplicate — removed" required value={sourceId} options={options} onChange={event => { setSource(event.target.value); setApproved(false) }} /><Field kind="select" label="Target person — retained" required value={targetId} options={options} onChange={event => { setTarget(event.target.value); setApproved(false) }} /><Field kind="textarea" label="Approval reason" required value={reason} onChange={event => setReason(event.target.value)} /></div>
      <label><input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} /> I approve merging the source into the target and rewriting references.</label>
      {error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}
      <Actions><Button tone="danger" type="submit" busy={busy} disabled={!approved || !sourceId || !targetId || sourceId === targetId}>Approve and merge people</Button></Actions>
    </form></Panel>
}
function RelatedRecords({ person }: { person: ChmsRow }) {
  const { state, context } = useChms()
  const ministry = state.collections.volunteers.filter(row => row.personId === person.id)
  const assignments = state.collections.assignments.filter(row => row.personId === person.id || ministry.some(volunteer => volunteer.id === row.volunteerId))
  const registrations = state.collections.registrations.filter(row => row.personId === person.id || row.householdId && row.householdId === person.householdId || Array.isArray(row.participantIds) && row.participantIds.includes(person.id))
  const gifts = state.collections.contributions.filter(row => row.personId === person.id && !['void', 'voided', 'cancelled'].includes(row.status))
  const references = state.collections.sacramentalReferences.filter(row => row.personId === person.id)
  const title = (collection: ChmsRow[], id: string) => nameOf(collection.find(row => row.id === id))
  return <Panel title="Connected permitted records"><Notice>These records come only from the current role's server projection. An empty view does not imply there are no private records. Journey holds reference metadata, not official sacramental records.</Notice><Grid>
    <section><h3>Ministries and service</h3><p>{ministry.length} volunteer profiles · {assignments.length} assignments</p><DataTable rows={ministry} columns={[{ key: 'id', label: 'Volunteer' }, { key: 'ministryId', label: 'Ministry', render: row => title(state.collections.ministries, row.ministryId) }, { key: 'status', label: 'Status' }]} />{can(context, 'ministries.read') && <Link href="/ministries">Open permitted ministries</Link>}</section>
    <section><h3>Events</h3><DataTable rows={registrations} columns={[{ key: 'id', label: 'Registration' }, { key: 'eventId', label: 'Event', render: row => title(state.collections.events, row.eventId) }, { key: 'status', label: 'Status' }]} />{can(context, 'events.read') && <Link href="/events">Open permitted event calendar</Link>}</section>
    {(can(context, 'giving.read') || can(context, 'giving.self')) && <section><h3>Stewardship</h3><p>{gifts.length} permitted contributions · {usd(totalGiving(gifts))}</p><DataTable rows={gifts} columns={[{ key: 'id', label: 'Contribution' }, { key: 'amountCents', label: 'Amount', render: row => usd(Number.isSafeInteger(row.amountCents) ? row.amountCents : 0) }, { key: 'status', label: 'Status' }]} /><Link href="/stewardship">Open permitted giving records</Link></section>}
    {can(context, 'worship.read') && <section><h3>OM Records reference metadata</h3><DataTable rows={references} columns={[{ key: 'id', label: 'Journey reference' }, { key: 'externalRecordId', label: 'Authorized OM Records ID' }, { key: 'recordType', label: 'Type' }, { key: 'status', label: 'Status' }]} /><Link href="/orthodox">Open permitted faith and worship requests</Link></section>}
  </Grid></Panel>
}
function PersonDetail({ person, onClose }: { person: ChmsRow; onClose: () => void }) {
  const { state, context, command } = useChms()
  const staff = can(context, 'people.manage'), family = person.projection === 'family' || staff
  const household = state.collections.households.find(row => row.id === person.householdId)
  const members = state.collections.people.filter(row => household && row.householdId === household.id)
  const relationships = state.collections.relationships.filter(row => row.fromPersonId === person.id || row.toPersonId === person.id)
  const [section, setSection] = useState('details')
  return <>
    <Panel title={nameOf(person)} action={<Button tone="quiet" onClick={onClose}>Close profile</Button>}>
      <p>{person.id} · {person.projection === 'directory' ? 'Opt-in directory summary' : person.projection === 'donor_contact' ? 'Donor contact summary' : 'Permitted parish profile'}{person.status ? ` · ${person.status}` : ''}</p>
      <Actions>{['details', ...(family ? ['family', 'preferences', 'correction'] : []), ...(staff ? ['edit'] : []), 'connected'].map(id => <Button key={id} tone={section === id ? 'primary' : 'quiet'} aria-pressed={section === id} onClick={() => setSection(id)}>{id.replace(/^./, ch => ch.toUpperCase())}</Button>)}</Actions>
      {section === 'details' && <><dl className="chms-detail-grid">{[['Ecclesiastical name', person.ecclesiasticalName], ['Baptismal name', person.baptismalName], ['Email', person.email], ['Phone', person.phone], ['Birth date', person.birthDate], ['Postal address', person.address], ['Household', household?.name], ['Tags', person.tags?.join(', ')], ['Staff registration notes', staff ? person.staffNotes : undefined], ['Deceased date', person.deceasedDate], ['Transfer parish', person.transferParish]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{person.photoDataUrl && <img src={person.photoDataUrl} alt={`Profile of ${nameOf(person)}`} width={112} height={112} style={{ objectFit: 'cover', borderRadius: 12 }} />}
        {person.customFields && Object.keys(person.customFields).length > 0 && <><h3>Custom registration fields</h3><dl>{Object.entries(person.customFields).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl></>}
        {family && <><h3>Membership history</h3><DataTable rows={state.collections.memberships.filter(row => row.personId === person.id)} columns={[{ key: 'effectiveDate', label: 'Effective date' }, { key: 'previousStatus', label: 'From' }, { key: 'status', label: 'Status' }]} /><h3>Transfer history</h3><DataTable rows={state.collections.transfers.filter(row => row.personId === person.id)} columns={[{ key: 'effectiveDate', label: 'Date' }, { key: 'direction', label: 'Direction' }, { key: 'parish', label: 'Parish' }, { key: 'status', label: 'Status' }]} /></>}
      </>}
      {section === 'family' && family && <><h3>{household?.name ?? 'Household unavailable'}</h3><DataTable rows={members} columns={[{ key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' }, { key: 'status', label: 'Status' }]} /><h3>Relationships</h3><DataTable rows={relationships} columns={[{ key: 'kind', label: 'Relationship' }, { key: 'fromPersonId', label: 'From', render: row => nameOf(state.collections.people.find(p => p.id === row.fromPersonId)) }, { key: 'toPersonId', label: 'To', render: row => nameOf(state.collections.people.find(p => p.id === row.toPersonId)) }]} />
        <ActionForm title="Add a family relationship" action="people.addRelationship" initialValues={{ fromPersonId: person.id }} fields={[{ key: 'toPersonId', label: 'Related person', required: true, options: [{ value: '', label: 'Choose a permitted person' }, ...(staff ? state.collections.people : members).filter(row => row.id !== person.id).map(row => ({ value: row.id, label: `${nameOf(row)} (${row.id})` }))] }, { key: 'kind', label: 'Kind — from this person to related person', required: true, options: [{ value: '', label: 'Choose a relationship' }, ...choices(RELATIONSHIP_KINDS)] }]} submitLabel="Add relationship" />
        <p>Child means this person is the parent; guardian, godparent and sponsor are directional. Godchild reverses the godparent direction. Spouse and extended family are symmetric.</p>
        {staff && relationships.some(row => row.status === 'active') && <ActionForm title="End an active relationship, retain its history" action="people.endRelationship" fields={[{ key: 'id', label: 'Active relationship', required: true, options: [{ value: '', label: 'Choose a relationship' }, ...relationships.filter(row => row.status === 'active').map(row => ({ value: row.id, label: `${row.kind}: ${nameOf(state.collections.people.find(p => p.id === row.fromPersonId))} → ${nameOf(state.collections.people.find(p => p.id === row.toPersonId))}` }))] }, { key: 'reason', label: 'Reconciliation reason', required: true, kind: 'textarea' }]} submitLabel="End relationship" />}
        {staff && household && <ActionForm title="Add a household member" action="people.addPerson" initialValues={{ householdId: household.id }} fields={memberFields} submitLabel="Add person to household" />}
      </>}
      {section === 'preferences' && family && <ActionForm key={`prefs-${person.id}-${person.updatedAt}`} title="Directory and communication preferences" initialValues={{ personId: person.id, directoryVisible: String(person.directoryVisible ?? false), emailConsent: String(person.emailConsent ?? false), smsConsent: String(person.smsConsent ?? false) }} fields={[{ key: 'directoryVisible', label: 'Opt into directory name summary', options: yesNo }, { key: 'emailConsent', label: 'Consent to parish email', options: yesNo }, { key: 'smsConsent', label: 'Consent to parish SMS', options: yesNo }]} onSubmit={values => command('people.preferences', { personId: person.id, directoryVisible: values.directoryVisible === 'true', emailConsent: values.emailConsent === 'true', smsConsent: values.smsConsent === 'true' })} submitLabel="Save preferences" />}
      {section === 'correction' && family && <><Notice>Requests do not edit the profile immediately. A different staff reviewer must approve or reject them; only your own submitted requests are returned to non-staff users.</Notice><ActionForm key={`correction-${person.id}`} title="Request a profile correction" initialValues={{ personId: person.id, ...Object.fromEntries(identityFields.map(field => [field.key, person[field.key] ?? ''])) }} fields={[...identityFields, { key: 'reason', label: 'Why is a correction needed?', required: true, kind: 'textarea' }]} onSubmit={values => {
        const changes = Object.fromEntries(identityFields.filter(field => (values[field.key] ?? '') !== (person[field.key] ?? '')).map(field => [field.key, values[field.key]]))
        return command('people.requestCorrection', { personId: person.id, changes, reason: values.reason })
      }} submitLabel="Submit correction request" />
        <DataTable rows={state.collections.corrections.filter(row => row.personId === person.id)} columns={[{ key: 'id', label: 'Request' }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }, { key: 'reviewReason', label: 'Review outcome' }]} /></>}
      {section === 'edit' && staff && <><ActionForm key={`edit-${person.id}`} title="Edit person" initialValues={{ ...person, tags: (person.tags ?? []).join(', '), customFields: JSON.stringify(person.customFields ?? {}), directoryVisible: String(person.directoryVisible ?? false), directoryContactVisible: String(person.directoryContactVisible ?? false), emailConsent: String(person.emailConsent ?? false), smsConsent: String(person.smsConsent ?? false) }} fields={[...memberFields, { key: 'householdId', label: 'Household', collection: 'households', required: true }, { key: 'tags', label: 'Tags, comma separated' }, { key: 'customFields', label: 'Custom fields — JSON object', kind: 'textarea', help: 'At most 20 simple text, number or boolean values.' }, { key: 'staffNotes', label: 'Staff registration notes', kind: 'textarea' }, { key: 'directoryVisible', label: 'Directory opt-in', options: yesNo }, { key: 'directoryContactVisible', label: 'Share email and phone in directory', options: yesNo }, { key: 'emailConsent', label: 'Email consent', options: yesNo }, { key: 'smsConsent', label: 'SMS consent', options: yesNo }, { key: 'reason', label: 'Change reason' }]} onSubmit={values => {
        const payload = Object.fromEntries([...memberFields.map(field => field.key), 'householdId', 'deceasedDate', 'transferParish', 'tags', 'staffNotes', 'reason'].map(key => [key, values[key]]))
        return command('people.savePerson', { id: person.id, ...payload, customFields: JSON.parse(values.customFields || '{}'), directoryVisible: values.directoryVisible === 'true', directoryContactVisible: values.directoryContactVisible === 'true', emailConsent: values.emailConsent === 'true', smsConsent: values.smsConsent === 'true' })
      }} submitLabel="Save person profile" /><PhotoForm key={`photo-${person.id}`} person={person} /></>}
    </Panel>
    {section === 'connected' && <RelatedRecords person={person} />}
  </>
}
function CorrectionReview() {
  const { state } = useChms()
  const [selected, setSelected] = useState('')
  const correction = state.collections.corrections.find(row => row.id === selected)
  return <Panel title="Correction requests and independent review"><DataTable rows={state.collections.corrections} onSelect={row => setSelected(row.id)} columns={[{ key: 'id', label: 'Request' }, { key: 'personId', label: 'Person', render: row => nameOf(state.collections.people.find(person => person.id === row.personId)) }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Requested reason' }]} />
    {correction && <><h3>Requested changes — {correction.id}</h3><dl>{Object.entries(correction.changes).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{key === 'photoDataUrl' ? 'Uploaded profile photo' : String(value)}</dd></div>)}</dl>{correction.status === 'pending' ? <ActionForm key={correction.id} action="people.reviewCorrection" initialValues={{ id: correction.id }} fields={[{ key: 'decision', label: 'Review decision', required: true, options: [{ value: '', label: 'Choose decision' }, { value: 'approve', label: 'Approve and apply changes' }, { value: 'reject', label: 'Reject without changing profile' }] }, { key: 'reason', label: 'Review reason', required: true, kind: 'textarea' }]} submitLabel="Commit review decision" /> : <Notice>This request is {correction.status}. {correction.reviewReason}</Notice>}</>}
  </Panel>
}
export default function PeoplePage({ path = '' }: { path?: string }) {
  const { state, context } = useChms()
  const staff = can(context, 'people.manage')
  const initialView = path.includes('import') ? 'import' : path.includes('correction') ? 'corrections' : path.includes('household') ? 'households' : 'people'
  const [view, setView] = useState(initialView), [selectedId, setSelected] = useState(path.match(/\b(p\d{3,})\b/)?.[1] ?? ''), [search, setSearch] = useState(''), [status, setStatus] = useState(''), [householdId, setHousehold] = useState(''), [tag, setTag] = useState(''), [directory, setDirectory] = useState('')
  useEffect(() => { setSelected(path.match(/\b(p\d{3,})\b/)?.[1] ?? ''); setView(path.includes('import') ? 'import' : path.includes('correction') ? 'corrections' : path.includes('household') ? 'households' : 'people'); setStatus(''); setHousehold(''); setTag(''); setSearch(''); setDirectory('') }, [context.role, path])
  const people = state.collections.people
  const filtered = useMemo(() => people.filter(person => {
    const query = search.trim().toLowerCase(); const haystack = [person.id, person.firstName, person.lastName, person.email, person.phone, person.ecclesiasticalName, person.baptismalName, ...(person.tags ?? []), ...Object.values(person.customFields ?? {})].join(' ').toLowerCase()
    return (!query || haystack.includes(query)) && (!status || person.status === status) && (!householdId || person.householdId === householdId) && (!tag || (person.tags ?? []).includes(tag)) && (!directory || String(person.directoryVisible ?? person.projection === 'directory') === directory)
  }), [people, search, status, householdId, tag, directory])
  const selected = people.find(person => person.id === selectedId)
  const tags: string[] = [...new Set<string>(people.flatMap(person => person.tags ?? []))].sort()
  const ownFamily = people.filter(person => person.householdId === context.householdId && (staff || person.projection === 'family'))
  return <div>
    <PageHeader title="People & Households" subtitle="One connected parish identity graph. All names and records in this local demonstration are fictional." context={staff ? 'Staff projection · private registration data' : context.role === 'treasurer' ? 'Own-family, donor contact and opt-in directory projections' : 'Own-family profiles and permitted opt-in directory summaries'} primaryAction={staff ? <Button onClick={() => { setSelected(''); setView('register') }}>Register a family</Button> : <Button onClick={() => { setView('people'); setSelected(context.personId) }}>My family profile</Button>} secondaryActions={<Actions><DownloadButton filename={`people-${DEMO_DATE}.csv`} content={() => exportPeople(filtered)}>Export filtered CSV</DownloadButton><ExcelExportButton people={filtered} /></Actions>} />
    <Grid><MetricCard label="Permitted people" value={people.length} context="Current role projection; not a parish-wide total for non-staff" /><MetricCard label="Permitted households" value={state.collections.households.length} context="Households returned by the service" /><MetricCard label={staff ? 'Visitors & catechumens' : 'My family members'} value={staff ? people.filter(person => ['visitor', 'catechumen'].includes(person.status)).length : ownFamily.length} context={staff ? 'Based on persisted membership status' : 'Authoritative own-household scope'} /><MetricCard label="Pending corrections" value={state.collections.corrections.filter(row => row.status === 'pending').length} context="Only corrections visible to this role" /></Grid>
    <Actions>{[{ id: 'people', label: 'People & directory' }, { id: 'households', label: 'Households' }, ...(staff ? [{ id: 'register', label: 'Family registration' }, { id: 'import', label: 'CSV / Excel import & merge' }, { id: 'corrections', label: 'Correction review' }] : [])].map(item => <Button key={item.id} tone={view === item.id ? 'primary' : 'quiet'} aria-pressed={view === item.id} onClick={() => { setSelected(''); setView(item.id) }}>{item.label}</Button>)}</Actions>
    {selectedId && !selected && <Notice tone="warning">This person is unavailable in your role projection. Private profiles are not loaded.</Notice>}
    {selected ? <PersonDetail key={`${selected.id}-${context.role}`} person={selected} onClose={() => setSelected('')} /> : <>
      {view === 'people' && <Panel title={staff ? 'Parish people' : 'Permitted directory and family'}>
        {!staff && <Notice>Only opted-in active adults have directory summaries. Children and private profiles are limited to your family. Treasurer donor summaries contain only identity and contact details.</Notice>}
        <div className="chms-form-grid"><Field label="Search name, contact, ecclesiastical name or permitted custom field" value={search} onChange={event => setSearch(event.target.value)} /><Field kind="select" label="Membership status" value={status} options={[{ value: '', label: 'All permitted statuses' }, ...statusChoices]} onChange={event => setStatus(event.target.value)} /><Field kind="select" label="Household" value={householdId} options={[{ value: '', label: 'All permitted households' }, ...state.collections.households.map(row => ({ value: row.id, label: nameOf(row) }))]} onChange={event => setHousehold(event.target.value)} /><Field kind="select" label="Tag" value={tag} options={[{ value: '', label: 'All permitted tags' }, ...tags.map(value => ({ value, label: value }))]} onChange={event => setTag(event.target.value)} /><Field kind="select" label="Directory preference" value={directory} options={[{ value: '', label: 'All permitted records' }, { value: 'true', label: 'Opted in' }, { value: 'false', label: 'Not opted in / donor summary' }]} onChange={event => setDirectory(event.target.value)} /></div>
        <p>{filtered.length} matching people</p><DataTable rows={filtered} onSelect={person => setSelected(person.id)} columns={[{ key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' }, { key: 'ecclesiasticalName', label: 'Ecclesiastical name' }, { key: 'email', label: 'Permitted email' }, { key: 'status', label: 'Permitted status' }, { key: 'householdId', label: 'Permitted household', render: row => nameOf(state.collections.households.find(household => household.id === row.householdId)) }]} />
      </Panel>}
      {view === 'households' && <Panel title="Permitted households"><DataTable rows={state.collections.households} columns={[{ key: 'name', label: 'Household' }, { key: 'memberIds', label: 'Members', render: row => people.filter(person => person.householdId === row.id).length }, { key: 'address', label: 'Postal address' }, { key: 'anchorPersonId', label: 'Anchor profile', render: row => <Button tone="quiet" onClick={() => setSelected(row.anchorPersonId)} disabled={!people.some(person => person.id === row.anchorPersonId)}>{nameOf(people.find(person => person.id === row.anchorPersonId))}</Button> }]} /></Panel>}
      {view === 'register' && staff && <Panel title="Register a family without an authentication account"><ActionForm action="people.createFamily" fields={[{ key: 'householdName', label: 'Household name', required: true }, ...memberFields]} submitLabel="Register family" onSuccess={result => { setView('people'); setSelected(result.record.id) }} /><Notice>Registration creates the household and its first person together. Add spouses, children or other members in the family profile, then record their relationships. Personal data and directory/communication consent default to private and off.</Notice></Panel>}
      {view === 'import' && staff && <><ImportPanel /><MergePanel /></>}
      {view === 'corrections' && staff && <CorrectionReview />}
      {!staff && ['register', 'import', 'corrections'].includes(view) && <Notice tone="warning">This workspace requires parish staff permissions. The command service also rejects unauthorized actions.</Notice>}
    </>}
  </div>
}
