import { useRef, useState } from 'react'
import { useChms } from '../api'
import { Button, download, Field, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { type ChmsRow, DEMO_NOW, usd } from '../core'
import { portalSummary } from '../modules/portal'
import { currentDuties, dutyLine } from './member-week'
import { assignmentPath, human } from '../home/day'
import { scheduledServices } from './request-history'
import './requests.css'
import { MemberEvent } from './MemberHome'
import { RegistrationForm } from '../modules/EventRoster'
import { matchesSearch, dayText, eventSpan } from '../modules/event-calendar'
import { PersonalCalendarDownload } from '../calendar-export/PersonalCalendarDownload'
import { upcomingCalendarFile } from '../calendar-export/calendar'
import '../modules/events.css'

function Registration({ booking, event }: {booking: ChmsRow; event?: ChmsRow}) {
  const { state, command, busy } = useChms()
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const action = async () => {
    if (busy || !confirm) return
    setError('')
    try {
      if (confirm === 'cancel') await command('events.cancelRegistration', {id:booking.id})
      else if (confirm === 'pay') await command('events.payRegistration', {registrationId:booking.id})
      setConfirm('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to update this booking.') }
  }
  const people = state.collections.people
  const party = (booking.participantIds ?? [booking.personId]).map((id:string) => people.find(person => person.id === id)).filter(Boolean).map(nameOf).join(', ')
  const cancel = event && ['confirmed','waitlisted'].includes(booking.status) && Date.parse(event.end) > Date.parse(DEMO_NOW)
  const pay = booking.paymentStatus === 'due' && ['confirmed','checked_in'].includes(booking.status)
  return <article className="member-booking">
    <div className="member-row"><strong>{event?.title || 'Event unavailable'}</strong><StatusBadge value={booking.status}/></div>
    <p>{event && dayText(eventSpan(event,state.settings.timezone).first,{dateStyle:'medium'})} · {party || 'Your family'}</p>
    {booking.feeCents > 0 && <p>{usd(booking.feeCents)} · {String(booking.paymentStatus).replaceAll('_',' ')} · Simulation</p>}
    {confirm ? <>
      <p>{confirm === 'cancel' ? 'Cancel this booking for everyone listed? This releases the whole party’s places.' : 'Record a simulated fee payment for this party? No money will move.'}</p>
      <div className="member-buttons">
        <Button busy={busy} onClick={() => void action()}>{confirm === 'cancel' ? 'Yes, cancel booking' : 'Confirm simulated payment'}</Button>
        <Button tone="secondary" disabled={busy} onClick={() => setConfirm('')}>Go back</Button>
      </div></> :
      (cancel || pay) && <div className="member-buttons">
        {pay && <Button tone="secondary" disabled={busy} onClick={() => setConfirm('pay')}>Simulate fee payment</Button>}
        {cancel && <Button tone="quiet" disabled={busy} onClick={() => setConfirm('cancel')}>Cancel booking</Button>}
      </div>}
    {error && <Notice tone="danger">{error}</Notice>}
  </article>
}

export default function MemberCalendar() {
  const {state, context} = useChms()
  const summary = portalSummary(state,context)
  const services = scheduledServices(summary)
  const duties = currentDuties(summary, state.collections.events, state.settings.timezone).filter(({row}) => row.status === 'accepted')
  const [query, search] = useState('')
  const [id, select] = useState('')
  const [error,setError] = useState('')
  const [mine,setMine] = useState(false)
  const upcoming = summary.upcoming
  const bookings = summary.registrations
  const joined = new Set(bookings.filter(row => row.status !== 'cancelled').map(row => row.eventId))
  const events = new Map(state.collections.events.map(row => [row.id,row]))
  const previous = bookings.filter(row => row.status === 'cancelled' || Date.parse(events.get(row.eventId)?.end) <= Date.parse(DEMO_NOW))
  const active = bookings.filter(row => !previous.includes(row))
  const visible = upcoming.filter(event => (!mine || joined.has(event.id)) && matchesSearch(query,[event.title, event.description, event.location, dayText(eventSpan(event,state.settings.timezone).first, {dateStyle:'full'}), event.start]))
  const plans = useRef<HTMLDivElement>(null)
  const exportAll = () => {
    setError('')
    try {
      const file = upcomingCalendarFile(state,context)
      if (!file) throw new Error('No events are ready to download.')
      download(file.filename,file.content,'text/calendar;charset=utf-8')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to create a calendar file.') }
  }
  return <div className="member-columns">
    <div tabIndex={-1} ref={plans} className="member-plans">
      <Panel title="My plans">
        {!!services.length && <section className="mr-services" aria-label="Private family services">
          <h3>Family services</h3>
          <small>Private to your family here. These dates stay out of calendar downloads.</small>
          {services.map(row => <Link key={row.id} className="member-duty-link" href={'/my-parish/requests/family/' + encodeURIComponent(row.id)}>
            <strong>{human(row.type)} <span aria-hidden="true">→</span></strong>
            <small>{dayText(row.scheduleDate, {dateStyle:'full'})}</small>
          </Link>)}
        </section>}
        {duties.map(({row,event}) => <Link key={row.id} className="member-duty-link" href={assignmentPath(row)}>
          <strong>{row.roleLabel} · {event.title}</strong><small>{dutyLine(row,event,state.settings.timezone)}</small>
        </Link>)}
        {active.map(row => <Registration key={row.id} booking={row} event={events.get(row.eventId)}/>)}
        {!active.length && !duties.length && !services.length && <p>Your confirmed duties and family bookings will appear here.</p>}
        <PersonalCalendarDownload/>
        {previous.length > 0 && <details><summary>Past and cancelled bookings ({previous.length})</summary>
          {previous.map(row => <Registration key={row.id} booking={row} event={events.get(row.eventId)}/>)}</details>}
        <details className="member-export"><summary>Download the parish calendar</summary>
        <p>All upcoming events visible to you, including private invitations. Keep this file personal.</p>
        <Button tone="secondary" disabled={!upcoming.length} onClick={exportAll}>Download all upcoming events</Button>
        {error && <Notice tone="danger">{error}</Notice>}
        </details>
      </Panel>
    </div>
    <Panel title="Find an event" action={<Button tone="quiet" aria-pressed={mine} onClick={() => { setMine(!mine); select('') }}>{mine ? 'All events' : 'Family bookings'}</Button>}>
      <Field label="Search parish events" type="search" placeholder="Name, weekday or date" value={query} onChange={e => {search(e.target.value); select('')}}/>
      <p role="status">{visible.length} {visible.length === 1 ? 'event' : 'events'} · Parish time</p>
      {visible.map(event => {
        const party = bookings.filter(row => row.eventId === event.id)
        const expanded = id === event.id
        const full = event.waitlisted > 0 || event.occupied >= event.capacity
        const detail = [event.visibility === 'private' && 'Invitation', event.feeCents ? usd(event.feeCents) + ' per person · simulation' : 'Free', full && 'Waitlist'].filter(Boolean).join(' · ')
        return <MemberEvent event={event} detail={detail} key={event.id}>
          <div className="member-buttons">
            <Button tone="secondary" aria-expanded={expanded} onClick={() => select(expanded ? '' : event.id)}>
              {expanded ? 'Close' : joined.has(event.id) ? 'Add family' : full ? 'Join waitlist' : 'Register'}
            </Button>
            {joined.has(event.id) && <Button tone="quiet" onClick={() => plans.current?.focus()}>View my booking</Button>}
          </div>
          {expanded && <div className="ev-page"><RegistrationForm familyOnly event={event} registrations={party}/></div>}
        </MemberEvent>
      })}
      {!visible.length && <p>{mine ? 'No upcoming family bookings match.' : 'No upcoming events match.'}</p>}
    </Panel>
  </div>
}
