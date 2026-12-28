import { useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { DEMO_DATE, type ChmsRow } from '../core'
import { assignmentPath } from '../home/day'
import { clockText, dayText, shiftDay } from '../modules/event-calendar'
import { assignmentDates, MINISTRY_RECURRENCES, ministryEventDate } from '../modules/ministries'
import { Button, Field, Link, Notice, Panel } from '../ui'
import { mediumDate, personName, previewAssignments, teamPath, type MinistryDesk } from './desk'
import { regularAvailability } from './service'

const labels = { none: 'One assignment', weekly: 'Weekly', biweekly: 'Every two weeks', monthly: 'Monthly' }
const shortDate = (day: string) => dayText(day, { weekday: 'short', month: 'short', day: 'numeric' })

export function Planner({ desk, group, person = '' }: { desk: MinistryDesk; group: ChmsRow; person?: string }) {
  const { busy, command, refresh } = useChms()
  const [volunteer, setVolunteer] = useState(person)
  const [eventId, setEvent] = useState('')
  const [first, setFirst] = useState('')
  const [roleLabel, setRole] = useState('')
  const [recurrence, setRepeat] = useState('none')
  const [end, setEnd] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<{ row: ChmsRow; count: number; person: string }>()
  const receipt = useRef({ data: '', key: '' })
  const active = desk.volunteers.filter(row => row.ministryId === group.id && row.status === 'active')
  const selected = active.find(row => row.personId === volunteer)
  const event = desk.events.find(row => row.id === eventId)
  const eventDay = event ? ministryEventDate(event, desk.zone) : ''
  const preview = previewAssignments(desk, volunteer, event, first, recurrence, end)
  const valid = selected && event && roleLabel.trim() && preview.dates.length && !preview.conflicts.length && !preview.error
  const examples = [...new Set(desk.duties.filter(duty => duty.group.id === group.id).map(duty => duty.row.roleLabel))].slice(0, 3)
  function setOccurrence(date: string, repeat: string) {
    setFirst(date)
    setRepeat(repeat)
    // Start with four explicit dates. Use the service's month-end handling.
    setEnd(date.length === 10 && repeat !== 'none' && date <= '9999-08-01' ? assignmentDates(date, repeat, shiftDay(date, 120))[3] ?? date : '')
  }
  async function schedule() {
    if (!valid || busy || !selected) return
    const payload = { ministryId: group.id, eventId, personId: volunteer, date: first, roleLabel: roleLabel.trim(), recurrence, endDate: end }
    const data = JSON.stringify(payload)
    if (receipt.current.data !== data) receipt.current = { data, key: requestId() }
    setError('')
    try {
      const result = await command('ministries.assign', payload, receipt.current.key)
      if (result.record) setSaved({ row: result.record, count: result.ids?.length ?? 1, person: personName(desk.people.get(volunteer)) })
      setVolunteer('')
      receipt.current = { data: '', key: '' }
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this assignment.') }
  }
  return <Panel title="Schedule service" className="md-planner">
    {group.status !== 'active' ? <p>This ministry is inactive.</p> : !active.length ?
      <p><Link href={teamPath(group.id) + '/applications'}>Review applications</Link> to add a volunteer.</p> : !desk.events.length ?
      <p>No published dates available. <Link href="/events">View the parish calendar</Link></p> : <>
      {saved && <Notice tone="success" onDismiss={() => setSaved(undefined)}>
        {saved.count} {saved.count === 1 ? 'assignment' : 'assignments'} saved for {saved.person}. <Link href={assignmentPath(saved.row)}>View {saved.count === 1 ? 'assignment' : 'first date'} →</Link>
      </Notice>}
      <form className="md-form" onChange={() => { setError(''); setSaved(undefined) }} onSubmit={e => { e.preventDefault(); void schedule() }}>
        <Field label="Active roster volunteer" kind="select" required value={volunteer}
          options={active.map((row,index) => ({ value: row.personId, label: desk.people.has(row.personId) ?
            personName(desk.people.get(row.personId)) + ' (' + row.personId + ')' : 'Protected parish identity · Roster entry ' + (index + 1) }))}
          placeholder="Choose a volunteer" onChange={e => setVolunteer(e.target.value)}/>
        {selected ? <div className="md-availability"><strong>{selected.roleLabel}</strong><p>{regularAvailability(selected)}</p>
          {!desk.people.has(selected.personId) && <small>Confirm this volunteer with the parish office before assigning a date.</small>}</div> :
          <Link className="md-hint" href={teamPath(group.id) + '/volunteers'}>Find someone by role or availability →</Link>}
        <Field label="Shared parish event" kind="select" required value={eventId} placeholder="Choose a date and event"
          options={desk.events.map(item => ({
            value: item.id,
            label: shortDate(ministryEventDate(item, desk.zone)) + ' · ' + item.title + ' · ' + clockText(item.start, desk.zone) + (item.visibility === 'private' ? ' · Private' : ''),
          }))} onChange={e => {
            const next = desk.events.find(item => item.id === e.target.value)
            setEvent(e.target.value)
            setOccurrence(next ? ministryEventDate(next, desk.zone) : '', recurrence)
          }}/>
        {event?.visibility === 'private' && <small>Private event. The parish will verify the volunteer’s invitation when you save.</small>}
        <Field label="Service role" required value={roleLabel} maxLength={100} placeholder="What will they do?" onChange={e => setRole(e.target.value)}/>
        {examples.length > 0 && <div className="md-examples" role="group" aria-label="Recent service roles">
          {examples.map(label => <button key={label} type="button" aria-pressed={roleLabel === label}
            onClick={() => { setRole(label); setError(''); setSaved(undefined) }}>{label}</button>)}
        </div>}
        <Field label="First assignment date" type="date" min={DEMO_DATE} value={first} required disabled={!event}
          onChange={e => setOccurrence(e.target.value, recurrence)}/>
        {eventDay && first !== eventDay && <button className="chms-text-button md-hint" type="button"
          onClick={() => setOccurrence(eventDay, recurrence)}>Use event date · {mediumDate(eventDay)}</button>}
        <Field label="Assignment recurrence" kind="select" required value={recurrence}
          options={MINISTRY_RECURRENCES.map(value => ({ value, label: labels[value] }))}
          onChange={e => setOccurrence(first, e.target.value)}/>
        {recurrence !== 'none' && <Field label="Last possible occurrence" type="date" min={first || DEMO_DATE} required
          max={first.length === 10 && first <= '9998-12-29' ? shiftDay(first, 366) : undefined} value={end} onChange={e => setEnd(e.target.value)}
          help={recurrence === 'monthly' ? 'Shorter months use the final day of the month.' : 'Choose an end date within one year.'}/>}
        <div aria-live="polite">
          {preview.error && <Notice tone="warning">{preview.error}</Notice>}
          {!preview.error && preview.dates.length > 0 && <div className="md-preview">
            <strong>{preview.dates.length} {preview.dates.length === 1 ? 'assignment' : 'assignments'} · {dayText(first, {year:'numeric'})}</strong>
            <ul>{preview.dates.map(date => <li key={date} data-busy={preview.conflicts.some(({row}) => row.date === date)}>{shortDate(date)}
              {date.slice(0,4) !== first.slice(0,4) && ' ' + date.slice(0,4)}</li>)}</ul>
            {preview.dates.length > 1 && <small>Later dates create assignments only. Confirm each service time separately.</small>}
          </div>}
          {preview.conflicts.length > 0 && <Notice tone="warning" title="This volunteer already has a duty">
            Choose another person or shorten the series. Resolve all conflicts before saving any dates.
            {preview.conflicts.map(({row,group}) => <p key={row.id}>
              <Link href={assignmentPath(row)}>{mediumDate(row.date)} · {group.name} · {row.roleLabel} →</Link>
            </p>)}
          </Notice>}
        </div>
        {error && <Notice tone="danger" action={<Button tone="secondary" size="sm" onClick={() => void refresh().then(() => setError('')).catch(() => {})}>Refresh schedule</Button>}>{error}</Notice>}
        <Button type="submit" disabled={!valid} busy={busy}>Schedule assignments</Button>
        <small>Each date awaits a reply. The parish checks all teams for conflicts when you save. No messages are sent.</small>
      </form>
    </>}
  </Panel>
}
