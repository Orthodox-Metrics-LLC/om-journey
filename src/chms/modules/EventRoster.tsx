import { useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import { can, DEMO_NOW, decimal, safeCsv, type ChmsRow } from '../core'
import { Button, DownloadButton, Field, nameOf, Notice, Panel, StatusBadge, usd } from '../ui'
import { checkInOpen, matchesSearch } from './event-calendar'
import { ARRIVAL_REVIEW_MESSAGE } from './events'
import WalkInPicker, { type WalkIn } from './WalkInPicker'

type EventProps = { event: ChmsRow; registrations: ChmsRow[] }

export function RegistrationForm({ event, registrations, familyOnly = false, arrival, onDirtyChange }: EventProps & {
  familyOnly?: boolean; arrival?: WalkIn; onDirtyChange?: (dirty: boolean) => void
}) {
  const { context, state, command, busy, clearNotice } = useChms()
  const manager = !familyOnly && can(context, 'events.manage')
  const walkIn = manager && can(context, 'people.manage') ? arrival : undefined
  const retry = useRef({ signature: '', id: '' })
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const [primary, setPrimary] = useState(manager ? walkIn?.contact ?? '' : context.personId)
  const [others, setOthers] = useState<string[]>([])
  const initial = useRef(primary)
  const dirty = familyOnly && (initial.current !== primary || others.length > 0)
  useEffect(() => { onDirtyChange?.(dirty) }, [onDirtyChange, dirty])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const eligible = useMemo(() => state.collections.people.filter(person =>
    (manager || person.id === context.personId || Boolean(context.householdId && person.householdId === context.householdId)) &&
    !['inactive', 'transferred', 'deceased'].includes(person.status)),
    [state.collections.people, manager, context.personId, context.householdId])
  const enrolled = new Set(registrations.filter(r => r.status !== 'cancelled').flatMap(r => r.participantIds ?? [r.personId]))
  const person = eligible.find(p => p.id === primary && !enrolled.has(p.id))
  const household = state.collections.households.find(h => h.status === 'active' && h.id === person?.householdId && h.memberIds?.includes(person?.id))
  const family = household ? eligible.filter(p => p.householdId === household.id && household.memberIds.includes(p.id) && p.id !== primary) : []
  const party = person ? [person.id, ...others] : []
  const available = event.waitlisted ? 0 : Math.max(event.capacity - event.occupied, 0)
  const full = !available || party.length > available
  const amount = event.feeCents * party.length
  const options = walkIn ? [] : eligible.filter(p => !enrolled.has(p.id) && (!query || p.id === primary || matchesSearch(query, [nameOf(p), p.id])))
    .map(p => ({ value: p.id, label: nameOf(p) + (manager ? ` · ${p.id}` : '') }))
  function choose(id: string) {
    setPrimary(id); setOthers([]); setSaved(''); setError('')
  }
  return <Panel className={walkIn ? 'ev-walkin' : undefined} title={walkIn ? 'Register a walk-in' : manager ? 'Register attendees' : 'Register your family'}
    action={walkIn && <span className="chms-muted">{available
      ? available + (available === 1 ? ' seat left' : ' seats left') : 'Waitlist only'}</span>}>
    {saved && <Notice tone="success" onDismiss={() => setSaved('')}>{saved}</Notice>}
    {!walkIn && !eligible.some(p => !enrolled.has(p.id)) ? <p>Everyone eligible is already on the roster.</p> :
      <form className="chms-form" autoComplete="off" onSubmit={async e => {
        e.preventDefault()
        if (!person || busy) return
        setError(''); setSaved('')
        try {
          const payload = {
            eventId: event.id, personId: person.id, householdId: others.length ? household?.id : '',
            count: party.length, participantIds: party,
          }
          const signature = JSON.stringify(payload)
          if (signature !== retry.current.signature) retry.current = { signature, id: requestId() }
          const result = await command('events.register', payload, retry.current.id)
          retry.current.signature = ''
          if (!active.current) return
          clearNotice()
          if (walkIn && result.record) {
            walkIn.onBooked(result.record.id)
            return
          }
          setSaved(`${nameOf(person)} · ${result.message}`)
          initial.current = ''
          setPrimary(''); setOthers([]); setQuery('')
        } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not register this party.') }
      }}>
        <fieldset className="ev-party-fields" disabled={busy}>
          {walkIn ? <WalkInPicker flow={walkIn} people={eligible} households={state.collections.households}
            registrations={registrations} person={person} choose={choose} /> : <div className="chms-form-grid">
            {manager && <Field type="search" label="Find a parishioner" placeholder="Name or member ID" value={query}
              onChange={e => { setQuery(e.target.value); setPrimary(''); setOthers([]) }} />}
            <Field label="Primary attendee" required kind="select" options={options} placeholder={options.length ? 'Choose a person' : 'No matching people'} value={person?.id ?? ''}
              onChange={e => choose(e.target.value)} />
          </div>}
          {household && family.length > 0 && <fieldset className="ev-options">
            <legend>Who else is coming from {nameOf(household)}?</legend>
            <div>{family.map(member => <label key={member.id}>
              <input type="checkbox" value={member.id} checked={others.includes(member.id)} disabled={enrolled.has(member.id)}
                onChange={e => setOthers(e.target.checked ? [...others, member.id] : others.filter(id => id !== member.id))} />
              {nameOf(member)}{family.some(p => p.id !== member.id && nameOf(p) === nameOf(member)) && ' · ' + member.id}{enrolled.has(member.id) && ' · Already registered'}
            </label>)}</div>
          </fieldset>}
          {event.visibility === 'private' && <p className="chms-muted">Every attendee needs an invitation to this event.</p>}
          {full && (!walkIn || person) && <p className="chms-muted">Your party will stay together on the waitlist. Fees are deferred until confirmation.</p>}
          {error && <Notice tone="danger">{error}</Notice>}
          {(!walkIn || person) && <div className="ev-footer">
            <span aria-live="polite">{party.length ? `${party.length} ${party.length === 1 ? 'seat' : 'seats'} · ${amount ? usd(amount) + ' total (simulation)' : 'Free'}` : 'Choose the first person attending.'}</span>
            <Button type="submit" busy={busy} disabled={!person}>{full ? 'Join waitlist' : 'Confirm registration'}</Button>
          </div>}
        </fieldset>
      </form>}
  </Panel>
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
  const needsReview = (row: ChmsRow) => manager && (row.requiresParticipantReview === true || onHold.includes(row.id))
  const search = useRef<HTMLInputElement>(null)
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
    if (busy || pending || refreshing || (action === 'checkIn' && needsReview(registration))) return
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
      if (action === 'checkIn') {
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
      <DownloadButton filename={`${event.id}-registrations.csv`} content={exportRoster}>Export authorized roster</DownloadButton>}>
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
    {filtered.map(r => <article key={r.id} className={selected === r ? "ev-guest ev-selected" : "ev-guest"}>
      {needsReview(r) ? <div className="ev-guest-name ev-review-party">
        <strong>Party of {r.count}</strong>
        <small>Registration {r.id}</small>
        <details>
          <summary>Review participants</summary>
          <p>We can’t verify everyone on this booking. Ask the parish office to check the participants and their invitations using the registration reference.</p>
          <Button size="sm" tone="secondary" disabled={busy} busy={refreshing} onClick={() => void refreshList(true)}>Refresh guest list</Button>
        </details>
      </div> : <div className="ev-guest-name">
        {selected === r && <span role="status" className="ev-picked-note">{r.status === 'confirmed'
          ? 'Confirm the whole party is here' : r.status === 'waitlisted'
            ? 'Waitlist only · Check-in unavailable' : 'Selected booking'}</span>}
        <strong>{attendee(r.personId)}</strong>
        {r.count > 1 && <span>With {guests(r)}</span>}
        <small>{r.id} · {r.count} {r.count === 1 ? 'seat' : 'seats'}</small>
        {desk && r.paymentStatus === 'due' && <small>{usd(r.feeCents)} due · Simulation</small>}
      </div>}
      {(!desk || r.status !== 'confirmed') && <StatusBadge value={r.status} tone={r.status === 'checked_in' ? 'success' : undefined} />}
      {!desk && r.feeCents > 0 && <span>{usd(r.feeCents)} · {String(r.paymentStatus).replaceAll('_', ' ')}</span>}
      <div className="ev-guest-actions">
        {desk && open && r.status === 'confirmed' && !needsReview(r) && <Button busy={pending === r.id} disabled={busy || refreshing}
          aria-label={`Check in ${attendee(r.personId)}, party of ${r.count} · ${r.id}`} onClick={() => void process('checkIn', r)}>Check in {r.count}</Button>}
        {!desk && r.paymentStatus === 'due' && ['confirmed', 'checked_in'].includes(r.status) &&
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
