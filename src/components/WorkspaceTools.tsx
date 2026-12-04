import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export interface WorkspaceDestination { path: string; label: string; group: string; icon?: ReactNode }
export function WorkspaceSearch({ items, onNavigate }: { items: WorkspaceDestination[]; onNavigate: (path: string) => boolean }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const results = useRef<Array<HTMLButtonElement | null>>([])
  const titleId = useId()
  const matches = items.filter(item => `${item.label} ${item.group}`.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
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
    if (open && !node.open) { setQuery(''); node.showModal(); input.current?.focus() }
    if (!open && node.open) { node.close(); trigger.current?.focus() }
  }, [open])
  function choose(path: string) { if (onNavigate(path)) setOpen(false) }
  return <>
    <button ref={trigger} type="button" className="workspace-search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Find a workspace" title="Find a workspace (Ctrl+K)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg><span>Find a workspace…</span><kbd>Ctrl K</kbd></button>
    <dialog ref={dialog} className="workspace-search-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); setOpen(false) }}>
      <div className="workspace-search-heading"><div><h2 id={titleId}>Find a workspace</h2><p>Jump to a page available in your current role.</p></div><button type="button" className="workspace-icon-button" aria-label="Close workspace search" onClick={() => setOpen(false)}>×</button></div>
      <label className="sr-only" htmlFor={`${titleId}-input`}>Search workspaces</label>
      <input ref={input} id={`${titleId}-input`} className="workspace-search-input" type="search" placeholder="People, events, maintenance…" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); results.current[0]?.focus() } if (event.key === 'Enter' && matches.length) { event.preventDefault(); choose(matches[0].path) } }} />
      <div className="workspace-search-results"><ul aria-label="Available workspaces">{matches.map((item, index) => <li key={item.path}><button ref={node => { results.current[index] = node }} type="button" onClick={() => choose(item.path)} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); results.current[(index + 1) % matches.length]?.focus() } if (event.key === 'ArrowUp') { event.preventDefault(); if (index === 0) input.current?.focus(); else results.current[index - 1]?.focus() } }}><span className="side-icon">{item.icon}</span><span><strong>{item.label}</strong><small>{item.group}</small></span><span aria-hidden="true">↗</span></button></li>)}</ul>{matches.length === 0 && <div className="chms-empty-state"><strong>No matching workspace</strong><p>Try another name. Only pages permitted by your role appear here.</p></div>}</div>
      <div className="workspace-search-footer"><span>↑ ↓ to move · Enter to open</span><span>Esc to close</span></div>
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
