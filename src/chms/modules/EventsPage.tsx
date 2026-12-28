import { lazy, useEffect, useState } from 'react'
import { assertBusinessDate, formatParishDate } from '../../domain/dates'
import { invitationFor } from './registration'
import { useChms } from '../api'
import { EventCalendarDownload } from '../calendar-export/PersonalCalendarDownload'
import { previousViews } from '../member/CalendarSwitch'
import { EventBreadcrumb } from '../member/EventBreadcrumb'
import FamilyEvent from '../member/FamilyEvent'
import { can, DEMO_NOW, type ChmsRow } from '../core'
import { Button, DownloadButton, go, Link, Notice, PageHeader, Panel, StatusBadge, usd } from '../ui'
import EventCalendar, { defaultCalendar, type CalendarFilters } from './EventCalendar'
import { EventInvitations, EventPreparation, NewEvent } from './EventPreparation'
import { EventRoster, RegistrationEditor, RegistrationForm } from './EventRoster'
import { useEventRegistration } from './useRegistration'
import { checkInOpen } from './event-calendar'
import { currentOperationsCatalog, publicWebsiteExport } from './events'
import './events.css'

const FamilyWelcome = lazy(() => import('../family/FamilyWelcome'))

function EventOverview({ event, showDesk, open }: { event: ChmsRow; showDesk: boolean; open: boolean }) {
  const { context, state, command, busy } = useChms()
  const [error, setError] = useState('')
  const manager = can(context, 'events.manage')
  const { assets, facilities, vendors } = currentOperationsCatalog(state)
  const equipment = assets.filter(item => item.tenantId === context.tenantId && event.assetIds.includes(item.id))
  const vendor = vendors.find(item => item.tenantId === context.tenantId && item.id === event.vendorId)
  const room = facilities.find(item => item.tenantId === context.tenantId && item.id === event.facilityId)
  const assignments = state.collections.assignments.filter(a => a.eventId === event.id)
  const pending = assignments.filter(a => a.status === 'pending').length
  const run = async (action: 'publish' | 'scheduleNext') => {
    setError('')
    try {
      const result = await command('events.' + action, { id: event.id })
      if (action === 'scheduleNext' && result.record) go(`/events/${result.record.id}`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update this event.') }
  }
  return <>
    <Panel title="Event details" action={<StatusBadge value={event.status} />}>
      {event.description && event.description !== 'Fictional parish event. Times are shown in the configured parish timezone.' && <p>{event.description}</p>}
      <dl className="chms-detail-grid">
        <div><dt>Location</dt><dd>{room && !['parishioner', 'ministry_leader'].includes(context.role) ?
          <Link href={`/facilities/${room.id}`}>{room.name}</Link> : room?.name ?? 'Parish venue'}</dd></div>
        <div><dt>Schedule</dt><dd>{event.recurrence?.frequency === 'none' ? 'One occurrence' : `Repeats ${event.recurrence?.frequency} · each date is reviewed separately`}</dd></div>
        <div><dt>Equipment</dt><dd>{equipment.map(a => a.name).join(', ') || 'None'}</dd></div>
        <div><dt>Price per attendee</dt><dd>{event.feeCents ? usd(event.feeCents) + ' · simulated' : 'Free'}</dd></div>
        {manager && vendor && <div><dt>Vendor</dt><dd>{vendor.name}</dd></div>}
        {manager && <div><dt>Volunteer assignments</dt><dd><Link href={`/events/${event.id}/prepare`}>{assignments.length} visible · {pending} awaiting a reply</Link></dd></div>}
      </dl>
      {manager && !showDesk && event.status === 'published' && open && <p className="chms-muted">
        The welcome desk opens {formatParishDate(new Date(Date.parse(event.start) - 7200000).toISOString(), state.settings.timezone)}.
      </p>}
      {manager && open && <div className="chms-actions">
        {event.status === 'draft' && <Button busy={busy} onClick={() => void run('publish')}>Publish locally</Button>}
        {event.status === 'published' && event.recurrence?.frequency !== 'none' &&
          <Button tone="secondary" busy={busy} onClick={() => void run('scheduleNext')}>Schedule next occurrence</Button>}
      </div>}
      {error && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
    </Panel>
    {manager && <Panel title="Event administration">
      <p className="chms-muted">Event {event.id} · Fees, refunds and website publication are simulated.</p>
      <dl className="chms-detail-grid">
        <div><dt>Fees due</dt><dd>{usd(event.finances?.feeDueCents ?? 0)}</dd></div>
        <div><dt>Simulated fees paid</dt><dd>{usd(event.finances?.paidCents ?? 0)}</dd></div>
        <div><dt>Simulated refunds</dt><dd>{usd(event.finances?.refundedCents ?? 0)}</dd></div>
        <div><dt>Website export</dt><dd>{event.visibility === 'private' ? 'Private event · excluded' : String(event.websiteAdapter?.status ?? 'not_exported').replaceAll('_', ' ')}</dd></div>
      </dl>
      {event.visibility === 'public' && event.status === 'published' && <div className="chms-actions">
        {open && <Button tone="secondary" busy={busy} onClick={() => void run('publish')}>Refresh website adapter</Button>}
        <DownloadButton filename={`${event.id}-website.json`} mime="application/json" content={() => publicWebsiteExport([event])}>Export public website payload</DownloadButton>
      </div>}
    </Panel>}
  </>
}

function EventDetails({ event, section }: { event: ChmsRow; section?: string }) {
  const { state, context } = useChms()
  const manager = can(context, 'events.manage')
  const url = `/events/${event.id}`
  const registrations = state.collections.registrations.filter(r => r.eventId === event.id)
  const open = Date.parse(event.end) > Date.parse(DEMO_NOW)
  // Keep an open confirmation mounted even after it completes the party.
  const registrationOpen = open && event.status === 'published'
  const showRegistration = registrationOpen && (manager || section === 'register' || invitationFor(event,context,registrations).available)
  const desk = manager && checkInOpen(event)
  const { facilities } = currentOperationsCatalog(state)
  const room = facilities.find(r => r.tenantId === context.tenantId && r.id === event.facilityId)
  const walkIn = desk && showRegistration && event.visibility === 'public' && can(context, 'people.manage')
  const arrivalUrl = url + '/arrival'
  const deskUrl = url + '/check-in'
  // Keep only the next selection, for this event and actor. A copied address or a
  // reload opens the blank form. Nothing personal goes into browser history.
  const [contact, selectContact] = useState('')
  const [booking, selectBooking] = useState('')
  useEffect(() => {
    if (!walkIn || section !== 'arrival') selectContact('')
    if (!walkIn || section !== 'check-in') selectBooking('')
  }, [section, walkIn])
  const sections = [
    { id: 'overview', label: 'Overview' },
    { id: 'guests', label: manager ? 'Guests' : 'My registrations' },
    ...(manager ? [{ id: 'prepare', label: 'Preparation' }] : []),
    ...(manager && open ? [{ id: 'invite', label: 'Invitations' }] : []),
    ...(showRegistration ? [{ id: 'register', label: 'Register' }] : []),
    ...(desk ? [{ id: 'check-in', label: 'Check-in' }] : []),
  ]
  const family = context.role === 'parishioner'
  const page = section && sections.some(s => s.id === section) ? section : !manager && !family && showRegistration ? 'register' : 'overview'
  const familyOverview = family && page === 'overview'
  const registering = showRegistration && page === 'register'
  const separateDesk = page === 'check-in' || walkIn && (section === 'arrival' || section === 'welcome')
  const draft = useEventRegistration(manager ? '' : context.personId, event.id, showRegistration && !separateDesk)
  const parishTime = (value: string) => formatParishDate(value, state.settings.timezone)
  if (walkIn && section === 'welcome') return <FamilyWelcome path="/people/welcome" arrival={{
    title: event.title, returnTo: arrivalUrl,
    onSelect: id => go(arrivalUrl, () => { selectContact(id); return true }),
  }} />
  if (walkIn && section === 'arrival') return <div className="ev-arrival">
    <PageHeader title={event.title} breadcrumb={<Link href={deskUrl}>← Welcome desk</Link>}
      subtitle={`${parishTime(event.start)} · ${room?.name ?? 'Parish venue'}`} />
    <RegistrationForm event={event} registrations={registrations} arrival={{
      contact, onWelcome: () => go(url + '/welcome'),
      onBooked: id => go(deskUrl, () => { selectBooking(id); return true }),
    }} />
  </div>
  if (page === 'check-in' && desk) return <>
    <PageHeader title={event.title} breadcrumb={<Link href={url}>← Event details</Link>}
      subtitle={`${parishTime(event.start)} · ${room?.name ?? 'Parish venue'} · Demo clock`} />
    <EventRoster event={event} registrations={registrations} desk recentBooking={walkIn ? booking : ''}
      onRegister={() => go(walkIn ? arrivalUrl : url + '/register')} />
  </>
  return <>
    <PageHeader title={event.title} className={registering ? 'ev-register-head' : familyOverview ? 'ev-family-heading' : undefined} breadcrumb={<EventBreadcrumb eventId={event.id}/>}
      subtitle={familyOverview ? undefined : `${parishTime(event.start)} – ${parishTime(event.end)} · ${room?.name ?? 'Parish venue'}`}
      context={!familyOverview && <span>Demo clock · {state.settings.timezone.replaceAll('_', ' ')}</span>}
      secondaryActions={!registering && !familyOverview && event.status === 'published' && <EventCalendarDownload eventId={event.id} />}
      primaryAction={desk && page !== 'check-in' ? <Button onClick={() => go(`${url}/check-in`)}>Open check-in</Button> :
        showRegistration && !familyOverview && page !== 'register' && page !== 'check-in' ? <Button onClick={() => go(`${url}/register`)}>Register attendees</Button> : undefined} />
    {section && page !== section && <Notice tone="warning">This view is unavailable for your role or the current event time.</Notice>}
    {registering ? <div className="ev-register-band">
      <strong>{event.waitlisted || event.occupied >= event.capacity ? 'Waitlist open' : 'Registration open'}</strong>
      <span>{event.type === 'liturgical' ? 'Liturgical' : 'Community'} · {event.visibility === 'private' ? 'Private' : 'Public'}</span>
      <small>{event.occupied} of {event.capacity} seats filled · {event.waitlisted} waitlisted{manager && ' · ' + event.checkedIn + ' checked in'}</small>
    </div> : familyOverview ? <FamilyEvent event={event} venue={room?.name ?? 'Parish venue'} accepts={registrationOpen} /> : <div className="ev-banner">
      <div><span>{event.type === 'liturgical' ? 'Liturgical' : 'Community'} · {event.visibility === 'private' ? 'Private' : 'Public'}</span>
        <strong>{!open ? 'Event ended' : event.status === 'draft' ? 'Draft for review' : event.waitlisted || event.occupied >= event.capacity ? 'Waitlist open' : 'Registration open'}</strong>
      </div>
      <div><span>Seats filled</span><strong>{event.occupied} / {event.capacity}</strong></div>
      <div><span>Waitlisted</span><strong>{event.waitlisted}</strong></div>
      {manager && <div><span>Checked in</span><strong>{event.checkedIn}</strong></div>}
    </div>}
    <nav className="ev-sections" aria-label="Event sections">
      {sections.map(s => <a key={s.id} href={`${url}/${s.id}`} aria-current={page === s.id ? 'page' : undefined}
        onClick={e => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
          e.preventDefault()
          if (s.id !== page) go(`${url}/${s.id}`)
        }}>{s.label}</a>)}
    </nav>
    {!registering && showRegistration && draft.dirty && <div className="ev-resume-party">
      <span>Registration in progress</span>
      <Link href={url + '/register'}>Return to your group →</Link>
    </div>}
    {page === 'overview' && !family && <EventOverview event={event} showDesk={desk} open={open} />}
    {page === 'prepare' && manager && <EventPreparation event={event} />}
    {page === 'invite' && manager && open && <EventInvitations event={event} />}
    {registering && <>
      <RegistrationEditor event={event} registrations={registrations} draft={draft}/>
      <div className="ev-register-download"><EventCalendarDownload eventId={event.id}/></div>
    </>}
    {(page === 'guests' || page === 'register') &&
      <EventRoster key={page} event={event} registrations={registrations} />}
    {page === 'register' && desk && <Button tone="secondary" onClick={() => go(`${url}/check-in`)}>Return to welcome desk</Button>}
  </>
}

// Only a civil date can travel from the planning calendar. Never borrow an
// event title or assert an association with an unverified church date.
function DatedEvent({path, day}:{path:string; day:string}) {
  try { assertBusinessDate(day) }
  catch { return <Notice tone="warning">Choose a valid event date. <Link href="/events">Return to calendar</Link></Notice> }
  if (path !== '/events/new/'+day) return <Notice tone="warning">Check this date link. <Link href="/events">Return to calendar</Link></Notice>
  return <NewEvent key={day} day={day}/>
}

// Carry only a parish civil day. A family's services, search and selected
// person never belong in the URL or in an event draft.
function arrivingCalendar(zone:string, path:string):CalendarFilters {
  const initial = defaultCalendar(zone)
  const day = path.startsWith('/events/new/') ? path.slice('/events/new/'.length)
    : path === '/events' && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('day') : ''
  if (!day || day < '0002-01-01' || day > '9998-12-31') return initial
  try { assertBusinessDate(day); return { ...initial, day, view:'day' } }
  catch { return initial }
}

export default function EventsPage({ path = '/events' }: { path?: string }) {
  const { state, context, refresh } = useChms()
  const [filters, setFilters] = useState(() => {
    if (path === '/events' && context.role === 'parishioner') {
      const prior = previousViews(refresh)?.parish
      if (prior) return prior
    }
    return arrivingCalendar(state.settings.timezone,path)
  })
  const [, id, section] = path.split('/').filter(Boolean)
  const update = (next:CalendarFilters) => {
    const url = new URL(location.href)
    if (url.searchParams.has('day')) {
      if (next.view === 'day') url.searchParams.set('day',next.day)
      else url.searchParams.delete('day')
      history.replaceState(history.state,'',url)
    }
    setFilters(next)
  }
  const event = state.collections.events.find(e => e.id === id)
  return <div className="ev-page">
    {id === 'new' && can(context, 'events.manage') ?
      section ? <DatedEvent path={path} day={section}/> : <NewEvent day={filters.day}/> :
      event ? <EventDetails key={context.actorId + ':' + event.id} event={event} section={section} /> :
        <>
          {id && <Notice tone="warning">That event is unavailable for your parish role or invitation.</Notice>}
          <EventCalendar key={id} filters={filters} onChange={update} />
        </>}
  </div>
}
