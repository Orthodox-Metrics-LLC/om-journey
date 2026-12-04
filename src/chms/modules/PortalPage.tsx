import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { requestId, useChms } from '../api'
import { can, decimal, DEMO_DATE, DEMO_NOW, requireCapability, safeCsv, usd } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, download, Field, Grid, nameOf, Notice, PageHeader, Panel, StatusBadge } from '../ui'
import type { FieldSpec } from '../ui'
import { REQUEST_TYPES } from './orthodox'
import type { WorkflowField } from './workflows'
import { assignmentStart, eventStart, personalStatement, portalApplicationPayload, portalAssignmentPayload, portalCalendar, portalContactPayload, portalFormPayload, portalIdentity, portalPaymentPayload, portalRegistrationPayload, portalRequestPayload, portalSummary } from './portal'

const yesNo = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]
const sections = [{ id: 'home', label: 'My parish' }, { id: 'events', label: 'Calendar & events' }, { id: 'family', label: 'My family' }, { id: 'giving', label: 'My giving' }, { id: 'serve', label: 'Serve & volunteer' }, { id: 'requests', label: 'Requests & contacts' }]
const sectionIntroductions: Record<string, string> = {
  home: 'Start with your service invitations and personal notifications, then catch up on parish life.',
  events: 'Browse events available to your role, register your family and manage existing registrations.',
  family: 'Choose a family member to request record corrections or update their privacy preferences.',
  giving: 'Review your personal giving, download an acknowledgment or record a gift simulation. No money is charged.',
  serve: 'Answer your assignments, explore active ministries and follow applications awaiting leader review.',
  requests: 'Submit family requests or published forms, then follow their parish review status below.',
}
const initialSection = (path: string) => path.includes('giving') || path.includes('statement') ? 'giving' : path.includes('family') || path.includes('profile') || path.includes('preferences') ? 'family' : path.includes('event') || path.includes('calendar') ? 'events' : path.includes('ministr') || path.includes('assignment') || path.includes('volunteer') ? 'serve' : path.includes('request') || path.includes('contact') ? 'requests' : 'home'
const options = (records: ChmsRow[], label = 'Choose an option') => [{ value: '', label }, ...records.map(row => ({ value: row.id, label: nameOf(row) }))]
const matches = (query: string, ...values: unknown[]) => values.filter(value => value !== undefined && value !== null).join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
const displayDate = (value: unknown) => {
  const date = String(value ?? '')
  if (!date) return 'Not scheduled'
  const parsed = Date.parse(date.length === 10 ? date + 'T12:00:00Z' : date)
  if (!Number.isFinite(parsed)) return 'Date unavailable'
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', ...(date.length > 10 ? { timeStyle: 'short' as const } : {}), timeZone: 'America/New_York' }).format(new Date(parsed))
}
function Outcome({ error, saved }: { error: string; saved: string }) { return <>{error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}</> }
function Empty({ children }: { children: ReactNode }) { return <div className="chms-empty-state"><p>{children}</p></div> }
function RecordCards({ records, children, empty }: { records: ChmsRow[]; children: (row: ChmsRow) => ReactNode; empty: string }) {
  return records.length ? <div className="grid gap-3">{records.map(row => <article key={row.id} className="min-w-0 break-words rounded-xl border border-[var(--omj-color-semantic-border-panel)] p-4">{children(row)}</article>)}</div> : <Empty>{empty}</Empty>
}
function FamilyPanel() {
  const { state, context, command } = useChms(), summary = portalSummary(state, context)
  const [personId, setPersonId] = useState(context.personId), person = summary.family.find(row => row.id === personId) ?? summary.person
  const fields: FieldSpec[] = [{ key: 'firstName', label: 'First name', required: true }, { key: 'lastName', label: 'Last name', required: true }, { key: 'email', label: 'Email', type: 'email' }, { key: 'phone', label: 'Phone', type: 'tel' }, { key: 'ecclesiasticalName', label: 'Ecclesiastical name' }, { key: 'baptismalName', label: 'Baptismal name' }, { key: 'birthDate', label: 'Birth date', type: 'date' }, { key: 'address', label: 'Postal address' }]
  return <>
    <Panel title={nameOf(summary.household)} action={<span className="chms-count">{summary.family.length} family members</span>}><p className="chms-inline-note">Family profiles are the same parish records used by staff. Corrections require review; privacy preferences save immediately. No login account is created or changed.</p>
      <div className="chms-toolbar"><Field kind="select" label="Family member to update" value={person.id} options={summary.family.map(row => ({ value: row.id, label: nameOf(row) }))} onChange={event => setPersonId(event.target.value)} /><p className="chms-muted">The forms below apply to <strong>{nameOf(person)}</strong>.</p></div>
      <RecordCards records={summary.family} empty="Your family records are unavailable. Contact the parish office to verify your household.">{row => <><div className="chms-identity"><h3>{nameOf(row)}</h3><p>{row.ecclesiasticalName ? `Ecclesiastical name: ${row.ecclesiasticalName} · ` : ''}{row.status ?? 'Parish member'}</p></div><p>{[row.email, row.phone, row.address].filter(Boolean).join(' · ') || 'No contact details supplied'}</p><Actions><StatusBadge label={row.directoryVisible ? 'Directory: opted in' : 'Directory: private'} />{row.id === person.id && <span className="chms-count">Selected for update</span>}</Actions></>}</RecordCards>
    </Panel>
    <Grid><Panel title={`Request a correction for ${nameOf(person)}`}><p className="chms-inline-note">Change only the details that need correcting and explain why. Existing records remain unchanged until review.</p><ActionForm key={`correction-${person.id}`} fields={[...fields, { key: 'reason', label: 'Why is a correction needed?', required: true, kind: 'textarea' }]} initialValues={Object.fromEntries(fields.map(field => [field.key, person[field.key] ?? '']))} onSubmit={values => {
      portalIdentity(state, context)
      const changes = Object.fromEntries(fields.filter(field => String(values[field.key] ?? '') !== String(person[field.key] ?? '')).map(field => [field.key, values[field.key]]))
      return command('people.requestCorrection', { personId: person.id, changes, reason: values.reason })
    }} submitLabel="Submit correction for review" /></Panel>
    <Panel title="Directory & communication privacy"><p className="chms-inline-note">Preferences for {nameOf(person)} save immediately; no correction review is needed.</p><ActionForm key={`privacy-${person.id}`} fields={[{ key: 'directoryVisible', label: 'Include my name in the parish directory', options: yesNo }, { key: 'emailConsent', label: 'Consent to parish email', options: yesNo }, { key: 'smsConsent', label: 'Consent to parish text messages', options: yesNo }]} initialValues={{ directoryVisible: String(person.directoryVisible ?? false), emailConsent: String(person.emailConsent ?? false), smsConsent: String(person.smsConsent ?? false) }} onSubmit={values => {
      portalIdentity(state, context)
      return command('people.preferences', { personId: person.id, directoryVisible: values.directoryVisible === 'true', emailConsent: values.emailConsent === 'true', smsConsent: values.smsConsent === 'true' })
    }} submitLabel="Save privacy preferences" /><p className="chms-inline-note">Delivery remains simulated. Contact-detail directory visibility is office-managed in the current service contract.</p></Panel></Grid>
    <Panel title="My family's correction requests" action={<span className="chms-count">{summary.corrections.length} requests</span>}><RecordCards records={summary.corrections} empty="You have not submitted a family correction. Use the correction form above when a record needs updating.">{row => <><div className="chms-identity"><h3>{nameOf(summary.family.find(person => person.id === row.personId))}</h3></div><p>{row.reason}</p><StatusBadge value={row.status} />{row.reviewReason && <p>Review: {row.reviewReason}</p>}</>}</RecordCards></Panel>
  </>
}
function RegistrationCard({ registration }: { registration: ChmsRow }) {
  const { state, context, command, busy } = useChms(), [error, setError] = useState(''), [saved, setSaved] = useState('')
  const event = state.collections.events.find(row => row.id === registration.eventId)
  const act = async (action: 'events.cancelRegistration' | 'events.payRegistration') => {
    setError(''); setSaved('')
    try { portalIdentity(state, context); const result = await command(action, action === 'events.cancelRegistration' ? { id: registration.id } : { registrationId: registration.id }); setSaved(result.message) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Registration action failed.') }
  }
  return <><div className="chms-identity"><h3>{nameOf(event)}</h3><p>{displayDate(event && eventStart(event))} · Party of {registration.count ?? 1}</p></div><p className="chms-muted">Registration {registration.id}</p><Actions><StatusBadge value={registration.status} /><StatusBadge label={`Payment: ${String(registration.paymentStatus ?? 'no_fee').replaceAll('_', ' ')}`} /></Actions>
    {registration.feeCents > 0 && <p>Event fee: {usd(registration.feeCents)} (simulation only)</p>}
    <Actions>{registration.paymentStatus === 'due' && ['confirmed', 'checked_in'].includes(registration.status) && <Button busy={busy} onClick={() => { void act('events.payRegistration') }}>Simulate event fee payment</Button>}{!['cancelled', 'checked_in'].includes(registration.status) && event && event.end > DEMO_NOW && <Button tone="secondary" busy={busy} onClick={() => { void act('events.cancelRegistration') }}>Cancel this registration</Button>}</Actions><Outcome error={error} saved={saved} />
  </>
}
function EventPanel() {
  const { state, context, command, busy } = useChms(), summary = portalSummary(state, context)
  const [eventId, setEventId] = useState(''), [error, setError] = useState(''), [saved, setSaved] = useState(''), selected = summary.upcoming.find(event => event.id === eventId)
  const [query, setQuery] = useState(''), [view, setView] = useState('all')
  const registrationForm = useRef<HTMLDivElement>(null)
  const registeredEvents = new Set(summary.registrations.filter(row => row.status !== 'cancelled').map(row => row.eventId))
  const visibleEvents = summary.upcoming.filter(event => matches(query, nameOf(event), event.location, event.description, displayDate(eventStart(event))) && (view === 'all' || registeredEvents.has(event.id)))
  useEffect(() => { if (eventId) registrationForm.current?.focus() }, [eventId])
  return <>
    {selected && <div ref={registrationForm} tabIndex={-1} className="min-w-0" aria-label={`Registration for ${nameOf(selected)}`}><Panel title={`Register for ${nameOf(selected)}`} action={<Button tone="quiet" onClick={() => setEventId('')} disabled={busy}>Close registration form</Button>}>
      <div className="chms-identity"><p>{displayDate(eventStart(selected))}{selected.location ? ` · ${selected.location}` : ''}</p></div>
      {selected.feeCents > 0 && <p>Fee per participant: {usd(selected.feeCents)} · simulation only</p>}
      <p className="chms-inline-note">Capacity, eligible household size and duplicate participants are checked at commit. Whole-household registration includes only active, visitor or catechumen family members. Waitlisted parties are not charged.</p>
      <ActionForm key={selected.id} fields={[{ key: 'scope', label: 'Who is attending?', options: [{ value: 'person', label: 'Just me' }, { value: 'household', label: 'My entire eligible household' }], defaultValue: 'person' }]} onSubmit={values => command('events.register', portalRegistrationPayload(state, context, selected.id, values.scope === 'household'))} submitLabel="Confirm registration / waitlist request" />
    </Panel></div>}
    <Panel title="Parish calendar" action={<Button tone="secondary" disabled={!summary.upcoming.length || busy} onClick={() => { setError(''); setSaved(''); try { portalIdentity(state, context); download('my-parish-calendar.ics', portalCalendar(summary.upcoming), 'text/calendar;charset=utf-8'); setSaved('Upcoming permitted events downloaded as a local calendar file.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Calendar export failed.') } }}>Download calendar</Button>}>
      <p className="chms-inline-note">Upcoming published events use the fixed demo clock ({displayDate(DEMO_DATE)}) and Eastern time. Private events appear only when authorized by the event service. Calendar downloads include all upcoming permitted events, regardless of filters.</p><Outcome error={error} saved={saved} />
      <div className="chms-toolbar"><Field label="Search parish events" type="search" value={query} placeholder="Event, location or date" onChange={event => setQuery(event.target.value)} /><Field kind="select" label="Event view" value={view} options={[{ value: 'all', label: 'All upcoming events' }, { value: 'registered', label: 'My family is registered' }]} onChange={event => setView(event.target.value)} /><span className="chms-count" role="status">{visibleEvents.length} of {summary.upcoming.length} events</span>{(query || view !== 'all') && <Button tone="quiet" onClick={() => { setQuery(''); setView('all') }}>Clear event filters</Button>}</div>
      <RecordCards records={visibleEvents} empty={summary.upcoming.length ? 'No events match these filters. Clear the filters to see all upcoming permitted events.' : 'No upcoming events are available to your parish role. Check parish announcements or refresh your workspace later.'}>{event => <><div className="chms-identity"><h3>{nameOf(event)}</h3><p>{displayDate(eventStart(event))}{event.location ? ` · ${event.location}` : ''}</p></div>{event.description && <p>{event.description}</p>}<Actions><StatusBadge label={event.visibility === 'private' ? 'Authorized private event' : 'Public event'} />{summary.registrations.filter(row => row.eventId === event.id && row.status !== 'cancelled').map(row => <StatusBadge key={row.id} label={`My family registration: ${row.status}`} />)}</Actions>{event.feeCents > 0 && <p>Fee per participant: {usd(event.feeCents)} · simulation only</p>}<Actions><Button tone="secondary" onClick={() => setEventId(event.id)} disabled={busy}>Register for {nameOf(event)}</Button></Actions></>}</RecordCards>
    </Panel>
    <Panel title="My event registrations" action={<span className="chms-count">{summary.registrations.length} registrations</span>}><RecordCards records={summary.registrations} empty="No personal or family registrations. Choose an upcoming event above to register or join its waitlist.">{row => <RegistrationCard registration={row} />}</RecordCards></Panel>
  </>
}
function PaymentForm() {
  const { state, context, command, busy } = useChms(), key = useRef(requestId())
  const [amount, setAmount] = useState(''), [fundId, setFundId] = useState(''), [campaignId, setCampaignId] = useState(''), [memorialName, setMemorialName] = useState(''), [error, setError] = useState(''), [saved, setSaved] = useState('')
  return <form className="chms-form" onSubmit={async event => {
    event.preventDefault(); setError(''); setSaved('')
    try { const paymentKey = key.current; const result = await command('giving.simulatePayment', portalPaymentPayload(state, context, { amount, fundId, campaignId, memorialName }, paymentKey), paymentKey); key.current = requestId(); setSaved(result.message); setAmount('') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Gift simulation failed.') }
  }}><fieldset className="min-w-0"><legend className="mb-3 font-semibold">Amount & destination</legend><div className="chms-form-grid"><Field label="Gift amount (USD)" type="number" min="0.01" step="0.01" required value={amount} disabled={busy} onChange={event => setAmount(event.target.value)} />
    <Field kind="select" label="Giving fund" required value={fundId} disabled={busy} options={options(state.collections.funds.filter(row => row.status === 'active'), 'Choose a fund')} onChange={event => { setFundId(event.target.value); setCampaignId('') }} /></div></fieldset>
    <fieldset className="mt-5 min-w-0"><legend className="mb-3 font-semibold">Campaign & dedication</legend><div className="chms-form-grid">
    <Field kind="select" label="Optional campaign" value={campaignId} disabled={busy} options={options(state.collections.campaigns.filter(row => row.status === 'active' && row.fundId === fundId), 'No campaign')} onChange={event => setCampaignId(event.target.value)} />
    <Field label="Memorial dedication" value={memorialName} disabled={busy} required={fundId === 'f003'} help="Required when choosing the Memorial fund." onChange={event => setMemorialName(event.target.value)} /></div></fieldset>
    <Outcome error={error} saved={saved} /><div className="chms-form-actions"><Button type="submit" busy={busy}>Record simulated gift</Button></div>
  </form>
}
function GivingPanel() {
  const { state, context, busy } = useChms(), summary = portalSummary(state, context)
  const [year, setYear] = useState(DEMO_DATE.slice(0, 4)), [error, setError] = useState(''), [saved, setSaved] = useState('')
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all')
  const history = [...summary.contributions].sort((a, b) => String(b.date).localeCompare(String(a.date)))
  const visibleGifts = history.filter(row => (status === 'all' || row.status === status) && matches(query, usd(row.amountCents), displayDate(row.date), nameOf(state.collections.funds.find(fund => fund.id === row.fundId)), row.memorialName))
  if (!can(context, 'giving.self') && !can(context, 'giving.read')) return <Panel title="My giving"><Notice>Your current role has no giving permission. No gift action or personal statement is available.</Notice></Panel>
  return <>
    <Grid><Panel title="Make a simulated gift"><Notice title="Local payment simulation">No money is charged and no payment credentials are requested. A successful simulation creates a recorded contribution; only giving staff can explicitly post it to the management ledger.</Notice>{can(context, 'giving.self') ? <PaymentForm /> : <Notice>Your role can read giving but cannot use the self-service payment simulation.</Notice>}</Panel>
    <Panel title="Personal annual statement"><p className="chms-inline-note">This is the stewardship service's own-person acknowledgment. It includes recorded and posted non-void gifts, not another adult's gifts or household-only gifts. This fictional download is not a production tax document.</p>
      <Field label="Statement year" type="number" min={1900} max={Number(DEMO_DATE.slice(0, 4))} step="1" value={year} onChange={event => { setYear(event.target.value); setSaved('') }} />
      <Actions><Button tone="secondary" disabled={busy} onClick={() => { setError(''); setSaved(''); try { const statement = personalStatement(state, context, year); download(`personal-statement-${year}.csv`, statement.csv); setSaved(`Your ${year} acknowledgment was downloaded: ${statement.formattedTotal}. ${statement.disclaimer}`) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Statement could not be generated.') } }}>Download my annual statement</Button></Actions><Outcome error={error} saved={saved} />
    </Panel></Grid>
    <Panel title="My giving history" action={<Button tone="secondary" disabled={busy} onClick={() => { setError(''); setSaved(''); try { portalIdentity(state, context); requireCapability(context, can(context, 'giving.self') ? 'giving.self' : 'giving.read'); download('my-giving-history.csv', safeCsv([['Contribution', 'Date', 'Fund', 'Amount USD', 'Status', 'Method'], ...summary.contributions.map(row => [row.id, row.date, nameOf(state.collections.funds.find(fund => fund.id === row.fundId)), decimal(row.amountCents), row.status, row.method])])); setSaved('Your person-attributed giving history was downloaded.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'History export failed.') } }}>Download history</Button>}>
      <p>{DEMO_DATE.slice(0, 4)} posted personal gifts: <strong>{usd(summary.annualTotalCents)}</strong> · {summary.annualGifts.length} gifts. Recorded gifts below are not yet posted.</p>
      <div className="chms-toolbar"><Field label="Search my giving" type="search" value={query} placeholder="Fund, amount, date or dedication" onChange={event => setQuery(event.target.value)} /><Field kind="select" label="Giving status" value={status} options={[{ value: 'all', label: 'All statuses' }, ...Array.from(new Set(history.map(row => String(row.status)))).map(value => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ') }))]} onChange={event => setStatus(event.target.value)} /><span className="chms-count" role="status">{visibleGifts.length} of {history.length} gifts</span>{(query || status !== 'all') && <Button tone="quiet" onClick={() => { setQuery(''); setStatus('all') }}>Clear giving filters</Button>}</div>
      <p className="chms-inline-note">History downloads include all your person-attributed gifts, regardless of filters.</p>
      <RecordCards records={visibleGifts} empty={history.length ? 'No personal gifts match these filters. Clear the filters to see your complete history.' : 'No personal contributions are available. A successful gift simulation above will appear here as recorded, not posted.'}>{row => <><div className="chms-identity"><h3>{usd(row.amountCents)}</h3><p>{displayDate(row.date)} · {nameOf(state.collections.funds.find(fund => fund.id === row.fundId))}</p></div><Actions><StatusBadge value={row.status} />{row.method === 'simulated_online' && <StatusBadge label="Simulated payment" />}</Actions>{row.memorialName && <p>Memorial dedication: {row.memorialName}</p>}</>}</RecordCards>
    </Panel>
  </>
}
function AssignmentResponse({ assignment }: { assignment: ChmsRow }) {
  const { state, context, command, busy } = useChms(), [error, setError] = useState(''), [saved, setSaved] = useState('')
  const respond = async (response: 'accept' | 'decline') => { setError(''); setSaved(''); try { const result = await command('ministries.respond', portalAssignmentPayload(state, context, assignment.id, response)); setSaved(result.message) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Assignment response failed.') } }
  const final = ['cancelled', 'completed', 'substituted'].includes(assignment.status) || assignment.present !== null && assignment.present !== undefined
  return <><div className="chms-identity"><h3>{nameOf(state.collections.ministries.find(row => row.id === assignment.ministryId))}</h3><p>{assignment.roleLabel ?? 'Volunteer service'} · {displayDate(assignmentStart(assignment, state.collections.events))}</p></div><p>{nameOf(state.collections.events.find(event => event.id === assignment.eventId))}</p><StatusBadge value={assignment.status} />{!final && <Actions><Button busy={busy} onClick={() => { void respond('accept') }} disabled={assignment.status === 'accepted'}>Accept assignment</Button><Button tone="secondary" busy={busy} onClick={() => { void respond('decline') }} disabled={assignment.status === 'declined'}>Decline assignment</Button></Actions>}<Outcome error={error} saved={saved} /></>
}
function ServePanel() {
  const { state, context, command } = useChms(), summary = portalSummary(state, context)
  const available = state.collections.ministries.filter(row => row.status === 'active' && !summary.volunteers.some(volunteer => volunteer.ministryId === row.id && volunteer.status === 'active') && !summary.applications.some(application => application.ministryId === row.id && application.status === 'pending'))
  const [query, setQuery] = useState('')
  const activeMinistries = state.collections.ministries.filter(row => row.status === 'active')
  const visibleMinistries = activeMinistries.filter(row => matches(query, nameOf(row), row.description, row.announcement))
  return <>
    <Panel title="My assignments" action={<span className="chms-count">{summary.pendingAssignments.length} to answer</span>}><RecordCards records={summary.assignments} empty="No volunteer assignments are available for you. Explore a ministry below; assignments require leader approval.">{row => <AssignmentResponse assignment={row} />}</RecordCards></Panel>
    <Grid><Panel title="Find a ministry"><div className="chms-toolbar"><Field label="Search ministries" type="search" value={query} placeholder="Name, purpose or announcement" onChange={event => setQuery(event.target.value)} /><span className="chms-count" role="status">{visibleMinistries.length} of {activeMinistries.length} ministries</span>{query && <Button tone="quiet" onClick={() => setQuery('')}>Clear ministry search</Button>}</div><RecordCards records={visibleMinistries} empty={activeMinistries.length ? 'No ministries match your search. Clear the search or try a different service interest.' : 'No active ministries are available. Ask the parish office about opportunities to serve.'}>{row => <><div className="chms-identity"><h3>{nameOf(row)}</h3></div><p>{row.description}</p>{row.announcement && <p className="chms-inline-note">{row.announcement}</p>}<StatusBadge label={summary.volunteers.some(volunteer => volunteer.ministryId === row.id && volunteer.status === 'active') ? 'You are on this roster' : 'Active ministry'} /></>}</RecordCards></Panel>
    <Panel title="Apply to volunteer"><p className="chms-inline-note">Choose a ministry accepting your application and describe when and how you can help. An application requires leader review; it does not create an approved assignment.</p>{available.length ? <ActionForm fields={[{ key: 'ministryId', label: 'Ministry', options: options(available, 'Choose a ministry'), required: true }, { key: 'availability', label: 'Availability, skills and scheduling needs', required: true, kind: 'textarea' }]} onSubmit={values => command('ministries.apply', portalApplicationPayload(state, context, values))} submitLabel="Submit ministry application" /> : <Empty>{activeMinistries.length ? 'You are already on the roster or have a pending application for each available ministry. Review your applications below.' : 'No active ministries are available for an application. Contact the parish office about volunteering.'}</Empty>}</Panel></Grid>
    <Panel title="My ministry applications" action={<span className="chms-count">{summary.applications.length} applications</span>}><RecordCards records={summary.applications} empty="You have not applied to a ministry. Use the application form above to express interest.">{row => <><div className="chms-identity"><h3>{nameOf(state.collections.ministries.find(ministry => ministry.id === row.ministryId))}</h3></div><p>{row.availability}</p><StatusBadge value={row.status} /></>}</RecordCards></Panel>
  </>
}
/** Render the actual published form schema. Never send a made-up details field. */
function WorkflowSubmissionForm({ form, personId }: { form: ChmsRow; personId: string }) {
  const { state, context, command } = useChms(), summary = portalSummary(state, context), person = summary.family.find(row => row.id === personId) ?? summary.person
  const schema: WorkflowField[] = Array.isArray(form.fields) ? form.fields : []
  const fields: FieldSpec[] = schema.map(field => {
    const spec: FieldSpec = { key: field.key, label: field.label, required: field.required, help: field.help }
    if (field.type === 'boolean') { spec.options = [{ value: '', label: 'Choose yes or no' }, ...yesNo] }
    else if (field.type === 'select') spec.options = [{ value: '', label: 'Choose an option' }, ...(field.options ?? []).map(value => ({ value, label: value }))]
    else if (field.type === 'reference') {
      const records = field.collection === 'people' ? summary.family : field.collection ? state.collections[field.collection].filter(row => !['inactive', 'cancelled', 'completed', 'archived', 'closed', 'draft'].includes(row.status)) : []
      spec.options = options(records, 'Choose a permitted record')
    } else if (field.type === 'facility' || field.type === 'asset') {
      const catalog = state.settings.operationsCatalog?.[field.type === 'facility' ? 'facilities' : 'assets'] ?? []
      spec.options = [{ value: '', label: 'Choose an existing parish resource' }, ...catalog.filter((row: any) => row.tenant_id === context.tenantId && !['inactive', 'retired', 'disposed'].includes(row.status)).map((row: any) => ({ value: String(row.id), label: String(row.name) }))]
      spec.help = spec.options.length > 1 ? field.help : 'The parish office must synchronize the existing operations catalog before this resource can be selected.'
    } else if (field.type === 'textarea') spec.kind = 'textarea'
    else if (field.type === 'integer' || field.type === 'money') { spec.type = 'number'; spec.step = field.type === 'money' ? '0.01' : '1'; spec.min = field.min === undefined ? field.type === 'money' ? 0.01 : 0 : field.type === 'money' ? Number(decimal(field.min)) : field.min; spec.max = field.max === undefined ? undefined : field.type === 'money' ? Number(decimal(field.max)) : field.max }
    else spec.type = field.type === 'date' || field.type === 'email' ? field.type : 'text'
    return spec
  })
  if (!fields.length) return <Notice tone="warning">This published form has no usable schema; the parish office must configure it.</Notice>
  return <><p className="chms-inline-note">{form.description}</p><ActionForm key={`${form.id}-${form.version}-${person.id}`} title={nameOf(form)} fields={fields} initialValues={Object.fromEntries(schema.map(field => [field.key, ['firstName', 'lastName', 'email', 'address', 'birthDate', 'ecclesiasticalName'].includes(field.key) ? person[field.key] ?? '' : field.key === 'visitDate' ? DEMO_DATE : '']))} onSubmit={values => command('workflows.submit', portalFormPayload(state, context, form.id, person.id, Object.fromEntries(schema.map(field => [field.key, values[field.key]]))))} submitLabel="Submit form for parish review" /></>
}
function RequestsPanel() {
  const { state, context, command } = useChms(), summary = portalSummary(state, context)
  const forms = state.collections.forms.filter(row => row.status === 'published' && row.isPublic === true)
  // Existing Visitor welcome is an explicit office-inquiry intake adapter until a dedicated contact type exists.
  const contactForm = forms.find(row => /contact/i.test(String(row.title))) ?? forms.find(row => row.type === 'visitor')
  const recipients = state.collections.people.filter(person => person.id !== context.personId && ['active', 'visitor', 'catechumen'].includes(person.status) && (context.role !== 'ministry_leader' || state.collections.volunteers.some(volunteer => volunteer.personId === person.id && volunteer.ministryId === context.ministryId && volunteer.status === 'active')))
  const [formId, setFormId] = useState(''), [personId, setPersonId] = useState(context.personId), selectedForm = forms.find(row => row.id === formId)
  const otherForms = forms.filter(row => row.id !== contactForm?.id)
  return <>
    <Grid><Panel title="Parish & memorial requests"><Notice>Requests require parish review. A preferred date is not a confirmed appointment. Clergy approval remains separate; Journey does not create or change official OM Records.</Notice>
      <ActionForm fields={[{ key: 'personId', label: 'Family applicant', options: summary.family.map(row => ({ value: row.id, label: nameOf(row) })), defaultValue: context.personId, required: true }, { key: 'type', label: 'Request type', required: true, options: [{ value: '', label: 'Choose a request' }, ...REQUEST_TYPES.map(value => ({ value, label: value.replaceAll('_', ' ') }))] }, { key: 'requestedDate', label: 'Preferred date', type: 'date', required: true, defaultValue: DEMO_DATE }, { key: 'names', label: 'Memorial names, separated by commas or new lines', kind: 'textarea', help: 'At least one name is required for a memorial request.' }, { key: 'notes', label: 'Request details', kind: 'textarea', help: 'Do not enter restricted pastoral-care information in this fictional demo.' }]} onSubmit={values => command('orthodox.submitRequest', portalRequestPayload(state, context, values))} submitLabel="Submit parish request" />
    </Panel><Panel title="Contact the parish"><p>Authorized local drafts or office submissions only. No live email, text message or Chat is sent.</p>
      {can(context, 'communications.manage') && recipients.length ? <ActionForm fields={[{ key: 'recipientId', label: 'Permitted parish contact', options: options(recipients), required: true }, { key: 'title', label: 'Subject', required: true }, { key: 'body', label: 'Message', required: true, kind: 'textarea' }]} onSubmit={values => command('communications.compose', portalContactPayload(state, context, values))} submitLabel="Save authorized local contact draft" /> : contactForm ? <><Notice>Direct compose is restricted for ordinary parishioners. Office inquiries use the published {nameOf(contactForm)} intake, including its declared questions, and are assigned for staff review. This is not a live contact service.</Notice><WorkflowSubmissionForm form={contactForm} personId={context.personId} /></> : <Notice>A public office-inquiry form is not configured. Contact submission is unavailable; there is no role elevation or live-send fallback.</Notice>}
    </Panel></Grid>
    <Panel title="Other parish forms" action={<span className="chms-count">{otherForms.length} available</span>}><p className="chms-inline-note">Select a published form and the family member it concerns. Its actual questions appear below; submission starts a parish review.</p><div className="chms-form-grid"><Field kind="select" label="Published form available to my role" value={formId} options={options(otherForms, 'Choose a parish form')} onChange={event => setFormId(event.target.value)} /><Field kind="select" label="Family applicant for this form" value={personId} options={summary.family.map(row => ({ value: row.id, label: nameOf(row) }))} onChange={event => setPersonId(event.target.value)} /></div>{selectedForm && <div className="mt-5"><WorkflowSubmissionForm form={selectedForm} personId={personId} /></div>}{!otherForms.length && <Empty>No other published parishioner forms are available. Use the request or contact options above, or ask the parish office which intake to use.</Empty>}</Panel>
    <Grid><Panel title="My family's parish requests" action={<span className="chms-count">{summary.requests.length} requests</span>}><RecordCards records={summary.requests} empty="No parish requests have been submitted. Use the parish request form above to start a review.">{row => <><div className="chms-identity"><h3>{String(row.type).replaceAll('_', ' ')}</h3><p>{nameOf(summary.family.find(person => person.id === row.personId))} · Preferred: {displayDate(row.requestedDate)}</p></div>{row.scheduleDate && <p>Confirmed: {displayDate(row.scheduleDate)}</p>}<StatusBadge value={row.status} />{row.names?.length > 0 && <p>Names: {row.names.join(', ')}</p>}{row.notifications?.map((notice: any) => <p key={notice.id} className="chms-inline-note">{notice.message}</p>)}</>}</RecordCards></Panel><Panel title="My form submissions" action={<span className="chms-count">{summary.submissions.length} submissions</span>}><RecordCards records={summary.submissions} empty="No form submissions are available. Submitted contact inquiries and parish forms will appear here.">{row => <><div className="chms-identity"><h3>{row.formTitle ?? nameOf(state.collections.forms.find(form => form.id === row.formId))}</h3><p>Submission {row.id}</p></div><StatusBadge value={row.status} />{row.reviewReason && <p>Review: {row.reviewReason}</p>}</>}</RecordCards></Panel></Grid>
    <Panel title="OM product integration adapters"><p className="chms-inline-note">These are integration boundaries, not live links or login controls. Local Journey actions above use the authorized shared parish graph.</p><ul className="m-0 list-none p-0">{['MyOM', 'Chat', 'File Manager', 'Parish Meetings', 'Parish Calendar'].map(name => <li key={name} className="chms-list-row flex-wrap"><span><strong>{name}</strong></span><StatusBadge label="Not configured" tone="warning" /></li>)}</ul><p className="chms-inline-note">No verified provider contract, live authentication or external service connection.</p></Panel>
  </>
}
function NotificationCard({ notification }: { notification: ChmsRow }) {
  const { command, busy } = useChms(), [error, setError] = useState(''), [saved, setSaved] = useState('')
  return <><div className="chms-identity"><h3>{notification.title ?? 'Parish notification'}</h3></div><p className="whitespace-pre-wrap">{notification.body}</p><StatusBadge value={notification.status} />{notification.status === 'unread' && <Actions><Button tone="secondary" busy={busy} onClick={async () => { setError(''); setSaved(''); try { const result = await command('communications.markRead', { id: notification.id }); setSaved(result.message) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Notification could not be marked read.') } }}>Mark notification read</Button></Actions>}<Outcome error={error} saved={saved} /></>
}
function PortalWorkspace({ path }: { path: string }) {
  const { state, context, busy, refresh } = useChms(), summary = portalSummary(state, context)
  const [section, setSection] = useState(initialSection(path)), [error, setError] = useState(''), [saved, setSaved] = useState(''), [refreshing, setRefreshing] = useState(false)
  useEffect(() => { setSection(initialSection(path)) }, [path])
  const announcements = state.collections.messages.filter(row => ['announcement', 'ministry_announcement', 'bulletin', 'newsletter'].includes(row.channel) && row.status === 'sent')
  const direct = state.collections.messages.filter(row => row.channel === 'direct' && row.status === 'sent' && row.audienceId === context.personId)
  const currentSection = sections.find(item => item.id === section) ?? sections[0]
  const unread = summary.notifications.filter(row => row.status === 'unread').length
  return <div className="chms-page">
    <PageHeader title={`Welcome, ${summary.person.firstName || 'parish member'}`} subtitle={`${state.settings.parishName} · Your family, parish life and service in one workspace.`} breadcrumb={<nav className="chms-breadcrumb" aria-label="Breadcrumb"><span>My parish workspace</span><span aria-hidden="true"> / </span><span aria-current="page">{currentSection.label}</span></nav>} context="Fictional local workspace · Same authorized shared parish graph" primaryAction={<Button tone="secondary" busy={busy || refreshing} onClick={async () => { setError(''); setSaved(''); setRefreshing(true); try { await refresh(); setSaved('Your authorized parish workspace was refreshed.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Refresh failed.') } finally { setRefreshing(false) } }}>Refresh my workspace</Button>} />
    <Outcome error={error} saved={saved} />
    <div className="chms-summary-strip" aria-label="Your permitted parish summary">
      <div className="chms-summary-item"><span>My family</span><strong>{summary.family.length}</strong><small>Members of your verified household</small></div>
      <div className="chms-summary-item"><span>Upcoming events</span><strong>{summary.upcoming.length}</strong><small>Permitted events from {displayDate(DEMO_DATE)}</small></div>
      <div className="chms-summary-item"><span>Assignments to answer</span><strong>{summary.pendingAssignments.length}</strong><small>Your upcoming pending service invitations</small></div>
      <div className="chms-summary-item"><span>My posted gifts</span><strong>{can(context, 'giving.self') || can(context, 'giving.read') ? usd(summary.annualTotalCents) : 'Not permitted'}</strong><small>{DEMO_DATE.slice(0, 4)} personal giving; not parish totals</small></div>
    </div>
    <nav className="chms-section-tabs" aria-label="Parishioner workspace sections">{sections.map(item => <Button key={item.id} tone={section === item.id ? 'primary' : 'quiet'} aria-pressed={section === item.id} aria-controls="portal-section-content" onClick={() => setSection(item.id)}>{item.label}</Button>)}</nav>
    <div id="portal-section-content">
      <div className="chms-intro"><h2>{currentSection.label}</h2><p>{sectionIntroductions[section]}</p></div>
      {section === 'home' && <>
        <Grid>
          <Panel title="Service invitations" action={<span className="chms-count">{summary.pendingAssignments.length} to answer</span>}>
            <RecordCards records={summary.pendingAssignments.slice(0, 4)} empty="You have no upcoming assignments awaiting a response. You can still explore ministries or review your existing service schedule.">{row => <AssignmentResponse assignment={row} />}</RecordCards>
            <Actions><Button tone="secondary" onClick={() => setSection('serve')}>View ministries & assignments</Button></Actions>
          </Panel>
          <Panel title="My notifications" action={<span className="chms-count">{unread} unread</span>}>
            <RecordCards records={summary.notifications} empty="No personal notifications. New notices from your permitted parish activity will appear here.">{row => <NotificationCard notification={row} />}</RecordCards>
            {direct.length > 0 && <div className="mt-5"><h3>Authorized direct messages</h3><p className="chms-inline-note">These are local simulated messages, not a live Chat connection.</p><RecordCards records={direct} empty="No direct messages.">{row => <><div className="chms-identity"><h3>{row.title}</h3></div><p className="whitespace-pre-wrap">{row.body}</p></>}</RecordCards></div>}
          </Panel>
        </Grid>
        <Grid>
          <Panel title="Your next parish events">
            <RecordCards records={summary.upcoming.slice(0, 4)} empty="No upcoming events are available. Check announcements or refresh the workspace later.">{row => <><div className="chms-identity"><h3>{nameOf(row)}</h3><p>{displayDate(eventStart(row))}{row.location ? ` · ${row.location}` : ''}</p></div></>}</RecordCards>
            <Actions><Button tone="secondary" onClick={() => setSection('events')}>View calendar & register</Button></Actions>
          </Panel>
          <Panel title="Parish announcements" action={<span className="chms-count">{announcements.length} available</span>}><RecordCards records={announcements} empty="No announcements are available to your role. Refresh the workspace when new parish notices are expected.">{row => <><div className="chms-identity"><h3>{row.title}</h3></div><p className="whitespace-pre-wrap">{row.body}</p><StatusBadge label="Local simulated announcement" /></>}</RecordCards></Panel>
        </Grid>
      </>}
      {section === 'events' && <EventPanel />}{section === 'family' && <FamilyPanel />}{section === 'giving' && <GivingPanel />}{section === 'serve' && <ServePanel />}{section === 'requests' && <RequestsPanel />}
    </div>
  </div>
}
export default function PortalPage({ path = '' }: { path?: string }) {
  const { state, context } = useChms()
  try { portalIdentity(state, context) }
  catch (reason) { return <div className="chms-page"><PageHeader title="My parish workspace" subtitle="Your verified parish identity is required." /><Notice tone="danger">{reason instanceof Error ? reason.message : 'Your parish workspace is unavailable.'}</Notice></div> }
  return <PortalWorkspace key={context.actorId} path={path} />
}
