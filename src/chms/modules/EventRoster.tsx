import { useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import { can, ChmsError, DEMO_NOW, decimal, safeCsv, type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel, StatusBadge, usd } from '../ui'
import { VerifiedDownload } from '../VerifiedDownload'
import { useAccessRefresh } from '../useAccessRefresh'
import { checkInOpen, clockText, dayText, eventSpan, matchesSearch } from './event-calendar'
import { ARRIVAL_REVIEW_MESSAGE } from './events'
import WalkInPicker, { type WalkIn } from './WalkInPicker'
import { changeFirst, invitationFor, registrationCandidates, reviewParty } from './registration'
import { useRegistrationChoices } from './useRegistration'
import { useProtectDraft } from '../useProtectDraft'

type EventProps = { event: ChmsRow; registrations: ChmsRow[] }
type RegistrationProps = EventProps & {
  familyOnly?: boolean; arrival?: WalkIn; onDirtyChange?: (dirty: boolean) => void
}

export function RegistrationForm(props: RegistrationProps) {
  const { context } = useChms()
  const desk = !props.familyOnly && can(context,'events.manage')
  // A masked party may include the account holder. Don't guess who can
  // register separately or preselect an attendee for another booking.
  const separate = props.familyOnly && props.registrations.some(row => row.status !== 'cancelled' && row.requiresParticipantReview)
  const draft = useRegistrationChoices(desk ? props.arrival?.contact ?? '' : separate ? '' : context.personId)
  return <RegistrationEditor {...props} draft={draft} separate={separate} />
}

export function RegistrationEditor({ event, registrations, familyOnly = false, arrival, onDirtyChange, draft, separate }: RegistrationProps & {
  separate?: boolean
  draft: ReturnType<typeof useRegistrationChoices>
}) {
  const { context, state, command, busy, clearNotice } = useChms()
  const manager = !familyOnly && can(context, 'events.manage')
  const walkIn = manager && can(context, 'people.manage') ? arrival : undefined
  const { choice, select, query, search, error, fail, dirty, attempt, inFlight, sending, sendingNow, reset } = draft
  const { primary, others } = choice
  const [saved, setSaved] = useState('')
  const form = useRef<HTMLDivElement>(null)
  const receipt = useRef<HTMLDivElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    if (familyOnly) {
      const heading = form.current?.querySelector('h2')
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll:true })
        form.current?.scrollIntoView({block:'start'})
      }
    }
    return () => { active.current = false }
  },[familyOnly])
  useEffect(() => { onDirtyChange?.(dirty) }, [onDirtyChange, dirty])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])
  useEffect(() => {
    if (!saved) return
    receipt.current?.focus({ preventScroll:true })
    receipt.current?.scrollIntoView({ block:'center' })
  },[saved])
  const school = !manager && /^sunday school$/i.test(event.title.trim())
  const schoolForm = school && state.collections.forms.find(row => row.tenantId === context.tenantId &&
    row.type === 'sunday-school' && row.status === 'published' && row.isPublic === true)
  const personal = !manager && invitationFor(event,context,registrations).personal
  const eligible = useMemo(() => registrationCandidates(state.collections.people,context,familyOnly,event),
    [state.collections.people, context, familyOnly, event])
  const { person, household, family, enrolled, payload } = reviewParty(event.id,choice,eligible,state.collections.households,registrations)
  const stale = dirty && !!primary && !payload
  // A contact passed from family welcome is already a deliberate selection.
  // Protect it before the first checkbox changes, including a failed retry.
  const handoff = useRef('')
  useProtectDraft(!!walkIn && (!!person || stale), !!walkIn && sending,
    'Discard the walk-in choices? Saved household details and registrations will stay.')
  useEffect(() => {
    // Wait for the saved draft to clear its route guard before returning.
    if (!walkIn || !handoff.current || dirty || sending) return
    const id = handoff.current
    handoff.current = ''
    walkIn.onBooked(id)
  }, [walkIn,dirty,sending])
  const available = event.waitlisted ? 0 : Math.max(event.capacity - event.occupied, 0)
  const count = payload?.count ?? 0
  const full = !available || count > available
  const amount = event.feeCents * count
  const zone = state.settings.timezone
  const day = dayText(eventSpan(event,zone).first,{weekday:'short',month:'short',day:'numeric'})
  const when = day + ' · ' + clockText(event.start,zone) + ' parish time'
  const names = useMemo(() => {
    const common = new Set<string>(), seen = new Set<string>()
    for (const row of eligible) {
      const key = row.householdId + ':' + nameOf(row)
      if (seen.has(key)) common.add(key)
      seen.add(key)
    }
    return new Map(eligible.map(row => {
      const name = nameOf(row)
      const same = common.has(row.householdId + ':' + name)
      // Only use visible household facts. Staff can disambiguate by roster ID.
      const extra = !same ? '' : manager ? row.id : row.id === context.personId ? 'You' :
        row.birthDate ? 'Born ' + row.birthDate.slice(0,4) : row.id
      return [row.id, name + (extra ? ' · ' + extra : '')]
    }))
  },[eligible,manager,context.personId])
  const partyNames = (ids: string[]) => ids.map(id => names.get(id)).join(', ')
  const options = walkIn ? [] : eligible.filter(p => !enrolled.has(p.id) && (!query || p.id === primary || matchesSearch(query, [nameOf(p), p.id])))
    .map(p => ({ value: p.id, label: manager ? nameOf(p) + ' · ' + p.id : names.get(p.id)! }))
  const booking = registrations.find(row => row.id === saved && row.eventId === event.id && row.status !== 'cancelled' && !row.requiresParticipantReview)
  const booked = booking ? booking.participantIds ?? [booking.personId] : []
  const bookedNames = booked.length && booked.every((id: string) => names.has(id)) ? partyNames(booked) : ''
  function choose(id: string) {
    const next = changeFirst(choice,id)
    if (others.length && !next.others.length && !window.confirm('Clear the selected group and choose a different attendee?')) return false
    select(next)
    setSaved('')
    fail('')
    return true
  }
  function resetParty() {
    reset()
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('input[type=search],select')?.focus())
  }
  return <div className="ev-registration-form" ref={form}>
    <Panel className={walkIn ? 'ev-walkin' : undefined} title={walkIn ? 'Register a walk-in' : manager ? 'Register attendees' : personal ? 'Your invitation' : 'Register your family'}
      action={walkIn && <span className="chms-muted">{available
        ? available + (available === 1 ? ' seat left' : ' seats left') : 'Waitlist only'}</span>}>
      {booking && <div className="ev-registration-result" ref={receipt} tabIndex={-1} role="status">
        <Notice tone="success" onDismiss={() => setSaved('')}>
          <strong>{booking.status === 'waitlisted' ? 'Added to the waitlist' : 'Registration confirmed'} · {event.title}</strong>
          <p>{when}</p>
          {bookedNames && <p>{bookedNames}</p>}
          {booking.status === 'waitlisted' ? <small>No payment collected.</small> :
            booking.paymentStatus === 'due' && <small>{usd(booking.feeCents)} due · Simulation</small>}
        </Notice>
      </div>}
      {stale ? <Notice tone="warning" title="Review your group">
        A selection is no longer available. Choose everyone again before confirming.
        <Button tone="secondary" onClick={resetParty} disabled={busy}>Choose attendees again</Button>
      </Notice> : !walkIn && !eligible.some(p => !enrolled.has(p.id)) ? <p>{personal ? 'You’re on the list.' :
        eligible.length ? 'Everyone eligible is already on the roster.' : 'We couldn’t verify an invitation. Check with the parish office.'}</p> :
        <form className="chms-form" autoComplete="off" onSubmit={async e => {
          e.preventDefault()
          if (!payload || busy || inFlight.current) return
          inFlight.current = true
          sendingNow(true)
          fail('')
          setSaved('')
          try {
            const signature = JSON.stringify(payload)
            if (signature !== attempt.current.signature) attempt.current = { signature, id: requestId() }
            const result = await command('events.register', payload, attempt.current.id)
            if (!active.current) return
            if (!result.record?.id || result.record.status === 'cancelled' || result.record.requiresParticipantReview) {
              fail('This booking needs review. Check the event registrations before trying again.')
              return
            }
            clearNotice()
            reset()
            if (walkIn) {
              handoff.current = result.record.id
              return
            }
            setSaved(result.record.id)
          } catch (reason) {
            if (active.current) fail(reason instanceof Error ? reason.message : 'Could not register this party.')
          } finally {
            inFlight.current = false
            if (active.current) sendingNow(false)
          }
        }}>
          <fieldset className="ev-party-fields" disabled={busy}>
            {walkIn ? <WalkInPicker flow={walkIn} people={eligible} households={state.collections.households}
              registrations={registrations} person={person} choose={choose} /> : <div className="chms-form-grid"
              onKeyDown={event => {
                if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'search') {
                  event.preventDefault()
                  event.currentTarget.querySelector('select')?.focus()
                }
              }}>
              {manager && <Field type="search" label="Find a parishioner" placeholder="Name or member ID" value={query}
                onChange={e => { if (choose('')) search(e.target.value) }} />}
              <Field label="Primary attendee" required kind="select" options={options} placeholder={options.length ? 'Choose a person' : 'No matching people'} value={person?.id ?? ''}
                help={separate ? 'A booking needs office review. Choose only people you know are not on that booking.' : undefined}
                onChange={e => choose(e.target.value)} />
            </div>}
            {household && family.length > 0 && <fieldset className="ev-options">
              <legend>Who else is coming from {nameOf(household)}?</legend>
              <div>{family.map(member => <label key={member.id}>
                <input type="checkbox" value={member.id} checked={others.includes(member.id)} disabled={enrolled.has(member.id)}
                  onChange={e => {
                    fail('')
                    select({primary, others:e.target.checked ? [...others, member.id] : others.filter(id => id !== member.id)})
                  }} />
                {names.get(member.id)}{enrolled.has(member.id) && ' · Already registered'}
              </label>)}</div>
            </fieldset>}
            {school && <p className="chms-muted">This booking covers one date only. For the school year, {schoolForm
              ? <>open <Link href="/my-parish/requests/forms">Parish forms</Link> to request enrollment.</>
              : 'contact the parish office.'}</p>}
            {event.visibility === 'private' && <p className="chms-muted">{personal ? 'This invitation is for you only.' : 'Every attendee needs an invitation to this event.'}</p>}
            {error && <Notice tone="danger">{error}<p>Retrying this group uses the same request.</p></Notice>}
            {(!walkIn || person) && <div className="ev-footer ev-registration-summary">
              <span aria-live="polite" aria-atomic="true">{payload ? <>
                <small>{full ? 'Waitlist for' : 'Registration for'} {event.title}</small>
                <small>{when}</small>
                <strong>{partyNames(payload.participantIds)}</strong>
                <span>{count} {count === 1 ? 'seat' : 'seats'} · {amount ? usd(amount) + ' total (simulation)' : 'Free'}</span>
                {full && <small>Your party will stay together on the waitlist. Fees are deferred until confirmation.</small>}
              </> : 'Choose the first person attending.'}</span>
              <Button type="submit" busy={busy} disabled={!payload}>{full ? 'Join waitlist' : 'Confirm registration'}</Button>
            </div>}
          </fieldset>
        </form>}
    </Panel>
  </div>
}

