import { editableFields, ProfileFields, profileValues } from '../family/ProfileFields'
import ProfileOverview from '../family/ProfileOverview'
import FamilyWelcome, { Monogram } from '../family/FamilyWelcome'
import Directory, { HouseholdDirectory } from '../family/Directory'
import { FollowUp, FollowUpList } from '../family/FollowUps'
import { PersonHeritage } from '../heritage/HeritagePage'
import { go } from '../ui'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, moneyCents, usd } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, Link, nameOf, Notice, PageHeader, Panel, StatusBadge } from '../ui'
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
const memberFields: FieldSpec[] = [...identityFields, { key: 'status', label: 'Membership status', options: statusChoices, defaultValue: 'active' }, { key: 'deceasedDate', label: 'Date of repose', required: true, type: 'date' }, { key: 'transferParish', label: 'Transfer destination parish', required: true }]
type PersonFieldGroup = { title: string; description?: string; fields: FieldSpec[] }
const identityGroups: PersonFieldGroup[] = [
  { title: 'Personal identity', fields: identityFields.filter(field => ['firstName', 'lastName', 'ecclesiasticalName', 'baptismalName', 'birthDate'].includes(field.key)) },
  { title: 'Contact details', description: 'Contact details remain subject to the person’s directory and communication preferences.', fields: identityFields.filter(field => ['email', 'phone', 'address'].includes(field.key)) },
]
const membershipGroup: PersonFieldGroup = { title: 'Parish membership', fields: memberFields.filter(field => !identityFields.some(identity => identity.key === field.key)) }
// Page-local form layout; fields, payloads and command feedback follow ActionForm's contract.
function GroupedPersonForm({ groups, title, action, initialValues = {}, submitLabel = 'Save', onSuccess, onSubmit }: Omit<ComponentProps<typeof ActionForm>, 'fields'> & { groups: PersonFieldGroup[] }) {
  const { state, command, busy } = useChms()
  const fields = groups.flatMap(group => group.fields)
  const [values, setValues] = useState<Record<string, any>>(() => Object.fromEntries(fields.map(field => [field.key, initialValues[field.key] ?? field.defaultValue ?? ''])))
  const [error, setError] = useState(''), [saved, setSaved] = useState('')
  return <form className="chms-form" onSubmit={async event => {
    event.preventDefault(); setError(''); setSaved('')
    try { const result = onSubmit ? await onSubmit(values) : await command(action ?? '', { ...initialValues, ...values }); setSaved(result?.message ?? 'Saved.'); onSuccess?.(result) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this form.') }
  }}>
    {title && <h3>{title}</h3>}
    {groups.map(group => <fieldset key={group.title} className="chms-panel">
      <legend>{group.title}</legend>
      {group.description && <p className="chms-inline-note">{group.description}</p>}
      <div className="chms-form-grid">{group.fields.map(field => {
        if (field.key === 'customFields') return <ProfileFields key={field.key} fields={values.customFields} update={next => setValues({ ...values, customFields: next })} />
        if ((field.key === 'deceasedDate' && values.status !== 'deceased') || (field.key === 'transferParish' && values.status !== 'transferred')) return null
        return <Field key={field.key} label={field.label} kind={field.kind ?? (field.options || field.collection ? 'select' : 'text')} type={field.type as ComponentProps<typeof Field>['type']} value={values[field.key]} required={field.required} help={field.help} min={field.min} max={field.max} step={field.step} accept={field.accept} options={field.options ?? (field.collection ? [{ value: '', label: 'Choose a parish record' }, ...state.collections[field.collection].map(row => ({ value: row.id, label: nameOf(row) }))] : undefined)} onChange={event => setValues({ ...values, [field.key]: event.target.value })} />
      })}</div>
    </fieldset>)}
    {error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}
    <div className="chms-form-actions"><Button type="submit" busy={busy}>{submitLabel}</Button></div>
  </form>
}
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
    <p className="chms-inline-note">Choose a local image, check the preview, then save. Clearing the selection does not change the saved photo until you save.</p>
    {photo && <img src={photo} alt={`Profile of ${nameOf(person)}`} width={112} height={112} className="rounded-xl object-cover" />}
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
    <div className="chms-summary-strip" aria-label="Import progress">
      <div className="chms-summary-item"><span>1 · Read a local file</span><strong>{inputRows.length ? `${inputRows.length} rows loaded` : 'Choose CSV or Excel'}</strong><span>Or paste CSV below</span></div>
      <div className="chms-summary-item"><span>2 · Map and review</span><strong>{review.length ? `${review.filter(row => row.status === 'ready').length} ready` : columns.length ? 'Check column mapping' : 'Awaiting rows'}</strong><span>Every row must pass validation</span></div>
      <div className="chms-summary-item"><span>3 · Approve and commit</span><strong>{review.length ? review.some(row => row.status !== 'ready') ? 'Resolve review issues' : 'Ready for your approval' : 'No batch reviewed'}</strong><span>No automatic creation or merging</span></div>
    </div>
    <h3>Read directory data</h3>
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
    <p className="chms-intro">Choose the duplicate first, then the profile whose identity, contact details and consent should remain.</p>
    <form className="chms-form" onSubmit={async event => { event.preventDefault(); setError(''); setSaved(''); if (!approved) return; try { const result = await command('people.merge', { sourceId, targetId, reason }); setSaved(result.message); setSource(''); setTarget(''); setApproved(false); setReason('') } catch (error) { setError(error instanceof Error ? error.message : 'Merge failed.') } }}>
      <div className="chms-form-grid"><Field kind="select" label="Source duplicate — removed" required value={sourceId} options={options} onChange={event => { setSource(event.target.value); setApproved(false) }} /><Field kind="select" label="Target person — retained" required value={targetId} options={options} onChange={event => { setTarget(event.target.value); setApproved(false) }} /><Field kind="textarea" label="Approval reason" required value={reason} onChange={event => setReason(event.target.value)} /></div>
      {(sourceId || targetId) && <div className="chms-summary-strip" aria-label="Selected merge records">{[{ id: sourceId, label: 'Source · removed' }, { id: targetId, label: 'Target · retained' }].map(item => {
        const person = state.collections.people.find(row => row.id === item.id)
        return <div className="chms-summary-item" key={item.label}><span>{item.label}</span><strong>{person ? nameOf(person) : 'Choose a person'}</strong>{person && <><span>{person.id} · {person.status}</span><span>{person.email || person.phone || 'No contact details recorded'}</span><span>Directory opt-in: {person.directoryVisible ? 'Yes' : 'No'} · Email consent: {person.emailConsent ? 'Yes' : 'No'} · SMS consent: {person.smsConsent ? 'Yes' : 'No'}</span></>}</div>
      })}</div>}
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
    <nav className="chms-breadcrumb" aria-label="Profile breadcrumb"><button type="button" className="chms-text-button" onClick={onClose}>People & directory</button><span aria-hidden="true"> / </span><span aria-current="page">{nameOf(person)}</span></nav>
    <Panel className="family-profile">
      <div className="welcome-row family-person-header">
        <Monogram firstName={person.firstName} lastName={person.lastName} photo={person.photoDataUrl} />
        <div>
          <h1>{nameOf(person)}</h1>
          <p>{person.status && <StatusBadge value={person.status} />} {household?.name || (person.projection === 'directory' ? 'Parish directory' : 'Donor contact')}</p>
        </div>
        <div className="welcome-buttons">
          {staff && ['visitor', 'catechumen', 'active'].includes(person.status) && household && <Button tone="secondary" onClick={() => go(`/people/welcome/person/${person.id}`)}>{household.welcomeTask?.status === 'open' ? 'Add relatives' : 'Plan a welcome'}</Button>}
          <Button tone="quiet" onClick={onClose}>Close profile</Button>
        </div>
      </div>
      <div className="chms-section-tabs" role="group" aria-label="Person profile sections"><Actions>{['details', ...(family ? ['family', 'preferences', 'correction'] : []), ...(staff ? ['edit'] : []), 'connected'].map(id => <Button key={id} tone={section === id ? 'primary' : 'quiet'} aria-pressed={section === id} onClick={() => setSection(id)}>{id.replace(/^./, ch => ch.toUpperCase())}</Button>)}</Actions></div>
      {section === 'details' && <>
        {staff && household && <FollowUp household={household} />}
        {family && members.length > 1 && <div className="family-links" role="group" aria-label="Other household members">
          {members.filter(member => member.id !== person.id).map(member => <Link key={member.id} href={`/people/${member.id}`}>
            <Monogram firstName={member.firstName} lastName={member.lastName} photo={member.photoDataUrl} />
            <span>{nameOf(member)}</span>
          </Link>)}
        </div>}
        <PersonHeritage person={person} />
        <ProfileOverview person={person} />
      </>}
      {section === 'family' && family && <><p className="chms-intro">Review household members and relationship direction before adding or reconciling a family connection.</p><h3>{household?.name ?? 'Household unavailable'} <span className="chms-count">{members.length} members</span></h3><DataTable rows={members} empty="No household members are available in this role projection." columns={[{ key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' }, { key: 'status', label: 'Status' }]} /><h3>Relationships <span className="chms-count">{relationships.length}</span></h3><DataTable rows={relationships} empty="No permitted relationships are recorded. Use the form below to add a family connection." columns={[{ key: 'kind', label: 'Relationship' }, { key: 'fromPersonId', label: 'From', render: row => nameOf(state.collections.people.find(p => p.id === row.fromPersonId)) }, { key: 'toPersonId', label: 'To', render: row => nameOf(state.collections.people.find(p => p.id === row.toPersonId)) }]} />
        <ActionForm title="Add a family relationship" action="people.addRelationship" initialValues={{ fromPersonId: person.id }} fields={[{ key: 'toPersonId', label: 'Related person', required: true, options: [{ value: '', label: 'Choose a permitted person' }, ...(staff ? state.collections.people : members).filter(row => row.id !== person.id).map(row => ({ value: row.id, label: `${nameOf(row)} (${row.id})` }))] }, { key: 'kind', label: 'Kind — from this person to related person', required: true, options: [{ value: '', label: 'Choose a relationship' }, ...choices(RELATIONSHIP_KINDS)] }]} submitLabel="Add relationship" />
        <p className="chms-inline-note">Child means this person is the parent; guardian, godparent and sponsor are directional. Godchild reverses the godparent direction. Spouse and extended family are symmetric.</p>
        {staff && relationships.some(row => row.status === 'active') && <ActionForm title="End an active relationship, retain its history" action="people.endRelationship" fields={[{ key: 'id', label: 'Active relationship', required: true, options: [{ value: '', label: 'Choose a relationship' }, ...relationships.filter(row => row.status === 'active').map(row => ({ value: row.id, label: `${row.kind}: ${nameOf(state.collections.people.find(p => p.id === row.fromPersonId))} → ${nameOf(state.collections.people.find(p => p.id === row.toPersonId))}` }))] }, { key: 'reason', label: 'Reconciliation reason', required: true, kind: 'textarea' }]} submitLabel="End relationship" />}
        {staff && household && <GroupedPersonForm title="Add a household member" action="people.addPerson" initialValues={{ householdId: household.id }} groups={[...identityGroups, membershipGroup]} submitLabel="Add person to household" />}
      </>}
      {section === 'preferences' && family && <><p className="chms-intro">Directory visibility and communication consent are separate choices. Save only the preferences this person has agreed to.</p><ActionForm key={`prefs-${person.id}-${person.updatedAt}`} title="Directory and communication preferences" initialValues={{ personId: person.id, directoryVisible: String(person.directoryVisible ?? false), emailConsent: String(person.emailConsent ?? false), smsConsent: String(person.smsConsent ?? false) }} fields={[{ key: 'directoryVisible', label: 'Opt into directory name summary', options: yesNo }, { key: 'emailConsent', label: 'Consent to parish email', options: yesNo }, { key: 'smsConsent', label: 'Consent to parish SMS', options: yesNo }]} onSubmit={values => command('people.preferences', { personId: person.id, directoryVisible: values.directoryVisible === 'true', emailConsent: values.emailConsent === 'true', smsConsent: values.smsConsent === 'true' })} submitLabel="Save preferences" /></>}
      {section === 'correction' && family && <><Notice>Requests do not edit the profile immediately. A different staff reviewer must approve or reject them; only your own submitted requests are returned to non-staff users.</Notice><p className="chms-intro">Change only the fields that need correction and explain why. Unchanged fields are not included in the request.</p><GroupedPersonForm key={`correction-${person.id}`} title="Request a profile correction" initialValues={{ personId: person.id, ...Object.fromEntries(identityFields.map(field => [field.key, person[field.key] ?? ''])) }} groups={[...identityGroups, { title: 'Reason for review', fields: [{ key: 'reason', label: 'Why is a correction needed?', required: true, kind: 'textarea' }] }]} onSubmit={values => {
        const changes = Object.fromEntries(identityFields.filter(field => (values[field.key] ?? '') !== (person[field.key] ?? '')).map(field => [field.key, values[field.key]]))
        return command('people.requestCorrection', { personId: person.id, changes, reason: values.reason })
      }} submitLabel="Submit correction request" />
        <h3>Correction request history</h3><DataTable rows={state.collections.corrections.filter(row => row.personId === person.id)} empty="No correction requests are visible for this person. Submit the form above when a profile detail needs staff review." columns={[{ key: 'id', label: 'Request' }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }, { key: 'reviewReason', label: 'Review outcome' }]} /></>}
      {section === 'edit' && staff && <><p className="chms-intro">Staff changes save directly to this permitted profile. Check membership, household and consent carefully, then record the reason for your change.</p><GroupedPersonForm key={`edit-${person.id}`} title="Edit person" initialValues={{ ...person, tags: (person.tags ?? []).join(', '), customFields: editableFields(person.customFields), directoryVisible: String(person.directoryVisible ?? false), directoryContactVisible: String(person.directoryContactVisible ?? false), emailConsent: String(person.emailConsent ?? false), smsConsent: String(person.smsConsent ?? false) }} groups={[...identityGroups, { ...membershipGroup, fields: [...membershipGroup.fields, { key: 'householdId', label: 'Household', collection: 'households', required: true }] }, { title: 'Registration details', fields: [{ key: 'tags', label: 'Tags, comma separated' }, { key: 'customFields', label: 'Additional details' }, { key: 'staffNotes', label: 'Staff registration notes', kind: 'textarea' }] }, { title: 'Directory and communication consent', description: 'Directory name visibility, contact sharing and each communication channel are independent choices.', fields: [{ key: 'directoryVisible', label: 'Directory opt-in', options: yesNo }, { key: 'directoryContactVisible', label: 'Share email and phone in directory', options: yesNo }, { key: 'emailConsent', label: 'Email consent', options: yesNo }, { key: 'smsConsent', label: 'SMS consent', options: yesNo }] }, { title: 'Change context', fields: [{ key: 'reason', label: 'Change reason' }] }]} onSubmit={values => {
        const payload = Object.fromEntries([...memberFields.map(field => field.key), 'householdId', 'deceasedDate', 'transferParish', 'tags', 'staffNotes', 'reason'].map(key => [key, values[key]]))
        return command('people.savePerson', { id: person.id, ...payload, customFields: profileValues(values.customFields), directoryVisible: values.directoryVisible === 'true', directoryContactVisible: values.directoryContactVisible === 'true', emailConsent: values.emailConsent === 'true', smsConsent: values.smsConsent === 'true' })
      }} submitLabel="Save person profile" /><PhotoForm key={`photo-${person.id}`} person={person} /></>}
    </Panel>
    {section === 'connected' && <RelatedRecords person={person} />}
  </>
}
function CorrectionReview() {
  const { state } = useChms()
  const [selected, setSelected] = useState('')
  const correction = state.collections.corrections.find(row => row.id === selected)
  return <Panel title="Correction requests and independent review" action={<span className="chms-count">{state.collections.corrections.filter(row => row.status === 'pending').length} pending</span>}>
    <p className="chms-intro">Select a request ID to compare the submitted changes and record a decision. A different staff reviewer must decide each request; approval applies the changes, while rejection leaves the profile unchanged.</p>
    <DataTable rows={state.collections.corrections} empty="No correction requests yet. Requests from family profiles will appear here." onSelect={row => setSelected(row.id)} columns={[{ key: 'id', label: 'Request' }, { key: 'personId', label: 'Person', render: row => nameOf(state.collections.people.find(person => person.id === row.personId)) }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status}>{row.status}</StatusBadge> }, { key: 'reason', label: 'Requested reason' }]} />
    {correction ? <>
      <div className="chms-identity"><h3>Requested changes — {correction.id}</h3><p>{nameOf(state.collections.people.find(person => person.id === correction.personId))} · <StatusBadge value={correction.status}>{correction.status}</StatusBadge></p></div>
      <dl className="chms-detail-grid">{Object.entries(correction.changes).map(([key, value]) => <div key={key}><dt>{identityFields.find(field => field.key === key)?.label ?? key}</dt><dd>{key === 'photoDataUrl' ? 'Uploaded profile photo' : <><span className="chms-muted">Before request: {String(correction.before?.[key] ?? '—')}</span><br /><strong>Requested: {String(value) || 'Clear this field'}</strong></>}</dd></div>)}</dl>
      {correction.status === 'pending' ? <ActionForm key={correction.id} action="people.reviewCorrection" initialValues={{ id: correction.id }} fields={[{ key: 'decision', label: 'Review decision', required: true, options: [{ value: '', label: 'Choose decision' }, { value: 'approve', label: 'Approve and apply changes' }, { value: 'reject', label: 'Reject without changing profile' }] }, { key: 'reason', label: 'Review reason', required: true, kind: 'textarea' }]} submitLabel="Commit review decision" /> : <Notice>This request is {correction.status}. {correction.reviewReason}</Notice>}
    </> : state.collections.corrections.length > 0 && <div className="chms-empty-state"><h3>Select a request to review</h3><p>Choose a request ID above to see the requested fields and available review action.</p></div>}
  </Panel>
}
export default function PeoplePage({ path = '' }: { path?: string }) {
  const { state, context } = useChms()
  const staff = can(context, 'people.manage')
  const initialView = path.includes('import') ? 'import' : path.includes('correction') ? 'corrections' : path.includes('household') ? 'households' : path.includes('follow-ups') ? 'follow-ups' : 'people'
  const requestedId = path.match(/^\/people\/(p\d{3,})$/)?.[1] ?? ''
  const [view, setView] = useState(initialView), [selectedId, setSelected] = useState(requestedId)
  const oldScroll = useRef(0)
  useEffect(() => { setSelected(requestedId); setView(initialView) }, [context.role, path, initialView, requestedId])
  if (path === '/people/new' || path === '/people/welcome' || path.startsWith('/people/welcome/')) {
    return <FamilyWelcome key={path + context.actorId} path={path} />
  }
  const { people, households, corrections } = state.collections
  const selected = people.find(person => person.id === selectedId)
  const pending = corrections.filter(row => row.status === 'pending').length
  const open = households.filter(row => row.welcomeTask?.status === 'open').length
  const sections = [
    { id: 'people', label: 'People' }, { id: 'households', label: 'Households' },
    ...(staff ? [
      { id: 'follow-ups', label: 'Follow-ups', count: open },
      { id: 'corrections', label: 'Corrections', count: pending },
      { id: 'import', label: 'Import & merge' },
    ] : []),
  ]
  function openPerson(id: string) {
    oldScroll.current = window.scrollY
    setSelected(id)
    window.scrollTo(0, 0)
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.family-profile .family-person-header button')?.focus({ preventScroll: true }))
  }
  function closePerson() {
    if (requestedId) { go('/people'); return }
    setSelected('')
    requestAnimationFrame(() => window.scrollTo(0, oldScroll.current))
  }
  const summary = staff ? `${people.length} people in ${households.length} households` : context.role === 'treasurer'
    ? 'Your family, donor contacts and members who opted into the directory.'
    : 'Your household and adults who chose to appear in the directory.'
  return <div className="family-workspace">
    {selected && <PersonDetail key={selected.id + context.role} person={selected} onClose={closePerson} />}
    <div hidden={Boolean(selected)}>
      <PageHeader title="People & Households" subtitle={summary}
        primaryAction={staff ? <Button onClick={() => go('/people/welcome')}>Register a family</Button> : <Button onClick={() => openPerson(context.personId)}>My family profile</Button>} />
      <div className="chms-section-tabs" role="group" aria-label="People workspace sections">
        {sections.map(item => <Button key={item.id} tone="quiet" aria-pressed={view === item.id}
          onClick={() => { setSelected(''); setView(item.id) }}>
          {item.label}{'count' in item && item.count ? <span className="chms-count">{item.count}</span> : null}
        </Button>)}
      </div>
      {selectedId && !selected && <Notice tone="warning">This profile is unavailable. Check your parish role or search again.</Notice>}
      {view === 'people' && (!requestedId || !selected) && <Directory select={openPerson} exports={filtered => <>
        <DownloadButton filename={`people-${DEMO_DATE}.csv`} content={() => exportPeople(filtered)}>Export filtered CSV</DownloadButton>
        <ExcelExportButton people={filtered} />
      </>} />}
      {view === 'households' && <HouseholdDirectory select={openPerson} />}
      {view === 'follow-ups' && staff && <FollowUpList />}
      {view === 'import' && staff && <><ImportPanel /><MergePanel /></>}
      {view === 'corrections' && staff && <CorrectionReview />}
      {!staff && !['people', 'households'].includes(view) && <Notice tone="warning">This workspace requires parish staff permissions.</Notice>}
    </div>
  </div>
}
