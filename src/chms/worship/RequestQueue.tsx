import { useEffect, useRef, useState } from 'react'
import { ChmsIcon } from '../ChmsApp'
import { useChms } from '../api'
import { DEMO_DATE, type ChmsRow } from '../core'
import { Button, DataTable, DownloadButton, Field, go, nameOf, PersonName, StatusBadge } from '../ui'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { exportRequests, REQUEST_STATUSES, REQUEST_TYPES } from '../modules/orthodox'
import { human } from '../home/day'
import './requests.css'

const groups = [
  ['all', 'All', []],
  ['review', 'Review', ['submitted','triaged']],
  ['waiting','Waiting on family',['information_requested']],
  ['approved','To schedule',['approved']],
  ['scheduled','Scheduled',['scheduled']],
  ['closed','Closed',['cancelled','completed','rejected']],
] as const
const types = (values:readonly string[]) => values.map(value => ({value,label:human(value)}))
const date = (day:string) => day && Number.isFinite(Date.parse(day + 'T00:00:00Z')) ? dayText(day,{month:'short',day:'numeric',year:'numeric'}) : 'No date'
const replied = (row:ChmsRow) => row.status === 'submitted' && row.correspondence?.at(-1)?.kind === 'answer'
function priority(row:ChmsRow) {
  if (row.canReply || replied(row)) return 0
  if (['submitted','triaged','approved'].includes(row.status)) return 1
  if (row.status === 'scheduled') return 2
  return row.status === 'information_requested' ? 3 : 4
}

