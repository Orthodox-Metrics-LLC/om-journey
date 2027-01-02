import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FacilityCard,
  Field,
  MetricCard,
  Notice,
  PageHeader,
  StatusBadge,
  TableRow,
} from './components/omj.tsx'
import JourneyOperator from './components/ombrain/JourneyOperator'
import { DemoContext, useDemo } from './data/DemoContext.tsx'
import {
  DEMO_DATE,
  DemoRepository,
  type NewAsset,
  type NewMaintenanceTask,
  type NewTransaction,
} from './data/repository.ts'
import { assetMetrics, financialTotals, maintenanceMetrics, selectTransactions } from './domain/selectors.ts'
import { buildFinancialReport } from './domain/financial-report.ts'
import { decimalToCents, formatUsdCents } from './domain/money.ts'
import { DomainRuleError } from './domain/rules.ts'
import type { Asset, Direction, FinancialFilters, Transaction } from './domain/types.ts'
import {
  ACCESS_PERSON_STORAGE_KEY,
  can as canAccess,
  profileFor,
  profileMemberships,
  projectRecords,
  readableAudience,
  roleFor,
} from './auth/access.ts'
import {
  MODULES,
  ROLE_CATALOG,
  ROLE_IDS,
  type Action,
  type ModuleId,
  type RoleId,
  type DocumentAudience,
} from './auth/role-policy.ts'
import { DEMO_PROFILES } from './auth/demo-access.seed.ts'
import './app.css'
import ParishOpening from './chms/ParishOpening'
import { ChmsProvider, useChms } from './chms/api'
import { currentMemberDestination, memberNavigation } from './chms/member/navigation'
import { CHMS_NAVIGATION, ChmsIcon, ChmsPage, ChmsRoleMenu, ThemeToggle, chmsNavAllowed, isChmsPath, operationsAllowed } from './chms/ChmsApp'
import { FinancialBridgePanel, OperationsBridgeSync, OperationsConnections } from './chms/OperationsBridge'
import { ROLE_LABELS, type ChmsRole } from './chms/core'
import { focusWorkspace, MyProductsLink, NavigationGroup, WorkspaceSearch } from './components/WorkspaceTools'
import './operator-ui.css'
import './chms/operator-pages.css'
import './chms/home/parish.css'

type RouteKey =
  | 'overview'
  | 'assets'
  | 'income-expenses'
  | 'facilities'
  | 'maintenance'
  | 'vendors'
  | 'reports'
  | 'documents'

const navigation: Array<{ key: RouteKey; label: string; path: string }> = [
  { key: 'overview', label: 'Overview', path: '/overview' },
  { key: 'assets', label: 'Assets & Inventory', path: '/assets' },
  { key: 'income-expenses', label: 'Income & Expenses', path: '/income-expenses' },
  { key: 'facilities', label: 'Facilities', path: '/facilities' },
  { key: 'maintenance', label: 'Maintenance', path: '/maintenance' },
  { key: 'vendors', label: 'Vendors', path: '/vendors' },
  { key: 'reports', label: 'Reports', path: '/reports' },
  { key: 'documents', label: 'Documents', path: '/documents' },
]

const GUIDE_VISITS_KEY = 'omj-demo-access-guide-v1'
function guideVisits() {
  try { return JSON.parse(sessionStorage.getItem(GUIDE_VISITS_KEY) ?? '{}') as Record<string, string> }
  catch { return {} }
}
function recordGuideVisit(key: string, value = 'done') {
  sessionStorage.setItem(GUIDE_VISITS_KEY, JSON.stringify({ ...guideVisits(), [key]: value }))
}

function icon(name: RouteKey) {
  const paths: Record<RouteKey, string> = {
    overview: 'M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z',
    assets: 'M4 7h16v13H4zM8 7V4h8v3M4 12h16',
    'income-expenses': 'M12 2v20M17 6.5c0-1.4-1.8-2.5-4-2.5s-4 1.1-4 2.5 1.8 2.5 4 2.5 4 1.1 4 2.5-1.8 2.5-4 2.5-4-1.1-4-2.5',
    facilities: 'M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6',
    maintenance: 'M14.7 6.3a4 4 0 0 0-5-5l2.1 2.1-2.4 2.4-2.1-2.1a4 4 0 0 0 5 5L19 19.4 21.4 17z',
    vendors: 'M4 21v-9h16v9M7 12V7h10v5M9 7V3h6v4M8 16h2M14 16h2',
    reports: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    documents: 'M6 2h8l4 4v16H6zM14 2v5h5M9 12h6M9 16h6',
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d={paths[name]} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// Task editors can veto navigation before a different record becomes active.
const BEFORE_ROUTE = 'omj:before-route'
const ROUTE_PUSHED = 'omj:route-pushed'
const mayLeaveRoute = (path: string) => window.dispatchEvent(new CustomEvent(BEFORE_ROUTE, { cancelable: true, detail: { path } }))
const routeIndex = () => Number.isSafeInteger(window.history.state?.omjRouteIndex)
  ? window.history.state.omjRouteIndex as number : null

function navigate(path: string, alreadyConfirmed = false, prepare?: () => boolean) {
  if (window.location.pathname === path) return true
  if (!alreadyConfirmed && !mayLeaveRoute(path)) return false
  if (prepare && !prepare()) return false
  const index = routeIndex() ?? 0
  window.history.replaceState({ ...window.history.state, omjRouteIndex: index, scrollY: window.scrollY }, '')
  window.history.pushState({ omjRouteIndex: index + 1, scrollY: 0 }, '', path)
  window.dispatchEvent(new Event(ROUTE_PUSHED))
  return true
}

function AppLink({
  href,
  children,
  className,
  onNavigate,
  current,
}: {
  href: string
  children: React.ReactNode
  className?: string
  onNavigate?: () => void
  current?: boolean
}) {
  return (
    <a
      href={href}
      className={className}
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
          event.preventDefault()
          if (navigate(href)) onNavigate?.()
        }
      }}
    >
      {children}
    </a>
  )
}

function usePath() {
  const [path, setPath] = useState(window.location.pathname)
  const focusOrigin = useRef<Element | null>(null)
  useEffect(() => {
    const origin = focusOrigin.current
    focusOrigin.current = null
    if (!origin) return
    let stop: (() => void) | undefined
    const frame = requestAnimationFrame(() => { stop = focusWorkspace(origin) })
    return () => { cancelAnimationFrame(frame); stop?.() }
  }, [path])
  useEffect(() => {
    if (routeIndex() === null) window.history.replaceState({ ...window.history.state, omjRouteIndex: 0 }, '')
    if (window.location.pathname === '/') window.history.replaceState(window.history.state, '', '/parish' + window.location.search)
    let displayedPath = window.location.pathname
    let displayedIndex = routeIndex() ?? 0
    let restoring = false
    const syncRoute = (event?: Event) => {
      // Search dialogs manage their own focus. Preserve back/forward scroll
      // restoration and let the new page handle any more specific target.
      focusOrigin.current = event?.type === ROUTE_PUSHED && displayedPath !== window.location.pathname &&
        !document.querySelector('dialog[open]') ? document.activeElement : null
      displayedPath = window.location.pathname
      displayedIndex = routeIndex() ?? 0
      setPath(displayedPath)
      window.requestAnimationFrame(() => window.scrollTo({ top: Number(window.history.state?.scrollY ?? 0) }))
    }
    const onTraverse = () => {
      const nextIndex = routeIndex()
      if (restoring && nextIndex === displayedIndex && window.location.pathname === displayedPath) {
        restoring = false
        return
      }
      restoring = false
      if (window.location.pathname !== displayedPath && !mayLeaveRoute(window.location.pathname)) {
        if (nextIndex !== null && nextIndex !== displayedIndex) {
          restoring = true
          window.history.go(displayedIndex - nextIndex)
        } else {
          // An unnumbered SPA entry from an older export.
          window.history.pushState({ omjRouteIndex: displayedIndex, scrollY: window.scrollY }, '', displayedPath)
        }
        return
      }
      syncRoute()
    }
    window.addEventListener('popstate', onTraverse)
    window.addEventListener(ROUTE_PUSHED, syncRoute)
    return () => {
      window.removeEventListener('popstate', onTraverse)
      window.removeEventListener(ROUTE_PUSHED, syncRoute)
    }
  }, [])
  return path === '/' ? '/parish' : path
}

function money(cents: number) {
  return formatUsdCents(cents)
}

function titleCase(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function monthLabel(period: string) {
  const [year, month] = period.split('-')
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(Number(year), Number(month) - 1, 1)))
}

function parishDate(timestamp: string | null) {
  if (!timestamp) return 'Not recorded'
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  }).format(new Date(timestamp))
}

function FormDialog({
  open,
  title,
  eyebrow,
  busy,
  dirty,
  onClose,
  children,
}: {
  open: boolean
  title: string
  eyebrow: string
  busy: boolean
  dirty: boolean
  onClose: () => void
  children: React.ReactNode
}) {
  const dialogRef = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const busyRef = useRef(busy)
  const dirtyRef = useRef(dirty)
  const onCloseRef = useRef(onClose)
  busyRef.current = busy
  dirtyRef.current = dirty
  onCloseRef.current = onClose
  const titleId = `dialog-${title.toLowerCase().replace(/\W+/g, '-')}`
  const requestClose = () => {
    if (busyRef.current) return
    if (dirtyRef.current && !window.confirm('Discard your unsaved changes?')) return
    onCloseRef.current()
  }
  useEffect(() => {
    if (!open) return
    returnFocus.current = document.activeElement as HTMLElement
    const dialog = dialogRef.current
    const focusable = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]')
    focusable?.[0]?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); requestClose(); return }
      if (event.key !== 'Tab' || !dialog) return
      const items = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]')]
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => {
      document.removeEventListener('keydown', keydown)
      returnFocus.current?.focus()
    }
  }, [open])
  if (!open) return null
  return (
    <div className="modal-layer" role="presentation">
      <section ref={dialogRef} className="form-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dialog-heading">
          <div><p className="eyebrow">{eyebrow}</p><h2 id={titleId}>{title}</h2></div>
          <button onClick={requestClose} aria-label="Close" disabled={busy}>×</button>
        </div>
        {children}
      </section>
    </div>
  )
}

