import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { useChms } from '../chms/api'
import { can } from '../chms/core'
import { ChmsIcon } from '../chms/ChmsApp'
import { useRequestChoice } from '../chms/member/CertificateHandoff'
import { questionText } from '../chms/home/task-help'
import { memberRequest, matchesWorkspace, searchParish, searchRank, workspaceActions } from '../chms/home/search'
import { familySearch } from '../chms/family/welcome'

export interface WorkspaceDestination { path: string; label: string; group: string; icon?: ReactNode }

// Load Journey's account page in a fresh document, outside the demo router.
// Only the canonical HTTPS origin serves it locally.
const journeyOrigin = 'https://apps.orthodoxplatform.com'
const products = {
  path: '/my-products',
  label: 'My products',
  group: 'Orthodox Metrics account',
  terms: 'om apps purchases purchased subscriptions login sign log in',
}

export function MyProductsLink({ ref }: { ref?: Ref<HTMLAnchorElement> }) {
  const hint = useId()
  const href = window.location.origin === journeyOrigin ? products.path : journeyOrigin + products.path
  return <a className="workspace-products" ref={ref} href={href} rel="noreferrer" referrerPolicy="no-referrer"
    aria-label={products.label} aria-describedby={hint} title="Open My products in OM Journey with your Orthodox Metrics account">
    <span className="side-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>
      </svg>
    </span>
    <span><strong>{products.label}</strong><small id={hint}>{products.group}<span className="sr-only"> outside this demo</span></small></span>
    <span className="side-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 19 19 5M7 5h12v12"/>
      </svg>
    </span>
  </a>
}

// A route may focus its own request, row or editor. Give that precedence over
// the page heading, including while a lazy workspace is opening.
export function focusWorkspace(origin?: Element) {
  const main = document.getElementById('journey-workspace')
  if (!main || main.inert || document.querySelector('dialog[open]')) return
  const active = document.activeElement
  if (origin && active && active !== document.body) {
    if (active !== origin || active.matches('[role="tab"], select')) return
  }
  const focus = () => {
    const heading = Array.from(main.querySelectorAll<HTMLElement>('h1')).find(node => node.getClientRects().length)
    if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1
    const target = heading ?? main
    target.focus({ preventScroll: true })
  }
  if (!main.querySelector('.chms-route-loading')) { focus(); return }
  main.focus({ preventScroll: true })
  const observer = new MutationObserver(() => {
    if (main.querySelector('.chms-route-loading')) return
    observer.disconnect()
    if (document.activeElement === main) focus()
  })
  observer.observe(main, { childList: true, subtree: true })
  return () => observer.disconnect()
}

