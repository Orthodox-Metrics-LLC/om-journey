import { useId, useMemo, useState } from 'react'
import CalendarSwitch from '../member/CalendarSwitch'
import { MemberHeader } from '../member/MemberHome'
import { portalIdentity } from './portal'
import { MemberEventLink, useEventReturn } from '../member/EventBreadcrumb'
import type { ChmsRow } from '../core'
import { useChms } from '../api'
import { can, DEMO_NOW } from '../core'
import { Button, go, Link, PageHeader, StatusBadge } from '../ui'
import CalendarExport from '../calendar-export/CalendarExport'
import './calendar-agenda.css'
import { dateInTimeZone } from '../../domain/dates'
import { currentOperationsCatalog } from './events'
import { calendarRange, checkInOpen, clockText, dayText, eventSpan, matchesSearch, shiftDay, shiftMonth, type CalendarView } from './event-calendar'

export type CalendarFilters = { day: string; view: CalendarView; query: string; period: string; type: string }

export function defaultCalendar(timezone: string): CalendarFilters {
  return { day: dateInTimeZone(DEMO_NOW, timezone), view: 'week', query: '', period: 'all', type: 'all' }
}

function describeDay(day: string) {
  return dayText(day, { weekday: 'long', month: 'long', day: 'numeric' })
}

function rangeHeading({ day, view }: CalendarFilters) {
  if (view === 'all') return 'All dates'
  if (view === 'day') return describeDay(day) + ', ' + day.slice(0, 4)
  if (view === 'month') return dayText(day, { month: 'long', year: 'numeric' })
  const { start, end } = calendarRange(day, view)!
  const format = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return format.formatRange(new Date(start), new Date(end))
}

function CalendarStrip({ filters, entries, today, onPick }: {
  filters: CalendarFilters; entries: { first: string; last: string; event: ChmsRow }[]; today: string; onPick: (day: string) => void
}) {
  const { day, view } = filters
  if (view === 'all') return null
  const month = view === 'month'
  const range = calendarRange(day, month ? 'month' : 'week')!
  const start = month ? calendarRange(range.start, 'week')!.start : range.start
  const end = month ? calendarRange(range.end, 'week')!.end : range.end
  const days = Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / 86400000 }, (_, i) => shiftDay(start, i))
  return <div className={month ? 'ev-days ev-month' : 'ev-days'} aria-label={month ? 'Month calendar' : 'Week calendar'} role="group">
    {month && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => <span className="ev-weekday" key={name}>{name}</span>)}
    {days.map(date => {
      const matches = entries.filter(e => e.first <= date && e.last >= date)
      const weekday = dayText(date, { weekday: 'short' })
      return <button key={date} type="button" onClick={() => onPick(date)}
        data-adjacent={month && (date < range.start || date > range.end)}
        title={dayText(date,{dateStyle:'full'})}
        aria-label={`${month ? describeDay(date) : weekday + ' ' + Number(date.slice(-2)) + ' ' + dayText(date,{month:'long',year:'numeric'})}, ${matches.length} ${matches.length === 1 ? 'event' : 'events'}`}
        aria-current={date === today ? 'date' : undefined} aria-pressed={day === date && view === 'day'}>
        {!month && <span>{weekday}{' '}</span>}
        <strong>{Number(date.slice(8))}</strong>
        <span className="ev-dots" aria-hidden="true">{matches.slice(0, 3).map(({ event }) => <i key={event.id} data-kind={event.type} />)}</span>
        {month && matches[0] && <span className="ev-cell-text">{matches[0].event.title}{matches.length > 1 && ` +${matches.length - 1}`}</span>}
      </button>
    })}
  </div>
}

function underway(event:ChmsRow) {
  return event.status === 'published' && Date.parse(event.start) <= Date.parse(DEMO_NOW) && Date.parse(event.end) > Date.parse(DEMO_NOW)
}

function NowAtParish({event,location}:{event:ChmsRow;location:string}) {
  const {state} = useChms()
  const zone = state.settings.timezone
  const first = dateInTimeZone(event.start,zone)
  const last = dateInTimeZone(event.end,zone)
  const attendees = event.occupied
  return <article className="ev-now">
    <div>
      <span className="ev-on"><i aria-hidden="true"/>In progress{event.visibility === 'private' && ' · Private'}</span>
      <h2><Link href={'/events/'+event.id}>{event.title}</Link></h2>
      <div className="ev-place">{location} · <time dateTime={event.start}>{clockText(event.start,zone)}</time> – {' '}
        <time dateTime={event.end}>{first !== last && dayText(last,{month:'short',day:'numeric'})+' '}{clockText(event.end,zone)}</time>
      </div>
    </div>
    <div className="ev-arrived">
      {attendees ? <><span><b>{event.checkedIn} of {attendees}</b> checked in</span>
        <progress aria-label="Guests checked in" value={event.checkedIn} max={attendees}/>
      </> : <span>No bookings yet</span>}
      {event.waitlisted > 0 && <span>{event.waitlisted} waiting</span>}
    </div>
    <Button className="ev-now-open" onClick={() => go('/events/'+event.id+'/check-in')}>Open check-in</Button>
  </article>
}

