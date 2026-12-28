import { PreferenceForm } from '../member-family/PreferenceForm'
import { preferenceVersion, PREFERENCES_CHANGED } from './preference-version'
import { currentPerson, listedMember } from './member-scope'
import { editableFields, ProfileFields, profileValues } from '../family/ProfileFields'
import ProfileOverview, { ContactShortcuts } from '../family/ProfileOverview'
import { householdHints, profileContacts } from '../family/profile-details'
import FamilyWelcome, { Monogram } from '../family/FamilyWelcome'
import Directory, { HouseholdDirectory } from '../family/Directory'
import MemberDirectory from '../family/MemberDirectory'
import { MemberResource } from '../member/MemberResource'
import { useFollowUpEditor } from '../family/useFollowUpEditor'
import { FollowUp, FollowUpList } from '../family/FollowUps'
import ProfileConnections from '../family/ProfileConnections'
import { profileConnections } from '../family/connections'
import { go } from '../ui'
import { lazy, useEffect, useRef, useState, type ComponentProps } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Link, nameOf, Notice, PageHeader, Panel, StatusBadge } from '../ui'
import type { FieldSpec } from '../ui'
import { exportPeople, PERSON_STATUSES, RELATIONSHIP_KINDS, validatePhoto } from './people'
import { exportDirectoryWorkbook } from '../people-excel'
import { download } from '../ui'
const ImportDesk = lazy(() => import('../family/review/ImportDesk'))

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
type PersonFieldGroup = { title: string; consent?: boolean; description?: string; fields: FieldSpec[] }
const identityGroups: PersonFieldGroup[] = [
  { title: 'Personal identity', fields: identityFields.filter(field => ['firstName', 'lastName', 'ecclesiasticalName', 'baptismalName', 'birthDate'].includes(field.key)) },
  { title: 'Contact details', description: 'Contact details remain subject to the person’s directory and communication preferences.', fields: identityFields.filter(field => ['email', 'phone', 'address'].includes(field.key)) },
]
const membershipGroup: PersonFieldGroup = { title: 'Parish membership', fields: memberFields.filter(field => !identityFields.some(identity => identity.key === field.key)) }
// Page-local form layout; fields, payloads and command feedback follow ActionForm's contract.
function GroupedPersonForm({ groups, title, action, initialValues = {}, submitLabel = 'Save', onSuccess, onSubmit }: Omit<ComponentProps<typeof ActionForm>, 'fields'> & { groups: PersonFieldGroup[] }) {
  const { state, command, busy, refresh } = useChms()
  const fields = groups.flatMap(group => group.fields)
  const defaults = () => Object.fromEntries(fields.map(field => [field.key, initialValues[field.key] ?? field.defaultValue ?? '']))
  const consent = groups.some(group => group.consent)
  const [original, remember] = useState(() => ({version:initialValues.preferenceVersion ?? 0, values:defaults()}))
  const [values, setValues] = useState<Record<string, any>>(original.values)
  const stale = consent && original.version !== (initialValues.preferenceVersion ?? 0)
  const [error, setError] = useState(''), [saved, setSaved] = useState('')
  if (stale) return <div className="preference-review" role="alert">
    <strong>The profile or its preferences changed.</strong>
    <p>Check your edits against the new details before saving. Other changes will be kept.</p>
    <div><Button onClick={() => {
      const latest = defaults()
      const edited = Object.entries(values).filter(([key,value]) => JSON.stringify(value) !== JSON.stringify(original.values[key]))
      remember({version:initialValues.preferenceVersion ?? 0,values:latest})
      setValues({...latest,...Object.fromEntries(edited)})
      setSaved('')
      setError('Check the latest contact details and consent before you save.')
    }}>Review updated profile</Button></div>
  </div>
  return <form className="chms-form" onSubmit={async event => {
    event.preventDefault(); setError(''); setSaved('')
    try {
      const result = onSubmit ? await onSubmit(consent ? {...values,expectedPreferenceVersion:original.version} : values) :
        await command(action ?? '', { ...initialValues, ...values })
      if (consent && result?.record) remember({version:preferenceVersion(result.record),values})
      setSaved(result?.message ?? 'Saved.')
      onSuccess?.(result)
    } catch (reason) {
      if (consent && reason instanceof Error && reason.message === PREFERENCES_CHANGED) {
        await refresh().catch(() => {})
      }
      setError(reason instanceof Error ? reason.message : 'Could not save this form.')
    }
  }}>
    {title && <h3>{title}</h3>}
    {groups.map(group => group.consent && (values.status === 'deceased' || initialValues.status === 'deceased')
      ? <p key={group.title} className="chms-inline-note">Departed members are excluded from the directory and parish messages.</p>
      : <fieldset key={group.title} className="chms-panel">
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
function PersonDetail({ person, onClose, fromWelcome }: { person: ChmsRow; onClose: () => void; fromWelcome: boolean }) {
  const { state, context, command, role } = useChms()
  const links = role === context.role ? profileConnections(state, context, person) : undefined
  const staff = can(context, 'people.manage'), family = person.projection === 'family' || staff
  const household = state.collections.households.find(row => row.tenantId === context.tenantId && row.id === person.householdId)
  const members = state.collections.people.filter(row => household && row.tenantId === context.tenantId && row.householdId === household.id)
  const relationships = state.collections.relationships.filter(row => row.tenantId === context.tenantId && (row.fromPersonId === person.id || row.toPersonId === person.id))
  const hints = householdHints(household, members, state.collections.relationships)
  const contacts = role === context.role ? profileContacts(person, context) : []
  const relativeName = (id: string) => [nameOf(state.collections.people.find(row => row.id === id)), hints.get(id)].filter(Boolean).join(' · ')
  const memberLabel = (member: ChmsRow) => <span className="family-relative">
    {nameOf(member)}{hints.has(member.id) && <small>{hints.get(member.id)}</small>}
  </span>
  const followUp = useFollowUpEditor()
  const leavePreferences = useRef<(() => boolean) | null>(null)
  const preferences = person.status !== 'deceased' && (staff || family && household?.id === context.householdId &&
    currentPerson(person) && listedMember(person,household))
  const [section, setSection] = useState('details')
  useEffect(() => {
    if (!preferences && section === 'preferences') setSection('details')
  }, [preferences, section])
  return <>
    <nav className="chms-breadcrumb" aria-label="Profile breadcrumb"><button type="button" className="chms-text-button" onClick={onClose}>{fromWelcome ? 'Welcome follow-ups' : 'People & directory'}</button><span aria-hidden="true"> / </span><span aria-current="page">{nameOf(person)}</span></nav>
    <Panel className="family-profile">
      <div className="welcome-row family-person-header">
        <Monogram firstName={person.firstName} lastName={person.lastName} photo={person.photoDataUrl} />
        <div>
          <h1 tabIndex={-1} aria-describedby={hints.has(person.id) ? 'profile-identity' : undefined}>{nameOf(person)}</h1>
          {hints.has(person.id) && <span id="profile-identity">{hints.get(person.id)}</span>}
          <p>{person.status && <StatusBadge value={person.status} />} {household?.name || (person.projection === 'directory' ? 'Parish directory' : 'Donor contact')}</p>
        </div>
        <div className="welcome-buttons">
          {staff && ['visitor', 'catechumen', 'active'].includes(person.status) && household && <Button tone="secondary" onClick={() => go(`/people/welcome/person/${person.id}`)}>{household.welcomeTask?.status === 'open' ? 'Add relatives' : 'Plan a welcome'}</Button>}
          <Button tone="quiet" onClick={onClose}>Close profile</Button>
        </div>
      </div>
      <div className="chms-section-tabs" role="group" aria-label="Person profile sections"><Actions>{['details', ...(family ? ['family', ...(preferences ? ['preferences'] : []), 'correction'] : []), ...(staff ? ['edit'] : []), ...(links ? ['connected'] : [])].map(id => <Button key={id} tone={section === id ? 'primary' : 'quiet'} aria-pressed={section === id} onClick={() => { if (section !== id && followUp.release() && (leavePreferences.current?.() ?? true)) setSection(id) }}>{id.replace(/^./, ch => ch.toUpperCase())}</Button>)}</Actions></div>
      {section === 'details' && <>
        <ContactShortcuts contacts={contacts}/>
        {staff && <FollowUp household={household} editor={followUp} self={person.id}/>}
        {family && members.length > 1 && <div className="family-links" role="group" aria-label="Other household members">
          {members.filter(member => member.id !== person.id).map(member => <Link key={member.id} href={`/people/${member.id}`}>
            <Monogram firstName={member.firstName} lastName={member.lastName} photo={member.photoDataUrl} />
            {memberLabel(member)}{member.status === 'deceased' && <span>Departed</span>}
          </Link>)}
        </div>}
      </>}
      {links && (section === 'details' || section === 'connected') &&
        <ProfileConnections person={person} links={links}/>}
      {section === 'details' && <ProfileOverview person={person} contacts={contacts}/>}
      {section === 'family' && family && <>
        <p className="chms-intro">Review household members and relationship direction before adding or reconciling a family connection.</p>
        <h3>{household?.name ?? 'Household unavailable'} <span className="chms-count">{members.length} members</span></h3>
        <div className="family-members">
          <DataTable rows={members} label="Household members" empty="No household members are available in this role projection." columns={[
            { key: 'firstName', label: 'Member', sortValue: nameOf, render: member => member.id === person.id
              ? memberLabel(member)
              : <Link className="family-member-link" href={`/people/${member.id}`}>{memberLabel(member)}</Link> },
            { key: 'status', label: 'Status' },
          ]} />
        </div>
        <h3>Relationships <span className="chms-count">{relationships.length}</span></h3>
        <DataTable rows={relationships} label="Relationships" empty="No permitted relationships are recorded. Use the form below to add a family connection." columns={[
          { key: 'kind', label: 'Relationship' },
          { key: 'fromPersonId', label: 'From', render: row => relativeName(row.fromPersonId), sortValue: row => relativeName(row.fromPersonId) },
          { key: 'toPersonId', label: 'To', render: row => relativeName(row.toPersonId), sortValue: row => relativeName(row.toPersonId) },
        ]} />
        <ActionForm title="Add a family relationship" action="people.addRelationship" initialValues={{ fromPersonId: person.id }} fields={[{ key: 'toPersonId', label: 'Related person', required: true, options: [{ value: '', label: 'Choose a permitted person' }, ...(staff ? state.collections.people : members).filter(row => row.id !== person.id).map(row => ({ value: row.id, label: hints.has(row.id) ? relativeName(row.id) : `${nameOf(row)} (${row.id})` }))] }, { key: 'kind', label: 'Kind — from this person to related person', required: true, options: [{ value: '', label: 'Choose a relationship' }, ...choices(RELATIONSHIP_KINDS)] }]} submitLabel="Add relationship" />
        <p className="chms-inline-note">Child means this person is the parent; guardian, godparent and sponsor are directional. Godchild reverses the godparent direction. Spouse and extended family are symmetric.</p>
        {staff && relationships.some(row => row.status === 'active') && <ActionForm title="End an active relationship, retain its history" action="people.endRelationship" fields={[{ key: 'id', label: 'Active relationship', required: true, options: [{ value: '', label: 'Choose a relationship' }, ...relationships.filter(row => row.status === 'active').map(row => ({ value: row.id, label: `${row.kind}: ${relativeName(row.fromPersonId)} → ${relativeName(row.toPersonId)}` }))] }, { key: 'reason', label: 'Reconciliation reason', required: true, kind: 'textarea' }]} submitLabel="End relationship" />}
        {staff && household && <GroupedPersonForm title="Add a household member" action="people.addPerson" initialValues={{ householdId: household.id }} groups={[...identityGroups, membershipGroup]} submitLabel="Add person to household" />}
      </>}
      {section === 'preferences' && preferences && <>
        <p className="chms-intro">Directory visibility and communication consent are separate choices. Save only the preferences this person has agreed to.</p>
        <PreferenceForm key={person.id} person={person} leave={leavePreferences}/>
      </>}
      {section === 'correction' && family && <><Notice>Requests do not edit the profile immediately. A different staff reviewer must approve or reject them; only your own submitted requests are returned to non-staff users.</Notice><p className="chms-intro">Change only the fields that need correction and explain why. Unchanged fields are not included in the request.</p><GroupedPersonForm key={`correction-${person.id}`} title="Request a profile correction" initialValues={{ personId: person.id, ...Object.fromEntries(identityFields.map(field => [field.key, person[field.key] ?? ''])) }} groups={[...identityGroups, { title: 'Reason for review', fields: [{ key: 'reason', label: 'Why is a correction needed?', required: true, kind: 'textarea' }] }]} onSubmit={values => {
        const changes = Object.fromEntries(identityFields.filter(field => (values[field.key] ?? '') !== (person[field.key] ?? '')).map(field => [field.key, values[field.key]]))
        return command('people.requestCorrection', { personId: person.id, changes, reason: values.reason })
      }} submitLabel="Submit correction request" />
        <h3>Correction request history</h3><DataTable rows={state.collections.corrections.filter(row => row.personId === person.id)} empty="No correction requests are visible for this person. Submit the form above when a profile detail needs staff review." columns={[{ key: 'id', label: 'Request' }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }, { key: 'reviewReason', label: 'Review outcome' }]} /></>}
      {section === 'edit' && staff && <><p className="chms-intro">Staff changes save directly to this permitted profile. Check membership, household and consent carefully, then record the reason for your change.</p><GroupedPersonForm key={`edit-${person.id}`} title="Edit person" initialValues={{ ...person, tags: (person.tags ?? []).join(', '), customFields: editableFields(person.customFields), directoryVisible: String(person.directoryVisible ?? false), directoryContactVisible: String(person.directoryContactVisible ?? false), emailConsent: String(person.emailConsent ?? false), smsConsent: String(person.smsConsent ?? false) }} groups={[...identityGroups, { ...membershipGroup, fields: [...membershipGroup.fields, { key: 'householdId', label: 'Household', collection: 'households', required: true }] }, { title: 'Registration details', fields: [{ key: 'tags', label: 'Tags, comma separated' }, { key: 'customFields', label: 'Additional details' }, { key: 'staffNotes', label: 'Staff registration notes', kind: 'textarea' }] }, { title: 'Directory and communication consent', consent: true, description: 'Directory name visibility, contact sharing and each communication channel are independent choices.', fields: [{ key: 'directoryVisible', label: 'Directory opt-in', options: yesNo }, { key: 'directoryContactVisible', label: 'Share email and phone in directory', options: yesNo }, { key: 'emailConsent', label: 'Email consent', options: yesNo }, { key: 'smsConsent', label: 'SMS consent', options: yesNo }] }, { title: 'Change context', fields: [{ key: 'reason', label: 'Change reason' }] }]} onSubmit={values => {
        const payload = Object.fromEntries([...memberFields.map(field => field.key), 'householdId', 'deceasedDate', 'transferParish', 'tags', 'staffNotes', 'reason'].map(key => [key, values[key]]))
        const consent = preferences && values.status !== 'deceased'
        return command('people.savePerson', { id: person.id, ...payload, expectedPreferenceVersion:values.expectedPreferenceVersion, customFields: profileValues(values.customFields),
          directoryVisible: consent && values.directoryVisible === 'true', directoryContactVisible: consent && values.directoryContactVisible === 'true',
          emailConsent: consent && values.emailConsent === 'true', smsConsent: consent && values.smsConsent === 'true' })
      }} submitLabel="Save person profile" /><PhotoForm key={`photo-${person.id}`} person={person} /></>}
    </Panel>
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
  const [view, setView] = useState(initialView), [directoryPath, setDirectoryPath] = useState('')
  const origin = useRef<{ source: HTMLElement; scroll: number; index: number } | null>(null)
  useEffect(() => {
    if (requestedId) return
    if (directoryPath !== path) setView(initialView)
    const previous = origin.current
    origin.current = null
    setDirectoryPath('')
    if (previous && directoryPath === path) requestAnimationFrame(() => {
      if (window.location.pathname !== path) return
      if (previous.source.isConnected) {
        window.scrollTo(0, previous.scroll)
        previous.source.focus({ preventScroll: true })
      } else if (path === '/people/follow-ups') {
        // A completed or reassigned task can disappear from the saved view.
        document.querySelector<HTMLButtonElement>('.welcome-queue button[aria-pressed="true"]')?.focus()
      } else {
        // A profile edit can remove this person from the current filter.
        document.querySelector<HTMLInputElement>('.family-workspace input[type="search"]')?.focus()
      }
    })
  }, [context.role, path, initialView, requestedId])
  if (path === '/people/new' || path === '/people/welcome' || path.startsWith('/people/welcome/')) {
    return <FamilyWelcome key={path + context.actorId} path={path} />
  }
  const { people, households, corrections } = state.collections
  const selected = people.find(person => person.id === requestedId && person.tenantId === context.tenantId)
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
  function openPerson(id: string, source: HTMLElement) {
    // Do not change the return target if the draft guard vetoes navigation.
    go('/people/' + id, () => {
      origin.current = { source, scroll: window.scrollY, index: history.state?.omjRouteIndex }
      setDirectoryPath(path)
      requestAnimationFrame(() => document.querySelector<HTMLHeadingElement>('.family-profile .family-person-header h1')?.focus({ preventScroll: true }))
      return true
    })
  }
  const fromWelcome = directoryPath === '/people/follow-ups'
  function closePerson() {
    if (fromWelcome && origin.current && history.state?.omjRouteIndex === origin.current.index + 1) history.back()
    else go(directoryPath || '/people')
  }
  if (context.role === 'parishioner') {
    const family = view === 'households'
    return <div className="family-workspace">
      {selected && <PersonDetail key={selected.id + context.role} person={selected} onClose={closePerson} fromWelcome={false}/>}
      <div hidden={Boolean(selected)}>
        {(!selected || directoryPath) && <MemberResource title={family ? 'My household' : 'Parish directory'}>
          {requestedId && !selected && <Notice tone="warning">This profile is unavailable. Try another name.</Notice>}
          {!['people','households'].includes(view) && <Notice>This workspace requires parish staff permissions.</Notice>}
          <MemberDirectory household={family} select={openPerson} switchList={() => go(family ? '/people' : '/people/households')}/>
        </MemberResource>}
      </div>
    </div>
  }
  const summary = staff ? `${people.length} people in ${households.length} households` : context.role === 'treasurer'
    ? 'Your family, donor contacts and members who opted into the directory.'
    : 'Your household and adults who chose to appear in the directory.'
  return <div className="family-workspace">
    {selected && <PersonDetail key={selected.id + context.role} person={selected} onClose={closePerson} fromWelcome={fromWelcome} />}
    <div hidden={Boolean(selected)}>
      <PageHeader title="People & Households" subtitle={summary}
        primaryAction={staff ? <Button onClick={() => go('/people/welcome')}>Register a family</Button> : <Button onClick={event => openPerson(context.personId, event.currentTarget)}>My family profile</Button>} />
      <div className="chms-section-tabs" role="group" aria-label="People workspace sections">
        {sections.map(item => <Button key={item.id} tone="quiet" aria-pressed={view === item.id}
          onClick={() => {
            if (view === item.id) return
            if ([view, item.id].some(id => id === 'import' || id === 'follow-ups')) go(item.id === 'people' ? '/people' : '/people/' + item.id)
            else setView(item.id)
          }}>
          {item.label}{'count' in item && item.count ? <span className="chms-count">{item.count}</span> : null}
        </Button>)}
      </div>
      {requestedId && !selected && <Notice tone="warning">This profile is unavailable. Check your parish role or search again.</Notice>}
      {view === 'people' && (!requestedId || !selected || directoryPath) && <Directory select={openPerson} exports={filtered => <>
        <DownloadButton filename={`people-${DEMO_DATE}.csv`} content={() => exportPeople(filtered)}>Export filtered CSV</DownloadButton>
        <ExcelExportButton people={filtered} />
      </>} />}
      {view === 'households' && <HouseholdDirectory select={openPerson} />}
      {view === 'follow-ups' && staff && <FollowUpList active={!selected} select={openPerson}/>}
      {view === 'import' && staff && <ImportDesk/>}
      {view === 'corrections' && staff && <CorrectionReview />}
      {!staff && !['people', 'households'].includes(view) && <Notice tone="warning">This workspace requires parish staff permissions.</Notice>}
    </div>
  </div>
}