function DemoMenu() {
  const { repository, authorization, principalId, profile, role, switchPerson, refresh, interaction } = useDemo()
  const [open, setOpen] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const people = profileMemberships(authorization)
  const currentRole = role ? ROLE_CATALOG[role] : null
  useEffect(() => {
    if (!open) return
    const popover = popoverRef.current
    const focusable = () => [...(popover?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') ?? [])]
    const selected = popover?.querySelector<HTMLElement>('[aria-current="true"]')
    ;(selected ?? focusable()[0])?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        window.requestAnimationFrame(() => triggerRef.current?.focus())
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])
  return (
    <div className="demo-menu">
      <button ref={triggerRef} type="button" className="omj-button omj-button--quiet omj-button--md persona-trigger" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="dialog" aria-controls="persona-menu">
        <span>Demo · View as {profile?.display_name.split(' ')[0] ?? 'No one'}</span>
        {currentRole && <small>{currentRole.label}</small>}
      </button>
      {open && (
        <div ref={popoverRef} className="demo-popover persona-popover" id="persona-menu" role="dialog" aria-modal="true" aria-label="Choose a demo person">
          <p className="eyebrow">Role preview</p>
          <strong>Choose a sample person</strong>
          <p className="muted">Fictional parish data · one role per person</p>
          {interaction.busy && <Notice tone="warning">Finish saving before changing people.</Notice>}
          <p>Operational date: November 4, 2026</p>
          <p className="muted">{repository.persistent ? 'Changes are saved in this browser.' : 'Session-only: changes clear when this page is closed or reloaded.'}</p>
          <StatusBadge label={repository.persistent ? 'Durable browser storage' : 'Session-only storage'} tone={repository.persistent ? 'success' : 'warning'} />
          {error && <Notice tone="danger">{error}</Notice>}
          <hr />
          <div className="persona-list">
            {people.map((person) => {
              const personRole = person.membership?.status === 'active' && ROLE_IDS.includes(person.membership.role as RoleId)
                ? person.membership.role as RoleId : null
              return (
                <button
                  key={person.principal_id}
                  className={principalId === person.principal_id ? 'persona-option active' : 'persona-option'}
                  aria-current={principalId === person.principal_id ? 'true' : undefined}
                  disabled={!personRole || interaction.busy}
                  onClick={() => {
                    if (switchPerson(person.principal_id)) setOpen(false)
                  }}
                >
                  <span><strong>{person.display_name}</strong><small>{personRole ? ROLE_CATALOG[personRole].label : 'No active access'}</small></span>
                  {personRole && <span className="persona-summary">{ROLE_CATALOG[personRole].summary}</span>}
                </button>
              )
            })}
          </div>
          <div className="persona-links">
            <button className="menu-action" onClick={() => { navigate('/my-access'); setOpen(false) }}>My access</button>
            <button className="menu-action" onClick={() => { navigate('/compare-roles'); setOpen(false) }}>Compare roles</button>
            <button className="menu-action" onClick={() => { navigate('/access-guide'); setOpen(false) }}>Explore access guide</button>
            <button className="menu-action" onClick={() => { navigate('/projector-guide'); setOpen(false) }}>Projector workflow</button>
            <button className="menu-action" onClick={() => { navigate('/maintenance-expense-guide'); setOpen(false) }}>HVAC expense workflow</button>
            <button className="menu-action" onClick={() => { navigate('/monthly-activity-guide'); setOpen(false) }}>Review monthly activity</button>
            {role !== 'parish_administrator' && <button className="menu-action" onClick={() => { const admin = people.find((person) => person.membership?.status === 'active' && person.membership.role === 'parish_administrator'); if (admin && switchPerson(admin.principal_id)) setOpen(false) }}>Return to administrator</button>}
          </div>
          <button className="menu-action danger-text" onClick={() => { setOpen(false); setConfirmReset(true) }}>
            Reset demo
            <span>Restore only OM Journey sample data</span>
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirmReset}
        title="Reset the OM Journey demo?"
        description="This restores sample records, file bytes, October 2026, role assignments, access history, and the Alex administrator preview. It does not clear other browser data."
        confirmLabel="Reset demo"
        busy={busy}
        error={error}
        onCancel={() => setConfirmReset(false)}
        onConfirm={async () => {
          setBusy(true)
          setError('')
          try {
            await repository.reset()
            sessionStorage.setItem(ACCESS_PERSON_STORAGE_KEY, '9001')
            sessionStorage.removeItem(GUIDE_VISITS_KEY)
            switchPerson('9001')
            refresh()
            setConfirmReset(false)
            setOpen(false)
            navigate('/overview', true)
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'The demo could not be reset. Your current data was preserved.')
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}

function Shell({ path }: { path: string }) {
  const { repository, state, role, profile, principalId, switchPerson } = useDemo()
  const chms = useChms()
  const onChmsPage = isChmsPath(path)
  const showOperations = operationsAllowed(chms.role)
  const legacyPerson: Record<ChmsRole, string> = { priest: 'demo:leadership', administrator: '9001', secretary: 'demo:viewer', treasurer: 'demo:treasurer', council: 'demo:leadership', ministry_leader: 'demo:viewer', operations: '9002', maintenance: '9003', parishioner: 'demo:viewer' }
  const [mobileOpen, setMobileOpen] = useState(false)
  const [isCompact, setIsCompact] = useState(() => window.matchMedia('(max-width: 1023px)').matches)
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)')
    const change = () => {
      setIsCompact(media.matches)
      if (!media.matches) setMobileOpen(false)
    }
    media.addEventListener('change', change)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && mobileOpen && media.matches && !document.querySelector('dialog[open]')) {
        const targets = [menuButton.current, ...document.querySelectorAll<HTMLElement>('#primary-sidebar a[href], #primary-sidebar summary, #primary-sidebar button:not(:disabled)')].filter((element): element is HTMLElement => !!element && element.getClientRects().length > 0)
        const current = targets.indexOf(document.activeElement as HTMLElement)
        const next = (current + (event.shiftKey ? -1 : 1) + targets.length) % targets.length
        event.preventDefault()
        targets[next]?.focus()
      }
      if (event.key === 'Escape' && mobileOpen) {
        setMobileOpen(false)
        menuButton.current?.focus()
      }
    }
    document.addEventListener('keydown', escape)
    return () => { media.removeEventListener('change', change); document.removeEventListener('keydown', escape) }
  }, [mobileOpen])
  const route = navigation.find((item) => path === item.path || path.startsWith(`${item.path}/`))
  const allowedModules = new Set<ModuleId>(role && showOperations ? ROLE_CATALOG[role].navigation : [])
  const parishItems = CHMS_NAVIGATION.filter(item => chmsNavAllowed(item.path, chms.context))
  const memberView = chms.role === 'parishioner'
  const memberMenu = memberView ? memberNavigation(parishItems) : undefined
  const groups = memberMenu ? ['Parish life', 'Parish resources'] : ['Parish life', 'Administration']
  const searchItems = memberMenu ? [...memberMenu.personal,...memberMenu.parish] : parishItems
  // The personal tab bar stays visible on wide screens. Use the extra sidebar
  // space for parish-wide resources, with all personal links in the phone drawer.
  const desktopMember = memberMenu && !isCompact
  const sidebarItems = desktopMember ? [...memberMenu.personal.slice(0,1),...memberMenu.parish] : searchItems
  const secondary = new Set(memberMenu ? memberMenu.parish.filter(item => !desktopMember ||
    ['/my-parish/requests/forms','/stewardship/funds','/communications/preferences','/connections'].includes(item.path)).map(item => item.path)
    : ['/stewardship','/forms','/connections'])
  const activeMember = memberMenu ? currentMemberDestination(path) : undefined
  const activeSidebar = desktopMember && memberMenu.personal.some(item => item.path === activeMember) ? '/parish' : activeMember
  const inSection = (href:string) => memberView ? href === activeSidebar : path === href || path.startsWith(href + '/')
  const currentParish = searchItems.find(item => memberView ? activeMember === item.path : inSection(item.path))
  // Keep personal names and sensitive record titles out of browser history.
  const workspaceLabel = currentParish?.label || route?.label
  useEffect(() => {
    document.title = workspaceLabel ? workspaceLabel + ' · OM Journey' : 'OM Journey — Orthodox Metrics'
  }, [workspaceLabel])
  const guides = [{ path: '/projector-guide', label: 'Equipment purchase guide' }, { path: '/maintenance-expense-guide', label: 'Maintenance expense guide' }, { path: '/monthly-activity-guide', label: 'Monthly activity guide' }, { path: '/access-guide', label: 'Access guide' }]
  const destinations = [
    ...searchItems.map(item => ({ ...item, group: groups[secondary.has(item.path) ? 1 : 0], icon: <ChmsIcon name={item.icon} /> })),
    ...navigation.filter(item => allowedModules.has(item.key)).map(item => ({ ...item, group: 'Parish operations', icon: icon(item.key) })),
    ...(showOperations ? guides.map(item => ({ ...item, group: 'Guides & help', icon: icon('documents') })) : []),
    ...(role === 'parish_administrator' && showOperations ? [{ path: '/team-access', label: 'Team & access', group: 'Settings', icon: icon('vendors') }] : []),
  ]
  return (
    <div className={onChmsPage ? "app-shell parish-shell" : "app-shell"}>
      <a href="#journey-workspace" className="workspace-skip-link">Skip to workspace</a>
      <header className="topbar">
        <button ref={menuButton} className="mobile-menu" onClick={() => setMobileOpen((value) => !value)} aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileOpen} aria-controls="primary-sidebar">
          <span />
          <span />
          <span />
        </button>
        <AppLink href="/parish" className="brand" aria-label="OM Journey home">
          <span className="brand-mark">OM</span>
          <span>
            <strong>Journey</strong>
            <small>Orthodox Metrics</small>
          </span>
        </AppLink>
        <div className="workspace-location"><span>{onChmsPage ? 'Parish workspace' : 'Parish operations'}</span><strong>{currentParish?.label ?? route?.label ?? 'Journey'}</strong></div>
        <WorkspaceSearch items={destinations} onNavigate={(destination, prepare) => { const changed = navigate(destination, false, prepare); if (changed) setMobileOpen(false); return changed }} />
        <ChmsRoleMenu onSwitch={(next) => switchPerson(legacyPerson[next])} />
        {(onChmsPage || showOperations) && (
          <JourneyOperator key={JSON.stringify([chms.context.actorId, principalId, role, state.generation, onChmsPage])}
            parish={onChmsPage} />
        )}
        <ThemeToggle />
        {!onChmsPage && showOperations && <DemoMenu />}
      </header>
      {mobileOpen && <div className="nav-backdrop" aria-hidden="true" onClick={() => {setMobileOpen(false); menuButton.current?.focus()}} />}
      <aside id="primary-sidebar" aria-label="Workspace navigation" className={`sidebar ${mobileOpen ? 'open' : ''}`} aria-hidden={isCompact && !mobileOpen ? true : undefined} inert={isCompact && !mobileOpen ? true : undefined}>
        <div className="parish-label">
          <span className="parish-monogram">SM</span>
          <span>
            <strong>{chms.state.settings.parishName}</strong>
            <small>Fictional parish · Demo</small>
          </span>
        </div>
        <nav aria-label="Main navigation">
          <MyProductsLink />
          {groups.map((label, index) => {
            const items = sidebarItems.filter(item => secondary.has(item.path) === (index === 1))
            return items.length > 0 && <NavigationGroup key={label + (memberView ? isCompact ? '-drawer' : '-member' : '-staff')}
              id={memberView ? (isCompact ? 'drawer-' : 'member-') + index : index === 0 ? 'parish' : 'administration'}
              initiallyOpen={!memberView || !isCompact || index === 0} label={label} active={items.some(item => inSection(item.path))}>{items.map(item => <AppLink key={item.path} href={item.path} className={`side-link ${inSection(item.path) ? 'active' : ''}`} current={inSection(item.path)} onNavigate={() => setMobileOpen(false)}><span className="side-icon"><ChmsIcon name={item.icon} /></span>{item.label}</AppLink>)}</NavigationGroup>
          })}
          {showOperations && <NavigationGroup id="operations" label="Parish operations" active={!!route} initiallyOpen={false}>{navigation.filter(item => allowedModules.has(item.key)).map(item => <AppLink key={item.key} href={item.path} className={`side-link ${route?.key === item.key ? 'active' : ''}`} current={route?.key === item.key} onNavigate={() => setMobileOpen(false)}><span className="side-icon">{icon(item.key)}</span>{item.label}</AppLink>)}</NavigationGroup>}
          {showOperations && <NavigationGroup id="guides" label="Guides & help" active={guides.some(item => item.path === path)} initiallyOpen={false}>{guides.map(item => <AppLink key={item.path} href={item.path} className={`side-link ${path === item.path ? 'active' : ''}`} current={path === item.path} onNavigate={() => setMobileOpen(false)}><span className="side-icon">{icon('documents')}</span>{item.label}</AppLink>)}</NavigationGroup>}
        </nav>
        {role === 'parish_administrator' && showOperations && (
          <div className="settings-nav">
            <span>Settings</span>
            <AppLink href="/team-access" className={`side-link ${path.startsWith('/team-access') ? 'active' : ''}`} current={path.startsWith('/team-access')} onNavigate={() => setMobileOpen(false)}>
              <span className="side-icon">{icon('vendors')}</span>
              Team & access
            </AppLink>
          </div>
        )}
        <div className="sidebar-foot">
          <span>{onChmsPage ? ROLE_LABELS[chms.role] : profile?.display_name ?? 'No active person'}</span>
          <small>Fictional identity · not production sign-in</small>
        </div>
      </aside>
      <main id="journey-workspace" className="workspace" tabIndex={-1} inert={isCompact && mobileOpen ? true : undefined}>
        <OperationsBridgeSync />
        <div className={onChmsPage ? "context-strips sr-only" : "context-strips"}>
          <div className="role-context" aria-live="polite"><span className="workspace-demo-label">Local demonstration</span>{onChmsPage ? `Viewing as ${ROLE_LABELS[chms.role]}` : `Viewing as ${profile?.display_name ?? 'no active person'}${role ? ` — ${ROLE_CATALOG[role].label}` : ''}`}</div>
          <div className={`storage-strip ${repository.persistent ? 'durable' : 'session'}`}>
            {onChmsPage ? 'Local API storage · fictional data' : repository.persistent ? 'Saved in this browser' : 'Session-only mode — changes will not survive reload'}
          </div>
        </div>
        <Page key={`${principalId}:${role ?? 'none'}:${state.generation}:${chms.role}`} path={path} route={route?.key} />
        {showOperations && (path === '/income-expenses' || path === '/reports') && <FinancialBridgePanel />}
        {showOperations && <OperationsConnections path={path} />}
      </main>
    </div>
  )
}

