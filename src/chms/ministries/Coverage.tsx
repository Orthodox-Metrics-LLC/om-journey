import { useEffect, useId, useRef, useState } from 'react'
import { awaitingReplacement } from './service'
import { DEMO_DATE, type ChmsRow } from '../core'
import { assignmentPath, human } from '../home/day'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { Button, Link, Panel, StatusBadge } from '../ui'
import { coverage, needsCover, personName, teamPath, type Duty, type MinistryDesk } from './desk'

const choices = [
  ['week', 'Next 7 days'], ['month', 'Next 30 days'], ['future', 'All upcoming'],
  ['records', 'All dates & history'], ['attendance', 'Attendance due'],
]
const statuses = ['pending', 'accepted', 'declined', 'substitute_requested', 'substituted', 'completed', 'cancelled']

function DateGroup({ duties, group, manager }: { duties: Duty[]; group?: ChmsRow; manager: boolean }) {
  const { event, time, row: first } = duties[0]
  return <section className="md-service">
    <header>
      <time dateTime={first.date}>
        <strong>{dayText(first.date, { day: 'numeric' })}</strong>
        {dayText(first.date, { month: 'short' })}
      </time>
      <div>
        <h3><Link href={'/events/' + event.id}>{event.title}</Link></h3>
        <small>{dayText(first.date, { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })} · {time || 'Recurring duty · Time to confirm'}</small>
      </div>
      {duties.length > 1 && <small className="md-headcount">{duties.length} roles</small>}
    </header>
    {duties.map(({ row, person, group: team, upcoming }) => {
      const gap = needsCover(row) && upcoming
      const attendance = manager && row.status === 'accepted' && row.date <= DEMO_DATE
      const action = gap && manager ? 'Find cover' : attendance ? 'Attendance' :
        row.status === 'pending' && upcoming ? manager ? 'Record reply' : 'Respond' : 'Details'
      return <div className="md-duty" key={row.id}>
        <div>
          <strong>{row.roleLabel}</strong>
          {manager && awaitingReplacement(row) && <small className="md-response-hint">Replacement awaiting reply</small>}
          <small>{!group && <><Link href={teamPath(team.id)}>{team.name}</Link> · </>}{personName(person)}</small>
        </div>
        <StatusBadge size="sm" value={row.status}
          label={row.status === 'substitute_requested' ? 'Cover requested' : row.present === true ? 'Present' : row.present === false ? 'Absent' : undefined}
          tone={gap ? 'danger' : row.status === 'accepted' ? 'success' : undefined}/>
        <Link href={assignmentPath(row)} className={gap ? 'md-action md-cover' : row.status === 'pending' && upcoming ? 'md-action md-reply' : 'md-action'}>
          {action}<span className="omj-sr-only"> for {personName(person)}, {row.roleLabel}, {first.date}</span> <span aria-hidden="true">→</span>
        </Link>
      </div>
    })}
  </section>
}

