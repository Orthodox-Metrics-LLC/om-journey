import { useEffect, useRef, useState } from 'react'
import { assignmentPath } from '../home/day'
import { useChms } from '../api'
import { DEMO_NOW, ROLE_IDS, ROLE_LABELS, type ChmsRow } from '../core'
import { ActionForm, Button, DataTable, Field, go, Link, nameOf, Notice, PageHeader, Panel, PersonName, StatusBadge } from '../ui'
import { dateInTimeZone, formatParishDate } from '../../domain/dates'
import { currentOperationsCatalog } from './events'
import { matchesSearch, parishInput, parishInstant, reservedResources, shiftDay } from './event-calendar'

type Option = { value: string; label: string; disabled?: boolean }

function useResourceChoices() {
  const { state, context } = useChms()
  const catalog = currentOperationsCatalog(state)
  const choices = (kind: keyof typeof catalog) => catalog[kind]
    .filter(item => item.tenantId === context.tenantId && item.status === 'active')
    .map(item => ({ value: item.id, label: item.name }))
  const name = (kind: keyof typeof catalog, id: string) => catalog[kind].find(item => item.tenantId === context.tenantId && item.id === id)?.name
  return { rooms: choices('facilities'), equipment: choices('assets'), vendors: choices('vendors'), name }
}

function ChoiceGroup({ title, options, selected, onChange, searchable = false }: {
  title: string; options: Option[]; selected: string[]; onChange: (next: string[]) => void; searchable?: boolean
}) {
  const [query, setQuery] = useState('')
  const visible = options.filter(o => selected.includes(o.value) || !searchable || matchesSearch(query, [o.label, o.value]))
  const shown = searchable ? [...visible.filter(o => selected.includes(o.value)), ...visible.filter(o => !selected.includes(o.value)).slice(0, 8)] : visible
  return <fieldset className="ev-options">
    <legend>{title} · {selected.length} selected</legend>
    {searchable && <Field type="search" label={`Find ${title.toLowerCase()}`} placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} />}
    <div className="ev-choices">{shown.map(o => <label key={o.value}>
      <input type="checkbox" value={o.value} checked={selected.includes(o.value)} disabled={o.disabled && !selected.includes(o.value)}
        onChange={e => onChange(e.target.checked ? [...selected, o.value] : selected.filter(id => id !== o.value))} />
      <span>{o.label}{o.disabled && ' · Reserved'}</span>
    </label>)}</div>
    {visible.length > shown.length && <small>{visible.length - shown.length} more results. Narrow the search above.</small>}
    {visible.length === 0 && <small>No matches in your parish view.</small>}
  </fieldset>
}

function inspectPeriod(start: string, end: string, zone: string) {
  try {
    const from = parishInstant(start, zone), to = parishInstant(end, zone)
    const duration = Date.parse(to) - Date.parse(from)
    if (duration <= 0) throw new Error('Choose an end time after the start.')
    if (duration > 31 * 86400000) throw new Error('One event can last up to 31 days.')
    if (Date.parse(to) <= Date.parse(DEMO_NOW)) throw new Error('Choose a time that has not already ended on the demo clock.')
    return { from, to, error: '' }
  } catch (reason) { return { from: '', to: '', error: reason instanceof Error ? reason.message : 'Check the times.' } }
}

