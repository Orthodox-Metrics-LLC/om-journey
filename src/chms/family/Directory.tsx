import { useEffect, useMemo, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { Button, DataTable, Field, nameOf, Panel, StatusBadge } from '../ui'
import { PERSON_STATUSES } from '../modules/people'
import { OfficeDownload } from './DirectoryDownload'
import { Monogram } from './FamilyWelcome'
import { familyIndex, familyQuery } from './welcome'
import { householdHints } from './profile-details'
import { directoryHints } from './directory-hints'
import { useDirectoryPages } from './DirectoryPages'
import './family.css'
import './directory-phone.css'

type SelectPerson = (id: string, source: HTMLButtonElement) => void
function profile(row: ChmsRow, select: SelectPerson, hint?: string) {
  const contact = row.status === 'deceased' ? '' : String(row.email || row.phone || '')
  const at = contact.indexOf('@')
  return <div className="family-person-line">
    <Monogram firstName={row.firstName} lastName={row.lastName} photo={row.photoDataUrl} />
    <div>
      <button type="button" className="family-person" aria-label={[nameOf(row), hint].filter(Boolean).join(' · ')} onClick={event => select(row.id, event.currentTarget)}>
        <strong>{nameOf(row)}</strong>
        {hint && <small className="family-profile-hint">{hint}</small>}
      </button>
      {row.ecclesiasticalName && row.ecclesiasticalName !== row.firstName && <small>Church name · {row.ecclesiasticalName}</small>}
      {contact && <small className="family-mobile-contact">
        {at > 0 ? <>{contact.slice(0, at)}<wbr />{contact.slice(at)}</> : contact}
      </small>}
    </div>
  </div>
}

const statusName = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const options = (values: readonly string[]) => values.map(value => ({ value, label: statusName(value) }))

export default function Directory({ select }: { select: SelectPerson }) {
  const { state, context } = useChms()
  const staff = can(context, 'people.manage')
  const [exporting, showExport] = useState(false)
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!exporting) return
    function outside(event: Event) {
      if (menu.current && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [exporting])
  const { people, households } = state.collections
  const hints = useMemo(() => directoryHints(state, context), [state, context])
  const [search, setSearch] = useState(''), [status, setStatus] = useState(''), [householdId, setHousehold] = useState('')
  const [tag, setTag] = useState(''), [directory, setDirectory] = useState(''), [more, setMore] = useState(false)
  const home = useMemo(() => new Map(households.map(row => [row.id, row.name])), [households])
  const index = useMemo(() => people.map(person => familyIndex([
    person.id, person.firstName, person.lastName, person.email, person.phone, person.ecclesiasticalName,
    person.baptismalName, home.get(person.householdId), ...(person.tags ?? []), ...Object.values(person.customFields ?? {}),
  ])), [people, home])
  const filtered = useMemo(() => {
    const match = familyQuery(search)
    return people.filter((person, i) => (!search || match(index[i])) && (!status || person.status === status)
      && (!householdId || person.householdId === householdId) && (!tag || (person.tags ?? []).includes(tag))
      && (!directory || String(person.directoryVisible ?? (person.projection === 'directory')) === directory))
  }, [people, index, search, status, householdId, tag, directory])
  const page = useDirectoryPages('People', filtered.length, JSON.stringify([search, status, householdId, tag, directory]))
  const tags = useMemo(() => [...new Set<string>(people.flatMap(person => person.tags ?? []))].sort(), [people])
  const active = [status, householdId, tag, directory].filter(Boolean).length
  const clear = () => { setSearch(''); setStatus(''); setHousehold(''); setTag(''); setDirectory('') }
  return <Panel className="family-directory">
    <div className="family-search">
      <Field className="family-search-input" label="Search name, contact, ecclesiastical name or permitted custom field" type="search"
        placeholder="Find people" value={search} onChange={e => setSearch(e.target.value)} />
      <Button tone="secondary" title="Membership filters" aria-expanded={more} onClick={() => setMore(!more)}
        icon={<svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></svg>}><span className="family-filter-label">Filters</span>{active > 0 && <span className="family-filter-count">{active}</span>}</Button>
      <details ref={menu} className="family-exports" onToggle={event => showExport(event.currentTarget.open)}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return
          event.preventDefault()
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }}>
        <summary title="Export filtered people">
        <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>
        <span>Export</span>
      </summary>{exporting && <OfficeDownload key={JSON.stringify([search,status,householdId,tag,directory])} rows={filtered}/>}</details>
    </div>
    {more && <div className="family-more">
      <p>Find people by name, church name, household, phone, email, tag or a profile field you can see.</p>
      <Field kind="select" label="Membership status" value={status} options={[{ value: '', label: 'All statuses' }, ...options(PERSON_STATUSES)]} onChange={event => setStatus(event.target.value)} />
      <Field kind="select" label="Household" value={householdId} options={[{ value: '', label: 'All households' }, ...households.map(row => ({ value: row.id, label: nameOf(row) }))]} onChange={event => setHousehold(event.target.value)} />
      <Field kind="select" label="Tag" value={tag} options={[{ value: '', label: 'All tags' }, ...options(tags)]} onChange={event => setTag(event.target.value)} />
      <Field kind="select" label="Directory preference" value={directory} options={[{ value: '', label: 'Everyone' }, { value: 'true', label: 'Opted in' }, { value: 'false', label: 'Private or donor summary' }]} onChange={event => setDirectory(event.target.value)} />
    </div>}
    <div className="welcome-row family-filter-row">
      {staff && <div className="welcome-days" role="group" aria-label="Quick membership filters">
        {[['', 'All'], ['active', 'Active'], ['visitor', 'Visitors'], ['catechumen', 'Catechumens']].map(([value, label]) =>
          <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</button>)}
      </div>}
      {!filtered.length && <span className="omj-sr-only" role="status">No matching people</span>}
      {(active > 0 || search) && <><span aria-hidden="true" className="family-matches">{filtered.length.toLocaleString('en-US')} {filtered.length === 1 ? 'match' : 'matches'}</span><Button tone="quiet" size="sm" onClick={clear}>Clear filters</Button></>}
    </div>
    <DataTable rows={filtered} label="People" pageView={page} empty="No matches. Try part of a name or clear your filters." columns={[
      { key: 'firstName', label: 'Person', sortValue: nameOf, render: row => profile(row, select, hints.get(row.id)) },
      { key: 'email', label: 'Contact', render: row => <div className="chms-identity"><span>{row.email || row.phone || '—'}</span>{row.phone && row.email && <span>{row.phone}</span>}</div> },
      { key: 'status', label: 'Status', render: row => row.status ? <StatusBadge value={row.status} /> : <span className="chms-muted">—</span> },
      { key: 'householdId', label: 'Household', sortValue: row => home.get(row.householdId), render: row => home.has(row.householdId)
        ? <button type="button" title="Show this household" className="chms-text-button" onClick={() => { clear(); setHousehold(row.householdId); setMore(true) }}>{home.get(row.householdId)}</button> : '—' },
    ]} />
    {page.footer}
  </Panel>
}
export function HouseholdDirectory({ select }: { select: SelectPerson }) {
  const { state } = useChms()
  const { households, people } = state.collections
  const [search, setSearch] = useState('')
  const match = familyQuery(search)
  const byFamily = useMemo(() => {
    const result = new Map<string, ChmsRow[]>()
    for (const person of people) {
      if (!person.householdId) continue
      if (!result.has(person.householdId)) result.set(person.householdId, [])
      result.get(person.householdId)!.push(person)
    }
    return result
  }, [people])
  const index = useMemo(() => households.map(h => familyIndex([
    h.name, h.address, ...(byFamily.get(h.id) ?? []).flatMap(person => [nameOf(person), person.phone, person.email]),
  ])), [households, byFamily])
  const filtered = households.filter((_, i) => !search || match(index[i]))
  const page = useDirectoryPages('Households', filtered.length, search)
  return <Panel className="family-households">
    <Field type="search" label="Find a household" placeholder="Household, address, family member or phone" value={search} onChange={e => setSearch(e.target.value)} />
    <p className="chms-intro">Only members visible to you appear here.</p>
    {filtered.length ? page.controls : <p role="status">No matching households. Try another name, address or phone.</p>}
    <div className="family-homes">
      {filtered.slice(page.start, page.end).map(h => {
        const members = byFamily.get(h.id) ?? []
        const hints = householdHints(h, members, state.collections.relationships)
        return <section key={h.id}>
          <h2>{h.name}</h2>
          {h.address && <p>{h.address}</p>}
          {members.map(person => <div key={person.id}>{profile(person, select, hints.get(person.id))}</div>)}
        </section>
      })}
    </div>
    {page.footer}
  </Panel>
}
