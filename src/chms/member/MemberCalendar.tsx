import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useChms } from '../api'
import { Button, download, Field, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { ChmsError, type ChmsRow, DEMO_NOW, usd } from '../core'
import { portalSummary } from '../modules/portal'
import { currentDuties, dutyLine } from './member-week'
import { human } from '../home/day'
import { personalCoverUpdate } from '../ministries/service'
import { scheduledServices } from './request-history'
import './requests.css'
import { MemberEvent, SundayPlanLink } from './MemberHome'
import { MemberEventLink, useEventReturn } from './EventBreadcrumb'
import { bookingGroups } from './bookings'
import { ChmsIcon } from '../ChmsApp'
import { RegistrationForm } from '../modules/EventRoster'
import { matchesSearch, dayText, eventSpan, clockText } from '../modules/event-calendar'
import { PersonalCalendarDownload } from '../calendar-export/PersonalCalendarDownload'
import { upcomingCalendarFile } from '../calendar-export/calendar'
import '../modules/events.css'
import './bookings.css'

function Registration({ booking, event, grouped = false, onChanged }: {
  booking: ChmsRow; event?: ChmsRow; grouped?:boolean; onChanged: () => void
}) {
  const { state, command, busy } = useChms()
  const partyLabel = useId()
  const [pending, setConfirm] = useState('')
  const masked = booking.requiresParticipantReview === true
  const cancel = event && ['confirmed','waitlisted'].includes(booking.status) && Date.parse(event.end) > Date.parse(DEMO_NOW)
  const review = masked && cancel
  const pay = !masked && booking.paymentStatus === 'due' && ['confirmed','checked_in'].includes(booking.status)
  const confirm = pending === 'pay' && pay || pending === 'cancel' && cancel ? pending : ''
  const [error, setError] = useState('')
  const action = async () => {
    if (busy || !confirm) return
    setError('')
    try {
      if (confirm === 'cancel') await command('events.cancelRegistration', {id:booking.id})
      else if (confirm === 'pay') await command('events.payRegistration', {registrationId:booking.id})
      setConfirm('')
    } catch (reason) {
      if (reason instanceof ChmsError && [403,404,409].includes(reason.status)) {
        setConfirm('')
        onChanged()
      } else setError(reason instanceof Error ? reason.message : 'Unable to update this booking.')
    }
  }
  const people = state.collections.people
  const party = masked ? 'Party of ' + booking.count : (booking.participantIds ?? [booking.personId]).map((id:string) => people.find(person => person.id === id)).filter(Boolean).map(nameOf).join(', ')
  return <article className="member-booking" aria-labelledby={partyLabel}>
    <div className="member-row"><strong id={partyLabel}>{grouped ? party || 'Your family' : event?.title || 'Event unavailable'}</strong>{review ? <StatusBadge tone="warning" label="Needs review"/> : <StatusBadge value={booking.status}/>}</div>
    {review && <p>Ask the parish office to check the participants on booking {booking.id} before you attend.</p>}
    {!grouped && <p>{event && dayText(eventSpan(event,state.settings.timezone).first,{dateStyle:'medium'})} · {party || 'Your family'}</p>}
    {booking.feeCents > 0 && <p>{usd(booking.feeCents)} · {String(booking.paymentStatus).replaceAll('_',' ')} · Simulation</p>}
    {confirm ? <>
      <p>{confirm === 'cancel' && review ? 'Cancel this booking for the whole party? This releases all its places.' : confirm === 'cancel' ? 'Cancel this booking for everyone listed? This releases the whole party’s places.' : 'Record a simulated fee payment for this party? No money will move.'}</p>
      <div className="member-buttons">
        <Button busy={busy} aria-describedby={partyLabel} onClick={() => void action()}>{confirm === 'cancel' ? 'Yes, cancel booking' : 'Confirm simulated payment'}</Button>
        <Button tone="secondary" disabled={busy} onClick={() => setConfirm('')}>Go back</Button>
      </div></> :
      (cancel || pay) && <div className="member-buttons">
        {pay && <Button tone="secondary" aria-describedby={partyLabel} disabled={busy} onClick={() => setConfirm('pay')}>Simulate fee payment</Button>}
        {cancel && <Button tone="quiet" aria-describedby={partyLabel} disabled={busy} onClick={() => setConfirm('cancel')}>Cancel booking</Button>}
      </div>}
    {error && <Notice tone="danger">{error}</Notice>}
  </article>
}

export default function MemberCalendar() {
  const {state, context, busy, refresh} = useChms()
  const summary = portalSummary(state,context)
  const origin = useEventReturn()
  const services = scheduledServices(summary)
  const duties = currentDuties(summary, state.collections.events, state.settings.timezone, true)
    .filter(({row}) => row.status === 'accepted' || personalCoverUpdate(row))
  const [query, search] = useState(() => origin && summary.upcoming.some(row => row.id === origin.eventId) ? origin.query ?? '' : '')
  const [id, select] = useState('')
  const [error,setError] = useState('')
  const [mine,setMine] = useState(origin?.mine ?? false)
  const upcoming = summary.upcoming
  const bookings = summary.registrations
  const joined = new Set(bookings.filter(row => row.status !== 'cancelled').map(row => row.eventId))
  const events = new Map(state.collections.events.map(row => [row.id,row]))
  const previous = bookings.filter(row => row.status === 'cancelled' || Date.parse(events.get(row.eventId)?.end) <= Date.parse(DEMO_NOW))
  const active = bookings.filter(row => !previous.includes(row))
  const groups = bookingGroups(active,events)
  const zone = state.settings.timezone
  const matches = (event:ChmsRow,term:string,familyOnly:boolean) =>
    (!familyOnly || joined.has(event.id)) && matchesSearch(term,[event.title,event.description,event.location,
      dayText(eventSpan(event,zone).first,{dateStyle:'full'}),event.start])
  const visible = upcoming.filter(event => matches(event,query,mine))
  const plans = useRef<HTMLDivElement>(null)
  const finder = useRef<HTMLDivElement>(null)
  function jumpToBooking(eventId:string) {
    const link = Array.from(plans.current?.querySelectorAll<HTMLAnchorElement>('.member-plan-link') ?? [])
      .find(node => node.closest('section')?.dataset.plan === eventId)
    link?.focus({preventScroll:true})
    link?.scrollIntoView({block:'center'})
  }
  const draft = useRef(false)
  const [sync, setSync] = useState<'checking'|'offline'|'updated'|''>('')
  const checking = sync === 'checking' || sync === 'offline'
  async function verifyPlans() {
    // A party or private invitation can change while the confirmation is open.
    // Hide stale names, calendar downloads and actions until a new read succeeds.
    setSync('checking')
    if (!draft.current) select('')
    try { await refresh(); setSync('updated') }
    catch { setSync('offline') }
  }
  const onDirtyChange = useCallback((dirty:boolean) => { draft.current = dirty },[])
  const mayClose = useCallback(() => !draft.current ||
    (!busy && window.confirm('Discard the unsaved choices for this family registration?')), [busy])
  useEffect(() => {
    const guard = (event:Event) => { if (!event.defaultPrevented && !mayClose()) event.preventDefault() }
    const leave = (event:BeforeUnloadEvent) => {
      if (draft.current) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('omj:before-route',guard)
    window.addEventListener('beforeunload',leave)
    return () => {
      window.removeEventListener('omj:before-route',guard)
      window.removeEventListener('beforeunload',leave)
    }
  }, [mayClose])
  function applyFilter(term:string,familyOnly:boolean) {
    // Refining a search should leave a matching registration in place.
    const selected = events.get(id)
    if (id && (!selected || !matches(selected,term,familyOnly))) {
      if (!mayClose()) return
      select('')
    }
    setMine(familyOnly)
    search(term)
  }
  const exportAll = () => {
    setError('')
    try {
      const file = upcomingCalendarFile(state,context)
      if (!file) throw new Error('No events are ready to download.')
      download(file.filename,file.content,'text/calendar;charset=utf-8')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to create a calendar file.') }
  }
  return <div className="member-columns">
    <div ref={plans} className="member-plans">
      {sync === 'updated' && <Notice onDismiss={() => setSync('')}>Your booking changed. We refreshed your plans.</Notice>}
      {checking ? <Panel title="My plans">
        {sync === 'checking' ? <p role="status">Checking your booking…</p> :
          <Notice tone="warning" action={<Button tone="secondary" onClick={verifyPlans}>Refresh my plans</Button>}>
            We couldn’t verify your booking. Refresh your plans before trying again.
          </Notice>}
      </Panel> : <Panel title="My plans" action={<Button tone="quiet" onClick={() => {
        const input = finder.current?.querySelector('input')
        input?.focus({preventScroll:true})
        input?.scrollIntoView({block:'center'})
      }}>Find events</Button>}>
        <SundayPlanLink/>
        {!!services.length && <section className="mr-services" aria-label="Private family services">
          <h3>Family services</h3>
          <small>Private to your family here. These dates stay out of calendar downloads.</small>
          {services.map(row => <Link key={row.id} className="member-duty-link" href={'/my-parish/requests/family/' + encodeURIComponent(row.id)}>
            <strong>{human(row.type)} <span aria-hidden="true">→</span></strong>
            <small>{dayText(row.scheduleDate, {dateStyle:'full'})}</small>
          </Link>)}
        </section>}
        {duties.map(({row,event}) => {
          const update = personalCoverUpdate(row)
          return <MemberEventLink key={row.id} className="member-duty-link" eventId={event.id} assignment={row} query={query} mine={mine}>
            <strong>{row.roleLabel} · {event.title}</strong><small>{dutyLine(row,event,state.settings.timezone)}</small>
            {update && <span className="member-cover-update">
              <strong>{update.title}</strong><small>{update.detail}</small>
              {row.status === 'substitute_requested' && <small>Only accepted duties appear in your calendar download.</small>}
            </span>}
          </MemberEventLink>
        })}
        {!!groups.length && <div className="member-plan-groups">
          <div className="member-plan-caption"><strong>Your event bookings</strong><small>Parish time</small></div>
          {groups.map(({event,eventId,parties}) => <section key={eventId} className="member-plan" data-plan={eventId} aria-label={event?.title}>
            {event && <h3><MemberEventLink eventId={eventId} query={query} mine={mine} planned className="member-plan-link">
              <span><strong>{event.title}</strong>
                <time dateTime={event.start}>{dayText(eventSpan(event,zone).first,{weekday:'short',month:'short',day:'numeric'})} · {clockText(event.start,zone)}</time>
              </span><ChmsIcon name="next"/>
            </MemberEventLink></h3>}
            {parties.map(row => <Registration key={row.id} onChanged={verifyPlans} booking={row} event={event} grouped={!!event}/>)}
          </section>)}
        </div>}
        {!active.length && !duties.length && !services.length && <p>Your confirmed duties and family bookings will appear here.</p>}
        <PersonalCalendarDownload/>
        {previous.length > 0 && <details><summary>Past and cancelled bookings ({previous.length})</summary>
          {previous.map(row => <Registration key={row.id} onChanged={verifyPlans} booking={row} event={events.get(row.eventId)}/>)}</details>}
        <details className="member-export"><summary>Download the parish calendar</summary>
        <p>All upcoming events visible to you, including private invitations. Keep this file personal.</p>
        <Button tone="secondary" disabled={!upcoming.length} onClick={exportAll}>Download all upcoming events</Button>
        {error && <Notice tone="danger">{error}</Notice>}
        </details>
      </Panel>}
    </div>
    {(!checking || draft.current) && <div ref={finder} className="member-event-search" style={checking ? {display:'none'} : undefined}>
      <Panel title="Find an event" action={<Button tone="quiet" aria-pressed={mine} onClick={() => applyFilter(query,!mine)}>{mine ? 'All events' : 'Family bookings'}</Button>}>
        <Field label="Search parish events" type="search" placeholder="Name, weekday or date" value={query} onChange={e => applyFilter(e.target.value,mine)}/>
        <p role="status">{visible.length} {visible.length === 1 ? 'event' : 'events'} · Parish time</p>
        {visible.map(event => {
          const party = bookings.filter(row => row.eventId === event.id)
          const expanded = id === event.id
          const full = event.waitlisted > 0 || event.occupied >= event.capacity
          const detail = [event.visibility === 'private' && 'Invitation', event.feeCents ? usd(event.feeCents) + ' per person · simulation' : 'Free', full && 'Waitlist'].filter(Boolean).join(' · ')
          const action = expanded ? 'Close' : joined.has(event.id) ? 'Add family' : full ? 'Join waitlist' : 'Register'
          const eventLabel = event.title + ' · ' + dayText(eventSpan(event,zone).first, {dateStyle:'full'}) + ' · ' + clockText(event.start,zone)
          return <MemberEvent event={event} detail={detail} key={event.id} query={query} mine={mine}>
            <div className="member-buttons">
              <Button tone="secondary" aria-label={action + ' · ' + eventLabel} aria-expanded={expanded} onClick={() => { if (mayClose()) select(expanded ? '' : event.id) }}>
                {action}
              </Button>
              {joined.has(event.id) && <Button tone="quiet" aria-label={'View my booking · ' + eventLabel} onClick={() => jumpToBooking(event.id)}>View my booking</Button>}
            </div>
            {expanded && <div className="ev-page"><RegistrationForm familyOnly event={event} registrations={party} onDirtyChange={onDirtyChange}/></div>}
          </MemberEvent>
        })}
        {!visible.length && <p>{mine ? 'No upcoming family bookings match.' : 'No upcoming events match.'}</p>}
      </Panel>
    </div>}
  </div>
}
