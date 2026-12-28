import { useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { useChms } from '../api'
import { can, DEMO_NOW, decimal, safeCsv, type ChmsRow } from '../core'
import { Button, DownloadButton, Field, nameOf, Notice, Panel, StatusBadge, usd } from '../ui'
import { checkInOpen, matchesSearch } from './event-calendar'

type EventProps = { event: ChmsRow; registrations: ChmsRow[] }

export function RegistrationForm({ event, registrations, familyOnly = false }: EventProps & { familyOnly?: boolean }) {
  const { context, state, command, busy, clearNotice } = useChms()
  const manager = !familyOnly && can(context, 'events.manage')
  const [primary, setPrimary] = useState(manager ? '' : context.personId)
  const [others, setOthers] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const eligible = state.collections.people.filter(person =>
    (manager || person.id === context.personId || Boolean(context.householdId && person.householdId === context.householdId)) &&
    !['inactive', 'transferred', 'deceased'].includes(person.status))
  const enrolled = new Set(registrations.filter(r => r.status !== 'cancelled').flatMap(r => r.participantIds ?? [r.personId]))
  const person = eligible.find(p => p.id === primary && !enrolled.has(p.id))
  const household = state.collections.households.find(h => h.status === 'active' && h.id === person?.householdId)
  const family = household ? eligible.filter(p => p.householdId === household.id && p.id !== primary) : []
  const party = person ? [person.id, ...others] : []
  const full = Boolean(event.waitlisted || party.length + event.occupied > event.capacity)
  const amount = event.feeCents * party.length
  const options = eligible.filter(p => !enrolled.has(p.id) && (!query || p.id === primary || matchesSearch(query, [nameOf(p), p.id])))
    .map(p => ({ value: p.id, label: nameOf(p) + (manager ? ` · ${p.id}` : '') }))
  return <Panel title={manager ? 'Register attendees' : 'Register your family'}>
    {saved && <Notice tone="success" onDismiss={() => setSaved('')}>{saved}</Notice>}
    {!eligible.some(p => !enrolled.has(p.id)) ? <p>Everyone eligible is already on the roster.</p> :
      <form className="chms-form" onSubmit={async e => {
        e.preventDefault()
        if (!person || busy) return
        setError(''); setSaved('')
        try {
          const result = await command('events.register', {
            eventId: event.id, personId: person.id, householdId: others.length ? household?.id : '',
            count: party.length, participantIds: party,
          })
          clearNotice()
          setSaved(`${nameOf(person)} · ${result.message}`)
          setPrimary(''); setOthers([]); setQuery('')
        } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not register this party.') }
      }}>
        <div className="chms-form-grid">
          {manager && <Field type="search" label="Find a parishioner" placeholder="Name or member ID" value={query}
            onChange={e => { setQuery(e.target.value); setPrimary(''); setOthers([]) }} />}
          <Field label="Primary attendee" required kind="select" options={options} placeholder={options.length ? 'Choose a person' : 'No matching people'} value={person?.id ?? ''}
            onChange={e => { setPrimary(e.target.value); setOthers([]); setSaved(''); setError('') }} />
        </div>
        {household && family.length > 0 && <fieldset className="ev-options">
          <legend>Who else is coming from {nameOf(household)}?</legend>
          <div>{family.map(member => <label key={member.id}>
            <input type="checkbox" value={member.id} checked={others.includes(member.id)} disabled={enrolled.has(member.id)}
              onChange={e => setOthers(e.target.checked ? [...others, member.id] : others.filter(id => id !== member.id))} />
            {nameOf(member)}{family.some(p => p.id !== member.id && nameOf(p) === nameOf(member)) && ' · ' + member.id}{enrolled.has(member.id) && ' · Already registered'}
          </label>)}</div>
        </fieldset>}
        {event.visibility === 'private' && <p className="chms-muted">Every attendee needs an invitation to this event.</p>}
        {full && <p className="chms-muted">Your party will stay together on the waitlist. Fees are deferred until confirmation.</p>}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="ev-footer">
          <span aria-live="polite">{party.length ? `${party.length} ${party.length === 1 ? 'seat' : 'seats'} · ${amount ? usd(amount) + ' total (simulation)' : 'Free'}` : 'Choose the first person attending.'}</span>
          <Button type="submit" busy={busy} disabled={!person}>{full ? 'Join waitlist' : 'Confirm registration'}</Button>
        </div>
      </form>}
  </Panel>
}

export function EventRoster({ event, registrations, desk = false, onRegister }: EventProps & { desk?: boolean; onRegister?: () => void }) {
  const { context, state, command, busy, clearNotice } = useChms()
  const manager = can(context, 'events.manage')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState(desk ? 'confirmed' : 'all')
  const [cancel, setCancel] = useState<ChmsRow | null>(null)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [checked, setChecked] = useState<{ message: string; attendanceId?: string }>()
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
  const filtered = registrations.filter(r => (status === 'all' || status === r.status) &&
    matchesSearch(query, [r.id, families.get(r.householdId) ?? '', ...participants(r).map(attendee)]))
  const remaining = event.occupied - event.checkedIn
  const process = async (action: 'checkIn' | 'payRegistration' | 'cancelRegistration', registration: ChmsRow) => {
    if (busy || pending) return
    setError(''); setChecked(undefined); setPending(registration.id)
    try {
      const result = action === 'cancelRegistration'
        ? await command('events.cancelRegistration', {id:registration.id})
        : action === 'checkIn'
          ? await command('events.checkIn', {registrationId:registration.id})
          : await command('events.payRegistration', {registrationId:registration.id})
      if (action === 'checkIn') {
        clearNotice()
        setChecked({ message: `${attendee(registration.personId)} · ${result.message}`, attendanceId: result.alreadyPresent ? undefined : result.record?.id })
        setQuery('')
        search.current?.focus()
      }
      setCancel(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update the registration.') }
    finally { setPending('') }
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
  const exportRoster = () => safeCsv([['Registration', 'Person ID', 'Household ID', 'Attendee IDs', 'Count', 'Status', 'Fee USD', 'Payment'],
    ...registrations.map(r => [r.id, r.personId, r.householdId, participants(r).join(';'), r.count, r.status, decimal(r.feeCents), r.paymentStatus])])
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
          onChange={e => { setQuery(e.target.value) }} />
        <select aria-label="Guest status" className="omj-field__control" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="all">All registrations</option><option value="confirmed">To arrive</option><option value="checked_in">Checked in</option>
          <option value="waitlisted">Waitlist</option><option value="cancelled">Cancelled</option>
        </select>
      </div>
      {query && <span className="chms-muted" aria-live="polite">{filtered.length} matching {filtered.length === 1 ? 'registration' : 'registrations'}</span>}
    </>}
    {error && !cancel && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
    {checked && <Notice tone="success" onDismiss={() => setChecked(undefined)}
      action={checked.attendanceId && <Button tone="secondary" size="sm" busy={busy} onClick={() => void undoArrival()}>Undo check-in</Button>}>{checked.message}</Notice>}
    {filtered.length === 0 && <div className="chms-empty-state">
      <strong>{!registrations.length ? 'No registrations yet' : !query && status === 'confirmed' ? 'Everyone on the confirmed list has arrived' : 'No matching registrations'}</strong>
      {registrations.length > 0 && <Button tone="quiet" onClick={() => { setQuery(''); setStatus('all') }}>Show every registration</Button>}
    </div>}
    {filtered.map(r => <article key={r.id} className="ev-guest">
      <div className="ev-guest-name">
        <strong>{attendee(r.personId)}</strong>
        {r.count > 1 && <span>With {guests(r)}</span>}
        <small>{r.id} · {r.count} {r.count === 1 ? 'seat' : 'seats'}</small>
      </div>
      {(!desk || r.status !== 'confirmed') && <StatusBadge value={r.status} tone={r.status === 'checked_in' ? 'success' : undefined} />}
      {!desk && r.feeCents > 0 && <span>{usd(r.feeCents)} · {String(r.paymentStatus).replaceAll('_', ' ')}</span>}
      <div className="ev-guest-actions">
        {desk && open && r.status === 'confirmed' && <Button busy={pending === r.id} disabled={busy}
          aria-label={`Check in ${attendee(r.personId)}, party of ${r.count} · ${r.id}`} onClick={() => void process('checkIn', r)}>Check in {r.count}</Button>}
        {!desk && r.paymentStatus === 'due' && ['confirmed', 'checked_in'].includes(r.status) &&
          <Button size="sm" tone="secondary" busy={pending === r.id} disabled={busy} onClick={() => void process('payRegistration', r)}>Simulate fee payment</Button>}
        {!desk && openRegistration && ['confirmed', 'waitlisted'].includes(r.status) &&
          <Button size="sm" tone="quiet" disabled={busy} onClick={() => { setError(''); setCancel(r) }}>Cancel registration</Button>}
      </div>
    </article>)}
    <ConfirmDialog open={Boolean(cancel)} title="Cancel this registration?" confirmLabel="Cancel registration" cancelLabel="Keep registration" busy={busy}
      description={cancel ? `${attendee(cancel.personId)} · ${cancel.count} ${cancel.count === 1 ? 'seat' : 'seats'} for ${event.title}. Any simulated payment will be refunded and the waitlist reviewed.` : ''}
      error={error} onCancel={() => { setCancel(null); setError('') }} onConfirm={() => { if (cancel) return process('cancelRegistration', cancel) }} />
  </Panel>
}
