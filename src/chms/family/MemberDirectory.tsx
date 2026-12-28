import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { Button, download, Field, Panel } from '../ui'
import { Monogram } from './FamilyWelcome'
import { useDirectoryPages } from './DirectoryPages'
import { directoryFile, directoryListings, filterListings, sharedColumns, type Listing } from './member-directory'
import './member-directory.css'

type Select = (id:string,source:HTMLButtonElement) => void
type Format = 'csv'|'xlsx'
type Prepared = {content:Blob|string; format:Format; signature:string; revision:number}
const contactOptions = [
  {value:'',label:'Everyone'}, {value:'shared',label:'Has shared contact info'},
  {value:'email',label:'Has email'}, {value:'phone',label:'Has phone'},
]
const orderOptions = [
  {value:'last',label:'Last name'},{value:'first',label:'First name'},{value:'church',label:'Church name'},
]

function DirectoryExport({rows}:{rows:Listing[]}) {
  const {state,context,role,checkWork,busy} = useChms()
  const [working,prepare] = useState<Format>()
  const [ready,confirm] = useState<Prepared>()
  const [message,explain] = useState('')
  const pending = useRef<AbortController | null>(null)
  const grid = useMemo(() => sharedColumns(rows),[rows])
  const signature = useMemo(() => JSON.stringify(grid),[grid])
  const path = location.pathname
  const changed = 'The directory changed. Review the latest results before downloading.'
  useLayoutEffect(() => {
    function cancel() {
      pending.current?.abort()
      pending.current = null
    }
    function clear() {
      cancel()
      prepare(undefined)
      confirm(undefined)
      explain('')
    }
    const hide = () => { if (document.hidden) clear() }
    clear()
    window.addEventListener('pagehide',clear)
    document.addEventListener('visibilitychange',hide)
    return () => {
      cancel()
      window.removeEventListener('pagehide',clear)
      document.removeEventListener('visibilitychange',hide)
    }
  },[path,context.actorId])

  async function save(format:Format) {
    if (busy || pending.current || document.hidden || !grid.length) return
    const controller = new AbortController()
    pending.current = controller
    prepare(format)
    explain('')
    const timeout = window.setTimeout(() => controller.abort(),15000)
    try {
      // Excel may take a moment to load. Check access after building the file.
      const content = await directoryFile(grid,format)
      if (pending.current !== controller) return
      const result = await checkWork(controller.signal)
      if (pending.current !== controller) return
      if (controller.signal.aborted) throw new Error()
      if (result === 'current') {
        confirm({content,format,signature,revision:state.revision})
        return
      }
      explain(changed)
    } catch {
      if (pending.current !== controller) return
      explain('We couldn’t verify the directory and prepare your file. Please try again.')
    } finally {
      window.clearTimeout(timeout)
    }
    pending.current = null
    prepare(undefined)
  }
  useLayoutEffect(() => {
    if (!ready || !pending.current) return
    pending.current = null
    prepare(undefined)
    confirm(undefined)
    if (document.hidden || location.pathname !== path || document.querySelector('dialog[open]')) return
    if (busy || role !== 'parishioner' || ready.revision !== state.revision || ready.signature !== signature) {
      explain(changed)
      return
    }
    try {
      download('parish-directory.' + ready.format,ready.content)
      explain('Your directory file is ready.')
    } catch { explain('Download unavailable. Check your browser settings.') }
  },[ready,busy,role,path,state.revision,signature])

  if (!rows.length && !message && !working) return null
  return <div className="mdr-download">
    <small>{rows.length} matching {rows.length === 1 ? 'listing' : 'listings'} across all pages. Keep this file private.</small>
    <div>{(['csv','xlsx'] as const).map(format => <Button key={format} tone="secondary" size="sm"
      disabled={busy || !grid.length} aria-disabled={!!working || undefined} onClick={() => void save(format)}>
      Export filtered {format === 'csv' ? 'CSV' : 'Excel'}
    </Button>)}</div>
    <small role="status">{working ? 'Checking sharing preferences…' : message}</small>
  </div>
}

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
            <DirectoryExport key={key} rows={filtered}/>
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