export function RequestQueue({ active, office }:{active:boolean; office:boolean}) {
  const {state} = useChms()
  const [showFilters, setShowFilters] = useState(false)
  const [query, search] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('all')
  const [table, setTable] = useState(false)
  const [limit, show] = useState(25)
  const queue = useRef<HTMLElement>(null)
  const returning = useRef('')
  const opening = (id:string) => {
    returning.current = id
    go('/orthodox/' + encodeURIComponent(id))
  }
  useEffect(() => {
    if (!active || !returning.current) return
    const frame = requestAnimationFrame(() => {
      const target = Array.from(queue.current?.querySelectorAll('button') ?? [])
        .find(item => item.dataset.request === returning.current || item.textContent === returning.current)
      const next = target ?? queue.current?.querySelector('input')
      next?.focus({preventScroll:true})
      next?.scrollIntoView({block:'nearest'})
      returning.current = ''
    })
    return () => cancelAnimationFrame(frame)
  },[active])
  if (!active) return null
  const records = state.collections.worshipRequests
  const people = new Map(state.collections.people.map(person => [person.id, nameOf(person)]))
  const found = records.filter(row => (!kind || row.type === kind) && matchesSearch(query,
    [row.id,human(row.type),row.type,people.get(row.personId) || '',...(row.names ?? [])]))
  const current:readonly string[] = groups.find(group => group[0] === category)?.[2] ?? []
  const selected = found.filter(row => (!status || row.status === status) && (!current.length || current.includes(row.status)))
    .sort((a,b) => priority(a)-priority(b) || (a.scheduleDate || a.requestedDate || '9999').localeCompare(b.scheduleDate || b.requestedDate || '9999'))
  const filtered = Boolean(query || kind || status || category !== 'all')
  const clear = () => {search(''); setKind(''); setStatus(''); setCategory('all'); show(25)}
  return <section ref={queue} className="worship-queue chms-panel" aria-label={office ? 'Parish request queue' : 'Household requests'}>
    <div className="worship-bar" data-options={showFilters}>
      <h2>{office ? 'Requests' : 'My household requests'}</h2>
      <div className="worship-options">
        <Button tone="quiet" size="sm" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'List view' : 'Table view'}</Button>
        <DownloadButton filename={'orthodox-requests-' + DEMO_DATE + '.csv'} content={() => exportRequests(selected)}>Export view</DownloadButton>
      </div>
    </div>
    <div className="worship-facets" role="group" aria-label="Filter by next step">
      {groups.map(([id,label,statuses]) => {
        const count = id === 'all' ? found.length : found.filter(row => (statuses as readonly string[]).includes(row.status)).length
        return <button key={id} type="button" aria-pressed={!status && category === id}
          onClick={() => {setCategory(id); setStatus(''); show(25)}}>
          {id === 'waiting' ? (office ? 'Awaiting reply' : 'Your reply') : label} <span>{count}</span>
        </button>
      })}
    </div>
    <div className="worship-search" data-expanded={showFilters}>
      <Field label="Find a request" type="search" placeholder="Name, service or ID" value={query} onChange={e => {search(e.target.value); show(25)}}/>
      <button className="worship-filter-toggle" type="button" aria-expanded={showFilters}
        onClick={() => setShowFilters(!showFilters)}>{showFilters ? 'Fewer filters' : kind || status ? 'Filters ('+ (Number(Boolean(kind))+Number(Boolean(status))) +')' : 'Filters'}</button>
      <Field label="Request type"  kind="select" value={kind} options={[{value:'',label:'All types'},...types(REQUEST_TYPES)]}
        onChange={e => {setKind(e.target.value); show(25)}}/>
      <Field label="Workflow status" kind="select" value={status} options={[{value:'',label:category === 'all' ? 'All statuses' : 'Selected above'},...types(REQUEST_STATUSES)]}
        onChange={e => {setStatus(e.target.value); setCategory('all'); show(25)}}/>
    </div>
    <div className="worship-row-info">
      <span role="status">{selected.length} of {records.length} requests</span>
      {filtered && <Button tone="quiet" size="sm" onClick={clear}>Clear filters</Button>}
    </div>
    {table ? <DataTable label="Requests" rows={selected} onSelect={row => opening(row.id)} columns={[
      {key:'id',label:'Open request'},
      {key:'type',label:'Type',render:row => human(row.type)},
      {key:'personId',label:'Applicant',sortValue:row => people.get(row.personId) || '',render:row => <PersonName id={row.personId}/>},
      {key:'requestedDate',label:'Preferred date',render:row => date(row.requestedDate)},
      {key:'scheduleDate',label:'Confirmed date',render:row => row.scheduleDate ? date(row.scheduleDate) : 'Unconfirmed'},
      {key:'status',label:'Status',render:row => <StatusBadge value={row.status}/>},
    ]}/> : <>
      {selected.slice(0,limit).map(row => {
        const note = replied(row) && office ? 'Family replied' : row.canReply ? 'Reply requested' : ''
        return <button key={row.id} className="worship-item" data-request={row.id} type="button" onClick={() => opening(row.id)}
          aria-label={[human(row.type), people.get(row.personId) || 'Parish applicant',
            date(row.scheduleDate || row.requestedDate), human(row.status), note, row.id].filter(Boolean).join(', ')}>
          <span className="worship-symbol" data-kind={row.type}><ChmsIcon name={row.type === 'memorial' ? 'candle' : row.type === 'house_blessing' ? 'home' : row.type === 'certificate' ? 'forms' : 'cross'}/></span>
          <span className="worship-person"><strong>{human(row.type)}</strong>
            <small>{people.get(row.personId) || 'Parish applicant'}</small>
            {note && <b>{note}</b>}
          </span>
          <span className="worship-when"><strong>{date(row.scheduleDate || row.requestedDate)}</strong>
            <small>{row.scheduleDate ? 'Confirmed' : 'Requested'}</small></span>
          <span className="worship-state"><StatusBadge value={row.status}/><small>{row.id}</small></span>
          <ChmsIcon name="next"/>
        </button>
      })}
      {selected.length > limit && <Button tone="quiet" onClick={() => show(limit+25)}>Show more requests</Button>}
      {!selected.length && <p>{filtered ? 'No matching requests. Try another filter.' : 'No requests yet.'}</p>}
    </>}
  </section>
}
