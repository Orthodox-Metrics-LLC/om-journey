import { useId, useMemo, useRef, useState } from 'react'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { Button, Field, Panel } from '../ui'
import { Monogram } from './FamilyWelcome'
import { useDirectoryPages } from './DirectoryPages'
import { MemberDownload } from './DirectoryDownload'
import { directoryListings, filterListings, type Listing } from './member-directory'
import './member-directory.css'

type Select = (id:string,source:HTMLButtonElement) => void
const contactOptions = [
  {value:'',label:'Everyone'}, {value:'shared',label:'Has shared contact info'},
  {value:'email',label:'Has email'}, {value:'phone',label:'Has phone'},
]
const orderOptions = [
  {value:'last',label:'Last name'},{value:'first',label:'First name'},{value:'church',label:'Church name'},
]

function DirectoryRow({entry,select}:{entry:Listing;select:Select}) {
  const details = useId()
  const at = entry.email.indexOf('@')
  const church = entry.church && entry.church !== entry.first
  return <li>
    <button type="button" aria-label={[entry.name,entry.hint].filter(Boolean).join(' · ')} aria-describedby={details}
      onClick={event => select(entry.id,event.currentTarget)}>
      <Monogram firstName={entry.first} lastName={entry.last}/>
      <span className="mdr-person">
        <span className="mdr-identity"><strong>{entry.name}</strong>{entry.hint && <span>{entry.hint}</span>}</span>
        <span id={details} className="mdr-details">
          {church && <span>Church name · {entry.church}</span>}
          {!church && !entry.email && !entry.phone && !entry.household && <span>Name only</span>}
          {(entry.email || entry.phone) && <span className="mdr-contact">
            {entry.email && <span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>
              <span>{at > 0 ? <>{entry.email.slice(0,at)}<wbr/>{entry.email.slice(at)}</> : entry.email}</span></span>}
            {entry.phone && <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2c0 8 8 16 16 16a2 2 0 0 0 2-2v-3l-5-2-2 2q-4-2-6-6l2-2z"/></svg>{entry.phone}</span>}
          </span>}
        </span>
      </span>
      <ChmsIcon name="next"/>
    </button>
  </li>
}

export default function MemberDirectory({household,select,switchList}:{
  household:boolean; select:Select; switchList:()=>void
}) {
  const {state,context} = useChms()
  const entries = useMemo(() => directoryListings(state,context,household),[state,context,household])
  const [search,find] = useState('')
  const [order,sort] = useState('last')
  const [contact,filter] = useState('')
  const [expanded,show] = useState(false)
  const options = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const form = useRef<HTMLDivElement>(null)
  const filtered = useMemo(() => filterListings(entries,household ? '' : search,household ? '' : contact,
    household ? 'last' : order),[entries,household,search,contact,order])
  const key = JSON.stringify([household,search,contact,order])
  const page = useDirectoryPages('Parishioners',filtered.length,key)
  const active = !household && !!(contact || search || order !== 'last')
  function clear() {
    find('')
    sort('last')
    filter('')
    form.current?.querySelector('input')?.focus()
  }
  function closeOptions() {
    show(false)
    toggle.current?.focus()
  }
  return <Panel className="mdr">
    {household ? <>
      <div className="mdr-intro">
        <button type="button" onClick={switchList}><ChmsIcon name="prev"/> Directory</button>
        <button type="button" onClick={event => select(context.personId,event.currentTarget)}>My family profile</button>
      </div>
      <p>These profiles are visible to your household. Only adults who opt in appear in the parish directory.</p>
    </> : <>
      <div className="mdr-tools" ref={form} onKeyDown={event => {
        if (event.key === 'Escape' && expanded) { event.preventDefault(); closeOptions() }
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
          event.preventDefault()
          list.current?.querySelector('button')?.focus()
        }
      }}>
        <Field type="search" className="family-search-input" label="Search the parish directory"
          placeholder="Name or contact" value={search} onChange={event => find(event.target.value)}/>
        <button ref={toggle} type="button" className="mdr-toggle" aria-expanded={expanded} aria-controls={options}
          aria-label="Filters and export" title="Filters and export" onClick={() => show(!expanded)}>
          <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" aria-hidden="true">
            <path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>
          </svg>
          <span>Filters and export</span>
        </button>
        <div id={options} className="mdr-options" hidden={!expanded}>
          {expanded && <>
            <Field label="Contact details" kind="select" options={contactOptions} value={contact} onChange={e => filter(e.target.value)}/>
            <Field label="Sort by" kind="select" options={orderOptions} value={order} onChange={e => sort(e.target.value)}/>
            <MemberDownload key={key} rows={filtered}/>
          </>}
        </div>
      </div>
      <div className="mdr-summary">
        {!!filtered.length && page.controls}
        <div className="mdr-intro">
        <small>{contactOptions.find(option => option.value === contact && contact)?.label ||
          (order !== 'last' ? 'By ' + orderOptions.find(option => option.value === order)?.label.toLowerCase() : 'Shared by parishioners')}</small>
        {active ? <button type="button" onClick={clear}>Clear filters</button> :
          <button type="button" onClick={() => { show(false); switchList() }}>My household <ChmsIcon name="next"/></button>}
        </div>
      </div>
    </>}
    {household && !!filtered.length && page.controls}
    <ol aria-label={household ? 'Your household' : 'Directory results'} ref={list}>
      {filtered.slice(page.start,page.end).map(entry => <DirectoryRow key={entry.id} entry={entry} select={select}/>)}
    </ol>
    {!filtered.length && <p role="status">{active ? 'No matching people. Try a church name or clear your filters.' :
      'No directory listings are available.'}</p>}
    {page.footer}
  </Panel>
}
