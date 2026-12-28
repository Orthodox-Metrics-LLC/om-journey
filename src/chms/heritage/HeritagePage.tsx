import { useEffect, useMemo, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { Button, Link, nameOf, Notice, PageHeader, StatusBadge } from '../ui'
import { addDays, graveLabel, observances, readableDate, type RemembranceSources } from './remembrance'
import { MemorialPlan, SourceNotes, type MemorialDraft } from './MemorialPlan'
import { VisitSheet } from './VisitSheet'
import './remembrance.css'

export function PersonHeritage({ person }: { person: ChmsRow }) {
  const { state, context } = useChms()
  const references = state.collections.sacramentalReferences.filter(row =>
    row.personId === person.id && row.status === 'linked' && row.recordSystem === 'OM Records'
  )
  const remembrance = can(context, 'people.read') && person.status === 'deceased'
  if (!references.length && !remembrance) return null
  return <aside className="rem-profile" aria-label="Parish connections">
    {references.length > 0 && <Link href={'/orthodox/references/' + person.id}>
      <strong>OM Records</strong>
      <span>{references.map(row => String(row.type)).join(' · ')}</span>
      <span aria-hidden="true">→</span>
    </Link>}
    {remembrance && <Link href={'/remembrance/' + person.id}>
      <strong>Remembrance</strong>
      <span>Memorial dates and grave location</span>
      <span aria-hidden="true">→</span>
    </Link>}
  </aside>
}

function Candle() {
  return <svg className="rem-candle" viewBox="0 0 52 62" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5">
    <circle cx="26" cy="23" r="19" opacity=".4" strokeDasharray="1 4"/>
    <path d="M25 32c-9-4-5-12 2-21-1 7 8 10 5 17-1 3-3 4-6 4Z" fill="currentColor" fillOpacity=".23"/>
    <path d="M26 36v-9M19 54V37q7-3 14 0v17M19 39c3 0 3 6 7 3s4 0 7-1M13 55h26m-20 4h14"/>
  </svg>
}

export function useSources() {
  const { context, role, state, refresh } = useChms()
  const [attempt, retry] = useState(0)
  const [response, setResponse] = useState<{ key: string; data?: RemembranceSources; error?: string }>()
  const key = [role, context.actorId, context.tenantId, state.revision, attempt].join('/')
  useEffect(() => {
    const controller = new AbortController()
    if (context.role !== role || !can(context, 'people.read')) return
    async function read() {
      try {
        const res = await fetch('/api/chms/remembrance', {
          headers: { 'X-OM-Demo-Role': role, 'X-OM-Tenant': context.tenantId },
          cache: 'no-store', signal: controller.signal,
        })
        if (!res.ok) throw new Error()
        const data: RemembranceSources = await res.json()
        if (!data.demo || !Array.isArray(data.entries)) throw new Error()
        if (controller.signal.aborted) return
        if (data.revision !== state.revision) {
          setResponse({ key, error: 'Parish records changed. Refresh to see the latest details.' })
        } else setResponse({ key, data })
      } catch {
        if (!controller.signal.aborted) setResponse({ key, error: 'Source details are unavailable. Your directory is still here.' })
      }
    }
    const checkFreshness = () => {
      if (document.visibilityState === 'visible') retry(v => v + 1)
    }
    document.addEventListener('visibilitychange', checkFreshness)
    void read()
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', checkFreshness)
    }
  }, [key, context.role, role, context.tenantId, state.revision])
  const current = response?.key === key ? response : undefined
  return {
    entries: current?.data?.entries,
    error: current?.error,
    recheck: () => retry(v => v + 1),
    reload: async () => { try { await refresh(); retry(v => v + 1) } catch { /* ChMS shows the refresh error */ } },
  }
}

export type RemembranceEntry = {
  person: ChmsRow
  dates: ReturnType<typeof observances>
  requests: ChmsRow[]
  source?: RemembranceSources['entries'][number]
}

const requestDate = (row: ChmsRow) => String(row.scheduleDate || row.requestedDate)