function AgendaRow({ event, location, expanded }: { event: ChmsRow; location: string; expanded: boolean }) {
  const { state, context } = useChms()
  const zone = state.settings.timezone
  const manager = can(context, 'events.manage')
  const ongoing = underway(event)
  const sameDate = dateInTimeZone(event.start, zone) === dateInTimeZone(event.end, zone)
  const self = !manager && state.collections.registrations.find(r => r.eventId === event.id && r.status !== 'cancelled')
  const openEvent = (part:'title'|'open', children:React.ReactNode) => context.role === 'parishioner'
    ? <MemberEventLink eventId={event.id} agenda={part} expanded={expanded} className={'ev-' + part}>{children}</MemberEventLink>
    : <Link className={'ev-' + part} href={`/events/${event.id}`}>{children}</Link>
  return <article className="ev-row" data-live={ongoing} data-kind={event.type}>
    <div className="ev-hours">
      <time dateTime={event.start}>{clockText(event.start, zone)}</time>
      <time dateTime={event.end}>{!sameDate && dayText(dateInTimeZone(event.end, zone), { month: 'short', day: 'numeric' }) + ' '}{clockText(event.end, zone)}</time>
    </div>
    <div className="ev-row-main">
      {openEvent('title',event.title)}
      <span>{location} · {event.type === 'liturgical' ? 'Liturgical' : 'Community'}{event.visibility === 'private' && ' · Private'}{event.recurrence?.frequency === 'weekly' && ' · Weekly'}</span>
    </div>
    <div className="ev-row-meta">
      {event.status === 'draft' ? <StatusBadge value="draft" /> : self ? <StatusBadge value={self.status} /> : <span>{event.occupied} / {event.capacity} seats</span>}
      {event.waitlisted > 0 && <span>{event.waitlisted} waiting</span>}
      {ongoing && <strong>In progress</strong>}
    </div>
    {manager && checkInOpen(event) ? <Button className="ev-live-button" onClick={() => go(`/events/${event.id}/check-in`)}>Open check-in</Button> :
      openEvent('open',<><span className="omj-sr-only">Open {event.title}</span><span aria-hidden="true">›</span></>)}
  </article>
}