function OverviewPage() {
  const { state, role, profile, can } = useDemo()
  const records = state.records
  const maintenance = maintenanceMetrics(records.oj_maintenance_tasks, {
    tenantId: '1',
    asOf: DEMO_DATE,
    completionMonth: '2026-11',
  })
  const assets = assetMetrics(records.oj_assets, '1')
  const firstName = profile?.display_name.split(' ')[0] ?? 'Parish team'
  if (role === 'maintenance_team') {
    return (
      <>
        <PageHeader title="Your work" subtitle="Tasks assigned to you and the related records you need." context={<span>St. Mark Parish · November 4, 2026</span>} />
        <section className="metrics-grid assigned-metrics">
          <MetricCard label="Open tasks" value={maintenance.openCount} context={`Assigned to ${firstName} · ${maintenance.completedCount} completed in history`} />
        </section>
        <section className="assigned-work-list">
          {maintenance.openTasks.map((task) => (
            <article className="panel assigned-task-card" key={task.id}>
              <h2>{task.title}</h2>
              <p>{records.oj_facilities.find((row) => row.id === task.facility_id)?.name ?? 'Parish'} · Task {task.id}</p>
              <strong>Due {task.due_date ? new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${task.due_date}T00:00:00Z`)) : 'not set'} · {titleCase(task.status)}</strong>
              <p>{task.description}</p>
              <Button tone="secondary" onClick={() => navigate(`/maintenance/${task.id}`)}>View task</Button>
            </article>
          ))}
          {maintenance.completedTasks.length > 0 && (
            <section className="panel recently-completed">
              <h2>Recently completed</h2>
              {maintenance.completedTasks.map((task) => <AppLink key={task.id} href={`/maintenance/${task.id}`}><strong>{task.title}</strong><span>Task {task.id} · Completed {parishDate(task.completed_at)}</span></AppLink>)}
            </section>
          )}
        </section>
        <section className="panel mobile-access-card">
          <h2>My access</h2>
          <p>Work on assigned tasks and view their related operational records. Financial records and team access are unavailable.</p>
          <Button tone="secondary" onClick={() => navigate('/my-access')}>View my access</Button>
        </section>
      </>
    )
  }
  const financialAccess = can('transactions.read')
  const totals = financialAccess ? financialTotals(records.oj_transactions, {
    tenantId: '1', period: state.period, currency: 'USD',
  }) : null
  const operationalOnly = role === 'operations_coordinator' || role === 'parish_viewer'
  return (
    <>
      <PageHeader
        title={operationalOnly ? 'Your parish at a glance' : role === 'treasurer' ? 'Financial stewardship' : 'Good morning'}
        subtitle={operationalOnly ? `${firstName}, here is the operational work that needs your attention.` : role === 'treasurer' ? `${firstName}, review this month’s parish activity.` : 'Here is what needs attention across St. Mark Parish.'}
        context={<span>Operational view as of November 4, 2026</span>}
        primaryAction={<Button onClick={() => navigate(financialAccess && role === 'treasurer' ? '/income-expenses' : '/assets')}>{financialAccess && role === 'treasurer' ? 'Open finances' : 'Explore parish records'}</Button>}
      />
      <section className={`metrics-grid ${financialAccess ? 'four' : ''}`}>
        {financialAccess && totals ? <>
          <MetricCard label="Income" value={money(totals.incomeCents)} context={monthLabel(state.period)} href="/income-expenses" onClick={(e) => { e.preventDefault(); navigate('/income-expenses') }} />
          <MetricCard label="Expenses" value={money(totals.expenseCents)} context={monthLabel(state.period)} href="/income-expenses" onClick={(e) => { e.preventDefault(); navigate('/income-expenses') }} />
          <MetricCard label="Net activity" value={money(totals.netCents)} context={monthLabel(state.period)} href="/reports" onClick={(e) => { e.preventDefault(); navigate('/reports') }} />
        </> : <>
          <MetricCard label="Asset records" value={assets.activeRecordCount} context="Parish property and equipment" />
          <MetricCard label="Needs attention" value={assets.needsAttentionCount} context="Poor or needing repair" />
        </>}
        <MetricCard label={financialAccess ? 'Open maintenance' : 'Unresolved tasks'} value={maintenance.openCount} context={maintenance.overdueCount ? `Includes ${maintenance.overdueCount} overdue tasks` : 'As of Nov 4'} href="/maintenance" onClick={(e) => { e.preventDefault(); navigate('/maintenance') }} />
      </section>
      <div className="overview-grid">
        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Needs attention</p>
              <h2>Parish follow-up</h2>
            </div>
            <AppLink href="/maintenance">View all</AppLink>
          </div>
          <div className="attention-list">
            {maintenance.overdueTasks.map((task) => (
              <AppLink href={`/maintenance/${task.id}`} key={task.id} className="attention-row">
                <span className="attention-dot danger" />
                <span><strong>{task.title}</strong><small>Overdue · due {task.due_date}</small></span>
                <span aria-hidden="true">→</span>
              </AppLink>
            ))}
            {records.oj_assets.filter((asset) => asset.status === 'active' && ['poor', 'needs_repair'].includes(asset.condition)).slice(0, 3).map((asset) => (
              <AppLink href={`/assets/${asset.id}`} key={asset.id} className="attention-row">
                <span className="attention-dot warning" />
                <span><strong>{asset.name}</strong><small>{titleCase(asset.condition)}</small></span>
                <span aria-hidden="true">→</span>
              </AppLink>
            ))}
          </div>
        </section>
        <section className="panel parish-summary">
          <p className="eyebrow">Parish operations</p>
          <h2>At a glance</h2>
          <dl>
            <div><dt>Active asset records</dt><dd>{assets.activeRecordCount}</dd></div>
            <div><dt>Facilities</dt><dd>{records.oj_facilities.filter((row) => row.status === 'active').length}</dd></div>
            <div><dt>Due this week</dt><dd>{maintenance.dueThisWeekCount}</dd></div>
            <div><dt>Documents</dt><dd>{records.oj_documents.filter((row) => !row.deleted_at).length}</dd></div>
          </dl>
        </section>
      </div>
    </>
  )
}

function AssetForm({ onClose, onSaved }: { onClose: () => void; onSaved: (asset: Asset) => void }) {
  const { repository, principalId, state, setInteraction } = useDemo()
  const [form, setForm] = useState<NewAsset>({
    name: 'Parish Hall projector', inventory_code: 'ELE-020', category: 'Electronics',
    facility_id: '102', quantity: '1.00', unit_of_measure: 'each', condition: 'good',
    status: 'active', purchase_date: null, acquisition_value: null,
    notes: 'Portable projector for Parish Hall presentations and parish programs.',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  useEffect(() => {
    setInteraction({ dirty: true, busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [busy, setInteraction])
  const update = (key: keyof NewAsset, value: string | null) => setForm((current) => ({ ...current, [key]: value }))
  return <FormDialog open title="Add asset" eyebrow="Assets & inventory" busy={busy} dirty={false} onClose={onClose}>
    <Notice tone="info">This workflow registers one real parish asset. Saving does not create a financial entry.</Notice>
    {error && <Notice tone="danger" title="Asset not saved">{error}</Notice>}
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError(''); setFieldErrors({})
      try { onSaved(await repository.createAsset(form, principalId)) }
      catch (reason) {
        if (reason instanceof DomainRuleError && reason.field) setFieldErrors({ [reason.field]: reason.message })
        else setError(reason instanceof Error ? reason.message : 'The asset could not be saved.')
      } finally { setBusy(false) }
    }}>
      <div className="form-grid">
        <Field id="asset-name" label="Asset name" value={form.name} error={fieldErrors.name} onChange={(event) => update('name', event.target.value)} required />
        <Field id="asset-code" label="Inventory code" value={form.inventory_code ?? ''} error={fieldErrors.inventory_code} onChange={(event) => update('inventory_code', event.target.value || null)} required />
        <Field id="asset-category" label="Category" value={form.category} error={fieldErrors.category} onChange={(event) => update('category', event.target.value)} required />
        <Field id="asset-facility" label="Facility" kind="select" value={form.facility_id ?? ''} options={state.records.oj_facilities.filter((row) => row.status === 'active').map((row) => ({ value: row.id, label: row.name }))} onChange={(event) => update('facility_id', event.target.value)} required />
        <Field id="asset-quantity" label="Quantity" value={form.quantity} inputMode="decimal" error={fieldErrors.quantity} onChange={(event) => update('quantity', event.target.value)} required />
        <Field id="asset-unit" label="Unit" value={form.unit_of_measure} onChange={(event) => update('unit_of_measure', event.target.value)} required />
        <Field id="asset-condition" label="Condition" kind="select" value={form.condition} options={[{ value: 'good', label: 'Good' }, { value: 'fair', label: 'Fair' }, { value: 'poor', label: 'Poor' }, { value: 'needs_repair', label: 'Needs repair' }]} onChange={(event) => update('condition', event.target.value)} required />
        <Field id="asset-status" label="Lifecycle" kind="select" value={form.status} options={[{ value: 'active', label: 'Active' }]} onChange={(event) => update('status', event.target.value)} required />
      </div>
      <div className="dialog-actions"><Button tone="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" busy={busy}>Save asset</Button></div>
    </form>
  </FormDialog>
}

function RepairTaskForm({ asset, onClose, onSaved }: { asset: Asset; onClose: () => void; onSaved: (id: string) => void }) {
  const { repository, principalId, setInteraction } = useDemo()
  const [title, setTitle] = useState('Repair Parish Hall projector')
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setInteraction({ dirty: true, busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [busy, setInteraction])
  return <FormDialog open title="Create maintenance task" eyebrow={asset.name} busy={busy} dirty={false} onClose={onClose}>
    <Notice tone="info">This task will be assigned to Sam Rivera with the projector and Parish Hall already linked.</Notice>
    {error && <Notice tone="danger">{error}</Notice>}
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError('')
      try {
        const input: NewMaintenanceTask = {
          title, description: 'Inspect and repair the Parish Hall projector, then document the completed work.',
          facility_id: asset.facility_id, asset_id: asset.id, vendor_id: null,
          assigned_to_principal: '9003', priority, due_date: '2026-11-08',
        }
        onSaved((await repository.createMaintenanceTask(input, principalId)).id)
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'The maintenance task could not be created.') }
      finally { setBusy(false) }
    }}>
      <div className="form-grid one">
        <Field id="repair-title" label="Task title" value={title} onChange={(event) => setTitle(event.target.value)} required />
        <Field id="repair-assignee" label="Assigned to" value="Sam Rivera" readOnly />
        <Field id="repair-priority" label="Priority" kind="select" value={priority} options={['low', 'normal', 'high'].map((value) => ({ value, label: titleCase(value) }))} onChange={(event) => setPriority(event.target.value as typeof priority)} />
      </div>
      <div className="dialog-actions"><Button tone="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" busy={busy}>Create task</Button></div>
    </form>
  </FormDialog>
}

function AssetsPage({ detailId }: { detailId?: string }) {
  const { repository, state, principalId, can, role, refresh } = useDemo()
  const [showAssetForm, setShowAssetForm] = useState(false)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const { oj_assets: assets, oj_facilities: facilities } = state.records
  const record = detailId ? assets.find((asset) => asset.id === detailId) : null
  if (detailId && !record) return <NotFound label="asset" />
  if (record) {
    const facility = facilities.find((row) => row.id === record.facility_id)
    const documents = state.records.oj_documents.filter((row) => row.asset_id === record.id && !row.deleted_at)
    const task = state.records.oj_maintenance_tasks.find((row) => row.asset_id === record.id && row.id === state.view.guide.operations?.taskId)
    const isWorkflowAsset = state.view.guide.operations?.assetId === record.id
    const preview = async (documentId: string) => {
      setError('')
      try {
        const blob = await repository.getDocumentFile(documentId, principalId)
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a'); anchor.href = url; anchor.target = '_blank'; anchor.rel = 'noopener'; anchor.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'The file could not be opened.') }
    }
    return (
      <div className="record-page asset-detail-page">
        <PageHeader title={record.name} subtitle={role === 'maintenance_team' ? 'Related assigned-work asset' : 'Asset record'} breadcrumb={<AppLink href={role === 'maintenance_team' ? '/maintenance' : '/assets'}>{role === 'maintenance_team' ? 'Assigned maintenance' : 'Assets & Inventory'}</AppLink>} primaryAction={isWorkflowAsset && can('assets.update') ? <div className="header-actions">{record.condition !== 'needs_repair' && <Button busy={busyAction === 'condition'} onClick={async () => { setBusyAction('condition'); setError(''); try { await repository.updateAssetCondition(record.id, 'needs_repair', principalId); refresh(); setMessage('Projector condition changed to Needs repair.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Condition could not be changed.') } finally { setBusyAction('') } }}>Mark needs repair</Button>}{record.condition === 'needs_repair' && !task && <Button onClick={() => setShowTaskForm(true)}>Create repair task</Button>}</div> : undefined} />
        {message && <Notice tone="success" onDismiss={() => setMessage('')}>{message}</Notice>}
        {error && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
        <section className="panel detail-panel asset-detail-card">
          <div className="detail-status asset-detail-card__status">
            <StatusBadge value={record.condition} />
            <StatusBadge value={record.status} />
          </div>
          <dl className="detail-list asset-detail-grid">
            <div><dt>Inventory code</dt><dd>{record.inventory_code || 'Not assigned'}</dd></div>
            <div><dt>Category</dt><dd>{record.category}</dd></div>
            <div><dt>Facility</dt><dd>{facility ? <AppLink href={`/facilities/${facility.id}`}>{facility.name}</AppLink> : 'Not assigned'}</dd></div>
            <div><dt>Quantity</dt><dd>{Number(record.quantity)} {record.unit_of_measure}</dd></div>
            <div><dt>Purchase date</dt><dd>{record.purchase_date || 'Not recorded'}</dd></div>
            {can('assets.value.read') && <div><dt>Acquisition value</dt><dd>{record.acquisition_value ? money(decimalToCents(record.acquisition_value)) : 'Not recorded'}</dd></div>}
          </dl>
          {record.notes && <div className="notes asset-detail-notes"><strong>Notes</strong><p>{record.notes}</p></div>}
        </section>
        {isWorkflowAsset && can('documents.upload') && !state.view.guide.operations?.warrantyId && <section className="panel workflow-action-card"><div><p className="eyebrow">Projector workflow</p><h2>Add the actual sample warranty</h2><p>Stores the supplied reviewed PDF against this projector and Parish Hall. It does not create an expense.</p></div><Button busy={busyAction === 'warranty'} onClick={async () => { setBusyAction('warranty'); setError(''); try { const doc = await repository.addProjectorWarranty(record.id, principalId); refresh(); setMessage(`${doc.original_filename} was stored with verified bytes.`) } catch (reason) { setError(reason instanceof Error ? reason.message : 'The warranty could not be stored.') } finally { setBusyAction('') } }}>Add sample warranty</Button></section>}
        {documents.length > 0 && <section className="panel related-records"><div className="section-heading"><div><p className="eyebrow">Documents</p><h2>Asset files</h2></div></div>{documents.map((doc) => <div className="related-record-row" key={doc.id}><span><strong>{doc.title}</strong><small>{doc.original_filename} · {(doc.size_bytes / 1024).toFixed(1)} KB</small></span><Button tone="secondary" size="sm" onClick={() => preview(doc.id)}>Preview file</Button></div>)}</section>}
        {task && <section className="panel related-records"><p className="eyebrow">Maintenance</p><h2>Linked repair</h2><AppLink href={`/maintenance/${task.id}`} className="record-link">{task.title} · {titleCase(task.status)}</AppLink></section>}
        {showTaskForm && <RepairTaskForm asset={record} onClose={() => setShowTaskForm(false)} onSaved={(id) => { setShowTaskForm(false); refresh(); navigate(`/maintenance/${id}`) }} />}
      </div>
    )
  }
  const metrics = assetMetrics(assets, '1')
  return (
    <>
      <PageHeader title="Assets & Inventory" subtitle="Keep parish property organized by location and condition." primaryAction={can('assets.create') ? <Button onClick={() => setShowAssetForm(true)}>Add asset</Button> : undefined} />
      {state.view.guide.operations?.assetId && assets.some((row) => row.id === state.view.guide.operations?.assetId) && <Notice tone="info" action={<Button tone="secondary" size="sm" onClick={() => navigate(`/assets/${state.view.guide.operations?.assetId}`)}>Resume projector</Button>}>The projector workflow has a saved asset. Resume uses its recorded ID.</Notice>}
      <section className="metrics-grid">
        <MetricCard label="Active records" value={metrics.activeRecordCount} context="Across the parish" />
        <MetricCard label="Locations" value={metrics.locationCount} context="With active assets" />
        <MetricCard label="Needs attention" value={metrics.needsAttentionCount} context="Poor or needs repair" />
      </section>
      <DataTable
        headings={['Asset', 'Code', 'Category', 'Facility', 'Quantity', 'Condition']}
        className="asset-register"
        columnWidths={['26%', '12%', '18%', '17%', '13%', '14%']}
      >
        {assets.filter((asset) => asset.status === 'active').map((asset) => (
          <TableRow key={asset.id} columns={6}>
            <td className="asset-register__name"><AppLink href={`/assets/${asset.id}`} className="record-link">{asset.name}</AppLink></td>
            <td className="asset-register__code">{asset.inventory_code}</td>
            <td>{asset.category}</td>
            <td>{facilities.find((row) => row.id === asset.facility_id)?.name ?? '—'}</td>
            <td className="asset-register__quantity">{Number(asset.quantity)} <span>{asset.unit_of_measure}</span></td>
            <td className="asset-register__condition"><StatusBadge value={asset.condition} /></td>
          </TableRow>
        ))}
      </DataTable>
      {showAssetForm && <AssetForm onClose={() => setShowAssetForm(false)} onSaved={(asset) => { setShowAssetForm(false); refresh(); navigate(`/assets/${asset.id}`) }} />}
    </>
  )
}

function TransactionForm({ onClose, onSaved }: { onClose: () => void; onSaved: (transaction: Transaction) => void }) {
  const { repository, state, principalId, can, setInteraction } = useDemo()
  const [direction, setDirection] = useState<Direction>('expense')
  const categories = state.records.oj_financial_categories.filter((row) => row.direction === direction && row.is_active)
  const [form, setForm] = useState<NewTransaction>({
    direction: 'expense', transaction_date: DEMO_DATE, category_id: '407', amount: '',
    description: '', facility_id: null, vendor_id: null, reference_number: null, payment_method: null,
  })
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const update = (key: keyof NewTransaction, value: string | null) => setForm((current) => ({ ...current, [key]: value }))
  const dirty = Object.entries(form).some(([key, value]) => {
    const initial: Record<string, unknown> = { direction: 'expense', transaction_date: DEMO_DATE, category_id: '407', amount: '', description: '', facility_id: null, vendor_id: null, reference_number: null, payment_method: null }
    return value !== initial[key]
  })
  const requestClose = () => {
    if (busy) return
    if (dirty && !window.confirm('Discard your unsaved changes?')) return
    onClose()
  }
  useEffect(() => {
    setInteraction({ dirty, busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [dirty, busy, setInteraction])
  return (
    <FormDialog open title="Add entry" eyebrow="Financial activity" busy={busy} dirty={false} onClose={requestClose}>
        {!can('transactions.create') && <Notice tone="warning">Your current role can review this area but cannot add financial entries.</Notice>}
        {error && <Notice tone="danger" title="Entry not saved">{error}</Notice>}
        <form onSubmit={async (event) => {
          event.preventDefault()
          setBusy(true); setError(''); setFieldErrors({})
          try { onSaved(await repository.addTransaction({ ...form, direction }, principalId)) }
          catch (reason) {
            if (reason instanceof DomainRuleError && reason.field) {
              const field = reason.field
              setFieldErrors({ [field]: reason.message })
              window.setTimeout(() => document.getElementById(field === 'transaction_date' ? 'date' : field)?.focus())
            } else {
              setError(reason instanceof Error ? reason.message : 'Could not save the entry.')
            }
          }
          finally { setBusy(false) }
        }}>
          <div className="form-grid">
            <Field id="direction" label="Type" kind="select" value={direction} options={[{ value: 'income', label: 'Income received' }, { value: 'expense', label: 'Expense paid' }]} onChange={(event) => {
              const next = event.target.value as Direction
              setDirection(next)
              setForm((current) => ({ ...current, direction: next, category_id: next === 'income' ? '401' : '406' }))
            }} required />
            <Field id="date" name="transaction_date" label="Transaction date" type="date" value={form.transaction_date} error={fieldErrors.transaction_date} onChange={(event) => update('transaction_date', event.target.value)} required />
            <Field id="description" name="description" label="Description" value={form.description} error={fieldErrors.description} onChange={(event) => update('description', event.target.value)} required />
            <Field id="amount" name="amount" label="Amount (USD)" type="text" inputMode="decimal" placeholder="0.00" value={form.amount} error={fieldErrors.amount} onChange={(event) => update('amount', event.target.value)} required />
            <Field id="category" name="category_id" label="Category" kind="select" value={form.category_id} error={fieldErrors.category_id} options={categories.map((row) => ({ value: row.id, label: row.name }))} onChange={(event) => update('category_id', event.target.value)} required />
            <Field id="facility" label="Facility (optional)" kind="select" value={form.facility_id ?? ''} options={[{ value: '', label: 'No facility' }, ...state.records.oj_facilities.filter((row) => row.status === 'active').map((row) => ({ value: row.id, label: row.name }))]} onChange={(event) => update('facility_id', event.target.value || null)} />
            <Field id="vendor" label="Vendor (optional)" kind="select" value={form.vendor_id ?? ''} options={[{ value: '', label: 'No vendor' }, ...state.records.oj_vendors.filter((row) => row.status === 'active').map((row) => ({ value: row.id, label: row.name }))]} onChange={(event) => update('vendor_id', event.target.value || null)} />
            <Field id="payment-method" label="Payment method (optional)" kind="select" value={form.payment_method ?? ''} options={[
              { value: '', label: 'Not specified' }, { value: 'cash', label: 'Cash' }, { value: 'check', label: 'Check' },
              { value: 'card', label: 'Card' }, { value: 'bank_transfer', label: 'Bank transfer' }, { value: 'other', label: 'Other' },
            ]} onChange={(event) => update('payment_method', event.target.value || null)} />
            <Field id="reference" label="Reference number (optional)" value={form.reference_number ?? ''} onChange={(event) => update('reference_number', event.target.value || null)} />
          </div>
          <div className="dialog-actions"><Button tone="secondary" onClick={requestClose} disabled={busy}>Cancel</Button><Button type="submit" busy={busy} disabled={!can('transactions.create')}>Save entry</Button></div>
        </form>
    </FormDialog>
  )
}

function FinancialEntryPage({ transactionId }: { transactionId: string }) {
  const { state } = useDemo()
  const transaction = state.records.oj_transactions.find((row) => row.id === transactionId)
  if (!transaction) return <NotFound label="financial entry" />
  const category = state.records.oj_financial_categories.find((row) => row.id === transaction.category_id)
  const facility = state.records.oj_facilities.find((row) => row.id === transaction.facility_id)
  const vendor = state.records.oj_vendors.find((row) => row.id === transaction.vendor_id)
  const evidence = state.records.oj_documents.filter((row) => row.transaction_id === transaction.id && !row.deleted_at)
  return <>
    <PageHeader title={transaction.description} subtitle={`Financial entry #${transaction.id}`} breadcrumb={<AppLink href="/income-expenses">Income & Expenses</AppLink>} context={<StatusBadge value={transaction.status} />} />
    <section className="panel detail-panel">
      <p className={`detail-amount ${transaction.direction === 'expense' ? 'expense' : ''}`}>{transaction.direction === 'expense' ? '−' : '+'}{money(decimalToCents(transaction.amount))}</p>
      <dl className="detail-list"><div><dt>Date</dt><dd>{transaction.transaction_date}</dd></div><div><dt>Category</dt><dd>{category?.name ?? '—'}</dd></div><div><dt>Reference</dt><dd>{transaction.reference_number ?? '—'}</dd></div><div><dt>Facility</dt><dd>{facility ? <AppLink href={`/facilities/${facility.id}`}>{facility.name}</AppLink> : '—'}</dd></div><div><dt>Vendor</dt><dd>{vendor ? <AppLink href={`/vendors/${vendor.id}`}>{vendor.name}</AppLink> : '—'}</dd></div><div><dt>Evidence</dt><dd>{evidence.length ? evidence.map((doc) => <AppLink key={doc.id} href={`/documents/${doc.id}`}>{doc.title}</AppLink>) : 'No linked document'}</dd></div></dl>
    </section>
  </>
}

function FinancePage() {
  const { repository, state, principalId, can, refresh, setInteraction } = useDemo()
  const savedFilters = state.view.financeByPrincipal[principalId] ?? {
    search: '', direction: '' as const, categoryId: '', facilityId: '', vendorId: '', status: 'posted' as const,
  }
  const [showForm, setShowForm] = useState(false)
  const [success, setSuccess] = useState('')
  const [search, setSearch] = useState(savedFilters.search)
  const [direction, setDirection] = useState(savedFilters.direction)
  const [categoryId, setCategoryId] = useState(savedFilters.categoryId)
  const [status, setStatus] = useState(savedFilters.status)
  const [offPeriod, setOffPeriod] = useState('')
  const [viewError, setViewError] = useState('')
  const [voiding, setVoiding] = useState<Transaction | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setInteraction({ dirty: Boolean(voidReason), busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [voidReason, busy, setInteraction])
  const query = {
    tenantId: '1', period: state.period, currency: 'USD',
    filters: {
      search,
      direction: (direction || undefined) as Direction | undefined,
      categoryId: categoryId || undefined,
      status,
    },
  }
  const totals = financialTotals(state.records.oj_transactions, query)
  const categories = new Map(state.records.oj_financial_categories.map((row) => [row.id, row.name]))
  const facilities = new Map(state.records.oj_facilities.map((row) => [row.id, row.name]))
  const periodLabel = monthLabel(state.period)
  const availableMonths = [...new Set([...state.records.oj_transactions.map((row) => row.transaction_date.slice(0, 7)), state.period])].sort().reverse()
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (search === savedFilters.search && direction === savedFilters.direction &&
          categoryId === savedFilters.categoryId && status === savedFilters.status) return
      try {
        await repository.setFinanceFilters({
          search,
          direction: (direction || undefined) as Direction | undefined,
          categoryId: categoryId || undefined,
          status,
        }, principalId)
        refresh()
      } catch (reason) {
        setViewError(reason instanceof Error ? reason.message : 'Finance filters could not be saved.')
      }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [
    search, direction, categoryId, status, repository, refresh, principalId,
    savedFilters.search, savedFilters.direction, savedFilters.categoryId, savedFilters.status,
  ])
  return (
    <>
      <PageHeader title="Income & Expenses" subtitle="A clear record of parish money received and paid." context={<span>{periodLabel} · USD</span>} primaryAction={can('transactions.create') ? <Button onClick={() => setShowForm(true)}>Add entry</Button> : undefined} />
      {!repository.persistent && <Notice tone="warning" title="Session-only mode">Browser storage is unavailable. Changes will not survive a refresh.</Notice>}
      {!can('transactions.create') && <Notice tone="info">Your current role can review financial activity but cannot change it.</Notice>}
      {success && <Notice tone="success" onDismiss={() => { setSuccess(''); setOffPeriod('') }} action={offPeriod ? <Button tone="secondary" size="sm" onClick={async () => { await repository.setPeriod(offPeriod); refresh(); setOffPeriod('') }}>View in {monthLabel(offPeriod)}</Button> : undefined}>{success}</Notice>}
      {viewError && <Notice tone="danger" onDismiss={() => setViewError('')}>{viewError}</Notice>}
      <div className="finance-toolbar">
        <label><span>Financial month</span><select value={state.period} onChange={async (event) => { setViewError(''); try { await repository.setPeriod(event.target.value); refresh() } catch (reason) { setViewError(reason instanceof Error ? reason.message : 'Financial month could not be saved.') } }}>{availableMonths.map((period) => <option key={period} value={period}>{monthLabel(period)}</option>)}</select></label>
        <label><span>Search entries</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Description or reference" /></label>
        <label><span>Type</span><select value={direction} onChange={(event) => setDirection(event.target.value as '' | Direction)}><option value="">All types</option><option value="income">Income</option><option value="expense">Expenses</option></select></label>
        <label><span>Category</span><select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">All categories</option>{state.records.oj_financial_categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value as 'posted' | 'void' | 'all')}><option value="posted">Posted</option><option value="void">Void history</option><option value="all">Posted and void</option></select></label>
        {(search || direction || categoryId || status !== 'posted') && <Button tone="quiet" onClick={() => { setSearch(''); setDirection(''); setCategoryId(''); setStatus('posted') }}>Clear filters</Button>}
      </div>
      {(categoryId || direction || status !== 'posted') && <Notice tone="info" action={<Button tone="secondary" size="sm" onClick={() => navigate('/reports')}>Back to Reports</Button>}>Active register filters: {direction ? titleCase(direction) : 'all directions'}{categoryId ? ` · ${categories.get(categoryId) ?? categoryId}` : ''} · {status === 'posted' ? 'Posted' : status === 'void' ? 'Void history' : 'All statuses'}.</Notice>}
      <section className="metrics-grid">
        <MetricCard label="Income" value={money(totals.incomeCents)} context={`${periodLabel}${search || direction || categoryId || status !== 'posted' ? ' · filtered' : ''}`} />
        <MetricCard label="Expenses" value={money(totals.expenseCents)} context={`${periodLabel}${search || direction || categoryId || status !== 'posted' ? ' · filtered' : ''}`} />
        <MetricCard label="Net activity" value={money(totals.netCents)} context={`${totals.postedCount} posted entries`} />
      </section>
      {totals.rows.length ? (
        <DataTable headings={['Date', 'Description', 'Type', 'Category', 'Facility', 'Amount', 'Status', '']}>
          {[...totals.rows].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.id.localeCompare(a.id)).map((row) => (
            <TableRow key={row.id} columns={8}>
              <td>{row.transaction_date}</td><td><AppLink className="record-link" href={`/income-expenses/${row.id}`}>{row.description}</AppLink><small className="table-sub">#{row.id}</small></td>
              <td>{titleCase(row.direction)}</td><td>{categories.get(row.category_id)}</td><td>{row.facility_id ? facilities.get(row.facility_id) : '—'}</td>
              <td className={row.direction === 'expense' ? 'amount expense' : 'amount'}>{row.direction === 'expense' ? '−' : '+'}{money(decimalToCents(row.amount))}</td>
              <td><StatusBadge value={row.status} />{row.status === 'void' && <small className="table-sub">{row.void_reason}</small>}</td>
              <td>{row.status === 'posted' && can('transactions.void') && <button className="table-action" onClick={() => setVoiding(row)}>Void</button>}</td>
            </TableRow>
          ))}
        </DataTable>
      ) : <EmptyState kind="no_results" title="No matching entries" description="Clear a filter or choose another financial month." action={<Button tone="secondary" onClick={() => { setSearch(''); setDirection(''); setCategoryId(''); setStatus('posted') }}>Clear filters</Button>} />}
      {showForm && <TransactionForm onClose={() => setShowForm(false)} onSaved={(transaction) => { refresh(); setShowForm(false); const savedPeriod = transaction.transaction_date.slice(0, 7); setOffPeriod(savedPeriod !== state.period ? savedPeriod : ''); setSuccess(`Entry ${transaction.id} was saved${repository.persistent ? ' in this browser' : ' for this session'}.`) }} />}
      <ConfirmDialog open={Boolean(voiding)} title="Void this financial entry?" description="The original entry and its evidence remain in history. Enter a reason before continuing." confirmLabel="Void entry" busy={busy} error={voidError} confirmDisabled={!voidReason.trim()} onCancel={() => { setVoiding(null); setVoidReason(''); setVoidError('') }} onConfirm={async () => {
        if (!voiding) return
        setBusy(true); setVoidError('')
        try { await repository.voidTransaction(voiding.id, voidReason, principalId); refresh(); setSuccess(`Entry ${voiding.id} was voided and retained in history.`); setVoiding(null); setVoidReason('') }
        catch (reason) { setVoidError(reason instanceof Error ? reason.message : 'Could not void this entry.') }
        finally { setBusy(false) }
      }}>{voiding && <div className="void-summary"><strong>Entry #{voiding.id}</strong><span>{voiding.description}</span><span>{voiding.transaction_date} · {titleCase(voiding.direction)} · {money(decimalToCents(voiding.amount))}</span></div>}<Field id="void-reason" label="Reason" kind="textarea" value={voidReason} onChange={(event) => setVoidReason(event.target.value)} required /></ConfirmDialog>
    </>
  )
}

function FacilitiesPage({ detailId }: { detailId?: string }) {
  const { repository, state, principalId, role, can } = useDemo()
  const record = detailId ? state.records.oj_facilities.find((row) => row.id === detailId) : null
  if (detailId && !record) return <NotFound label="facility" />
  if (record) {
    const assets = state.records.oj_assets.filter((row) => row.facility_id === record.id && row.status === 'active')
    const tasks = state.records.oj_maintenance_tasks.filter((row) => row.facility_id === record.id && ['open', 'in_progress'].includes(row.status))
    const documents = state.records.oj_documents.filter((row) => row.facility_id === record.id && !row.deleted_at)
    const financialActivity = can('transactions.read') ? state.records.oj_transactions.filter((row) => row.facility_id === record.id && row.status === 'posted') : []
    const preview = async (id: string) => {
      try {
        const blob = await repository.getDocumentFile(id, principalId)
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a'); anchor.href = url; anchor.target = '_blank'; anchor.rel = 'noopener'; anchor.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      } catch (reason) { window.alert(reason instanceof Error ? reason.message : 'The file could not be opened.') }
    }
    return <><PageHeader title={record.name} subtitle={record.description ?? (role === 'maintenance_team' ? 'Related assigned-work facility' : undefined)} breadcrumb={<AppLink href={role === 'maintenance_team' ? '/maintenance' : '/facilities'}>{role === 'maintenance_team' ? 'Assigned maintenance' : 'Facilities'}</AppLink>} /><section className="metrics-grid"><MetricCard label="Active assets" value={assets.length} context="At this facility" /><MetricCard label="Open work" value={tasks.length} context="Current maintenance" /><MetricCard label="Documents" value={documents.length} context="Linked files" /></section><section className="panel"><h2>Assets at {record.name}</h2><div className="link-list">{assets.map((asset) => <AppLink key={asset.id} href={`/assets/${asset.id}`}>{asset.name}<span>{asset.inventory_code} · {titleCase(asset.condition)}</span></AppLink>)}</div></section>{documents.length > 0 && <section className="panel related-records"><h2>Documents at {record.name}</h2>{documents.map((doc) => <div className="related-record-row" key={doc.id}><span><AppLink className="record-link" href={`/documents/${doc.id}`}>{doc.title}</AppLink><small>{doc.original_filename}</small></span><Button tone="secondary" size="sm" onClick={() => preview(doc.id)}>Preview file</Button></div>)}</section>}{can('transactions.read') && <section className="panel related-records"><h2>Financial activity</h2>{financialActivity.length ? financialActivity.map((row) => <div className="related-record-row" key={row.id}><span><AppLink className="record-link" href={`/income-expenses/${row.id}`}>{row.description}</AppLink><small>{row.transaction_date} · {row.reference_number ?? `Entry #${row.id}`}</small></span><strong>{row.direction === 'expense' ? '−' : '+'}{money(decimalToCents(row.amount))}</strong></div>) : <p className="muted">No posted financial activity.</p>}</section>}</>
  }
  return <><PageHeader title="Facilities" subtitle="Parish buildings and properties in one connected view." primaryAction={<Button disabled title="Facility forms arrive in Pass 2">Add facility</Button>} /><section className="facility-grid">{state.records.oj_facilities.map((facility) => <FacilityCard key={facility.id} name={facility.name} description={facility.description ?? undefined} status={facility.status} needsAttention={state.records.oj_maintenance_tasks.some((task) => task.facility_id === facility.id && ['open', 'in_progress'].includes(task.status) && task.due_date !== null && task.due_date < DEMO_DATE)} assetCount={state.records.oj_assets.filter((asset) => asset.facility_id === facility.id && asset.status === 'active').length} openTaskCount={state.records.oj_maintenance_tasks.filter((task) => task.facility_id === facility.id && ['open', 'in_progress'].includes(task.status)).length} documentCount={state.records.oj_documents.filter((doc) => doc.facility_id === facility.id && !doc.deleted_at).length} href={`/facilities/${facility.id}`} onClick={(e) => { e.preventDefault(); navigate(`/facilities/${facility.id}`) }} />)}</section></>
}

function MaintenancePage({ detailId }: { detailId?: string }) {
  const { repository, state, role, principalId, can, switchPerson, refresh, setInteraction } = useDemo()
  // This editor is remounted for each person, role, reset generation and task.
  const [origin] = useState(() => ({
    taskId: detailId, tenantId: state.records.oj_tenants[0]?.tenant_id,
    principalId, generation: state.generation,
  }))
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const [workNote, setWorkNote] = useState('')
  const [workError, setWorkError] = useState('')
  const [workSuccess, setWorkSuccess] = useState('')
  const [workBusy, setWorkBusy] = useState(false)
  useEffect(() => {
    setInteraction({ dirty: Boolean(workNote), busy: workBusy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [workNote, workBusy, setInteraction])
  useEffect(() => {
    if (!workNote && !workBusy) return
    const guard = (event: Event) => {
      if (workBusy || !window.confirm('Discard this task’s unsaved work note and leave?')) event.preventDefault()
    }
    const guardUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener(BEFORE_ROUTE, guard)
    window.addEventListener('beforeunload', guardUnload)
    return () => {
      window.removeEventListener(BEFORE_ROUTE, guard)
      window.removeEventListener('beforeunload', guardUnload)
    }
  }, [workNote, workBusy])
  const metrics = maintenanceMetrics(state.records.oj_maintenance_tasks, { tenantId: '1', asOf: DEMO_DATE, completionMonth: '2026-11' })
  const record = detailId ? state.records.oj_maintenance_tasks.find((row) => row.id === detailId) : null
  if (detailId && !record) return <NotFound label="maintenance task" />
  if (record) {
    const facility = state.records.oj_facilities.find((row) => row.id === record.facility_id)
    const asset = state.records.oj_assets.find((row) => row.id === record.asset_id)
    const vendor = state.records.oj_vendors.find((row) => row.id === record.vendor_id)
    const invoiceId = state.view.guide.maintenanceExpense?.invoiceId
    const saveWork = async (patch: { status?: 'in_progress' | 'completed'; note?: string }) => {
      if (!mounted.current || workBusy || origin.taskId !== record.id ||
          origin.tenantId !== record.tenant_id || origin.principalId !== principalId ||
          origin.generation !== state.generation ||
          window.location.pathname !== `/maintenance/${origin.taskId}`) {
        setWorkError('This task changed. Reopen the original task before saving.')
        return
      }
      setWorkBusy(true); setWorkError(''); setWorkSuccess('')
      try {
        await repository.updateAssignedTask(origin.taskId, patch, origin.principalId)
        if (mounted.current) {
          setWorkNote(''); refresh(); setWorkSuccess('Your work update was saved.')
        }
      } catch (reason) {
        if (mounted.current) setWorkError(reason instanceof Error ? reason.message : 'The work update could not be saved.')
      } finally { if (mounted.current) setWorkBusy(false) }
    }
    const scenarioAction = record.id === '501'
      ? record.status !== 'completed' && can('maintenance.transition')
        ? <Button busy={workBusy} onClick={async () => { setWorkBusy(true); setWorkError(''); try { await repository.completeMaintenanceTask(record.id, principalId); refresh(); setWorkSuccess('HVAC filter replacement was completed without changing the ledger.') } catch (reason) { setWorkError(reason instanceof Error ? reason.message : 'The task could not be completed.') } finally { setWorkBusy(false) } }}>Complete task</Button>
        : record.status === 'completed' && can('transactions.create') && !invoiceId
          ? <Button busy={workBusy} onClick={async () => { setWorkBusy(true); setWorkError(''); try { const invoice = await repository.addNovemberHvacInvoice(principalId); refresh(); navigate(`/documents/${invoice.id}`, true) } catch (reason) { setWorkError(reason instanceof Error ? reason.message : 'The invoice could not be attached.') } finally { setWorkBusy(false) } }}>Attach November invoice</Button>
          : invoiceId && can('transactions.read') ? <Button onClick={() => navigate(`/documents/${invoiceId}`)}>View November invoice</Button> : undefined
      : undefined
    return <><PageHeader title={record.title} subtitle={role === 'maintenance_team' ? 'Assigned maintenance task' : 'Maintenance task'} breadcrumb={<AppLink href="/maintenance">Maintenance</AppLink>} primaryAction={scenarioAction} />{workSuccess && <Notice tone="success">{workSuccess}</Notice>}{workError && <Notice tone="danger">{workError}</Notice>}{record.id === '501' && record.status === 'completed' && role === 'operations_coordinator' && !can('transactions.create') && <Notice tone="info" action={<Button tone="secondary" size="sm" onClick={() => { if (switchPerson('demo:treasurer')) navigate('/maintenance/501') }}>Continue as Maria</Button>}>Operations work is complete. A Treasurer must attach the finance-only invoice and deliberately record any payment.</Notice>}{record.id === '501' && invoiceId && !state.view.guide.maintenanceExpense?.expenseId && can('transactions.read') && <Notice tone="warning">Expense not recorded in Journey. The attached invoice is a bill, not proof of payment.</Notice>}<section className="panel detail-panel"><div className="detail-status"><StatusBadge value={record.status} />{metrics.overdueTasks.some((row) => row.id === record.id) && <StatusBadge label="Overdue" tone="danger" />}<StatusBadge label={`${titleCase(record.priority)} priority`} tone={record.priority === 'high' ? 'warning' : 'neutral'} /></div><p className="detail-description">{record.description}</p>{record.completed_at && <p className="muted">Completed {parishDate(record.completed_at)}</p>}<dl className="detail-list"><div><dt>Due date</dt><dd>{record.due_date ?? 'No due date'}</dd></div><div><dt>Facility</dt><dd>{facility ? <AppLink href={`/facilities/${facility.id}`}>{facility.name}</AppLink> : '—'}</dd></div><div><dt>Asset</dt><dd>{asset ? <AppLink href={`/assets/${asset.id}`}>{asset.name}</AppLink> : '—'}</dd></div><div><dt>Vendor</dt><dd>{vendor ? <AppLink href={`/vendors/${vendor.id}`}>{vendor.name}</AppLink> : '—'}</dd></div></dl>{role === 'maintenance_team' && ['open', 'in_progress'].includes(record.status) && <div className="work-update"><h2>Update assigned work</h2><Field id="work-note" label="Work note (optional)" kind="textarea" value={workNote} onChange={(event) => setWorkNote(event.target.value)} help="Your name and the demo date are added automatically." /><div className="work-actions">{record.status === 'open' && <Button tone="secondary" busy={workBusy} onClick={() => saveWork({ status: 'in_progress', note: workNote || undefined })}>Start work</Button>}<Button busy={workBusy} onClick={() => saveWork({ status: 'completed', note: workNote || undefined })}>Mark complete</Button>{workNote && <Button tone="quiet" busy={workBusy} onClick={() => saveWork({ note: workNote })}>Save note only</Button>}</div></div>}</section></>
  }
  return <><PageHeader title="Maintenance" subtitle="Plan, track, and complete parish upkeep." primaryAction={<Button disabled title="Task forms arrive in Pass 2">New task</Button>} /><section className="metrics-grid four"><MetricCard label="Open work" value={metrics.openCount} context="Open and in progress" /><MetricCard label="Overdue" value={metrics.overdueCount} context="As of Nov 4" /><MetricCard label="Due this week" value={metrics.dueThisWeekCount} context="Nov 2–8" /><MetricCard label="Completed" value={metrics.completedCount} context="November 2026" /></section><DataTable headings={['Task', 'Facility', 'Due date', 'Priority', 'Status']}>{state.records.oj_maintenance_tasks.map((task) => <TableRow key={task.id} columns={5}><td><AppLink className="record-link" href={`/maintenance/${task.id}`}>{task.title}</AppLink></td><td>{state.records.oj_facilities.find((row) => row.id === task.facility_id)?.name ?? '—'}</td><td>{task.due_date ?? '—'}</td><td>{titleCase(task.priority)}</td><td><StatusBadge value={task.status} /></td></TableRow>)}</DataTable></>
}

function VendorsPage({ detailId }: { detailId?: string }) {
  const { state, can, role } = useDemo()
  const record = detailId ? state.records.oj_vendors.find((row) => row.id === detailId) : null
  if (detailId && !record) return <NotFound label="vendor" />
  if (record) {
    const tasks = state.records.oj_maintenance_tasks.filter((row) => row.vendor_id === record.id)
    const documents = state.records.oj_documents.filter((row) => row.vendor_id === record.id && !row.deleted_at)
    const financialActivity = can('transactions.read') ? state.records.oj_transactions.filter((row) => row.vendor_id === record.id && row.status === 'posted') : []
    return <><PageHeader title={record.name} subtitle={role === 'maintenance_team' ? 'Related assigned-work vendor' : record.service_category ?? undefined} breadcrumb={<AppLink href={role === 'maintenance_team' ? '/maintenance' : '/vendors'}>{role === 'maintenance_team' ? 'Assigned maintenance' : 'Vendors'}</AppLink>} /><section className="panel detail-panel"><dl className="detail-list"><div><dt>Service category</dt><dd>{record.service_category}</dd></div><div><dt>Contact</dt><dd>{record.contact_name}</dd></div><div><dt>Status</dt><dd><StatusBadge value={record.status} /></dd></div></dl></section><section className="panel related-records"><h2>Maintenance activity</h2>{tasks.map((task) => <div className="related-record-row" key={task.id}><AppLink className="record-link" href={`/maintenance/${task.id}`}>{task.title}</AppLink><StatusBadge value={task.status} /></div>)}</section>{documents.length > 0 && <section className="panel related-records"><h2>Evidence</h2>{documents.map((doc) => <AppLink className="record-link" href={`/documents/${doc.id}`} key={doc.id}>{doc.title}</AppLink>)}</section>}{can('transactions.read') && <section className="panel related-records"><h2>Financial activity</h2>{financialActivity.length ? financialActivity.map((row) => <div className="related-record-row" key={row.id}><span><AppLink className="record-link" href={`/income-expenses/${row.id}`}>{row.description}</AppLink><small>{row.transaction_date} · {row.reference_number ?? `Entry #${row.id}`}</small></span><strong>{row.direction === 'expense' ? '−' : '+'}{money(decimalToCents(row.amount))}</strong></div>) : <p className="muted">No posted financial activity.</p>}</section>}</>
  }
  const active = state.records.oj_vendors.filter((row) => row.status === 'active')
  const categories = new Set(active.map((row) => row.service_category).filter(Boolean))
  return <><PageHeader title="Vendors" subtitle="Service providers connected to parish work and expenses." primaryAction={<Button disabled title="Vendor forms arrive in Pass 2">Add vendor</Button>} /><section className="metrics-grid"><MetricCard label="Active vendors" value={active.length} context="Available for new work" /><MetricCard label="Service categories" value={categories.size} context="Across active vendors" /><MetricCard label="Historical vendors" value={state.records.oj_vendors.length - active.length} context="Retained references" /></section><DataTable headings={['Vendor', 'Service category', 'Contact', 'Email', 'Status']}>{state.records.oj_vendors.map((vendor) => <TableRow key={vendor.id} columns={5}><td><AppLink className="record-link" href={`/vendors/${vendor.id}`}>{vendor.name}</AppLink></td><td>{vendor.service_category}</td><td>{vendor.contact_name}</td><td>{vendor.email}</td><td><StatusBadge value={vendor.status} /></td></TableRow>)}</DataTable></>
}

function reportFilterSummary(filters: FinancialFilters, categories: Map<string, string>) {
  const labels = [
    filters.direction ? titleCase(filters.direction) : null,
    filters.categoryId ? categories.get(filters.categoryId) ?? `Category ${filters.categoryId}` : null,
    filters.status === 'void' ? 'Void history' : filters.status === 'all' ? 'Posted and void' : 'Posted only',
  ].filter(Boolean)
  return labels.join(' · ')
}

function FinancialRowsTable({ model, printable = false }: {
  model: ReturnType<typeof buildFinancialReport>
  printable?: boolean
}) {
  return <div className={printable ? 'print-table-wrap' : 'panel table-panel report-rows'}>
    <div className="table-scroll" tabIndex={printable ? undefined : 0}>
      <table>
        <caption className="sr-only">Financial report entries in export order</caption>
        <thead><tr><th>ID</th><th>Date</th><th>Description</th><th>Category</th><th>Type</th><th>Facility</th><th>Amount</th><th>Status</th></tr></thead>
        <tbody>{model.rows.map((row) => <TableRow key={row.id} columns={8} density="compact">
          <td data-report-field="id">{row.id}</td>
          <td data-report-field="date">{row.date}</td>
          <td data-report-field="description">{printable ? row.description : <AppLink className="record-link" href={`/income-expenses/${row.id}`}>{row.description}</AppLink>}</td>
          <td data-report-field="category">{row.category}</td>
          <td data-report-field="direction">{titleCase(row.direction)}</td>
          <td data-report-field="facility">{row.facility || '—'}</td>
          <td data-report-field="amount" className={row.direction === 'expense' ? 'amount expense' : 'amount'}>{money(row.amountCents)}</td>
          <td data-report-field="status"><StatusBadge value={row.status} size="sm" /></td>
        </TableRow>)}</tbody>
      </table>
    </div>
  </div>
}

function ReportsPage({ printable = false }: { printable?: boolean }) {
  const { repository, state, principalId, can, refresh } = useDemo()
  const financialAccess = can('reports.financial.read')
  const saved = state.view.reportByPrincipal[principalId] ?? {
    search: '', direction: '' as const, categoryId: '', facilityId: '', vendorId: '', status: 'posted' as const,
  }
  const filters: FinancialFilters = {
    search: saved.search || undefined,
    direction: saved.direction || undefined,
    categoryId: saved.categoryId || undefined,
    facilityId: saved.facilityId || undefined,
    vendorId: saved.vendorId || undefined,
    status: saved.status,
  }
  const model = financialAccess ? buildFinancialReport(state.records, {
    tenantId: '1', period: state.period, currency: 'USD', filters,
  }) : null
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busyAction, setBusyAction] = useState('')
  if (printable && !financialAccess) return <AccessDeniedPage />
  const categories = new Map(state.records.oj_financial_categories.map((row) => [row.id, row.name]))
  const availableMonths = [...new Set(state.records.oj_transactions.map((row) => row.transaction_date.slice(0, 7)))].sort().reverse()
  const activeFilters = Boolean(saved.search || saved.direction || saved.categoryId || saved.facilityId || saved.vendorId || saved.status !== 'posted')
  const updateFilters = async (patch: Partial<typeof saved>) => {
    setError('')
    try {
      const next = { ...saved, ...patch }
      await repository.setReportFilters({
        search: next.search || undefined,
        direction: next.direction || undefined,
        categoryId: next.categoryId || undefined,
        facilityId: next.facilityId || undefined,
        vendorId: next.vendorId || undefined,
        status: next.status,
      }, principalId)
      refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Report filters could not be saved.')
    }
  }
  if (!financialAccess) {
    return <><PageHeader title="Reports" subtitle="Operational summaries available to your role." />
      <Notice tone="info">Parish-wide financial reports are unavailable in this role. Operational reports remain available without showing misleading zero financial totals.</Notice>
      <section className="report-choices"><article><span>{icon('assets')}</span><h3>Asset inventory</h3><p>Review property by location and condition.</p><AppLink href="/assets">Open assets</AppLink></article><article><span>{icon('maintenance')}</span><h3>Maintenance status</h3><p>Review open, overdue, and completed work.</p><AppLink href="/maintenance">Open maintenance</AppLink></article></section>
    </>
  }
  if (!model) return null
  const filterLabel = reportFilterSummary(model.filters, categories)
  const openPrint = async () => {
    setBusyAction('print'); setError('')
    try {
      await repository.recordFinancialPrint({ period: state.period, filters }, principalId)
      refresh()
      navigate('/reports/print')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The printable summary could not be opened.')
    } finally { setBusyAction('') }
  }
  const exportCsv = async () => {
    setBusyAction('csv'); setError(''); setSuccess('')
    try {
      const result = await repository.exportFinancialCsv({ period: state.period, filters }, principalId)
      const url = URL.createObjectURL(result.blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.receipt.filename
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      refresh()
      setSuccess(`CSV download initiated for ${result.receipt.rowCount} ${result.receipt.rowCount === 1 ? 'entry' : 'entries'}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The report could not be generated.')
    } finally { setBusyAction('') }
  }
  if (printable) {
    return <article className="financial-print-summary" data-testid="financial-print-summary">
      <header className="print-summary-header">
        <div><p className="eyebrow">OM Journey financial report</p><h1>{model.parish}</h1><p>{monthLabel(model.period)} parish activity</p></div>
        <div className="print-summary-actions"><Button tone="secondary" onClick={() => navigate('/reports')}>Back to report</Button><Button onClick={() => window.print()}>Print / Save as PDF</Button></div>
      </header>
      <dl className="print-meta"><div><dt>Period</dt><dd>{monthLabel(model.period)}</dd></div><div><dt>Operational as of</dt><dd>November 4, 2026</dd></div><div><dt>Selection</dt><dd>{filterLabel}</dd></div><div><dt>Currency</dt><dd>{model.currency}</dd></div></dl>
      <section className="metrics-grid print-totals">
        <MetricCard label="Income" value={money(model.incomeCents)} context="Posted entries" />
        <MetricCard label="Expenses" value={money(model.expenseCents)} context="Posted entries" />
        <MetricCard label="Net activity" value={money(model.netCents)} context={`${model.rowCount} selected rows`} />
      </section>
      {model.rows.length ? <FinancialRowsTable model={model} printable /> : <EmptyState title="No matching entries" description="This printable selection contains zero rows and zero posted totals." />}
    </article>
  }
  return <>
    <PageHeader
      title="Reports"
      subtitle="Explain parish activity with totals, entries, evidence, and exports from one current query."
      context={<span>{monthLabel(state.period)} · {model.currency} · {model.rowCount} selected rows</span>}
      primaryAction={<Button busy={busyAction === 'csv'} onClick={() => void exportCsv()}>Export current CSV</Button>}
      secondaryActions={<Button tone="secondary" busy={busyAction === 'print'} onClick={() => void openPrint()}>Open printable summary</Button>}
    />
    {error && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
    {success && <Notice tone="success" onDismiss={() => setSuccess('')}>{success}</Notice>}
    {!can('transactions.create') && <Notice tone="info">Parish Leadership can browse, filter, download, and print this report. Financial changes remain unavailable.</Notice>}
    <div className="finance-toolbar report-toolbar" aria-label="Financial report filters">
      <label><span>Financial month</span><select value={state.period} onChange={async (event) => { setError(''); try { await repository.setPeriod(event.target.value); refresh() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Financial month could not be saved.') } }}>{availableMonths.map((period) => <option key={period} value={period}>{monthLabel(period)}</option>)}</select></label>
      <label><span>Type</span><select value={saved.direction} onChange={(event) => void updateFilters({ direction: event.target.value as '' | Direction })}><option value="">All types</option><option value="income">Income</option><option value="expense">Expenses</option></select></label>
      <label><span>Category</span><select value={saved.categoryId} onChange={(event) => void updateFilters({ categoryId: event.target.value })}><option value="">All categories</option>{state.records.oj_financial_categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <label><span>Status</span><select value={saved.status} onChange={(event) => void updateFilters({ status: event.target.value as 'posted' | 'void' | 'all' })}><option value="posted">Posted</option><option value="void">Void history</option><option value="all">Posted and void</option></select></label>
      {activeFilters && <Button tone="quiet" onClick={() => void updateFilters({ search: '', direction: '', categoryId: '', facilityId: '', vendorId: '', status: 'posted' })}>Clear report filters</Button>}
    </div>
    <Notice tone={activeFilters ? 'warning' : 'info'}>Current selection: {filterLabel}. Exports and print use these exact rows in the displayed order.</Notice>
    <section className="metrics-grid">
      <MetricCard label="Income" value={money(model.incomeCents)} context={`${monthLabel(model.period)} · posted`} />
      <MetricCard label="Expenses" value={money(model.expenseCents)} context={`${monthLabel(model.period)} · posted`} />
      <MetricCard label="Net activity" value={money(model.netCents)} context={`${model.postedCount} posted entries`} />
    </section>
    <section className="panel expense-breakdown">
      <div className="section-heading"><div><p className="eyebrow">Expense breakdown</p><h2>Where parish funds were used</h2></div><span className="muted">{monthLabel(model.period)}</span></div>
      {model.expenseCategoryTotals.length ? <>
        <div className="category-bars" aria-hidden="true">{model.expenseCategoryTotals.map((row) => <span key={row.categoryId} style={{ width: `${model.expenseCents ? Math.max(4, row.cents / model.expenseCents * 100) : 0}%` }} />)}</div>
        <div className="table-scroll"><table><caption className="sr-only">Expense category totals matching the report</caption><thead><tr><th>Category</th><th>Entries</th><th>Total</th><th>Register</th></tr></thead><tbody>{model.expenseCategoryTotals.map((row) => <tr key={row.categoryId}><th scope="row">{row.category}</th><td>{row.rowCount}</td><td>{money(row.cents)}</td><td><Button tone="quiet" size="sm" onClick={async () => {
          await repository.setFinanceFilters({ direction: 'expense', categoryId: row.categoryId, status: 'posted' }, principalId)
          refresh()
          navigate('/income-expenses')
        }}>View {row.category}</Button></td></tr>)}</tbody></table></div>
      </> : <EmptyState inline title="No posted expenses" description="The current selection has no posted expense categories." />}
    </section>
    {model.rows.length ? <FinancialRowsTable model={model} /> : <EmptyState kind="no_results" title="No matching entries" description="This selection has zero rows. CSV export will contain the header only." action={activeFilters ? <Button tone="secondary" onClick={() => void updateFilters({ search: '', direction: '', categoryId: '', facilityId: '', vendorId: '', status: 'posted' })}>Clear report filters</Button> : undefined} />}
  </>
}

function DocumentDetailPage({ documentId }: { documentId: string }) {
  const { repository, state, principalId, can, refresh, setInteraction } = useDemo()
  const document = state.records.oj_documents.find((row) => row.id === documentId && !row.deleted_at)
  const [confirming, setConfirming] = useState(false)
  const [confirmedPaid, setConfirmedPaid] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useEffect(() => {
    setInteraction({ dirty: confirming && confirmedPaid, busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [confirming, confirmedPaid, busy, setInteraction])
  if (!document) return <NotFound label="document" />
  const task = state.records.oj_maintenance_tasks.find((row) => row.id === document.task_id)
  const asset = state.records.oj_assets.find((row) => row.id === document.asset_id)
  const facility = state.records.oj_facilities.find((row) => row.id === document.facility_id)
  const vendor = state.records.oj_vendors.find((row) => row.id === document.vendor_id)
  const transaction = state.records.oj_transactions.find((row) => row.id === document.transaction_id)
  const scenarioInvoice = state.view.guide.maintenanceExpense?.invoiceId === document.id
  const openFile = async (download: boolean) => {
    setError('')
    try {
      const blob = await repository.getDocumentFile(document.id, principalId)
      if (blob.size !== document.size_bytes) throw new Error('The stored file bytes are unavailable or incomplete.')
      const url = URL.createObjectURL(blob)
      const anchor = window.document.createElement('a')
      anchor.href = url
      if (download) anchor.download = document.original_filename
      else { anchor.target = '_blank'; anchor.rel = 'noopener' }
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The file could not be opened.') }
  }
  return <>
    <PageHeader title={document.title} subtitle="Finance evidence" breadcrumb={<AppLink href="/documents">Documents</AppLink>} primaryAction={<Button tone="secondary" onClick={() => void openFile(false)}>Preview PDF</Button>} />
    {scenarioInvoice && !transaction && <Notice tone="warning" title="Expense not recorded in Journey">This invoice is attached as evidence only. Confirm payment separately before adding it to the ledger.</Notice>}
    {transaction && <Notice tone="success" title="Paid expense recorded" action={<Button tone="secondary" size="sm" onClick={() => navigate(`/income-expenses/${transaction.id}`)}>View entry</Button>}>This invoice is linked to one posted Journey expense.</Notice>}
    {success && <Notice tone="success">{success}</Notice>}
    {error && <Notice tone="danger">{error}</Notice>}
    <section className="panel detail-panel">
      <div className="detail-status"><StatusBadge label={document.category} tone="info" /><StatusBadge label="Finance only" tone="neutral" /></div>
      <p className="detail-description">{document.original_filename}</p>
      <dl className="detail-list">
        <div><dt>Invoice reference</dt><dd>{transaction?.reference_number ?? (scenarioInvoice ? 'GS-HVAC-1104' : '—')}</dd></div>
        <div><dt>Invoice date</dt><dd>{transaction?.transaction_date ?? (scenarioInvoice ? 'November 4, 2026' : '—')}</dd></div>
        <div><dt>Invoice amount</dt><dd>{transaction ? money(decimalToCents(transaction.amount)) : scenarioInvoice ? '$650.00' : '—'}</dd></div>
        <div><dt>Task</dt><dd>{task ? <AppLink href={`/maintenance/${task.id}`}>{task.title}</AppLink> : '—'}</dd></div>
        <div><dt>Asset</dt><dd>{asset ? <AppLink href={`/assets/${asset.id}`}>{asset.name}</AppLink> : '—'}</dd></div>
        <div><dt>Facility</dt><dd>{facility ? <AppLink href={`/facilities/${facility.id}`}>{facility.name}</AppLink> : '—'}</dd></div>
        <div><dt>Vendor</dt><dd>{vendor ? <AppLink href={`/vendors/${vendor.id}`}>{vendor.name}</AppLink> : '—'}</dd></div>
        <div><dt>Stored file</dt><dd>{(document.size_bytes / 1024).toFixed(1)} KB · SHA-256 verified</dd></div>
        <div><dt>Ledger status</dt><dd>{transaction ? `Posted entry #${transaction.id}` : 'Not recorded'}</dd></div>
      </dl>
      <div className="work-actions">
        <Button tone="secondary" onClick={() => void openFile(true)}>Download original</Button>
        {scenarioInvoice && !transaction && can('transactions.create') && <Button onClick={() => { setConfirmedPaid(false); setError(''); setConfirming(true) }}>Record paid expense</Button>}
        {scenarioInvoice && <Button tone="quiet" onClick={async () => { await repository.setPeriod('2026-11'); refresh(); navigate('/income-expenses') }}>View in November</Button>}
      </div>
    </section>
    <ConfirmDialog open={confirming} title="Record this invoice as paid?" description="Only continue if this payment was already made. This creates one posted expense and permanently links this evidence." confirmLabel="Record paid expense" intent="primary" busy={busy} error={error} confirmDisabled={!confirmedPaid} onCancel={() => { setConfirming(false); setConfirmedPaid(false); setError('') }} onConfirm={async () => {
      setBusy(true); setError('')
      try {
        const saved = await repository.postInvoiceExpense(document.id, confirmedPaid, principalId)
        refresh(); setConfirming(false); setConfirmedPaid(false); setSuccess(`Expense #${saved.id} was posted once and linked to this invoice.`)
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'The expense could not be recorded.') }
      finally { setBusy(false) }
    }}>
      <dl className="detail-list payment-review"><div><dt>Amount</dt><dd>$650.00</dd></div><div><dt>Payment date</dt><dd>November 4, 2026</dd></div><div><dt>Category</dt><dd>Maintenance</dd></div><div><dt>Facility</dt><dd>Parish Hall</dd></div><div><dt>Vendor</dt><dd>Garden State HVAC</dd></div><div><dt>Reference</dt><dd>GS-HVAC-1104</dd></div><div><dt>Description</dt><dd>November HVAC filter replacement</dd></div></dl>
      <label className="payment-confirm"><input type="checkbox" checked={confirmedPaid} onChange={(event) => setConfirmedPaid(event.target.checked)} /><span>I confirm this $650.00 invoice was already paid on November 4, 2026.</span></label>
    </ConfirmDialog>
  </>
}

function DocumentsPage() {
  const { repository, state, principalId, role, can, refresh, setInteraction } = useDemo()
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('Receipt')
  const [facilityId, setFacilityId] = useState('')
  const [taskId, setTaskId] = useState('')
  const allowedAudiences: DocumentAudience[] = role ? [...ROLE_CATALOG[role].documentWriteAudiences] : []
  const [audience, setAudience] = useState<DocumentAudience>(allowedAudiences[0] ?? 'parish_operations')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [fileError, setFileError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const downloadGeneration = useRef(0)
  useEffect(() => {
    downloadGeneration.current += 1
    return () => { downloadGeneration.current += 1 }
  }, [principalId, role, state.generation, state.authorization.revision])
  const visible = state.records.oj_documents.filter((row) => !row.deleted_at)
  const dirty = Boolean(title || facilityId || taskId || file || category !== 'Receipt')
  useEffect(() => {
    setInteraction({ dirty, busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [dirty, busy, setInteraction])
  const clearDraft = () => {
    setTitle('')
    setCategory('Receipt')
    setFacilityId('')
    setTaskId('')
    setAudience(allowedAudiences[0] ?? 'parish_operations')
    setFile(null)
  }
  const finishClose = () => {
    setShowForm(false)
    setError('')
    setFileError('')
    clearDraft()
  }
  const requestClose = () => {
    if (busy) return
    if (dirty && !window.confirm('Discard your unsaved changes?')) return
    finishClose()
  }
  const downloadFile = async (documentId: string, filename: string, expectedSize: number) => {
    const requestGeneration = ++downloadGeneration.current
    setError('')
    try {
      const blob = await repository.getDocumentFile(documentId, principalId)
      if (requestGeneration !== downloadGeneration.current || !can('documents.read')) return
      if (!blob || blob.size !== expectedSize) throw new Error('The stored file bytes are unavailable or incomplete.')
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The file could not be downloaded.')
    }
  }
  return (
    <>
      <PageHeader title="Documents" subtitle="Parish files available within your current role and record scope." primaryAction={can('documents.upload') ? <Button onClick={() => setShowForm(true)}>Upload file</Button> : undefined} />
      {!repository.persistent && <Notice tone="warning" title="Session-only document storage">Uploaded bytes are available for this session, but reload will restore the durable browser copy rather than these changes.</Notice>}
      {success && <Notice tone="success" onDismiss={() => setSuccess('')}>{success}</Notice>}
      {error && !showForm && <Notice tone="danger" onDismiss={() => setError('')}>{error}</Notice>}
      <section className="metrics-grid">
        <MetricCard label="Documents" value={visible.length} context="Available in library" />
        <MetricCard label="Categories" value={new Set(visible.map((row) => row.category)).size} context="Document types" />
        <MetricCard label="Added in November" value={visible.filter((row) => row.created_at.startsWith('2026-11')).length} context="November 2026" />
      </section>
      <DataTable headings={['Document', 'Category', 'Visible to', 'Related facility', 'Size', 'Added', '']}>
        {visible.map((doc) => (
          <TableRow key={doc.id} columns={7}>
            <td><AppLink className="record-link" href={`/documents/${doc.id}`}>{doc.title}</AppLink><small className="table-sub">{doc.original_filename}</small></td>
            <td><StatusBadge label={doc.category} tone="info" /></td>
            <td>{(() => { const policy = state.authorization.documentPolicies.find((item) => item.document_id === doc.id); return policy && ['parish_operations', 'operations_management', 'finance', 'administrators'].includes(policy.audience) ? readableAudience(policy.audience as DocumentAudience) : 'Review required' })()}</td>
            <td>{state.records.oj_facilities.find((row) => row.id === doc.facility_id)?.name ?? '—'}</td>
            <td>{(doc.size_bytes / 1024).toFixed(1)} KB</td>
            <td>{parishDate(doc.created_at)}</td>
            <td><button className="table-action" onClick={() => downloadFile(doc.id, doc.original_filename, doc.size_bytes)}>Download</button></td>
          </TableRow>
        ))}
      </DataTable>
      <FormDialog open={showForm} title="Upload file" eyebrow="Document library" busy={busy} dirty={false} onClose={requestClose}>
        {error && <Notice tone="danger" title="File not stored">{error}</Notice>}
        <form onSubmit={async (event) => {
          event.preventDefault()
          if (!file) { setFileError('Choose a file to upload.'); document.getElementById('doc-file')?.focus(); return }
          setBusy(true); setError(''); setFileError('')
          try {
            const task = state.records.oj_maintenance_tasks.find((row) => row.id === taskId)
            const doc = await repository.addDocument({
              title, category, audience, facility_id: facilityId || null, task_id: taskId || null,
              asset_id: task?.asset_id ?? null, vendor_id: task?.vendor_id ?? null, file,
            }, principalId)
            refresh(); finishClose(); setSuccess(`${doc.original_filename} was stored ${repository.persistent ? 'in this browser' : 'for this session'}.`)
          } catch (reason) {
            const message = reason instanceof Error ? reason.message : 'Could not store this file.'
            if (message.startsWith('Choose a')) { setFileError(message); document.getElementById('doc-file')?.focus() }
            else setError(message)
          } finally { setBusy(false) }
        }}>
          <div className="form-grid one">
            <Field id="doc-title" label="Title" value={title} onChange={(event) => setTitle(event.target.value)} required />
            <Field id="doc-category" label="Category" kind="select" value={category} options={['Insurance', 'Warranty', 'Inspection', 'Contract', 'Finance', 'Receipt'].map((value) => ({ value, label: value }))} onChange={(event) => setCategory(event.target.value)} required />
            <Field id="doc-audience" label="Visible to" kind="select" value={audience} options={allowedAudiences.map((value) => ({ value, label: readableAudience(value) }))} help="This reviewed audience narrows who can read and download the file." onChange={(event) => setAudience(event.target.value as DocumentAudience)} required />
            <Field id="doc-facility" label="Facility (optional)" kind="select" value={facilityId} options={[{ value: '', label: 'No facility' }, ...state.records.oj_facilities.map((row) => ({ value: row.id, label: row.name }))]} onChange={(event) => setFacilityId(event.target.value)} />
            {role === 'maintenance_team' && <Field id="doc-task" label="Assigned task" kind="select" value={taskId} options={[{ value: '', label: 'Choose assigned task' }, ...state.records.oj_maintenance_tasks.filter((task) => task.status !== 'cancelled').map((task) => ({ value: task.id, label: task.title }))]} onChange={(event) => { const id = event.target.value; setTaskId(id); const task = state.records.oj_maintenance_tasks.find((row) => row.id === id); setFacilityId(task?.facility_id ?? '') }} required />}
            <Field id="doc-file" label="File" kind="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.csv" help="PDF, PNG, JPEG, TXT, or CSV · maximum 5 MB" error={fileError} onChange={(event) => { setFile((event.currentTarget as HTMLInputElement).files?.[0] ?? null); setFileError('') }} required />
          </div>
          <div className="dialog-actions"><Button tone="secondary" onClick={requestClose} disabled={busy}>Cancel</Button><Button type="submit" busy={busy}>Store file</Button></div>
        </form>
      </FormDialog>
    </>
  )
}

function roleAreas(role: RoleId) {
  const definition = ROLE_CATALOG[role]
  const labels: Record<ModuleId, string> = {
    overview: 'Overview', assets: 'Assets & Inventory', 'income-expenses': 'Income & Expenses',
    facilities: 'Facilities', maintenance: 'Maintenance', vendors: 'Vendors',
    reports: 'Reports', documents: 'Documents',
  }
  const manage = [
    definition.capabilities.includes('assets.update') && 'Assets & Inventory',
    definition.capabilities.includes('facilities.update') && 'Facilities',
    definition.capabilities.includes('maintenance.update') && 'Maintenance',
    definition.capabilities.includes('vendors.update') && 'Vendors',
    definition.capabilities.includes('transactions.create') && 'Income & Expenses',
    definition.capabilities.includes('access.manage') && 'Team & access',
    definition.capabilities.includes('documents.upload') && role !== 'maintenance_team' &&
      `Documents (${definition.documentWriteAudiences.map(readableAudience).join(', ')})`,
  ].filter(Boolean) as string[]
  const assigned = role === 'maintenance_team' ? ['Assigned maintenance tasks', 'Work notes and assigned-task evidence'] : []
  const related = role === 'maintenance_team' ? ['Linked facility details', 'Linked asset details without valuation', 'Linked vendor context'] : []
  const managedModules = new Set(manage.map((item) => item.startsWith('Documents') ? 'Documents' : item))
  const view = definition.navigation.map((module) => labels[module])
    .filter((label) => !managedModules.has(label) && !(role === 'maintenance_team' && ['Maintenance', 'Documents'].includes(label)))
  const noAccess = [
    !definition.capabilities.includes('transactions.read') && 'Ledger, payment history and financial reports',
    !definition.capabilities.includes('access.manage') && 'Team & access management',
    role === 'maintenance_team' && 'Parish-wide operational registers',
  ].filter(Boolean) as string[]
  return { manage, view: [...new Set(view)], assigned, related, noAccess }
}

function AccessSections({ role }: { role: RoleId }) {
  const areas = roleAreas(role)
  return <>
    {areas.manage.length > 0 && <div><h3>Can manage</h3><ul>{areas.manage.map((area) => <li key={area}>{area}</li>)}</ul></div>}
    {areas.view.length > 0 && <div><h3>View only</h3><ul>{areas.view.map((area) => <li key={area}>{area}</li>)}</ul></div>}
    {areas.assigned.length > 0 && <div><h3>Assigned work</h3><ul>{areas.assigned.map((area) => <li key={area}>{area}</li>)}</ul></div>}
    {areas.related.length > 0 && <div><h3>Related records only</h3><ul>{areas.related.map((area) => <li key={area}>{area}</li>)}</ul></div>}
    {areas.noAccess.length > 0 && <div><h3>No access</h3><ul>{areas.noAccess.map((area) => <li key={area}>{area}</li>)}</ul></div>}
  </>
}

function MyAccessPage() {
  const { role, profile } = useDemo()
  if (!role) return <AccessDeniedPage noAccess />
  const definition = ROLE_CATALOG[role]
  return (
    <>
      <PageHeader title="My access" subtitle={`How ${profile?.display_name ?? 'this person'} can use OM Journey.`} context={<StatusBadge label={definition.label} tone="info" />} />
      <div className="access-layout">
        <section className="panel access-summary-card">
          <p className="eyebrow">Assigned role</p>
          <h2>{definition.label}</h2>
          <p>{definition.summary}</p>
          {role === 'operations_coordinator' && <Notice tone="info">Inventory purchase dates and acquisition values are available for asset management. Ledger entries, payment history, financial evidence, and financial reports are not.</Notice>}
          {role === 'maintenance_team' && <Notice tone="info">Only tasks assigned to you and the related operational records needed for that work.</Notice>}
        </section>
        <section className="panel access-permissions">
          <AccessSections role={role} />
          <div><h3>Available to other roles</h3><p>Compare the six parish role presets to understand other areas and responsibilities.</p><Button tone="secondary" onClick={() => navigate('/compare-roles')}>Compare roles</Button></div>
        </section>
      </div>
    </>
  )
}

function CompareRolesPage() {
  const [selected, setSelected] = useState<RoleId>('parish_administrator')
  return (
    <>
      <PageHeader title="Compare roles" subtitle="Six clear presets for common parish responsibilities." breadcrumb={<AppLink href="/my-access">My access</AppLink>} />
      <div className="role-compare-desktop">
        {ROLE_IDS.map((role) => {
          return <article className="panel role-card" key={role}><StatusBadge label={ROLE_CATALOG[role].label} tone={role === 'parish_administrator' ? 'warning' : 'info'} /><p>{ROLE_CATALOG[role].summary}</p><AccessSections role={role} /></article>
        })}
      </div>
      <div className="role-compare-mobile panel">
        <Field id="compare-role" label="Role" kind="select" value={selected} options={ROLE_IDS.map((role) => ({ value: role, label: ROLE_CATALOG[role].label }))} onChange={(event) => setSelected(event.target.value as RoleId)} />
        <h2>{ROLE_CATALOG[selected].label}</h2><p>{ROLE_CATALOG[selected].summary}</p>
        <AccessSections role={selected} />
      </div>
    </>
  )
}

function TeamAccessPage() {
  const { repository, authorization, principalId, role, switchPerson, refresh, setInteraction } = useDemo()
  const [targetId, setTargetId] = useState('')
  const [newRole, setNewRole] = useState<RoleId>('parish_viewer')
  const [previewTargetId, setPreviewTargetId] = useState('')
  const [busy, setBusy] = useState(false)
  const [editorRevision, setEditorRevision] = useState<number | null>(null)
  const [openingRole, setOpeningRole] = useState<RoleId | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  if (role !== 'parish_administrator') return <AccessDeniedPage />
  const people = profileMemberships(authorization)
  const target = people.find((person) => person.principal_id === targetId)
  const previewTarget = people.find((person) => person.principal_id === previewTargetId)
  const previousRole = target?.membership?.role as RoleId | undefined
  const activeAdministrators = authorization.memberships.filter((membership) =>
    membership.status === 'active' && membership.role === 'parish_administrator')
  const lastAdministratorDemotion = previousRole === 'parish_administrator' &&
    newRole !== 'parish_administrator' && activeAdministrators.length === 1
  const roleDraftDirty = Boolean(target && openingRole && newRole !== openingRole)
  useEffect(() => {
    setInteraction({ dirty: roleDraftDirty, busy })
    return () => setInteraction({ dirty: false, busy: false })
  }, [roleDraftDirty, busy, setInteraction])
  const openChange = (personId: string) => {
    const person = people.find((item) => item.principal_id === personId)
    if (!person?.membership || !ROLE_IDS.includes(person.membership.role as RoleId)) return
    const current = person.membership.role as RoleId
    setTargetId(personId); setNewRole(current); setOpeningRole(current)
    setEditorRevision(authorization.revision); setError(''); setSuccess('')
  }
  return (
    <>
      <PageHeader title="Team & access" subtitle="Give each person the access they need to serve your parish." breadcrumb={<span>OM Journey / Settings</span>} />
      <Notice tone="info">Sample teammates · Try changing a role, then preview that person. No invitations are sent.</Notice>
      {success && <Notice tone="success" action={previewTarget ? <Button tone="secondary" size="sm" onClick={() => { switchPerson(previewTarget.principal_id); navigate('/overview') }}>Preview as {previewTarget.display_name.split(' ')[0]}</Button> : undefined}>{success}</Notice>}
      <div className="team-access-layout">
        <section className="panel team-list">
          <div className="section-heading"><div><h2>People</h2><p>One default role per person</p></div><Button tone="secondary" onClick={() => navigate('/compare-roles')}>Compare roles</Button></div>
          {people.map((person) => {
            const personRole = person.membership?.role as RoleId
            return <div className={targetId === person.principal_id ? 'team-row selected' : 'team-row'} key={person.principal_id}><strong>{person.display_name}</strong><span><b>{ROLE_CATALOG[personRole]?.label ?? 'No active access'}</b><small>{ROLE_CATALOG[personRole]?.summary}</small></span><Button tone="quiet" onClick={() => openChange(person.principal_id)}>Change role</Button></div>
          })}
          {authorization.events.length > 0 && <div className="access-history"><h3>Recent access changes</h3>{[...authorization.events].reverse().slice(0, 4).map((event) => <p key={event.sequence}>{profileFor(event.actor_principal_id)?.display_name ?? event.actor_principal_id} changed {profileFor(event.target_principal_id)?.display_name ?? event.target_principal_id} from {ROLE_CATALOG[event.old_role].label} to {ROLE_CATALOG[event.new_role].label}.</p>)}</div>}
        </section>
        <section className="panel role-editor">
          {target && previousRole ? <>
            <h2>Change {target.display_name.split(' ')[0]}’s role</h2>
            <StatusBadge label={`Current: ${ROLE_CATALOG[previousRole].label}`} tone="neutral" />
            {error && <Notice tone="danger">{error}</Notice>}
            <Field id="new-role" label="Default role" kind="select" value={newRole} options={ROLE_IDS.map((role) => ({ value: role, label: ROLE_CATALOG[role].label }))} onChange={(event) => setNewRole(event.target.value as RoleId)} />
            <div className="role-impact"><h3>{target.display_name.split(' ')[0]} will be able to</h3><p>{ROLE_CATALOG[newRole].summary}</p>{!ROLE_CATALOG[previousRole].capabilities.includes('transactions.read') && ROLE_CATALOG[newRole].capabilities.includes('transactions.read') && <Notice tone="warning">Financial access will be added.</Notice>}{lastAdministratorDemotion && <Notice tone="warning">Assign another active administrator before changing the final administrator’s role.</Notice>}<small>The role changes when you save. Existing records and task history stay unchanged.</small></div>
            <div className="dialog-actions"><Button busy={busy} disabled={newRole === previousRole || lastAdministratorDemotion || editorRevision === null} onClick={async () => { setBusy(true); setError(''); try { await repository.changeMembership(principalId, target.principal_id, newRole, editorRevision!); refresh(); setPreviewTargetId(target.principal_id); setSuccess(`${target.display_name} is now ${ROLE_CATALOG[newRole].label}.`); setTargetId(''); setOpeningRole(null); setEditorRevision(null) } catch (reason) { const current = profileMemberships((await repository.reload()).authorization).find((person) => person.principal_id === target.principal_id)?.membership?.role as RoleId | undefined; refresh(); setError(`${reason instanceof Error ? reason.message : 'The role could not be changed.'}${current ? ` Current assignment: ${ROLE_CATALOG[current].label}. Review it before saving again.` : ''}`); setOpeningRole(current ?? null); setNewRole(current ?? newRole); setEditorRevision(null) } finally { setBusy(false) } }}>Save role</Button><Button tone="secondary" disabled={busy} onClick={() => { setTargetId(''); setOpeningRole(null); setEditorRevision(null) }}>Cancel</Button></div>
          </> : <EmptyState title="Choose a person" description="Select Change role beside a sample teammate to review the impact before saving." />}
        </section>
      </div>
    </>
  )
}

function AccessGuidePage() {
  const { state, authorization, principalId, switchPerson } = useDemo()
  const viewerChange = [...authorization.events].reverse().find((event) =>
    event.target_principal_id === 'demo:viewer' && event.new_role === 'operations_coordinator')
  const visits = guideVisits()
  const viewerPreviewRevision = Number(visits.viewerOperationsPreview ?? 0)
  const steps = [
    { person: '9001', title: 'Review Team & access', description: 'As Alex, inspect the six sample members and their current roles.', route: '/team-access', complete: visits.alexTeam === 'done' },
    { person: '9002', title: 'Explore parish operations', description: 'As Jordan, review resources and workload without ledger data.', route: '/overview', complete: visits.jordanOverview === 'done' },
    { person: '9003', title: 'Review assigned work', description: 'As Sam, see tasks 502, 506, and 511 with bounded related records.', route: '/overview', complete: visits.samOverview === 'done' },
    { person: 'demo:treasurer', title: 'Try a financial action', description: 'As Maria, add the $100 October Utilities entry and void it with a reason.', route: '/income-expenses', complete: state.view.guide.mariaOctoberUtilitiesCompleted },
    { person: 'demo:viewer', title: 'See operational read-only access', description: 'As Elena, browse permitted operations without financial data.', route: '/overview', complete: visits.elenaOverview === 'done' },
    { person: '9001', title: 'Change and preview Elena’s role', description: 'Return to Alex, change Elena to Operations Coordinator, and preview the result.', route: '/team-access', complete: Boolean(viewerChange && viewerPreviewRevision >= viewerChange.membership_revision) },
  ]
  return (
    <>
      <PageHeader title="Explore role access" subtitle="Try the working role preview with fictional parish data." />
      <Notice tone="info" action={<Button tone="secondary" size="sm" onClick={() => navigate('/projector-guide')}>Open projector workflow</Button>}>Navigation alone does not complete a mutation step. Financial and role-change steps update only after their repository commands succeed.</Notice>
      <section className="guide-list">
        {steps.map((step, index) => <article className="panel guide-step" key={`${step.person}-${step.title}`}><span className={step.complete ? 'guide-index complete' : 'guide-index'}>{step.complete ? 'Done' : index + 1}</span><div><h2>{step.title}</h2><p>{step.description}</p></div><Button tone={principalId === step.person ? 'primary' : 'secondary'} onClick={() => { if (principalId !== step.person) switchPerson(step.person); navigate(step.route) }}>{principalId === step.person ? 'Open' : `View as ${profileFor(step.person)?.display_name.split(' ')[0]}`}</Button></article>)}
      </section>
    </>
  )
}

function ProjectorGuidePage() {
  const { state, principalId, switchPerson } = useDemo()
  const receipt = state.view.guide.operations ?? {}
  const asset = receipt.assetId ? state.records.oj_assets.find((row) => row.id === receipt.assetId) : null
  const task = receipt.taskId ? state.records.oj_maintenance_tasks.find((row) => row.id === receipt.taskId) : null
  const steps = [
    { title: 'Register the projector', description: 'As Jordan, add ELE-020 at Parish Hall.', person: '9002', route: '/assets', done: Boolean(receipt.assetId) },
    { title: 'Attach its actual warranty', description: 'Open the saved projector and store the supplied reviewed PDF.', person: '9002', route: receipt.assetId ? `/assets/${receipt.assetId}` : '/assets', done: Boolean(receipt.warrantyId) },
    { title: 'Find it from Parish Hall', description: 'Reopen the exact projector and warranty from facility 102.', person: '9002', route: '/facilities/102', done: Boolean(receipt.assetId && receipt.warrantyId) },
    { title: 'Flag repair and assign Sam', description: 'Mark Needs repair, then create the linked repair task for Sam.', person: '9002', route: receipt.assetId ? `/assets/${receipt.assetId}` : '/assets', done: Boolean(receipt.taskId && asset?.condition === 'needs_repair') },
    { title: 'Complete assigned work', description: 'As Sam, start the new task, save a note, and mark it complete.', person: '9003', route: receipt.taskId ? `/maintenance/${receipt.taskId}` : '/overview', done: task?.status === 'completed' },
    { title: 'Review without editing', description: 'As Elena, browse the operational result with no mutation controls.', person: 'demo:viewer', route: receipt.assetId ? `/assets/${receipt.assetId}` : '/overview', done: false },
  ]
  return <>
    <PageHeader title="Parish Hall projector" subtitle="Register one asset, attach its real warranty, and hand a repair to Sam." context={<span>Pass 2 · connected operations workflow</span>} />
    <Notice tone="info">Progress comes from committed record IDs and verified file bytes. This workflow never creates a financial entry.</Notice>
    <section className="guide-list">
      {steps.map((step, index) => <article className="panel guide-step" key={step.title}><span className={step.done ? 'guide-index complete' : 'guide-index'}>{step.done ? 'Done' : index + 1}</span><div><h2>{step.title}</h2><p>{step.description}</p></div><Button tone={principalId === step.person ? 'primary' : 'secondary'} onClick={() => { if (principalId !== step.person && !switchPerson(step.person)) return; navigate(step.route) }}>{principalId === step.person ? 'Open step' : `View as ${profileFor(step.person)?.display_name.split(' ')[0]}`}</Button></article>)}
    </section>
  </>
}

function MaintenanceExpenseGuidePage() {
  const { state, principalId, switchPerson, can } = useDemo()
  const receipt = state.view.guide.maintenanceExpense ?? {}
  const task = state.records.oj_maintenance_tasks.find((row) => row.id === '501')
  const invoice = receipt.invoiceId ? state.records.oj_documents.find((row) => row.id === receipt.invoiceId) : null
  const expense = receipt.expenseId ? state.records.oj_transactions.find((row) => row.id === receipt.expenseId) : null
  const financialAccess = can('transactions.read')
  const financialSteps = [
    { title: 'Complete the HVAC work', description: 'As Jordan, complete task 501. This operational save does not change the ledger.', person: '9002', route: '/maintenance/501', done: task?.status === 'completed' },
    { title: 'Hand off to the Treasurer', description: 'Continue as Maria. Operations roles never receive the invoice filename, amount, or payment status.', person: 'demo:treasurer', route: '/maintenance/501', done: Boolean(invoice) },
    { title: 'Attach the real invoice', description: 'Store the reviewed PDF as finance-only evidence. It remains explicitly unposted.', person: 'demo:treasurer', route: receipt.invoiceId ? `/documents/${receipt.invoiceId}` : '/maintenance/501', done: Boolean(invoice) },
    { title: 'Confirm the paid expense', description: 'Review the fixed payment details, confirm that it was already paid, then record it once.', person: 'demo:treasurer', route: receipt.invoiceId ? `/documents/${receipt.invoiceId}` : '/maintenance/501', done: Boolean(expense) },
    { title: 'Review November', description: 'Use View in November and follow links to the invoice, task, vendor, facility, and report.', person: 'demo:treasurer', route: '/reports', done: Boolean(expense) },
    { title: 'Leadership review', description: 'Review the connected finance evidence without write controls.', person: 'demo:leadership', route: receipt.invoiceId ? `/documents/${receipt.invoiceId}` : '/reports', done: Boolean(expense) },
  ]
  const steps = financialAccess ? financialSteps : [
    financialSteps[0],
    { title: 'Hand off securely', description: 'Operations work is complete. Continue as Maria for the finance-only portion, which remains unavailable in this role.', person: 'demo:treasurer', route: '/maintenance/501', done: task?.status === 'completed' },
  ]
  return <>
    <PageHeader title="November HVAC expense" subtitle="Complete operations first, then deliberately attach and post finance evidence." context={<span>Pass 2 · maintenance and expense</span>} />
    <Notice tone="info" action={<Button tone="secondary" size="sm" onClick={() => navigate('/monthly-activity-guide')}>Review October activity</Button>}>Progress is reconciled from the completed task and the actual returned invoice and expense IDs. Attaching a bill never records payment.</Notice>
    {!financialAccess && task?.status === 'completed' && <Notice tone="info">The finance steps are intentionally hidden in this role. Continue as Maria for the Treasurer handoff.</Notice>}
    <section className="guide-list">
      {steps.map((step, index) => <article className="panel guide-step" key={step.title}><span className={step.done ? 'guide-index complete' : 'guide-index'}>{step.done ? 'Done' : index + 1}</span><div><h2>{step.title}</h2><p>{step.description}</p></div><Button tone={principalId === step.person ? 'primary' : 'secondary'} onClick={() => { if (principalId !== step.person && !switchPerson(step.person)) return; navigate(step.route) }}>{principalId === step.person ? 'Open step' : `View as ${profileFor(step.person)?.display_name.split(' ')[0]}`}</Button></article>)}
    </section>
  </>
}

function MonthlyActivityGuidePage() {
  const { state, principalId, switchPerson, can } = useDemo()
  const receipt = state.view.guide.monthlyActivity
  const reportFilters = state.view.reportByPrincipal[principalId]
  const fullOctober = state.period === '2026-10' && (!reportFilters ||
    (!reportFilters.search && !reportFilters.direction && !reportFilters.categoryId &&
      !reportFilters.facilityId && !reportFilters.vendorId && reportFilters.status === 'posted'))
  const csvComplete = Boolean(receipt?.csv?.period === '2026-10' &&
    receipt.csv.rowCount > 0 && receipt.csv.byteLength > 0)
  const printComplete = Boolean(receipt?.print?.period === '2026-10' && receipt.print.rowCount > 0)
  const steps = [
    { title: 'Review October totals', description: 'As Maria, select October and clear local report filters.', person: 'demo:treasurer', route: '/reports', done: fullOctober },
    { title: 'Inspect Maintenance spending', description: 'Open the Maintenance subtotal and review the three matching expenses.', person: 'demo:treasurer', route: '/reports', done: false },
    { title: 'Follow the October evidence', description: 'Open entry 617, invoice 706, and completed task 509.', person: 'demo:treasurer', route: '/income-expenses/617', done: false },
    { title: 'Restore the full report', description: 'Return to Reports and clear the Maintenance filter before exporting.', person: 'demo:treasurer', route: '/reports', done: fullOctober },
    { title: 'Export actual CSV', description: 'Download the current authorized rows. The receipt records bytes, ordered IDs, filters, totals, and revision.', person: 'demo:treasurer', route: '/reports', done: csvComplete },
    { title: 'Open printable summary', description: 'Review the same selection in print layout and invoke the browser print dialog if desired.', person: 'demo:treasurer', route: '/reports', done: printComplete },
    { title: 'Leadership review', description: 'As Fr. Nicholas, browse, filter, export, and print without financial write controls.', person: 'demo:leadership', route: '/reports', done: principalId === 'demo:leadership' && can('reports.financial.read') },
  ]
  return <>
    <PageHeader title="Review monthly parish activity" subtitle="Trace October spending from summary to evidence, then export one consistent report." context={<span>Scenario C · read-only reporting</span>} />
    <Notice tone="info">This journey changes no parish business records. Periods, filters, and export receipts are demo preferences outside the eight domain collections.</Notice>
    <section className="guide-list">
      {steps.map((step, index) => <article className="panel guide-step" key={step.title}><span className={step.done ? 'guide-index complete' : 'guide-index'}>{step.done ? 'Done' : index + 1}</span><div><h2>{step.title}</h2><p>{step.description}</p></div><Button tone={principalId === step.person ? 'primary' : 'secondary'} onClick={() => { if (principalId !== step.person && !switchPerson(step.person)) return; navigate(step.route) }}>{principalId === step.person ? 'Open step' : `View as ${profileFor(step.person)?.display_name.split(' ')[0]}`}</Button></article>)}
    </section>
  </>
}

function AccessDeniedPage({ noAccess = false }: { noAccess?: boolean }) {
  return <EmptyState kind="permission_denied" title={noAccess ? 'Choose a demo person' : "This area isn't available to your role"} description={noAccess ? 'The selected person no longer has active Journey access. Use the Demo person chooser in the header.' : 'Your current role does not include this area or record.'} action={<div className="denied-actions"><Button onClick={() => navigate('/overview')}>Overview</Button>{!noAccess && <Button tone="secondary" onClick={() => navigate('/my-access')}>My access</Button>}</div>} />
}

function DataTable({
  headings,
  children,
  className = '',
  columnWidths,
}: {
  headings: string[]
  children: React.ReactNode
  className?: string
  columnWidths?: string[]
}) {
  return (
    <div className={`panel table-panel ${className}`}>
      <div className="table-scroll" tabIndex={0}>
        <table>
          {columnWidths && <colgroup>{columnWidths.map((width, index) => <col key={`${width}-${index}`} style={{ width }} />)}</colgroup>}
          <thead><tr>{headings.map((heading, index) => <th scope="col" key={`${heading}-${index}`}>{heading}</th>)}</tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  )
}

function NotFound({ label = 'page' }: { label?: string }) {
  return <EmptyState kind="not_found" title={label === 'page' ? 'Page not found' : 'This record is unavailable'} description={label === 'page' ? 'This route is not part of the current parish demo.' : 'The record may not exist or may be outside your current role and assigned scope.'} action={<Button onClick={() => navigate('/overview')}>Return to overview</Button>} />
}

function Page({ path, route }: { path: string; route?: RouteKey }) {
  const { role } = useDemo()
  const chms = useChms()
  if (isChmsPath(path)) return <ChmsPage path={path} />
  if (!operationsAllowed(chms.role)) return <Notice tone="warning" title="Parishioner workspace only">Operational administration is not granted to this role. <Button tone="secondary" onClick={() => navigate('/my-parish')}>Open My Parish</Button></Notice>
  const parts = path.split('/').filter(Boolean)
  const detailId = parts[1]
  if (!role) return <AccessDeniedPage noAccess />
  if (path === '/my-access') return <MyAccessPage />
  if (path === '/compare-roles') return <CompareRolesPage />
  if (path === '/team-access') return <TeamAccessPage />
  if (path === '/access-guide') return <AccessGuidePage />
  if (path === '/projector-guide') return <ProjectorGuidePage />
  if (path === '/maintenance-expense-guide') return <MaintenanceExpenseGuidePage />
  if (path === '/monthly-activity-guide') return <MonthlyActivityGuidePage />
  const assignedContextDetail = role === 'maintenance_team' && Boolean(detailId) &&
    (route === 'assets' || route === 'facilities' || route === 'vendors')
  if (route && !ROLE_CATALOG[role].navigation.includes(route) && !assignedContextDetail) return <AccessDeniedPage />
  switch (route) {
    case 'overview': return detailId ? <NotFound /> : <OverviewPage />
    case 'assets': return <AssetsPage detailId={detailId} />
    case 'income-expenses': return detailId ? <FinancialEntryPage transactionId={detailId} /> : <FinancePage />
    case 'facilities': return <FacilitiesPage detailId={detailId} />
    case 'maintenance': return <MaintenancePage key={detailId ?? 'register'} detailId={detailId} />
    case 'vendors': return <VendorsPage detailId={detailId} />
    case 'reports': return detailId === 'print' ? <ReportsPage printable /> : detailId ? <NotFound label="report" /> : <ReportsPage />
    case 'documents': return detailId ? <DocumentDetailPage documentId={detailId} /> : <DocumentsPage />
    default: return <NotFound />
  }
}

export default function App() {
  const path = usePath()
  const [repository, setRepository] = useState<DemoRepository | null>(null)
  const [revision, setRevision] = useState(0)
  const [principalId, setPrincipalId] = useState(() => {
    const stored = sessionStorage.getItem(ACCESS_PERSON_STORAGE_KEY)
    return stored ?? ''
  })
  const [interaction, setInteraction] = useState({ dirty: false, busy: false })
  const [startupError, setStartupError] = useState('')
  const start = async () => {
    setStartupError('')
    try {
      const next = await DemoRepository.create()
      setRepository(next)
      if (!principalId) {
        const initial = next.snapshot().view.legacyPrincipal ?? '9001'
        sessionStorage.setItem(ACCESS_PERSON_STORAGE_KEY, initial)
        setPrincipalId(initial)
      }
    }
    catch (reason) { setStartupError(reason instanceof Error ? reason.message : 'The parish demo could not be opened.') }
  }
  useEffect(() => { void start() }, [])
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const reloadAndRefresh = useCallback(async () => {
    if (!repository) return
    try {
      await repository.reload()
      // The form owns its dirty/busy state. A changed person, role or reset generation
      // remounts the editor; an unrelated broadcast or tab resume must not erase its guard.
      refresh()
    } catch (reason) {
      setStartupError(reason instanceof Error ? reason.message : 'Stored parish access could not be revalidated.')
      setRepository(null)
    }
  }, [repository, refresh])
  useEffect(() => {
    if (!repository || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('omj-demo-access')
    channel.onmessage = () => { void reloadAndRefresh() }
    return () => channel.close()
  }, [repository, reloadAndRefresh])
  useEffect(() => {
    if (!repository) return
    const revalidate = () => { if (document.visibilityState === 'visible') void reloadAndRefresh() }
    document.addEventListener('visibilitychange', revalidate)
    window.addEventListener('pageshow', revalidate)
    return () => {
      document.removeEventListener('visibilitychange', revalidate)
      window.removeEventListener('pageshow', revalidate)
    }
  }, [repository, reloadAndRefresh])
  useEffect(() => {
    if (!repository) return
    const raw = repository.snapshot()
    const currentRole = roleFor(raw.records, raw.authorization, principalId)
    if (principalId === '9001' && path === '/team-access' && currentRole === 'parish_administrator') recordGuideVisit('alexTeam')
    if (principalId === '9002' && path === '/overview' && currentRole === 'operations_coordinator') recordGuideVisit('jordanOverview')
    if (principalId === '9003' && path === '/overview' && currentRole === 'maintenance_team') recordGuideVisit('samOverview')
    if (principalId === 'demo:viewer' && path === '/overview') {
      if (currentRole === 'parish_viewer') recordGuideVisit('elenaOverview')
      if (currentRole === 'operations_coordinator') recordGuideVisit('viewerOperationsPreview', String(raw.authorization.revision))
    }
  }, [repository, revision, principalId, path])
  const context = useMemo(() => {
    if (!repository) return null
    const rawState = repository.snapshot()
    const projection = projectRecords(rawState.records, rawState.authorization, principalId, rawState.view.reviewedTaskNotes)
    const profile = profileFor(principalId)
    const visibleDocumentIds = new Set(projection.records.oj_documents.map((document) => document.id))
    const projectedAuthorization = {
      ...rawState.authorization,
      memberships: rawState.authorization.memberships.filter((membership) => membership.principal_id === principalId),
      documentPolicies: rawState.authorization.documentPolicies.filter((policy) => visibleDocumentIds.has(policy.document_id)),
      events: [],
    }
    const projectedView = {
      guide: rawState.view.guide,
      financeByPrincipal: rawState.view.financeByPrincipal[principalId]
        ? { [principalId]: rawState.view.financeByPrincipal[principalId] }
        : {},
      reportByPrincipal: rawState.view.reportByPrincipal[principalId]
        ? { [principalId]: rawState.view.reportByPrincipal[principalId] }
        : {},
    }
    const switchPerson = (nextPrincipalId: string) => {
      if (interaction.busy) return false
      if (interaction.dirty && !window.confirm('Change demo person? You have unsaved changes. Choose OK to discard the draft and switch.')) return false
      if (!roleFor(rawState.records, rawState.authorization, nextPrincipalId)) return false
      setInteraction({ dirty: false, busy: false })
      sessionStorage.setItem(ACCESS_PERSON_STORAGE_KEY, nextPrincipalId)
      setPrincipalId(nextPrincipalId)
      const destination = navigation.find((item) => path === item.path || path.startsWith(`${item.path}/`))
      const nextRole = roleFor(rawState.records, rawState.authorization, nextPrincipalId)
      if ((destination && nextRole && !ROLE_CATALOG[nextRole].navigation.includes(destination.key)) ||
          (path.startsWith('/team-access') && nextRole !== 'parish_administrator')) navigate('/overview', true)
      return true
    }
    return {
      repository,
      authorization: rawState.authorization,
      state: { ...rawState, view: projectedView, authorization: projectedAuthorization, records: projection.records },
      principalId,
      role: projection.role,
      profile,
      can: (action: Action) => canAccess(rawState.records, rawState.authorization, principalId, action),
      switchPerson,
      interaction,
      setInteraction,
      refresh,
    }
  }, [repository, revision, principalId, interaction, path, refresh])
  if (!context) return <ParishOpening issue={startupError ? 'storage' : undefined} retry={start}/>
  return <DemoContext.Provider value={context}><ChmsProvider><Shell path={path} /></ChmsProvider></DemoContext.Provider>
}