export function NewEvent({ day }: { day: string }) {
  const { state, command, busy } = useChms()
  const zone = state.settings.timezone
  const now = parishInput(DEMO_NOW, zone)
  const today = now.slice(0, 10), nextHour = Number(now.slice(11, 13)) + 1
  const initial = day > today ? day : day === today && nextHour <= 21 ? today : shiftDay(today, 1)
  const hour = initial === today ? Math.max(nextHour, 9) : 9
  const initialTime = (n: number) => initial + 'T' + String(n).padStart(2, '0') + ':00'
  const [start, setStart] = useState(initialTime(hour))
  const [end, setEnd] = useState(initialTime(hour + 2))
  const [facility, setFacility] = useState('')
  const [assets, setAssets] = useState<string[]>([])
  const [error, setError] = useState('')
  const draft = useRef({ dirty: false, saving: false })
  useEffect(() => {
    const leave = (event: Event) => {
      if (draft.current.saving || (draft.current.dirty && !window.confirm('Discard this unsaved event?'))) event.preventDefault()
    }
    const unload = (event: BeforeUnloadEvent) => {
      if (draft.current.dirty || draft.current.saving) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', leave)
      window.removeEventListener('beforeunload', unload)
    }
  }, [])
  const { rooms, vendors, equipment } = useResourceChoices()
  const { from, to, error: periodError } = inspectPeriod(start, end, zone)
  const reserved = reservedResources(state.collections.reservations, from, to)
  const conflicts = [...rooms.filter(r => facility === r.value && reserved.facilities.has(r.value)),
    ...equipment.filter(r => assets.includes(r.value) && reserved.equipment.has(r.value))]
  const unavailable = Boolean(periodError || conflicts.length)
  return <>
    <PageHeader title="Create event" subtitle="Saving a draft reserves the room and equipment. Publish when you’re ready for registrations."
      secondaryActions={<Button tone="secondary" onClick={() => go('/events')}>Back to calendar</Button>} />
    <form className="chms-form" onChange={() => { draft.current.dirty = true; setError('') }} onSubmit={async e => {
      e.preventDefault()
      if (busy || unavailable || draft.current.saving) return
      draft.current.saving = true
      setError('')
      const fields = Object.fromEntries(new FormData(e.currentTarget))
      try {
        const result = await command('events.create', { ...fields, start: from, end: to, assetIds: assets, facilityId: facility })
        draft.current = { dirty: false, saving: false }
        if (result.record) go(`/events/${result.record.id}`)
      } catch (reason) {
        draft.current.saving = false
        setError(reason instanceof Error ? reason.message : 'Could not create the event.')
      }
    }}>
      <Panel title="What’s happening?">
        <div className="chms-form-grid">
          <Field label="Event title" name="title" placeholder="e.g. Sunday coffee hour" required className="chms-field-wide" />
          <Field label="Event type" kind="select" name="type" options={[{ value: 'liturgical', label: 'Liturgical' }, { value: 'community', label: 'Community' }]} />
          <Field label="Visibility" kind="select" name="visibility" options={[{ value: 'public', label: 'Public parish event' }, { value: 'private', label: 'Private · invite only' }]} />
          <Field label="Description" name="description" kind="textarea" rows={3} className="chms-field-wide" />
        </div>
      </Panel>
      <Panel title="Time & place" action={<span className="chms-muted">Parish time · {zone.replaceAll('_', ' ')}</span>}>
        <div className="chms-form-grid">
          <Field label="Start" type="datetime-local" required value={start} onChange={e => {
            const next = e.target.value
            if (next && start.slice(0, 10) === end.slice(0, 10)) setEnd(next.slice(0, 10) + end.slice(10))
            setStart(next)
          }} />
          <Field label="End" type="datetime-local" required value={end} onChange={e => setEnd(e.target.value)} />
          <Field label="Primary facility" kind="select" placeholder="Choose a facility" required value={facility} onChange={e => setFacility(e.target.value)}
            options={rooms.map(r => reserved.facilities.has(r.value) ? { ...r, disabled: true, label: r.label + ' · Reserved' } : r)} />
          <Field label="Recurrence" kind="select" name="recurrence" options={[{ value: 'none', label: 'One occurrence' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]}
            help="Schedule each additional date after reviewing this one." />
        </div>
        {periodError && <Notice tone="warning">{periodError}</Notice>}
        <ChoiceGroup title="Equipment" selected={assets} onChange={setAssets} options={equipment.map(a => ({ ...a, disabled: reserved.equipment.has(a.value) }))} />
        {!periodError && facility && <Notice tone={conflicts.length ? 'warning' : 'success'}>
          {conflicts.length ? `Already reserved at this time · ${conflicts.map(c => c.label).join(', ')}. Change the time or your selection.` :
            'The selected resources are available. We’ll check again when you save.'}
        </Notice>}
      </Panel>
      <Panel title="Registration & support">
        <div className="chms-form-grid">
          <Field label="Maximum attendees" name="capacity" type="number" min={1} max={10000} required defaultValue="100" />
          <Field label="Fee per attendee (USD, simulation)" name="fee" type="number" min={0} step="0.01" defaultValue="0.00" required />
          <Field label="Vendor (optional)" name="vendorId" kind="select" placeholder="No vendor" options={vendors} />
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="ev-footer">
          <span>{unavailable ? 'Resolve the time or reservation conflict above.' : 'Private invitations can be added to the draft.'}</span>
          <Button type="submit" busy={busy} disabled={unavailable}>Save event draft</Button>
        </div>
      </Panel>
    </form>
  </>
}

export function EventPreparation({ event }: { event: ChmsRow }) {
  const { state, command } = useChms()
  const zone = state.settings.timezone
  const { rooms, equipment, name } = useResourceChoices()
  const reservations = state.collections.reservations.filter(r => r.eventId === event.id)
  const assignments = state.collections.assignments.filter(a => a.eventId === event.id)
  const pending = assignments.filter(a => a.status === 'pending').length
  const active = reservations.filter(r => r.status === 'active')
  return <>
    <Panel title="Volunteer team" action={<Link href="/ministries">View ministries →</Link>}>
      <p className="chms-muted">{assignments.filter(a => a.status === 'accepted').length} accepted · {pending} awaiting a reply</p>
      {assignments.length === 0 ? <p>No assignments are visible here. Choose {event.title} when scheduling a volunteer in Ministries.</p> :
        assignments.map(a => <div className="ev-assignment" key={a.id}>
          <span><strong><PersonName id={a.personId} /></strong> · {a.roleLabel}</span>
          <span>{formatParishDate(a.date, zone, 'date')}</span>
          {a.date !== dateInTimeZone(event.start, zone) && <StatusBadge label="Review date mismatch" tone="warning" />}
          <StatusBadge value={a.status} />
          {a.ministryId && <Link href={assignmentPath(a)}>{['declined', 'substitute_requested'].includes(a.status) ? 'Review cover' : 'View assignment'} →</Link>}
        </div>)}
    </Panel>
    <Panel title="Room & equipment" action={<span className="chms-muted">{active.length} reservations</span>}>
      {event.vendorId && <p>Vendor · {name('vendors', event.vendorId)}</p>}
      {reservations.map(r => <div key={r.id} className="ev-assignment">
        <strong>{[name('facilities', r.facilityId), name('assets', r.assetId)].filter(Boolean).join(' · ')}</strong>
        <span>{formatParishDate(r.start, zone)} – {formatParishDate(r.end, zone)}</span>
        <StatusBadge value={r.status} />
      </div>)}
      {event.end > DEMO_NOW && <details className="ev-details"><summary>Reserve more resources</summary>
        <p className="chms-muted">Choose a facility, equipment or both. Reservations cover the full inventory item.</p>
        <ActionForm submitLabel="Save reservation" fields={[
          { key: 'facilityId', label: 'Facility (optional)', options: [{ value: '', label: 'No facility' }, ...rooms] },
          { key: 'assetId', label: 'Equipment (optional)', options: [{ value: '', label: 'No equipment' }, ...equipment] },
          { key: 'start', label: 'Start (parish time)', type: 'datetime-local', defaultValue: parishInput(event.start, zone), required: true },
          { key: 'end', label: 'End (parish time)', type: 'datetime-local', defaultValue: parishInput(event.end, zone), required: true },
        ]} onSubmit={values => command('events.reserve', { ...values, eventId: event.id, start: parishInstant(values.start, zone), end: parishInstant(values.end, zone) })} />
      </details>}
    </Panel>
  </>
}

const channels = [{ value: 'in_app', label: 'In app' }, { value: 'email', label: 'Email' }, { value: 'sms', label: 'Text message' }]

export function EventInvitations({ event }: { event: ChmsRow }) {
  const { context, state, command, busy } = useChms()
  const [people, setPeople] = useState<string[]>([])
  const [families, setFamilies] = useState<string[]>([])
  const [roles, setRoles] = useState<string[]>(event.allowedRoles ?? [])
  const [ministries, setMinistries] = useState<string[]>(event.ministryIds ?? [])
  const [channel, setChannel] = useState('in_app')
  const [error, setError] = useState('')
  const personOptions = state.collections.people.filter(p => !['inactive', 'deceased', 'transferred'].includes(p.status))
    .map(p => ({ value: p.id, label: `${nameOf(p)} · ${p.id}` }))
  const familyOptions = state.collections.households.filter(h => h.status === 'active').map(h => ({ value: h.id, label: nameOf(h) }))
  const submit = async (action: 'invite' | 'setScope') => {
    setError('')
    try {
      if (action === 'invite') {
        await command('events.invite', { eventId: event.id, personIds: people, householdIds: families, channel })
        setPeople([]); setFamilies([])
      } else await command('events.setScope', { eventId: event.id, allowedRoles: roles, ministryIds: ministries })
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save invitations.') }
  }
  return <>
    <Panel title="Invite people & families">
      <p className="chms-muted">Invitations are saved locally. Email and text simulations respect consent. No notifications are sent.</p>
      {event.visibility === 'private' && <p>Named invitations grant access once this event is published.</p>}
      <form className="chms-form" onSubmit={e => { e.preventDefault(); void submit('invite') }}>
        <ChoiceGroup title="People" selected={people} onChange={setPeople} options={personOptions} searchable />
        {familyOptions.length > 0 && <ChoiceGroup title="Households" selected={families} onChange={setFamilies} options={familyOptions} searchable />}
        <Field label="Delivery simulation" kind="select" value={channel} options={channels} onChange={e => setChannel(e.target.value)} />
        <div className="chms-form-actions"><Button type="submit" disabled={!people.length && !families.length} busy={busy}>Save invitation & simulate notification</Button></div>
      </form>
      {error && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
    </Panel>
    {event.visibility === 'private' && <Panel title="Other people with access">
      <p className="chms-muted">Any selected role or active ministry grants access. Clearing these choices keeps named invitations.</p>
      <ChoiceGroup title="Parish roles" selected={roles} onChange={setRoles} options={ROLE_IDS.map(value => ({ value, label: ROLE_LABELS[value] }))} />
      <ChoiceGroup title="Ministries" selected={ministries} onChange={setMinistries} options={state.collections.ministries.filter(m => m.status === 'active').map(m => ({ value: m.id, label: nameOf(m) }))} />
      <Button tone="secondary" busy={busy} onClick={() => void submit('setScope')}>Save private audience</Button>
    </Panel>}
    {event.status === 'published' && <Panel title="Remind confirmed attendees">
      <ActionForm action="events.remind" initialValues={{ eventId: event.id }} submitLabel="Simulate reminder" fields={[{ key: 'channel', label: 'Reminder simulation', options: channels, defaultValue: 'in_app' }]} />
    </Panel>}
    <Panel title="Invitation & reminder history">
      <DataTable rows={(event.deliveryHistory ?? []).map((r: ChmsRow, i: number) => ({ ...r, id: `delivery-${i}`, tenantId: context.tenantId }))}
        empty="No simulations recorded."
        columns={[{ key: 'personId', label: 'Recipient', render: r => <PersonName id={r.personId} /> }, { key: 'purpose', label: 'Purpose' },
          { key: 'channel', label: 'Channel' }, { key: 'status', label: 'Result', render: r => <StatusBadge value={r.status} /> }]} />
    </Panel>
  </>
}