export default function EventCalendar({ filters, onChange }: { filters: CalendarFilters; onChange: (filters: CalendarFilters) => void }) {
  const { state, context } = useChms()
  const [exporting,showExport] = useState(false)
  const origin = useEventReturn()
  const [advanced,expand] = useState(!!origin?.agenda && !!origin.expanded)
  const filterId = useId()
  const manager = can(context, 'events.manage')
  const { day, view, query, period, type } = filters
  const timezone = state.settings.timezone
  const { facilities } = useMemo(() => currentOperationsCatalog({ settings: state.settings }), [state.settings])
  const schedule = useMemo(() => {
    const names = new Map(facilities.filter(f => f.tenantId === context.tenantId).map(f => [f.id, f.name]))
    return state.collections.events.map(event => ({ event, location: names.get(event.facilityId) ?? 'Parish venue', ...eventSpan(event, timezone) }))
      .sort((a, b) => Date.parse(a.event.start) - Date.parse(b.event.start))
  }, [state.collections.events, facilities, context.tenantId, timezone])
  const update = (updates: Partial<CalendarFilters>) => onChange({ ...filters, ...updates })
  const changePage = (step: number) => update({ day: view === 'month' ? shiftMonth(day, step) : shiftDay(day, (view === 'week' ? 7 : 1) * step) })
  const defaults = defaultCalendar(timezone)
  const range = calendarRange(day, view)
  const entries = schedule
    .filter(({ event, location }) => matchesSearch(query, [event.title, event.type, event.visibility, event.status, location]) &&
      (period === 'all' || (period === 'past') === (Date.parse(event.end) <= Date.parse(DEMO_NOW))) &&
      (type === 'all' || type === event.type))
  const results = entries.filter(({ first, last }) => !range || first <= range.end && last >= range.start)
  const filtered = Boolean(query || period !== 'all' || type !== 'all')
  const activeFilters = Number(period !== 'all') + Number(type !== 'all')
  // Keep the agenda chronological for month/history and while typing. A live
  // desk heads the current day or week only when a single event is running.
  const live = manager && !filtered && (view === 'day' || view === 'week')
    ? results.filter(({event}) => underway(event) && checkInOpen(event)) : []
  const lead = live.length === 1 ? live[0] : undefined
  const groups = new Map<string, typeof results>()
  for (const entry of results) {
    if (entry === lead) continue
    const key = entry.first
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(entry)
  }
  const outside = entries.length - results.length
  let member = context.role === 'parishioner'
  if (member) {
    try { portalIdentity(state,context) }
    catch { member = false }
  }
  return <>
    {member ? <div className="member-area">
      <MemberHeader section="resource" title="Parish calendar"/>
      <CalendarSwitch parish={filters}/>
    </div> : <PageHeader title="Parish calendar" className="ev-schedule-heading"
      subtitle={dayText(defaults.day,{weekday:'short',month:'short',day:'numeric'})+' · Demo clock · '+timezone.replaceAll('_',' ')}
      primaryAction={manager && <Button onClick={() => go('/events/new')}>Create event</Button>}
      secondaryActions={<Button tone="secondary" onClick={() => showExport(true)}>Export</Button>} />}
    {exporting && <CalendarExport heading={rangeHeading(filters)} events={results.map(item => item.event)}
      filtered={filtered} close={() => showExport(false)}/>}
    {lead && <NowAtParish event={lead.event} location={lead.location}/>}
    <section className="chms-panel ev-calendar" aria-label="Parish events">
      <div className="ev-calendar-head">
        <h2 aria-live="polite">{rangeHeading(filters)}</h2>
        <div className="ev-nav">
          {range && <><button type="button" disabled={day <= '0002-01-31'} aria-label={`Previous ${view}`} onClick={() => changePage(-1)}>‹</button>
            <button type="button" onClick={() => update({ day: defaults.day, view: 'day' })}>Today</button>
            <button type="button" disabled={day >= '9998-12-01'} aria-label={`Next ${view}`} onClick={() => changePage(1)}>›</button></>}
        </div>
        {view === 'month' && <input type="month" aria-label="Jump to month" className="omj-field__control ev-month-jump"
          value={day.slice(0, 7)} min="0002-01" max="9998-12" onChange={e => {
            if (e.target.value && e.target.validity.valid) update({ day: e.target.value + '-01' })
          }} />}
        <div className="ev-switch" role="group" aria-label="Calendar view">
          {(['day', 'week', 'month', 'all'] as const).map(mode => <button key={mode} type="button" aria-pressed={mode === view} onClick={() => update({ view: mode })}>{mode === 'all' ? 'All dates' : mode[0].toUpperCase() + mode.slice(1)}</button>)}
        </div>
      </div>
      <CalendarStrip filters={filters} entries={entries} today={defaults.day} onPick={date => update({ day: date, view: 'day' })} />
      <div className="ev-filters ev-schedule-options">
        <input type="search" className="omj-field__control" placeholder="Event or venue" aria-label="Search events" value={query} onChange={e => update({ query: e.target.value })} />
        <Button tone="secondary" className="ev-advanced-toggle" aria-expanded={advanced} aria-controls={filterId}
          onClick={() => expand(!advanced)}>Filters{activeFilters ? ' ('+activeFilters+')' : ''}</Button>
        <div className="ev-advanced" id={filterId} data-expanded={advanced}>
        <select className="omj-field__control" aria-label="Event type" value={type} onChange={e => update({ type: e.target.value })}>
          <option value="all">All types</option><option value="liturgical">Liturgical</option><option value="community">Community</option>
        </select>
        <select className="omj-field__control" aria-label="Event period" value={period} onChange={e => update({ period: e.target.value })}>
          <option value="all">Any time</option><option value="upcoming">Upcoming & live</option><option value="past">Past</option>
        </select>
        </div>
        {filtered && <Button tone="quiet" size="sm" onClick={() => update({ query: '', period: 'all', type: 'all' })}>Clear filters</Button>}
      </div>
      <div className="ev-results" aria-live="polite">
        <span>{results.length} {results.length === 1 ? 'event' : 'events'} · {results.reduce((sum, { event }) => sum + event.occupied, 0)} seats booked</span>
        {filtered && outside > 0 && <button type="button" className="chms-text-button" onClick={() => update({ view: 'all' })}>See all {entries.length} across dates</button>}
        <div className="ev-legend"><i data-kind="liturgical" />Liturgical <i data-kind="community" />Community</div>
      </div>
      {[...groups].map(([date, rows]) => <section key={date} className="ev-group">
        <h3><time dateTime={date}>{date === defaults.day && 'Today · '}{describeDay(date)}{view === 'all' && ', ' + date.slice(0, 4)}</time></h3>
        {rows.map(({ event, location }) => <AgendaRow key={event.id} event={event} location={location} expanded={advanced} />)}
      </section>)}
      {!results.length && <div className="chms-empty-state">
        <strong>{filtered ? 'No matching events here' : 'No events on this schedule'}</strong>
        <p>{filtered ? 'Try another title, venue or event type.' : 'Choose another date or browse all parish events.'}</p>
        <Button tone="secondary" onClick={() => onChange({ ...defaults, view: 'all' })}>Browse all events</Button>
      </div>}
      {results.length > 0 && <footer className="ev-footer">
        <span>{rangeHeading(filters)}{filtered ? ' · Filtered' : ''}</span>
        <Button tone="secondary" onClick={() => showExport(true)}>Export this view</Button>
      </footer>}
    </section>
  </>
}