function prepareEntries(people: ChmsRow[], requests: ChmsRow[], sources?: RemembranceSources['entries']): RemembranceEntry[] {
  const sourcesById = new Map(sources?.map(source => [source.personId, source]))
  const byPerson = new Map<string, ChmsRow[]>()
  for (const request of requests) {
    if (request.type !== 'memorial' || !request.departedPersonId || ['rejected', 'cancelled', 'completed'].includes(request.status)) continue
    const linked = byPerson.get(request.departedPersonId) ?? []
    linked.push(request)
    byPerson.set(request.departedPersonId, linked)
  }
  return people.filter(person => person.status === 'deceased').map(person => {
    const pending = byPerson.get(person.id) ?? []
    pending.sort((a, b) => requestDate(a).localeCompare(requestDate(b)))
    let dates: ReturnType<typeof observances> = []
    try { dates = observances(person.deceasedDate) } catch { /* Incomplete legacy profiles require office review. */ }
    return { person, dates, requests: pending, source: sourcesById.get(person.id) }
  })
}

const filters = ['All', 'Next 30 days', 'In progress'] as const
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const horizon = addDays(DEMO_DATE, 30)
const inWindow = (date: string) => date >= DEMO_DATE && date <= horizon

export default function HeritagePage({ path }: { path: string }) {
  const { state, context, role, busy } = useChms()
  const { entries, error, reload, recheck } = useSources()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<typeof filters[number]>('All')
  const [sheetIds, setSheetIds] = useState<string[]>([])
  const [preview, setPreview] = useState<string[]>([])
  // Keep edits while moving between names. Never save parish drafts in browser storage.
  const [drafts, setDrafts] = useState<Record<string, MemorialDraft>>({})
  const setDraft = (id: string, draft?: MemorialDraft) => setDrafts(current => {
    const next = { ...current }
    if (draft) next[id] = draft
    else delete next[id]
    return next
  })
  const unsaved = Object.keys(drafts).length
  useEffect(() => {
    if (!unsaved) return
    function leave(event: Event) {
      const destination = (event as CustomEvent<{ path: string }>).detail?.path
      if (event.defaultPrevented || destination === '/remembrance' || destination?.startsWith('/remembrance/')) return
      const message = unsaved === 1 ? 'Discard your unsaved memorial request?' : 'Discard all ' + unsaved + ' unsaved memorial requests?'
      if (busy || !window.confirm(message)) event.preventDefault()
    }
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', leave)
      window.removeEventListener('beforeunload', unload)
    }
  }, [unsaved, busy])
  const { people, worshipRequests } = state.collections
  const all = useMemo(() => prepareEntries(people, worshipRequests, entries), [people, worshipRequests, entries])
  if (context.role !== role || !can(context, 'people.read')) return <Notice>Remembrance is available to parish office staff and clergy.</Notice>
  const requested = path.slice('/remembrance/'.length).replace(/\/$/, '')
  const search = normalize(query)
  const visible = all.flatMap(entry => {
    const { person, dates, requests, source } = entry
    // Show the actual request date that qualified a name, even when the next
    // anniversary falls outside the window. Confirmations supersede requests.
    const request = filter === 'Next 30 days' ? requests.find(row => inWindow(requestDate(row))) : requests[0]
    const item = request ? { date: requestDate(request), label: request.scheduleDate ? 'Memorial service' : 'Memorial request' } : dates[0]
    if (filter === 'Next 30 days' && (!item || !inWindow(item.date))) return []
    if (filter === 'In progress' && !request) return []
    const location = source?.grave ? graveLabel(source.grave) : ''
    if (!normalize([nameOf(person), person.ecclesiasticalName, person.baptismalName, location].join(' ')).includes(search)) return []
    return [{ ...entry, item, request }]
  }).sort((a, b) => (a.item?.date ?? '9999').localeCompare(b.item?.date ?? '9999') ||
    nameOf(a.person).localeCompare(nameOf(b.person)))
  const selected = requested ? visible.find(entry => entry.person.id === requested) : visible[0]
  const sheet = all.filter(entry => sheetIds.includes(entry.person.id))
  // A list-only phone view has no open profile. Never print the first search hit by accident.
  const visit = sheet.length ? sheet : requested && selected ? [selected] : []
  const clearFilters = () => { setQuery(''); setFilter('All') }
  return <div className={'rem-page' + (requested ? ' rem-open' : '')}>
    <PageHeader title="Remembrance" subtitle="Prepare a memorial with the family or gather names for a cemetery visit."
      context={<span>Sample parish · {readableDate(DEMO_DATE)}</span>}
      primaryAction={<Button disabled={!visit.length || !entries} onClick={() => { recheck(); setPreview(visit.map(item => item.person.id)) }}>
        {sheet.length ? 'Visit sheet (' + sheet.length + ')' : 'Preview visit sheet'}
      </Button>} />
    {error && <Notice tone="warning" action={<Button size="sm" tone="secondary" onClick={reload}>Refresh</Button>}>{error}</Notice>}
    <div className="rem-layout">
      <div className="rem-index">
        <div className="rem-search">
          <label htmlFor="rem-search">Find a name or grave</label>
          <input id="rem-search" type="search" autoComplete="off" placeholder="Name, section or plot" value={query} onChange={event => setQuery(event.target.value)}/>
          <div className="rem-tabs" role="group" aria-label="Memorial filters">
            {filters.map(item => <button key={item} aria-pressed={item === filter} onClick={() => setFilter(item)}>{item}</button>)}
          </div>
        </div>
        <div className="rem-result-count">
          <span aria-live="polite">{visible.length} {visible.length === 1 ? 'name' : 'names'}</span>
          {sheet.length ? <button onClick={() => setSheetIds([])}>Clear selection ({sheet.length})</button>
            : <span>Select for visit sheet</span>}
        </div>
        <ul aria-label="Departed parishioners" className="rem-list">
          {visible.map(({ person, item, request }) => {
            return <li key={person.id} className={selected?.person.id === person.id ? 'rem-current' : undefined}>
              <label>
                <input aria-label={'Add ' + nameOf(person) + ' to visit sheet'} type="checkbox" checked={sheetIds.includes(person.id)}
                  onChange={event => setSheetIds(event.target.checked ? [...sheetIds, person.id] : sheetIds.filter(id => id !== person.id))}/>
              </label>
              <Link href={'/remembrance/' + person.id}>
                <span>
                  <strong>{nameOf(person)}</strong>
                  {drafts[person.id] && <small>Unsaved request</small>}
                  <small>{item ? item.label + ' · ' + readableDate(item.date) : 'Check date of repose'}</small>
                  {drafts[person.id] && <StatusBadge size="sm" value="draft"/>}
                  {request && <StatusBadge size="sm" value={request.status}/>}
                </span>
                <span aria-hidden="true">›</span>
              </Link>
            </li>
          })}
        </ul>
        {!visible.length && <div className="rem-empty">
          {all.length ? <><p>No names match these filters.</p><Button tone="secondary" onClick={clearFilters}>Clear filters</Button></> :
            <p>No departed profiles in this parish. <Link href="/people">Open directory</Link></p>}
        </div>}
      </div>
      <div className="rem-detail">
        {requested && <Link href="/remembrance" className="rem-back">← All names</Link>}
        {selected ? <article key={selected.person.id} aria-label={'Remembrance for ' + nameOf(selected.person)}>
          <header className="rem-identity">
            <Candle/>
            <div>
              <span>In memory of</span>
              <h2>{nameOf(selected.person)}</h2>
              <p>{selected.dates.length ? 'Reposed ' + readableDate(selected.person.deceasedDate) : 'Date of repose needs review'}</p>
            </div>
            <Link href={'/people/' + selected.person.id}>View profile →</Link>
          </header>
          <SourceNotes entry={selected} loading={!entries && !error}/>
          <MemorialPlan entry={selected} draft={drafts[selected.person.id]}
            onChange={draft => setDraft(selected.person.id, draft)}/>
        </article> : requested && all.some(entry => entry.person.id === requested) ?
          <Notice action={<Button size="sm" tone="secondary" onClick={clearFilters}>Show this name</Button>}>This name is hidden by your filters.</Notice>
        : requested ? <Notice>This profile is unavailable. <Link href="/remembrance">Return to all names</Link></Notice>
        : <div className="rem-empty">Choose a name to begin.</div>}
      </div>
    </div>
    {preview.length > 0 && <VisitSheet key={role} refreshing={!entries} error={error} retry={reload}
      entries={all.filter(entry => preview.includes(entry.person.id))} onClose={() => setPreview([])}/>}
  </div>
}