export function Coverage({ desk, group, overview = false }: { desk: MinistryDesk; group?: ChmsRow; overview?: boolean }) {
  const [range, setRange] = useState(group && !overview ? 'future' : 'week')
  const [status, setStatus] = useState('all')
  const [query, setQuery] = useState('')
  const [searching, search] = useState(false)
  const controls = useId()
  const finder = useRef<HTMLInputElement>(null)
  useEffect(() => { if (searching) finder.current?.focus() }, [searching])
  const { manager } = desk
  const duties = desk.duties.filter(({ row }) => !group || row.ministryId === group.id)
  const { active, confirmed, waiting, gaps } = coverage(duties, range)
  const replacements = manager ? active.filter(({ row }) => awaitingReplacement(row)).length : 0
  const due = duties.filter(({ row }) => row.status === 'accepted' && row.date <= DEMO_DATE)
  const recorded = duties.filter(({ row }) => typeof row.present === 'boolean')
  const history = range === 'records'
  const attendance = range === 'attendance'
  const source = attendance ? due : history ? [...duties].reverse() : active
  const relevant = source.filter(({ row, group, event, person }) =>
    matchesSearch(query, [row.id, row.roleLabel, row.date, group.name, event.title, personName(person)]) &&
    (status === 'cover' ? needsCover(row) : status === 'replacement' ? awaitingReplacement(row) : status === 'all' || row.status === status))
  // The leader's first screen is a work list. Keep chronological order within
  // each section, including when the same service has open and confirmed roles.
  const prioritize = overview && !attendance && !history && status === 'all' && !query
  const grouped = new Map<string, Duty[]>()
  const confirmedGroups = new Map<string, Duty[]>()
  for (const duty of relevant) {
    const bucket = prioritize && duty.row.status === 'accepted' ? confirmedGroups : grouped
    const key = duty.row.date + ':' + duty.event.id
    const list = bucket.get(key) ?? []
    list.push(duty)
    bucket.set(key, list)
  }
  const updateRange = (value: string) => { setRange(value); setStatus('all'); setQuery('') }
  const filters = [
    { value: 'all', count: active.length, label: 'All roles' },
    { value: 'pending', count: waiting, label: 'Waiting' },
    { value: 'cover', count: gaps, label: 'Need cover' },
    { value: 'accepted', count: confirmed, label: 'Confirmed' },
  ]
  const title = attendance ? 'Attendance due' : history ? 'Assignment history' : overview ? 'Coverage' : manager ? 'Service coverage' : 'My schedule'
  const outside = duties.filter(item => item.upcoming && needsCover(item.row) && !active.includes(item))
  const showGroups = (groups: Map<string,Duty[]>) => [...groups].map(([key, duties]) =>
    <DateGroup key={key} duties={duties} group={group} manager={manager}/>)
  const attendanceLink = !query && status === 'all' && manager && !history && !attendance && due.length > 0 &&
    <button type="button" className="chms-text-button" onClick={() => updateRange('attendance')}>Attendance due ({due.length})</button>
  return <Panel className={overview ? 'md-coverage md-overview' : 'md-coverage'}>
    <div className="md-band">
      <div className="md-range">
        <h2>{title}</h2>
        <select aria-label="Schedule range" value={range} onChange={e => updateRange(e.target.value)}>
          {choices.filter(([value]) => manager || value !== 'attendance').map(([value, label]) =>
            <option key={value} value={value}>{label}{value === 'attendance' && ' (' + due.length + ')'}</option>)}
        </select>
      </div>
      {!attendance && !history ? <>
        <div className="md-track" aria-hidden="true">
          {[confirmed, waiting, gaps].map((count, i) => <i key={i} style={{ width: count / (active.length || 1) * 100 + '%' }}/>)}
        </div>
        <div className="md-filter" aria-label="Filter service coverage" role="group">
          {filters.map(item => <button key={item.value} type="button"
            onClick={() => setStatus(status === item.value ? 'all' : item.value)} aria-pressed={status === item.value}>
            <strong>{item.count}</strong> <span>{item.label}</span>
          </button>)}
        </div>
      </> : <p>{attendance ? 'Only accepted assignments through today can be marked. Attendance is final.' :
        recorded.filter(({ row }) => row.present).length + ' present across ' + recorded.length + ' recorded shifts.'}</p>}
    </div>
    {!history && !attendance && replacements > 0 && <button type="button" className="md-replacement"
      aria-pressed={status === 'replacement'} onClick={() => {
        setStatus(status === 'replacement' ? 'all' : 'replacement')
        setQuery('')
      }}>
      <span><strong>{replacements} {replacements === 1 ? 'replacement' : 'replacements'} awaiting reply</strong>
        <small>Included in Waiting until accepted or declined.</small></span>
      <span>{status === 'replacement' ? 'Show all' : 'Review'} <span aria-hidden="true">→</span></span>
    </button>}
    {overview && <div className="md-line md-overview-tools">
      <button type="button" aria-expanded={searching} aria-controls={controls} className="chms-text-button"
        onClick={() => search(!searching)}>{searching ? 'Hide filters' : query || status !== 'all' ? 'Show active filters' : 'Find & filter'}</button>
      {attendanceLink}
    </div>}
    <div id={controls} className="md-controls" hidden={overview && !searching}>
      <input ref={finder} type="search" aria-label="Find an assignment" placeholder="Name, role or event" className="omj-field__control" value={query} onChange={e => setQuery(e.target.value)}/>
      {!attendance && <select aria-label="Assignment status filter" className="omj-field__control" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="all">All statuses</option>
        {!history && <option value="cover">Needs cover</option>}
        {!history && manager && <option value="replacement">Pending replacements</option>}
        {statuses.filter(value => history || !['completed', 'substituted', 'cancelled'].includes(value)).map(value =>
          <option key={value} value={value}>{human(value)}</option>)}
      </select>}
    </div>
    <div className={overview && !searching && !query && status === 'all' ? 'omj-sr-only' : 'md-line'} aria-live="polite">
      <small>{relevant.length} {relevant.length === 1 ? 'assignment' : 'assignments'} · Parish time</small>
      {(query || status !== 'all') && <button type="button" className="chms-text-button" onClick={() => updateRange(range)}>Clear filters</button>}
      {!overview && attendanceLink}
    </div>
    {!history && !attendance && outside.length > 0 && <button className="md-later" type="button" onClick={() => {
      updateRange('future'); setStatus('cover')
    }}>{outside.length} more {outside.length === 1 ? 'role needs' : 'roles need'} cover after this period →</button>}
    {confirmedGroups.size > 0 && grouped.size > 0 && <h3 className="md-duty-group">Replies &amp; cover</h3>}
    {showGroups(grouped)}
    {confirmedGroups.size > 0 && grouped.size > 0 && <h3 className="md-duty-group">Confirmed</h3>}
    {showGroups(confirmedGroups)}
    {!relevant.length && <div className="md-empty">
      <strong>{query || status !== 'all' ? 'No matching assignments' : attendance ? 'Attendance is up to date' : 'No assignments in this view'}</strong>
      {duties.length > 0 ? <Button tone="secondary" size="sm" onClick={() => updateRange(history ? 'future' : 'records')}>
        {history ? 'See upcoming assignments' : 'See all dates and history'}
      </Button> : <small>{manager ? 'Pick a volunteer and an event to plan the first shift.' : 'Your assignments will appear here.'}</small>}
    </div>}
  </Panel>
}
