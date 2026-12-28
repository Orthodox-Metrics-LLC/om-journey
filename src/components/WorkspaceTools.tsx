import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useChms } from '../chms/api'
import { can } from '../chms/core'
import { ChmsIcon } from '../chms/ChmsApp'
import { searchParish } from '../chms/home/search'
import { familySearch } from '../chms/family/welcome'

export interface WorkspaceDestination { path: string; label: string; group: string; icon?: ReactNode }
export function WorkspaceSearch({ items, onNavigate }: { items: WorkspaceDestination[]; onNavigate: (path: string) => boolean }) {
  const { state, context } = useChms()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(12)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const results = useRef<Array<HTMLButtonElement | null>>([])
  const titleId = useId()
  const update = (value: string) => { setQuery(value); setLimit(12) }
  const shortcuts: WorkspaceDestination[] = [
    ...(context.role === 'parishioner' ? [
      { path: '/my-parish/family', label: 'My family', group: 'Profile & privacy', icon: <ChmsIcon name="family"/> },
      { path: '/my-parish/events', label: 'My plans', group: 'Events & bookings', icon: <ChmsIcon name="calendar"/> },
      { path: '/my-parish/serve', label: 'Serve & volunteer', group: 'My assignments & availability', icon: <ChmsIcon name="ministries"/> },
      { path: '/my-parish/inbox', label: 'My inbox', group: 'Messages', icon: <ChmsIcon name="message"/> },
      { path: '/my-parish/giving', label: 'My giving', group: 'Gifts & statements', icon: <ChmsIcon name="giving"/> },
      { path: '/my-parish/requests/service', label: 'Request a service', group: 'Memorials & blessings', icon: <ChmsIcon name="cross"/> },
    ] : [{ path: '/parish/sunday', label: 'Prepare for Sunday', group: 'Service plan', icon: <ChmsIcon name="book"/> }]),
    ...(can(context, 'people.manage') ? [
      { path: '/people/welcome', label: 'Welcome a family', group: 'Register a household', icon: <ChmsIcon name="family"/> },
      { path: '/people/follow-ups', label: 'Family follow-ups', group: 'Parish office', icon: <ChmsIcon name="people"/> },
      { path: '/orthodox/references', label: 'OM Records', group: 'Sacramental references', icon: <ChmsIcon name="book"/> },
    ] : []),
  ]
  const normalized = familySearch(query)
  const pages = [...shortcuts, ...items].filter(item => {
    const terms = familySearch(item.label + ' ' + item.group + (item.path === '/remembrance' ? ' OM Cemetery memorials graves' : ''))
    return normalized.split(' ').every(token => terms.includes(token))
  })
  const records = open ? searchParish(state, context, query).map(item => ({ ...item, icon: <ChmsIcon name={item.symbol}/> })) : []
  const all = [...pages, ...records]
  const matches = all.slice(0, limit)
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]') && !dialog.current?.open) return
        event.preventDefault()
        setOpen(current => !current)
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) { update(''); node.showModal(); input.current?.focus() }
    if (!open && node.open) { node.close(); update(''); trigger.current?.focus() }
  }, [open])
  function choose(path: string) { if (onNavigate(path)) setOpen(false) }
  return <>
    <button ref={trigger} type="button" className="workspace-search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Find a workspace" title="Search parish (Ctrl+K)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
      <span>Search parish…</span><kbd>Ctrl K</kbd>
    </button>
    <dialog ref={dialog} className="workspace-search-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); setOpen(false) }}>
      <div className="workspace-search-heading">
        <div><h2 id={titleId}>Find a workspace</h2><p>Search people, services, teams or pages you can open.</p></div>
        <button type="button" className="workspace-icon-button" aria-label="Close workspace search" onClick={() => setOpen(false)}>×</button>
      </div>
      <label className="sr-only" htmlFor={titleId + '-input'}>Search workspaces</label>
      <input ref={input} id={titleId + '-input'} className="workspace-search-input" type="search" autoComplete="off" placeholder="Name, event or action…" value={query}
        onChange={event => update(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); results.current[0]?.focus() }
          if (event.key === 'Enter' && matches.length) { event.preventDefault(); choose(matches[0].path) }
        }} />
      <div className="workspace-search-results">
        <ul aria-label="Available workspaces">
          {matches.map((item, index) => <li key={item.group + item.path + index}>
            <button ref={node => { results.current[index] = node }} type="button" onClick={() => choose(item.path)} onKeyDown={event => {
              if (event.key === 'ArrowDown') { event.preventDefault(); results.current[(index + 1) % matches.length]?.focus() }
              if (event.key === 'ArrowUp') { event.preventDefault(); if (index === 0) input.current?.focus(); else results.current[index - 1]?.focus() }
            }}>
              <span className="side-icon">{item.icon}</span><span><strong>{item.label}</strong><small>{item.group}</small></span>
              <span aria-hidden="true" className="side-icon"><ChmsIcon name="arrow"/></span>
            </button>
          </li>)}
          {all.length > matches.length && <li><button type="button" onClick={() => {
            const next = limit
            setLimit(limit + 12)
            requestAnimationFrame(() => results.current[next]?.focus())
          }}>Show more results</button></li>}
        </ul>
        {matches.length === 0 && <div className="chms-empty-state"><strong>No matching workspace</strong><p>Try another name or a shorter search.</p></div>}
      </div>
      <div className="workspace-search-footer"><span aria-live="polite">{all.length} results</span><span>↑ ↓ to move · Enter to open · Esc to close</span></div>
    </dialog>
  </>
}

export function NavigationGroup({ id, label, active = false, initiallyOpen = true, children }: { id: string; label: string; active?: boolean; initiallyOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(() => {
    if (active) return true
    try { const saved = localStorage.getItem(`omj-nav-${id}`); return saved === null ? initiallyOpen : saved === 'open' } catch { return initiallyOpen }
  })
  useEffect(() => { if (active) setOpen(true) }, [active])
  return <details className="workspace-nav-group" open={open} onToggle={event => { const next = event.currentTarget.open; setOpen(next); try { localStorage.setItem(`omj-nav-${id}`, next ? 'open' : 'closed') } catch { /* Navigation still works when preference storage is unavailable. */ } }}><summary>{label}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></summary><div className="workspace-nav-items">{children}</div></details>
}
