import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { Button, Field, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { ChmsError, type ChmsRow, DEMO_NOW, usd } from '../core'
import { eventInProgress, portalSummary } from '../modules/portal'
import { currentDuties, dutyLine, familyBookingLabel } from './member-week'
import { human } from '../home/day'
import { personalCoverUpdate } from '../ministries/service'
import { scheduledServices } from './request-history'
import './requests.css'
import { MemberEvent, SundayPlanLink } from './MemberHome'
import CalendarSwitch, { previousViews } from './CalendarSwitch'
import { FamilyServiceLink, MemberEventLink, useEventReturn } from './EventBreadcrumb'
import { bookingGroups } from './bookings'
import { ChmsIcon } from '../ChmsApp'
import { invitationFor, registrationCandidates } from '../modules/registration'
import { RegistrationForm } from '../modules/EventRoster'
import { matchesSearch, dayText, eventSpan, clockText } from '../modules/event-calendar'
import { ParishCalendarDownload, PersonalCalendarDownload } from '../calendar-export/PersonalCalendarDownload'
import '../modules/events.css'
import './bookings.css'

type BookingAction = 'pay' | 'cancel'
type BookingUpdate = {id:string; action:BookingAction; masked:boolean; saved?:boolean}

function focusBooking(node?:HTMLElement | null) {
  node?.focus({preventScroll:true})
  node?.scrollIntoView({block:'center'})
}

function partyName(booking:ChmsRow, people:ChmsRow[], masked = false) {
  if (masked || booking.requiresParticipantReview) return 'Party of ' + booking.count
  return (booking.participantIds ?? [booking.personId]).map((id:string) => people.find(person => person.id === id))
    .filter(Boolean).map(nameOf).join(', ') || 'Your family'
}

function bookingTime(event:ChmsRow, zone:string) {
  return dayText(eventSpan(event,zone).first,{weekday:'short',month:'short',day:'numeric'}) + ' · ' + clockText(event.start,zone)
}

function BookingReceipt({ update, booking, event, onDone }: {
  update:BookingUpdate; booking?:ChmsRow; event?:ChmsRow; onDone:() => void
}) {
  const {state} = useChms()
  const paid = update.action === 'pay'
  return <div className="member-booking-receipt">
    <div role="status" tabIndex={-1}>
      <strong><ChmsIcon name="check"/>{paid ? 'Simulated payment recorded' : 'Booking cancelled'}</strong>
      {booking && event && <>
        <p>{partyName(booking,state.collections.people,update.masked)}</p>
        <p>{event.title} · {bookingTime(event,state.settings.timezone)}</p>
        {paid && <p>{usd(booking.feeCents)} · No money moved.</p>}
        {!paid && booking.paymentStatus === 'refunded_simulated' && <p>Simulated refund of {usd(booking.feeCents)} recorded.</p>}
      </>}
    </div>
    <Button tone="quiet" onClick={onDone}>Done</Button>
  </div>
}

function Registration({ booking, event, grouped = false, update, onUpdate, onChanged }: {
  booking: ChmsRow; event?: ChmsRow; grouped?:boolean; onChanged: () => void
  update?:BookingUpdate; onUpdate:(update?:BookingUpdate) => void
}) {
  const { state, command, busy, clearNotice } = useChms()
  const partyLabel = useId()
  const question = useId()
  const article = useRef<HTMLElement>(null)
  const restore = useRef<BookingAction | undefined>(undefined)
  const masked = booking.requiresParticipantReview === true
  const pending = update?.id === booking.id && !update.saved && update.masked === masked ? update.action : undefined
  const cancel = event && ['confirmed','waitlisted'].includes(booking.status) && Date.parse(event.end) > Date.parse(DEMO_NOW)
  const review = masked && cancel
  const pay = !masked && booking.paymentStatus === 'due' && ['confirmed','checked_in'].includes(booking.status)
  const confirm = pending === 'pay' && pay || pending === 'cancel' && cancel ? pending : ''
  const [error, setError] = useState('')
  useLayoutEffect(() => {
    const target = confirm ? 'back' : restore.current
    if (target) focusBooking(article.current?.querySelector<HTMLButtonElement>('[data-booking-action="' + target + '"]'))
    restore.current = undefined
  },[confirm,error])
  function begin(action:BookingAction) {
    setError('')
    onUpdate({id:booking.id, action, masked})
  }
  function back() {
    if (!confirm || busy) return
    restore.current = confirm
    setError('')
    onUpdate()
  }
  const action = async () => {
    if (busy || !confirm) return
    setError('')
    try {
      if (confirm === 'cancel') await command('events.cancelRegistration', {id:booking.id})
      else if (confirm === 'pay') await command('events.payRegistration', {registrationId:booking.id})
      clearNotice()
      onUpdate({id:booking.id, action:confirm, masked, saved:true})
    } catch (reason) {
      if (reason instanceof ChmsError && [403,404,409].includes(reason.status)) {
        onUpdate()
        onChanged()
      } else setError(reason instanceof Error ? reason.message : 'Unable to update this booking.')
    }
  }
  const party = partyName(booking,state.collections.people)
  return <article ref={article} className="member-booking" aria-labelledby={partyLabel}
    onKeyDown={e => { if (confirm && e.key === 'Escape') { e.preventDefault(); back() } }}>
    <div className="member-row"><strong id={partyLabel}>{grouped ? party : event?.title || 'Event unavailable'}</strong>{review ? <StatusBadge tone="warning" label="Needs review"/> : <StatusBadge value={booking.status}/>}</div>
    {review && <p>Ask the parish office to check the participants on booking {booking.id} before you attend.</p>}
    {!grouped && <p>{event && dayText(eventSpan(event,state.settings.timezone).first,{dateStyle:'medium'})} · {party}</p>}
    {booking.feeCents > 0 && <p>{usd(booking.feeCents)} · {String(booking.paymentStatus).replace('_simulated','').replaceAll('_',' ')} · Simulation</p>}
    {confirm ? <div className="member-booking-review">
      <div id={question}>
        <strong>{confirm === 'pay' ? 'Simulate a payment of ' + usd(booking.feeCents) : 'Cancel booking'} for {party}?</strong>
        {event && <p>{event.title} · {bookingTime(event,state.settings.timezone)}</p>}
        <p>{confirm === 'pay' ? 'No money will move.' : booking.status === 'waitlisted' ? 'This removes the whole party from the waitlist.' : booking.count === 1 ? 'This releases one place.' : 'This releases the whole party’s places.'}</p>
      </div>
      <div className="member-buttons">
        <Button tone="secondary" data-booking-action="back" aria-describedby={question} disabled={busy} onClick={back}>Go back</Button>
        <Button busy={busy} aria-describedby={question} onClick={() => void action()}>{confirm === 'cancel' ? 'Yes, cancel booking' : 'Confirm simulated payment'}</Button>
      </div></div> :
      (cancel || pay) && <div className="member-buttons">
        {pay && <Button tone="secondary" data-booking-action="pay" aria-describedby={partyLabel} disabled={busy} onClick={() => begin('pay')}>Simulate fee payment</Button>}
        {cancel && <Button tone="quiet" data-booking-action="cancel" aria-describedby={partyLabel} disabled={busy} onClick={() => begin('cancel')}>Cancel booking</Button>}
      </div>}
    {error && <Notice tone="danger">{error}</Notice>}
  </article>
}

export default function MemberCalendar() {
  const {state, context, busy, refresh} = useChms()
  const summary = portalSummary(state,context)
  const origin = useEventReturn() ?? previousViews(refresh)?.plans
  const services = scheduledServices(summary)
  const duties = currentDuties(summary, state.collections.events, state.settings.timezone, true)
    .filter(({row}) => row.status === 'accepted' || personalCoverUpdate(row))
  const [query, search] = useState(() => {
    if (!origin) return ''
    if ('eventId' in origin && origin.eventId && !summary.openEvents.some(row => row.id === origin.eventId)) return ''
    if ('serviceId' in origin && origin.serviceId && !services.some(row => row.id === origin.serviceId)) return ''
    return origin.query ?? ''
  })
  const [id, select] = useState('')
  const [mine,setMine] = useState(origin?.mine ?? false)
  const bookings = summary.registrations
  const joined = new Set(bookings.filter(row => row.status !== 'cancelled').map(row => row.eventId))
  const events = new Map(state.collections.events.map(row => [row.id,row]))
  const previous = bookings.filter(row => row.status === 'cancelled' || Date.parse(events.get(row.eventId)?.end) <= Date.parse(DEMO_NOW))
  const active = bookings.filter(row => !previous.includes(row))
  // Keep only the action and its ID in memory. Derive the receipt from the
  // current family view, including its redactions, never from a prior snapshot.
  const [update,setUpdate] = useState<BookingUpdate>()
  const saved = update?.saved ? bookings.find(row => row.id === update.id) : undefined
  const cancelled = update?.action === 'cancel' && saved?.status === 'cancelled' ? saved : undefined
  const paid = update?.action === 'pay' && saved?.paymentStatus === 'paid_simulated' ? saved : undefined
  // A cancellation moves to history. Leave its receipt at the original slot
  // until dismissed, without counting it as an active booking.
  const groups = bookingGroups(cancelled ? bookings.filter(row => row === cancelled || !previous.includes(row)) : active,events)
  const zone = state.settings.timezone
  const matches = (event:ChmsRow,term:string,familyOnly:boolean) =>
    (!familyOnly || joined.has(event.id)) && matchesSearch(term,[event.title,event.description,event.location,
      dayText(eventSpan(event,zone).first,{dateStyle:'full'}),event.start])
  const visible = summary.openEvents.filter(event => matches(event,query,mine))
  const plans = useRef<HTMLDivElement>(null)
  const finder = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (update?.saved) focusBooking(plans.current?.querySelector<HTMLElement>('.member-booking-receipt [role="status"]'))
  },[update])
  function dismissReceipt() {
    const receipt = plans.current?.querySelector('.member-booking-receipt')
    const next = receipt?.closest('.member-plan')?.querySelector<HTMLAnchorElement>('.member-plan-link')
      ?? receipt?.closest('details')?.querySelector('summary')
      ?? receipt?.nextElementSibling?.querySelector<HTMLAnchorElement>('.member-plan-link')
      ?? receipt?.previousElementSibling?.querySelector<HTMLAnchorElement>('.member-plan-link')
      ?? plans.current?.querySelector<HTMLButtonElement>('[data-find-events]')
    setUpdate(undefined)
    requestAnimationFrame(() => focusBooking(next))
  }
  const receipt = update?.saved && <BookingReceipt key={'receipt-' + update.id} update={update}
    booking={cancelled || paid} event={saved && events.get(saved.eventId)} onDone={dismissReceipt}/>
  function registration(row:ChmsRow,grouped = false) {
    return <Fragment key={row.id}>
      <Registration onChanged={verifyPlans} booking={row} event={events.get(row.eventId)} grouped={grouped}
        update={update} onUpdate={setUpdate}/>
      {row === paid && receipt}
    </Fragment>
  }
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
  return <>
    {context.role === 'parishioner' && <CalendarSwitch plans={{query,mine}}/>}
    <div className="member-columns">
    <div ref={plans} className="member-plans">
      {sync === 'updated' && <Notice onDismiss={() => setSync('')}>Your booking changed. We refreshed your plans.</Notice>}
      {checking ? <Panel title="My plans">
        {sync === 'checking' ? <p role="status">Checking your booking…</p> :
          <Notice tone="warning" action={<Button tone="secondary" onClick={verifyPlans}>Refresh my plans</Button>}>
            We couldn’t verify your booking. Refresh your plans before trying again.
          </Notice>}
      </Panel> : <Panel title="My plans" action={<Button tone="quiet" data-find-events onClick={() => {
        const input = finder.current?.querySelector('input')
        input?.focus({preventScroll:true})
        input?.scrollIntoView({block:'center'})
      }}>Find events</Button>}>
        <SundayPlanLink query={query} mine={mine}/>
        {!!services.length && <section className="mr-services" aria-label="Private family services">
          <h3>Family services</h3>
          <small>Private to your family here. These dates stay out of calendar downloads.</small>
          {services.map(row => <FamilyServiceLink key={row.id} serviceId={row.id} query={query} mine={mine}>
            <strong>{human(row.type)} <span aria-hidden="true">→</span></strong>
            <small>{dayText(row.scheduleDate, {dateStyle:'full'})}</small>
          </FamilyServiceLink>)}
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
          {groups.map(({event,eventId,parties}) => parties.length === 1 && parties[0] === cancelled ? receipt :
            <section key={eventId} className="member-plan" data-plan={eventId} aria-label={event?.title}>
            {event && <h3><MemberEventLink eventId={eventId} query={query} mine={mine} planned className="member-plan-link">
              <span><strong>{event.title}</strong>
                <time dateTime={event.start}>{eventInProgress(event) && 'In progress · '}{bookingTime(event,zone)}</time>
              </span><ChmsIcon name="next"/>
            </MemberEventLink></h3>}
            {parties.map(row => row === cancelled ? receipt : registration(row,!!event))}
          </section>)}
        </div>}
        {!cancelled && !paid && receipt}
        {!active.length && !duties.length && !services.length && <p>Your confirmed duties and family bookings will appear here.</p>}
        <PersonalCalendarDownload/>
        {previous.length > 0 && <details><summary>Past and cancelled bookings ({previous.length})</summary>
          {previous.map(row => registration(row))}</details>}
        <ParishCalendarDownload/>
      </Panel>}
    </div>
    {(!checking || draft.current) && <div ref={finder} className="member-event-search" style={checking ? {display:'none'} : undefined}>
      <Panel title="Find an event" action={<Button tone="quiet" aria-pressed={mine} onClick={() => applyFilter(query,!mine)}>{mine ? 'All events' : 'Family bookings'}</Button>}>
        <Field label="Search parish events" type="search" placeholder="Name, weekday or date" value={query} onChange={e => applyFilter(e.target.value,mine)}/>
        <p role="status">{visible.length} {visible.length === 1 ? 'event' : 'events'} · Parish time</p>
        {visible.map(event => {
          const party = bookings.filter(row => row.eventId === event.id && row.status !== 'cancelled')
          const invite = invitationFor(event,context,party)
          const expanded = id === event.id
          const full = event.waitlisted > 0 || event.occupied >= event.capacity
          const review = party.some(row => row.requiresParticipantReview)
          const enrolled = new Set(party.flatMap(row => row.requiresParticipantReview ? [] : row.participantIds ?? [row.personId]))
          const available = invite.available && (!party.length ||
            registrationCandidates(summary.family,context,true,event).some(person => !enrolled.has(person.id)))
          const detail = [
            invite.personal ? 'Personal invitation' : event.visibility === 'private' && 'Invitation',
            event.feeCents ? usd(event.feeCents) + ' per person · simulation' : 'Free',
            familyBookingLabel(party) || (full && 'Waitlist'),
          ].filter(Boolean).join(' · ')
          const action = expanded ? 'Close' : review ? 'Review other attendees' : full ? 'Join waitlist' : party.length ? 'Add family' : 'Register'
          const eventLabel = event.title + ' · ' + dayText(eventSpan(event,zone).first, {dateStyle:'full'}) + ' · ' + clockText(event.start,zone)
          return <MemberEvent event={event} detail={detail} key={event.id} query={query} mine={mine}>
            <div className="member-buttons">
              {(expanded || available) && <Button tone="secondary" aria-label={action + ' · ' + eventLabel} aria-expanded={expanded} onClick={() => { if (mayClose()) select(expanded ? '' : event.id) }}>
                {action}
              </Button>}
              {party.length > 0 && <Button tone="quiet" aria-label={'View my booking · ' + eventLabel} onClick={() => jumpToBooking(event.id)}>View my booking</Button>}
            </div>
            {expanded && <div className="ev-page"><RegistrationForm familyOnly event={event} registrations={party} onDirtyChange={onDirtyChange}/></div>}
          </MemberEvent>
        })}
        {!visible.length && <p>{mine ? 'No upcoming family bookings match.' : 'No upcoming events match.'}</p>}
      </Panel>
    </div>}
    </div>
  </>
}