export function EventRoster({ event, registrations, desk = false, onRegister, recentBooking }: EventProps & { desk?: boolean; recentBooking?: string; onRegister?: () => void }) {
  const { context, state, command, busy, clearNotice, refresh } = useChms()
  const manager = can(context, 'events.manage')
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(desk ? recentBooking : undefined)
  const selected = highlight ? registrations.find(r => r.id === highlight) : undefined
  const [status, setStatus] = useState(selected?.status ?? (desk ? 'confirmed' : 'all'))
  const [cancel, setCancel] = useState<ChmsRow | null>(null)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [checked, setChecked] = useState<{ message: string; attendanceId?: string; registrationId?: string }>()
  const [onHold, hold] = useState<string[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [refreshed, setRefreshed] = useState(false)
  const acting = !!(pending || refreshing || cancel)
  useAccessRefresh('event',true,acting)
  const needsReview = (row: ChmsRow) => row.requiresParticipantReview === true || onHold.includes(row.id)
  const search = useRef<HTMLInputElement>(null)
  const reviewCard = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!desk || !selected) return
    const frame = requestAnimationFrame(() => {
      const card = reviewCard.current
      if (!card) return
      // Review the names together. Focus must not activate the check-in button.
      card.focus({preventScroll:true})
      const box = card.getBoundingClientRect()
      if (box.top < 80 || box.bottom > window.innerHeight - 12) {
        card.scrollIntoView({block:box.height > window.innerHeight - 96 ? 'start' : 'center'})
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [desk,selected?.id])
  const people = new Map(state.collections.people.map(p => [p.id, nameOf(p)]))
  const families = new Map(state.collections.households.map(h => [h.id, nameOf(h)]))
  const participants = (r: ChmsRow): string[] => r.participantIds ?? [r.personId]
  const attendee = (id: string) => people.get(id) ?? 'Protected parish identity'
  const guests = (r: ChmsRow) => {
    const members = participants(r)
    return members.slice(1).map(id => {
      const repeated = people.has(id) && members.some(other => other !== id && attendee(other) === attendee(id))
      return repeated ? attendee(id) + ' (' + id + ')' : attendee(id)
    }).join(', ')
  }
  const open = manager && checkInOpen(event)
  const openRegistration = event.status === 'published' && Date.parse(event.end) > Date.parse(DEMO_NOW)
  const reviews = registrations.filter(row => row.status === 'confirmed' && needsReview(row))
  const filtered = registrations.filter(row => (status === 'all' || status === row.status || status === 'review' && reviews.includes(row)) &&
    matchesSearch(query, needsReview(row) ? [row.id] : [row.id, families.get(row.householdId) ?? '', ...participants(row).map(attendee)]))
  if (selected) {
    const index = filtered.indexOf(selected)
    if (index > 0) filtered.unshift(...filtered.splice(index, 1))
  }
  const remaining = event.occupied - event.checkedIn
  const recent = registrations.find(row => row.id === checked?.registrationId && !needsReview(row))
  async function refreshList(manual: boolean) {
    setRefreshing(true)
    setRefreshed(false)
    try {
      await refresh()
      hold([])
      if (manual) {
        setError('')
        setRefreshed(true)
        setQuery('')
        setStatus(desk ? 'confirmed' : 'all')
        search.current?.focus()
      }
    } catch {
      setError('The guest list could not be refreshed. Check with the parish office before trying again.')
    } finally { setRefreshing(false) }
  }
  const process = async (action: 'checkIn' | 'payRegistration' | 'cancelRegistration', registration: ChmsRow) => {
    if (busy || pending || refreshing || (action !== 'cancelRegistration' && needsReview(registration))) return
    setError(''); setRefreshed(false); setChecked(undefined); setHighlight(undefined); setPending(registration.id)
    try {
      const result = action === 'cancelRegistration'
        ? await command('events.cancelRegistration', {id:registration.id})
        : action === 'checkIn'
          ? await command('events.checkIn', {registrationId:registration.id})
          : await command('events.payRegistration', {registrationId:registration.id})
      if (action === 'checkIn') {
        clearNotice()
        setChecked({ message: result.message, registrationId: registration.id, attendanceId: result.alreadyPresent ? undefined : result.record?.id })
        setQuery('')
        search.current?.focus()
      }
      setCancel(null)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Could not update the registration.'
      setError(message)
      if (action === 'checkIn' || reason instanceof ChmsError && [403,404,409].includes(reason.status)) {
        setCancel(null)
        // A household can change in a second session after the roster loads.
        // Mask this party immediately, including when the refresh is offline.
        hold(previous => [...previous, registration.id])
        setQuery('')
        setStatus(message === ARRIVAL_REVIEW_MESSAGE ? 'confirmed' : 'all')
        await refreshList(false)
      }
    } finally { setPending('') }
  }
  const undoArrival = async () => {
    if (!checked?.attendanceId || busy) return
    try {
      const result = await command('events.undoCheckIn', { attendanceId: checked.attendanceId })
      clearNotice()
      setChecked({ message: result.message }); setError(''); setStatus('confirmed'); setQuery('')
      search.current?.focus()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not undo this arrival.') }
  }
  const exportRoster = () => safeCsv([['Registration', 'Person ID', 'Household ID', 'Attendee IDs', 'Count', 'Status', 'Fee USD', 'Payment', 'Review'],
    ...registrations.map(r => [r.id, ...(needsReview(r) ? ['', '', ''] : [r.personId, r.householdId, participants(r).join(';')]),
      r.count, r.status, decimal(r.feeCents), r.paymentStatus, needsReview(r) ? 'Review participants' : ''])])
  return <Panel className={desk ? "ev-roster ev-desk" : "ev-roster"} title={desk ? 'Welcome desk' : manager ? 'Guest list' : 'Your family registrations'}
    action={desk ? openRegistration && <Button tone="secondary" onClick={onRegister}>Register walk-in</Button> :
      <VerifiedDownload scope="event" filename={`${event.id}-registrations.csv`} content={exportRoster} disabled={acting}
        view={JSON.stringify([query,status,highlight,onHold])}>Export authorized roster</VerifiedDownload>}>
    {desk && <>
      <div className="ev-tally"><span><strong>{event.checkedIn}</strong> of {event.occupied} checked in</span><span>{remaining} to arrive</span></div>
      <progress value={event.checkedIn} max={event.occupied || 1} aria-label="Check-in progress" />
      <p className="chms-muted">Each button checks in the whole party. Confirm everyone has arrived first.</p>
    </>}
    {manager && registrations.length > 0 && <>
      <div className="ev-filters">
        <input type="search" ref={search} className="omj-field__control" aria-label="Find a guest" placeholder="Name, household or registration" value={query} autoComplete="off"
          onChange={e => { setQuery(e.target.value); setHighlight(undefined) }} />
        <select aria-label="Guest status" className="omj-field__control" value={status} onChange={e => { setStatus(e.target.value); setHighlight(undefined) }}>
          <option value="all">All registrations</option><option value="confirmed">To arrive</option><option value="checked_in">Checked in</option>
          {(reviews.length > 0 || status === 'review') && <option value="review">Needs review ({reviews.length})</option>}
          <option value="waitlisted">Waitlist</option><option value="cancelled">Cancelled</option>
        </select>
      </div>
      {query && <span className="chms-muted" aria-live="polite">{filtered.length} matching {filtered.length === 1 ? 'registration' : 'registrations'}</span>}
    </>}
    {desk && reviews.length > 0 && <div className="ev-review-banner">
      <span>{reviews.length === 1 ? 'One booking needs review' : reviews.length + ' bookings need review'} before check-in.</span>
      <Button size="sm" tone="secondary" onClick={() => {
        setQuery('')
        setStatus(status === 'review' ? 'confirmed' : 'review')
        setRefreshed(false)
      }}>{status === 'review' ? 'Show expected guests' : 'Show bookings'}</Button>
    </div>}
    {refreshed && <Notice tone="success" onDismiss={() => setRefreshed(false)}>Guest list refreshed.</Notice>}
    {error && !cancel && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
    {checked && <Notice tone="success" onDismiss={() => setChecked(undefined)}
      action={checked.attendanceId && <Button tone="secondary" size="sm" busy={busy} onClick={() => void undoArrival()}>Undo check-in</Button>}>{recent && attendee(recent.personId) + ' · '}{checked.message}</Notice>}
    {filtered.length === 0 && <div className="chms-empty-state">
      <strong>{!registrations.length ? 'No registrations yet' : !query && status === 'confirmed' ? 'Everyone on the confirmed list has arrived' : 'No matching registrations'}</strong>
      {registrations.length > 0 && <Button tone="quiet" onClick={() => { setQuery(''); setStatus('all') }}>Show every registration</Button>}
    </div>}
    {filtered.map(r => <article key={r.id} className={selected === r ? "ev-guest ev-selected" : "ev-guest"}
      ref={selected === r ? reviewCard : undefined} tabIndex={selected === r ? -1 : undefined}>
      {needsReview(r) ? <div className="ev-guest-name ev-review-party">
        <strong>Party of {r.count}</strong>
        <small>Registration {r.id}</small>
        {r.status !== 'cancelled' && <details>
          <summary>Review participants</summary>
          <p>We can’t verify everyone on this booking. Ask the parish office to check the participants and their invitations using the registration reference.</p>
          <Button size="sm" tone="secondary" disabled={busy} busy={refreshing} onClick={() => void refreshList(true)}>Refresh guest list</Button>
        </details>}
      </div> : <div className="ev-guest-name">
        {selected === r && <span role="status" className="ev-picked-note">{r.status === 'confirmed'
          ? 'Confirm the whole party is here' : r.status === 'waitlisted'
            ? 'Waitlist only · Check-in unavailable' : 'Selected booking'}</span>}
        <strong>{attendee(r.personId)}</strong>
        {r.count > 1 && <span>With {guests(r)}</span>}
        <small>{r.id} · {r.count} {r.count === 1 ? 'seat' : 'seats'}</small>
        {desk && r.paymentStatus === 'due' && <small>{usd(r.feeCents)} due · Simulation</small>}
      </div>}
      {!manager && openRegistration && needsReview(r) && ['confirmed','waitlisted'].includes(r.status) ? <StatusBadge tone="warning" label="Needs review"/> :
        (!desk || r.status !== 'confirmed') && <StatusBadge value={r.status} tone={r.status === 'checked_in' ? 'success' : undefined} />}
      {!desk && r.feeCents > 0 && <span>{usd(r.feeCents)} · {String(r.paymentStatus).replaceAll('_', ' ')}</span>}
      <div className="ev-guest-actions">
        {desk && open && r.status === 'confirmed' && !needsReview(r) && <Button busy={pending === r.id} disabled={busy || refreshing}
          aria-label={`Check in ${r.count} · ${attendee(r.personId)} · ${r.id}`} onClick={() => void process('checkIn', r)}>Check in {r.count}</Button>}
        {!desk && !needsReview(r) && r.paymentStatus === 'due' && ['confirmed', 'checked_in'].includes(r.status) &&
          <Button size="sm" tone="secondary" busy={pending === r.id} disabled={busy} onClick={() => void process('payRegistration', r)}>Simulate fee payment</Button>}
        {!desk && openRegistration && ['confirmed', 'waitlisted'].includes(r.status) &&
          <Button size="sm" tone="quiet" disabled={busy} onClick={() => { setError(''); setCancel(r) }}>Cancel registration</Button>}
      </div>
    </article>)}
    <ConfirmDialog open={Boolean(cancel)} title="Cancel this registration?" confirmLabel="Cancel registration" cancelLabel="Keep registration" busy={busy}
      description={cancel ? `${needsReview(cancel) ? 'Registration ' + cancel.id : attendee(cancel.personId)} · ${cancel.count} ${cancel.count === 1 ? 'seat' : 'seats'} for ${event.title}. Any simulated payment will be refunded and the waitlist reviewed.` : ''}
      error={cancel ? error : ''} onCancel={() => { setCancel(null); setError('') }} onConfirm={() => { if (cancel) return process('cancelRegistration', cancel) }} />
  </Panel>
}
