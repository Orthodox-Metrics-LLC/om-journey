import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { formatParishDate } from '../../domain/dates'
import { can, DEMO_DATE, DEMO_NOW, decimal, safeCsv } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, Link, nameOf, Notice, PageHeader, Panel, PersonName, StatusBadge, usd } from '../ui'
import { eventsCsv, eventsIcs, currentOperationsCatalog, publicWebsiteExport } from './events'

const channelOptions = [{ value: 'in_app', label: 'In-app simulation' }, { value: 'email', label: 'Email simulation (consent required)' }, { value: 'sms', label: 'SMS simulation (consent required)' }]
const optional = [{ value: '', label: 'None' }]
function asInstant(value: unknown): string { const v = String(value ?? ''); const d = new Date(v); if (!Number.isFinite(d.getTime())) throw new Error('Choose a valid date and time.'); return d.toISOString() }
function localInput(value: string): string { const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }
function array(value: unknown): string[] { return String(value ?? '').split(',').map(v => v.trim()).filter(Boolean) }

export default function EventsPage({ path = '/events' }: { path?: string }) {
  const api = useChms(), { state, context, command, busy } = api
  const manager = can(context, 'events.manage'), allEvents = state.collections.events
  const routeId = path.match(/\/events\/([^/?#]+)/)?.[1] ?? ''
  const [selectedId, setSelectedId] = useState(routeId), [view, setView] = useState('list'), [search, setSearch] = useState(''), [time, setTime] = useState('all'), [month, setMonth] = useState(DEMO_DATE.slice(0, 7)), [createOpen, setCreateOpen] = useState(false), [actionError, setActionError] = useState('')
  const listRef = useRef<HTMLDivElement>(null), detailRef = useRef<HTMLDivElement>(null), selectionFocus = useRef(false)
  const selectEvent = (id: string) => { selectionFocus.current = true; setSelectedId(id) }
  useEffect(() => { setSelectedId(routeId) }, [routeId])
  useEffect(() => { setActionError(''); setCreateOpen(false) }, [context.role])
  useEffect(() => {
    if (!selectionFocus.current) return
    const target = selectedId ? detailRef.current : listRef.current
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'start' })
    selectionFocus.current = false
  }, [selectedId])
  const event = allEvents.find(e => e.id === selectedId)
  const dateTime = (value: string) => formatParishDate(value, state.settings.timezone)
  const localDay = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: state.settings.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
  const shown = allEvents.filter(e => (!search || [e.title, e.type, e.visibility].join(' ').toLowerCase().includes(search.toLowerCase())) && (time === 'all' || time === 'upcoming' && e.end > DEMO_NOW || time === 'past' && e.end <= DEMO_NOW)).sort((a, b) => a.start.localeCompare(b.start))
  const registrations = state.collections.registrations.filter(r => r.eventId === selectedId)
  const reservations = state.collections.reservations.filter(r => r.eventId === selectedId)
  const assignments = state.collections.assignments.filter(r => r.eventId === selectedId)
  const people = state.collections.people.filter(p => manager || p.householdId === context.householdId || p.id === context.personId)
  const peopleOptions = [{ value: '', label: 'Choose a person' }, ...people.map(p => ({ value: p.id, label: nameOf(p) }))]
  const familyOptions = [{ value: '', label: 'Individual (one attendee)' }, ...state.collections.households.map(h => ({ value: h.id, label: nameOf(h) }))]
  const facilityOptions = currentOperationsCatalog(state).facilities.filter(f => f.tenantId === context.tenantId && f.status === 'active').map(f => ({ value: f.id, label: f.name }))
  const assetOptions = currentOperationsCatalog(state).assets.filter(a => a.tenantId === context.tenantId && a.status === 'active').map(a => ({ value: a.id, label: `${a.id} · ${a.name}` }))
  const vendorOptions = currentOperationsCatalog(state).vendors.filter(v => v.tenantId === context.tenantId && v.status === 'active').map(v => ({ value: v.id, label: v.name }))
  const run = async (action: string, payload: Record<string, any>) => { setActionError(''); try { await command(action, payload) } catch (e) { setActionError(e instanceof Error ? e.message : 'Action was rejected.') } }
  const label = (kind: 'facilities' | 'assets' | 'vendors', id: string) => currentOperationsCatalog(state)[kind].find(r => r.id === id)?.name ?? (id || 'None')
  const upcoming = allEvents.filter(e => e.end > DEMO_NOW && e.status === 'published')
  const attendees = allEvents.reduce((n, e) => n + (e.occupied ?? 0), 0), waiting = allEvents.reduce((n, e) => n + (e.waitlisted ?? 0), 0)
  const calendarEvents = shown.filter(e => localDay(e.start).startsWith(month))
  const days = [...new Set(calendarEvents.map(e => localDay(e.start)))].sort()
  const matchingCount = view === 'calendar' ? calendarEvents.length : shown.length
  const filtersActive = Boolean(search || time !== 'all' || view === 'calendar' && month !== DEMO_DATE.slice(0, 7))
  const resetFilters = () => { setSearch(''); setTime('all'); setMonth(DEMO_DATE.slice(0, 7)) }

  return <>
    <PageHeader
      title="Events & parish calendar"
      subtitle="Services, community gatherings and family registration"
      breadcrumb={<nav className="chms-breadcrumb" aria-label="Breadcrumb">{event ? <><button type="button" className="chms-text-button" onClick={() => selectEvent('')}>Parish events</button><span aria-hidden="true"> / </span><span aria-current="page">{event.title}</span></> : <span aria-current="page">Parish events</span>}</nav>}
      context={<span className="chms-muted">Demo clock November 4, 2026 · Times shown in {state.settings.timezone}</span>}
      primaryAction={manager ? <Button aria-expanded={createOpen} aria-controls="event-draft-form" onClick={() => setCreateOpen(!createOpen)}>{createOpen ? 'Close event form' : 'Create event'}</Button> : undefined}
      secondaryActions={<DownloadButton filename="parish-events.ics" content={() => eventsIcs(allEvents)} mime="text/calendar;charset=utf-8">Export calendar</DownloadButton>}
    />
    <Notice title="Local demonstration" className="chms-inline-note">Payments, invitations, reminders and public website publishing are simulations. No charge, send or remote publication occurs. Attendance and registrations persist through the local ChMS API.</Notice>
    {actionError && <Notice tone="danger" onDismiss={() => setActionError('')}>{actionError}</Notice>}

    {!event && <div className="chms-summary-strip" aria-label="Authorized event summary">
      <div className="chms-summary-item"><span>Upcoming events</span><strong>{upcoming.length}</strong><span className="chms-muted">Published and open on the demo clock</span></div>
      <div className="chms-summary-item"><span>Confirmed seats</span><strong>{attendees}</strong><span className="chms-muted">Confirmed and checked-in parties</span></div>
      <div className="chms-summary-item"><span>Waitlisted attendees</span><strong>{waiting}</strong><span className="chms-muted">Across events available to your role</span></div>
    </div>}

    {manager && createOpen && <div id="event-draft-form"><Panel title="Create event and reserve resources">
      <p className="chms-intro">Set the event details, schedule, resources and attendance limits. Saving creates a draft and reserves the selected resources; publish after review to open registration.</p>
      <ActionForm action="events.create" submitLabel="Save event draft" fields={[
        { key: 'title', label: 'Event title', required: true }, { key: 'description', label: 'Description', kind: 'textarea' },
        { key: 'type', label: 'Event type', options: [{ value: 'liturgical', label: 'Liturgical' }, { value: 'community', label: 'Community' }], defaultValue: 'liturgical' },
        { key: 'visibility', label: 'Visibility', options: [{ value: 'public', label: 'Public parish event' }, { value: 'private', label: 'Private / invite only' }], defaultValue: 'public', help: 'Private audiences and invitations are managed after saving the draft.' },
        { key: 'start', label: 'Start (your browser timezone)', type: 'datetime-local', required: true, defaultValue: '2026-11-15T09:00' }, { key: 'end', label: 'End (your browser timezone)', type: 'datetime-local', required: true, defaultValue: '2026-11-15T11:00' },
        { key: 'recurrence', label: 'Recurrence', options: [{ value: 'none', label: 'One occurrence' }, { value: 'weekly', label: 'Weekly (schedule next after review)' }, { value: 'monthly', label: 'Monthly (schedule next after review)' }], defaultValue: 'none', help: 'Only saved occurrences reserve resources. Review each next occurrence before publishing.' },
        { key: 'facilityId', label: 'Primary facility', options: [{ value: '', label: 'Choose a facility' }, ...facilityOptions], required: true }, { key: 'assetIds', label: 'Equipment IDs, comma-separated', help: assetOptions.map(o => o.label).join('; ') }, { key: 'vendorId', label: 'Vendor (optional)', options: [...optional, ...vendorOptions] },
        { key: 'capacity', label: 'Maximum attendees', type: 'number', min: 1, max: 10000, defaultValue: '100', required: true, help: 'Seats are counted per attendee, including family members.' }, { key: 'fee', label: 'Fee per attendee (USD, simulation)', type: 'number', min: 0, step: '0.01', defaultValue: '0.00', required: true },
      ]} onSubmit={async values => command('events.create', { ...values, start: asInstant(values.start), end: asInstant(values.end), assetIds: array(values.assetIds) })} onSuccess={result => { selectEvent(result.record.id); setCreateOpen(false) }} />
    </Panel></div>}

    {selectedId && !event && <Notice tone="warning">This event is unavailable for your current parish role or invitation scope. Choose an event from the authorized list.</Notice>}
    {!event && <div ref={listRef} tabIndex={-1} aria-label="Parish event list"><Panel title="Parish events" action={<DownloadButton filename="parish-events.csv" content={() => eventsCsv(shown)}>Export filtered list</DownloadButton>}>
      <p className="chms-intro">{manager ? 'Choose an event to manage registration, check-in, resources and invitations.' : 'Choose an event to see the schedule, register your family and review your registrations.'} Only events available to your current parish role and invitation scope are shown.</p>
      <div className="chms-toolbar">
        <Field label="Search events" type="search" placeholder="Title, type or visibility" value={search} onChange={e => setSearch(e.target.value)} />
        <Field label="Event period" kind="select" value={time} options={[{ value: 'all', label: 'Past and upcoming' }, { value: 'upcoming', label: 'Upcoming / happening now' }, { value: 'past', label: 'Past' }]} onChange={e => setTime(e.target.value)} />
        <Field label="View" kind="select" value={view} options={[{ value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar agenda' }]} onChange={e => setView(e.target.value)} />
        {view === 'calendar' && <Field label="Calendar month" type="month" value={month} onChange={e => setMonth(e.target.value)} />}
        {filtersActive && <Button tone="quiet" onClick={resetFilters}>Reset filters</Button>}
      </div>
      <p className="chms-inline-note"><span className="chms-count">{matchingCount} {matchingCount === 1 ? 'event' : 'events'}</span> <span className="chms-muted">{view === 'calendar' ? 'in the selected month' : `of ${allEvents.length} available to your role`} · Parish timezone: {state.settings.timezone}</span></p>
      {matchingCount === 0 ? <div className="chms-empty-state">
        <h3>{allEvents.length === 0 ? 'No events available yet' : 'No events match this view'}</h3>
        <p className="chms-muted">{allEvents.length === 0 ? manager ? 'Use Create event to save a draft and reserve parish resources.' : 'Published events appear here when they are available to your role or invitation scope.' : view === 'calendar' ? 'No matching events in this month. Choose another month or reset the filters.' : 'Try another title, type or visibility, or reset the event period.'}</p>
      </div> : view === 'list' ? <DataTable rows={shown} columns={[
        { key: 'title', label: 'Event / details', render: e => <div className="chms-identity"><button type="button" className="chms-text-button" onClick={() => selectEvent(e.id)}>{e.title}</button><span className="chms-muted">{label('facilities', e.facilityId)}</span></div> },
        { key: 'start', label: 'Parish start time', render: e => dateTime(e.start) },
        { key: 'type', label: 'Type / visibility', render: e => <Actions><StatusBadge value={e.type} /><StatusBadge value={e.visibility} /></Actions> },
        { key: 'capacity', label: 'Seats', render: e => <div className="chms-identity"><strong>{e.occupied ?? 0} / {e.capacity}</strong><span className="chms-muted">{e.waitlisted ?? 0} waiting</span></div> },
        { key: 'status', label: 'Status', render: e => <StatusBadge value={e.status} /> },
      ]} /> : <div aria-label="Calendar agenda">{days.map(day => <section key={day}>
        <h3><time dateTime={day}>{formatParishDate(day, state.settings.timezone, 'date')}</time> <span className="chms-count">{calendarEvents.filter(e => localDay(e.start) === day).length}</span></h3>
        <DataTable rows={calendarEvents.filter(e => localDay(e.start) === day)} onSelect={e => selectEvent(e.id)} columns={[{ key: 'title', label: 'Open event details' }, { key: 'start', label: 'Start', render: e => dateTime(e.start) }, { key: 'end', label: 'End', render: e => dateTime(e.end) }, { key: 'facilityId', label: 'Location', render: e => label('facilities', e.facilityId) }]} />
      </section>)}</div>}
    </Panel></div>}

    {event && <div ref={detailRef} tabIndex={-1} aria-label={`${event.title} details`}>
      <Panel title={event.title} action={<Button tone="quiet" onClick={() => selectEvent('')}>Close details</Button>}>
        <Actions><StatusBadge value={event.status} /><StatusBadge value={event.visibility} /><StatusBadge value={event.type} /><span className="chms-muted">Event ID: {event.id}</span></Actions>
        {event.description && <p className="chms-intro">{event.description}</p>}
        <Grid>
          <dl className="chms-definitions"><dt>When</dt><dd>{dateTime(event.start)} – {dateTime(event.end)}</dd><dt>Facility</dt><dd><Link href={`/facilities/${event.facilityId}`}>{label('facilities', event.facilityId)}</Link></dd><dt>Equipment</dt><dd>{event.assetIds.map((id: string) => label('assets', id)).join(', ') || 'None'}</dd>{manager && <><dt>Vendor</dt><dd>{label('vendors', event.vendorId)}</dd></>}</dl>
          <dl className="chms-definitions"><dt>Per-attendee fee</dt><dd>{usd(event.feeCents)} · simulation only</dd><dt>Recurrence</dt><dd>{event.recurrence?.frequency ?? 'none'}{event.recurrence?.frequency !== 'none' ? `, every ${event.recurrence?.interval ?? 1}; only saved occurrences are reserved` : ''}</dd></dl>
        </Grid>
        <div className="chms-summary-strip" aria-label="Event attendance summary">
          <div className="chms-summary-item"><span>Capacity</span><strong>{event.occupied ?? 0} / {event.capacity}</strong><span className="chms-muted">Confirmed attendees / maximum</span></div>
          <div className="chms-summary-item"><span>Waiting</span><strong>{event.waitlisted ?? 0}</strong><span className="chms-muted">Whole-family FIFO waitlist</span></div>
          <div className="chms-summary-item"><span>Checked in</span><strong>{event.checkedIn ?? 0}</strong><span className="chms-muted">Attendees recorded present</span></div>
        </div>
        {event.status === 'draft' && <p className="chms-inline-note">Draft saved. Registration opens only after the event is published locally.</p>}
        {event.end <= DEMO_NOW && <p className="chms-inline-note">This event has ended on the demo clock. Registration and cancellation are closed; saved records remain available.</p>}
        {manager && event.end > DEMO_NOW && <Actions><Button busy={busy} onClick={() => void run('events.publish', { id: event.id })}>{event.status === 'draft' ? 'Publish locally' : 'Refresh website adapter'}</Button>{event.recurrence?.frequency !== 'none' && event.status === 'published' && <Button tone="secondary" busy={busy} onClick={() => void run('events.scheduleNext', { id: event.id })}>Schedule next occurrence</Button>}<DownloadButton filename={`${event.id}-website.json`} mime="application/json" content={() => publicWebsiteExport([event])}>Export public website payload</DownloadButton></Actions>}
        {manager && event.websiteAdapter && <p className="chms-inline-note">Website adapter: {event.websiteAdapter.status} (simulation).</p>}
      </Panel>

      {event.status === 'published' && event.end > DEMO_NOW && <Panel title={manager ? 'Register an individual or family' : 'Register your family'}>
        <Notice className="chms-inline-note">For family registration, choose the primary attendee and household. Eligible members are selected primary-first, then by person ID; the saved registration lists exactly who occupies the seats. Private invitations must cover every selected attendee.</Notice>
        {(event.waitlisted ?? 0) > 0 && <p className="chms-inline-note">A waitlist is already active. New parties join the FIFO queue; families are never split or moved ahead of the first waiting party.</p>}
        <ActionForm key={`register-${event.id}-${context.role}`} action="events.register" initialValues={{ eventId: event.id }} submitLabel="Register / join waitlist" fields={[
          { key: 'personId', label: 'Primary attendee', options: peopleOptions, defaultValue: context.personId, required: true }, { key: 'householdId', label: 'Family or individual', options: familyOptions, defaultValue: context.householdId }, { key: 'count', label: 'Number attending', type: 'number', min: 1, max: 300, defaultValue: '1', required: true, help: 'For an individual, use one attendee. For a family, include the primary attendee in this count.' },
        ]} />
      </Panel>}
      <Panel title={manager ? 'Registration & check-in roster' : 'Your family registrations'} action={<DownloadButton filename={`${event.id}-registrations.csv`} content={() => safeCsv([['Registration', 'Person ID', 'Household ID', 'Attendee IDs', 'Count', 'Status', 'Fee USD', 'Payment'], ...registrations.map(r => [r.id, r.personId, r.householdId, r.participantIds.join(';'), r.count, r.status, decimal(r.feeCents), r.paymentStatus])])}>Export authorized roster</DownloadButton>}>
        <p className="chms-inline-note"><span className="chms-count">{registrations.length} {registrations.length === 1 ? 'registration' : 'registrations'}</span> <span className="chms-muted">{manager ? 'Check-in is available from two hours before the event until one day after it ends.' : 'Only your authorized family registrations are shown.'} Payments and refunds are simulations.</span></p>
        <DataTable rows={registrations} empty={event.status === 'draft' ? 'No registrations yet. Publish this draft locally to open registration.' : event.end > DEMO_NOW ? 'No authorized registrations yet. Use the registration form above to register or join the waitlist.' : 'No authorized registrations were recorded for this event.'} columns={[
          { key: 'id', label: 'Registration' }, { key: 'personId', label: 'Primary attendee', render: r => <PersonName id={r.personId} /> }, { key: 'participantIds', label: 'Attendees', render: r => <>{r.participantIds.map((id: string, i: number) => <span key={id}>{i > 0 && '; '}<PersonName id={id} /></span>)}</> }, { key: 'count', label: 'Seats' }, { key: 'status', label: 'Registration', render: r => <StatusBadge value={r.status} /> }, { key: 'feeCents', label: 'Fee / payment', render: r => <>{usd(r.feeCents)}<br /><StatusBadge value={r.paymentStatus} /></> }, { key: 'actions', label: 'Actions', render: r => <Actions>
            {r.paymentStatus === 'due' && ['confirmed', 'checked_in'].includes(r.status) && <Button size="sm" tone="secondary" busy={busy} onClick={() => void run('events.payRegistration', { registrationId: r.id })}>Simulate fee payment</Button>}
            {manager && r.status === 'confirmed' && Date.parse(DEMO_NOW) >= Date.parse(event.start) - 7200000 && Date.parse(DEMO_NOW) <= Date.parse(event.end) + 86400000 && <Button size="sm" busy={busy} onClick={() => void run('events.checkIn', { registrationId: r.id })}>Check in</Button>}
            {['confirmed', 'waitlisted'].includes(r.status) && event.end > DEMO_NOW && <Button size="sm" tone="danger" busy={busy} onClick={() => { if (window.confirm(`Cancel registration ${r.id}? Any simulated payment is refunded and the FIFO waitlist is reviewed.`)) void run('events.cancelRegistration', { id: r.id }) }}>Cancel registration</Button>}
          </Actions> },
        ]} />
      </Panel>

      {manager && <>
        <Panel title="Event fee summary">
          <p className="chms-intro">Registration-linked fees only. Simulated payments are not real charges or posted ledger income.</p>
          <div className="chms-summary-strip" aria-label="Simulated event fees">
            <div className="chms-summary-item"><span>Fees due</span><strong>{usd(event.finances?.feeDueCents ?? 0)}</strong><span className="chms-muted">Confirmed fee-linked registrations</span></div>
            <div className="chms-summary-item"><span>Simulated fees paid</span><strong>{usd(event.finances?.paidCents ?? 0)}</strong><span className="chms-muted">Not real charges or posted ledger income</span></div>
            <div className="chms-summary-item"><span>Simulated refunds</span><strong>{usd(event.finances?.refundedCents ?? 0)}</strong><span className="chms-muted">Cancelled paid registrations</span></div>
          </div>
        </Panel>
        <Panel title="Connected volunteer assignments" action={<Link href="/ministries">Manage ministries & volunteers</Link>}>
          <p className="chms-intro">Review connected duties and assignment dates. Use event ID <strong>{event.id}</strong> when assigning volunteers in Ministries.</p>
          <DataTable rows={assignments} empty="No authorized volunteer assignments are connected to this event yet. Assign volunteers in Ministries using this event ID." columns={[{ key: 'id', label: 'Assignment' }, { key: 'personId', label: 'Volunteer', render: r => <PersonName id={r.personId ?? state.collections.volunteers.find(v => v.id === r.volunteerId)?.personId} /> }, { key: 'roleLabel', label: 'Duty', render: r => r.roleLabel ?? r.role ?? r.title ?? r.duty ?? '—' }, { key: 'date', label: 'Assignment date', render: r => <>{formatParishDate(r.date, state.settings.timezone, 'date')}{r.date && r.date !== localDay(event.start) && <StatusBadge label="Review date mismatch" tone="warning" />}</> }, { key: 'status', label: 'Status', render: r => <StatusBadge value={r.status} /> }]} />
        </Panel>
        <Panel title="Operations reservations">
          <Notice className="chms-inline-note">Equipment IDs refer to entire catalog inventory records, not individual units. Booking conflicts are checked across all event occurrences, including private events.</Notice>
          <DataTable rows={reservations} empty={event.end > DEMO_NOW ? 'No authorized reservations are connected to this event. Use the form below to reserve a facility or equipment.' : 'No authorized reservations were recorded for this event.'} columns={[{ key: 'id', label: 'Reservation' }, { key: 'facilityId', label: 'Facility', render: r => label('facilities', r.facilityId) }, { key: 'assetId', label: 'Equipment', render: r => label('assets', r.assetId) }, { key: 'start', label: 'Start', render: r => dateTime(r.start) }, { key: 'end', label: 'End', render: r => dateTime(r.end) }, { key: 'status', label: 'Status', render: r => <StatusBadge value={r.status} /> }]} />
          {event.end > DEMO_NOW && <ActionForm key={`reserve-${event.id}`} action="events.reserve" initialValues={{ eventId: event.id }} title="Reserve additional facility or equipment" submitLabel="Save reservation" fields={[{ key: 'facilityId', label: 'Facility (optional)', options: [...optional, ...facilityOptions], help: 'Choose a facility, equipment, or both.' }, { key: 'assetId', label: 'Equipment (optional)', options: [...optional, ...assetOptions] }, { key: 'start', label: 'Start (your browser timezone)', type: 'datetime-local', defaultValue: localInput(event.start), required: true }, { key: 'end', label: 'End (your browser timezone)', type: 'datetime-local', defaultValue: localInput(event.end), required: true, help: 'Reservations must stay within this event occurrence.' }]} onSubmit={values => command('events.reserve', { ...values, eventId: event.id, start: asInstant(values.start), end: asInstant(values.end) })} />}
        </Panel>
        {event.end > DEMO_NOW && <Panel title="Invitations & reminder adapters">
          <p className="chms-intro">Save named invitations and review local notification results. Email and SMS simulations require the recipient’s consent and contact details; nothing is sent.</p>
          <ActionForm key={`invite-${event.id}`} title="Invite people or whole families" submitLabel="Save invitation & simulate notification" fields={[{ key: 'personIds', label: 'Person IDs, comma-separated', help: 'Use stable IDs from People & Households, e.g. p009.' }, { key: 'householdIds', label: 'Household IDs, comma-separated', help: 'A household invitation includes eligible family members.' }, { key: 'channel', label: 'Adapter channel', options: channelOptions, defaultValue: 'in_app' }]} onSubmit={values => command('events.invite', { eventId: event.id, personIds: array(values.personIds), householdIds: array(values.householdIds), channel: values.channel })} />
          {event.visibility === 'private' && <ActionForm key={`scope-${event.id}`} title="Private role and ministry audience" submitLabel="Save private audience scopes" fields={[{ key: 'allowedRoles', label: 'Allowed role IDs, comma-separated', defaultValue: (event.allowedRoles ?? []).join(', '), help: 'priest, administrator, secretary, treasurer, council, ministry_leader, operations, maintenance, parishioner. Empty removes role-based access.' }, { key: 'ministryIds', label: 'Active ministry IDs, comma-separated', defaultValue: (event.ministryIds ?? []).join(', '), help: state.collections.ministries.map(m => `${m.id} · ${m.name}`).join('; ') }]} onSubmit={values => command('events.setScope', { eventId: event.id, allowedRoles: array(values.allowedRoles), ministryIds: array(values.ministryIds) })} />}
          {event.status === 'published' && <ActionForm key={`remind-${event.id}`} action="events.remind" title="Remind confirmed participants" initialValues={{ eventId: event.id }} submitLabel="Simulate reminder" fields={[{ key: 'channel', label: 'Adapter channel', options: channelOptions, defaultValue: 'in_app' }]} />}
          <h3>Notification simulation results</h3>
          <DataTable rows={(event.deliveryHistory ?? []).map((r: any, i: number) => ({ ...r, id: `delivery-${i}`, tenantId: context.tenantId }))} empty="No event notification simulations recorded." columns={[{ key: 'personId', label: 'Recipient', render: r => <PersonName id={r.personId} /> }, { key: 'purpose', label: 'Purpose' }, { key: 'channel', label: 'Channel' }, { key: 'status', label: 'Adapter result', render: r => <StatusBadge value={r.status} /> }]} />
        </Panel>}
      </>}
    </div>}
  </>
}