export function WorkspaceSearch({ items, onNavigate }: { items: WorkspaceDestination[]; onNavigate: (path: string, prepare?: () => boolean) => boolean }) {
  const { state, context } = useChms()
  const start = useRequestChoice()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(12)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const navigating = useRef(false)
  const beforeHelp = useRef('')
  const more = useRef<HTMLButtonElement>(null)
  const results = useRef<Array<HTMLButtonElement | HTMLAnchorElement | null>>([])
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
      { path: '/my-parish/family/prayer-card', label: 'Prayer card', group: 'Personal · Living & departed', icon: <ChmsIcon name="candle"/> },
    ] : [{ path: '/parish/sunday', label: 'Prepare for Sunday', group: 'Service plan', icon: <ChmsIcon name="book"/> }]),
    ...(can(context, 'people.manage') ? [
      { path: '/people/welcome', label: 'Welcome a family', group: 'Register a household', icon: <ChmsIcon name="family"/> },
      { path: '/people/follow-ups', label: 'Family follow-ups', group: 'Parish office', icon: <ChmsIcon name="people"/> },
      { path: '/orthodox/references', label: 'OM Records', group: 'Sacramental references', icon: <ChmsIcon name="book"/> },
    ] : []),
  ]
  const normalized = familySearch(query)
  const question = questionText(normalized)
  const guided = question !== undefined
  const request = open && normalized ? memberRequest(state, context, normalized) : undefined
  const suggestions = open && !request ? workspaceActions(state, context, query) : []
  const actions: WorkspaceDestination[] = suggestions.map(item => ({ ...item, icon: <ChmsIcon name={item.symbol}/> }))
  function browseTasks() {
    if (!guided) beforeHelp.current = query
    update(guided ? beforeHelp.current : 'How do I ')
    input.current?.focus()
  }
  // Keep the current service draft intact. A user already in that editor
  // changes the service with its own confirmation, not by rerouting.
  if (request) {
    if (request.path === location.pathname) actions.push({path:request.path, label:'Return to request',
      group:'Use Change service to switch', icon:<ChmsIcon name="cross"/>})
    else actions.push({path:request.path, label:request.label, group:request.group, icon:<ChmsIcon name={request.symbol}/>})
  }
  // A personal sidebar destination may also have a search shortcut with
  // more descriptive keywords. Keep a single result for each matching route.
  const seen = new Set(actions.map(item => item.path))
  const destinations = [...shortcuts, ...items].filter(item => {
    if (seen.has(item.path) || !matchesWorkspace(item, normalized)) return false
    seen.add(item.path)
    return true
  })
  const accountQuery = (question ?? normalized).replace(/^(?:open|view|find|see|access) /, '')
  if (accountQuery && matchesWorkspace(products, accountQuery)) destinations.push(products)
  const pages = [...actions, ...destinations]
    .sort((a, b) => searchRank(a.label, normalized) - searchRank(b.label, normalized))
  const records = open ? searchParish(state, context, query).map(item => ({ ...item, icon: <ChmsIcon name={item.symbol}/> })) : []
  const all = [...pages, ...records]
  const matches = all.slice(0, limit)
  const leaders = pages.length ? pages : records
  const exactRecord = records.length > 0 && searchRank(records[0].label, normalized) === 0
  // A partial search like “Orthodox” shouldn't take someone out of the demo.
  const partialAccount = leaders[0] === products && !/\b(?:products?|apps|purchases|account|login|sign in|log in)\b/.test(accountQuery)
  const needsChoice = !normalized || partialAccount || (pages.length > 0 && exactRecord) || (leaders.length > 1 &&
    searchRank(leaders[0].label, normalized) === searchRank(leaders[1].label, normalized))
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]') && !dialog.current?.open) return
        event.preventDefault()
        if (!event.repeat) setOpen(current => !current)
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null
      update('')
      node.showModal()
      input.current?.focus()
    }
    if (!open && node.open) {
      beforeHelp.current = ''
      const previous = opener.current
      opener.current = null
      node.close()
      update('')
      if (navigating.current) {
        navigating.current = false
        return focusWorkspace()
      }
      if (previous?.isConnected) previous.focus({ preventScroll: true })
      if (!previous || document.activeElement !== previous) trigger.current?.focus()
    }
  }, [open])
  useEffect(() => {
    // A soft keyboard can shrink the visual viewport without affecting vh.
    const viewport = window.visualViewport
    const node = dialog.current
    if (!open || !node || !viewport) return
    const fit = () => {
      node.style.setProperty('--search-height', viewport.height + 'px')
      node.style.setProperty('--search-offset', viewport.offsetTop + 'px')
      node.toggleAttribute('data-compact', viewport.height < 480)
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
    }
  }, [open])
  useEffect(() => {
    if (open) dialog.current?.querySelector('.workspace-search-results')?.scrollTo(0, 0)
  }, [open, query])
  function choose(path: string) {
    const form = suggestions.find(item => item.path === path)?.intake
    const prepare = path === location.pathname ? undefined : form
      ? () => start({kind:'intake',form})
      : request && request.path === path ? () => start({kind:'service',service:request.service}) : undefined
    if (!onNavigate(path,prepare)) return
    navigating.current = true
    setOpen(false)
  }
  return <>
    <button ref={trigger} type="button" className="workspace-search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Search parish" aria-keyshortcuts="Control+K Meta+K" title="Search parish (Ctrl+K)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
      <span>Search parish</span><kbd aria-hidden="true" data-shortcut="Ctrl K"/>
    </button>
    <dialog ref={dialog} className="workspace-search-dialog" data-guided={guided || undefined} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); setOpen(false) }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
      }}>
      <div className="workspace-search-heading">
        <div><h2 id={titleId}>{guided ? 'Task help' : 'Find a workspace'}</h2><p>{guided ? 'Choose a task or finish your question.' : context.role === 'parishioner' ? 'Try “prayer card”, “baptism” or a name.' : 'Search people, services, teams or pages you can open.'}</p></div>
        <button type="button" className="workspace-question" aria-pressed={guided} onClick={browseTasks}>How do I…?</button>
        <button type="button" className="workspace-icon-button" aria-label="Close workspace search" onClick={() => setOpen(false)}>×</button>
      </div>
      <label className="sr-only" htmlFor={titleId + '-input'}>Search workspaces</label>
      <input ref={input} id={titleId + '-input'} className="workspace-search-input" type="search" autoComplete="off" placeholder="Name, event or action…" value={query}
        onChange={event => update(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); results.current[0]?.focus() }
          if (event.key === 'Enter' && matches.length) {
            event.preventDefault()
            if (needsChoice) results.current[0]?.focus()
            else if (matches[0] === products) results.current[0]?.click()
            else choose(matches[0].path)
          }
        }} />
      <div className="workspace-search-results">
        <ul aria-label="Available workspaces">
          {matches.map((item, index) => <li key={item.group + item.path + index} onKeyDown={event => {
            if (event.key === 'Enter' && event.repeat) event.preventDefault()
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              const next = index + 1 < matches.length ? results.current[index + 1] : more.current ?? input.current
              next?.focus()
            }
            if (event.key === 'ArrowUp') { event.preventDefault(); if (index === 0) input.current?.focus(); else results.current[index - 1]?.focus() }
          }}>
            {item === products ? <MyProductsLink ref={node => { results.current[index] = node }}/> :
              <button ref={node => { results.current[index] = node }} type="button" onClick={() => choose(item.path)}>
                <span className="side-icon">{item.icon}</span><span><strong>{item.label}</strong><small>{item.group}</small></span>
                <span aria-hidden="true" className="side-icon"><ChmsIcon name="arrow"/></span>
              </button>}
          </li>)}
          {all.length > matches.length && <li><button ref={more} type="button" onKeyDown={event => {
            if (event.key === 'ArrowUp') { event.preventDefault(); results.current[matches.length - 1]?.focus() }
          }} onClick={() => {
            const next = limit
            setLimit(limit + 12)
            requestAnimationFrame(() => results.current[next]?.focus())
          }}>Show more results</button></li>}
        </ul>
        {matches.length === 0 && <div className="chms-empty-state"><strong>No matching workspace</strong><p>{guided ? 'Try fewer words or browse the tasks for your role.' : 'Try another name or a shorter search.'}</p>
          {guided && <button type="button" className="workspace-question" onClick={() => { update('How do I '); input.current?.focus() }}>All common tasks</button>}</div>}
      </div>
      <div className="workspace-search-footer"><span aria-live="polite">{all.length} {all.length === 1 ? 'result' : 'results'}</span>
        <span>{normalized && needsChoice ? 'Choose a match with ↑ ↓' : '↑ ↓ to move · Enter to open'} · Esc to close</span></div>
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
