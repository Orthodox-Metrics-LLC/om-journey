import ParishHome from './home/ParishHome'
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { useChms } from './api'
import { can, ChmsRole, ROLE_IDS, ROLE_LABELS } from './core'
import { Button, DataTable, Grid, Link, Notice, PageHeader, Panel, go } from './ui'

import './chms.css'

const Sunday = lazy(() => import('./home/Sunday'))
const HeritagePage = lazy(() => import('./heritage/HeritagePage'))
const PeoplePage = lazy(() => import('./modules/PeoplePage'))
const StewardshipPage = lazy(() => import('./modules/StewardshipPage'))
const MinistriesPage = lazy(() => import('./modules/MinistriesPage'))
const EventsPage = lazy(() => import('./modules/EventsPage'))
const CommunicationsPage = lazy(() => import('./modules/CommunicationsPage'))
const OrthodoxPage = lazy(() => import('./modules/OrthodoxPage'))
const PortalPage = lazy(() => import('./modules/PortalPage'))
const WorkflowsPage = lazy(() => import('./modules/WorkflowsPage'))

class WorkspaceBoundary extends Component<{ path: string; children: ReactNode }, { failed: boolean }> {
  componentDidUpdate(previous: { path: string }) {
    if (this.state.failed && this.props.path !== previous.path) this.setState({failed:false})
  }
  state = { failed:false }
  static getDerivedStateFromError() { return {failed:true} }
  render() {
    if (!this.state.failed) return this.props.children
    return <Notice tone="danger" title="This section couldn’t open">
      <p>Check your connection and try again.</p>
      <div className="chms-actions">
        <Button tone="secondary" onClick={() => window.location.reload()}>Reload this page</Button>
        <Link href="/parish">Parish home</Link>
      </div>
    </Notice>
  }
}


export const CHMS_NAVIGATION = [
  { path: '/parish', label: 'Parish home', icon: 'home', capability: 'portal.self' },
  { path: '/people', label: 'People & Households', icon: 'people', capability: 'people.directory' },
  { path: '/stewardship', label: 'Stewardship & Finance', icon: 'giving', capability: 'giving.read' },
  { path: '/ministries', label: 'Ministries & Volunteers', icon: 'ministries', capability: 'ministries.read' },
  { path: '/events', label: 'Events & Calendar', icon: 'calendar', capability: 'events.read' },
  { path: '/communications', label: 'Communications', icon: 'message', capability: 'communications.read' },
  { path: '/orthodox', label: 'Orthodox Faith & Worship', icon: 'cross', capability: 'worship.read' },
  { path: '/remembrance', label: 'Remembrance', icon: 'candle', capability: 'people.read' },
  { path: '/forms', label: 'Forms & Requests', icon: 'forms', capability: 'forms.read' },
  { path: '/my-parish', label: 'My Parish', icon: 'family', capability: 'portal.self' },
  { path: '/connections', label: 'Integrations & Readiness', icon: 'connect', capability: 'portal.self' },
]
export const isChmsPath = (path: string) => CHMS_NAVIGATION.some(item => path === item.path || path.startsWith(item.path + '/'))
export function chmsNavAllowed(path: string, context: ReturnType<typeof useChms>['context']) { const item = CHMS_NAVIGATION.find(item => item.path === path); if (!item) return false; if (path === '/stewardship') return can(context, 'giving.read') || can(context, 'giving.self') || can(context, 'finance.summary'); if (path === '/forms') return can(context, 'forms.read') || can(context, 'forms.self'); return can(context, item.capability) }
export function operationsAllowed(role: ChmsRole) { return !['parishioner', 'ministry_leader'].includes(role) }
export function ChmsIcon({ name }: { name: string }) {
  const icons: Record<string, string> = {
    candle: 'M8 11h8v9H8zM5 21h14M12 9c-4 0-3-4 0-7 1 3 5 7 0 7ZM8 14h3v2a1 1 0 0 0 2 0v-3h3',
    sunrise: 'M2 17h20M5 21h14M6 17a6 6 0 0 1 12 0M12 4v3M4 8l2 2m12 0 2-2',
    plus: 'M12 4v16M4 12h16',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    next: 'M9 5l7 7-7 7', prev: 'M15 5l-7 7 7 7',
    print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zm11-3h1',
    check: 'm4 12 5 5L20 6',
    book: 'M3 5q4-2 9 1 5-3 9-1v14q-5-2-9 1-5-3-9-1zm9 1v14',
    home: 'M3 11l9-8 9 8M5 9v12h14V9M9 21v-7h6v7', people: 'M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M20 21v-3a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 7', giving: 'M12 2v20M17 7c0-4-10-4-10 0s10 2 10 6-10 4-10 0', ministries: 'M12 9v12M6 21h12M4 9l8-6 8 6M6 11v7M18 11v7', calendar: 'M4 5h16v16H4zM8 2v6M16 2v6M4 10h16M8 14h2M14 14h2M8 18h2', message: 'M3 4h18v13H9l-6 4zM7 8h10M7 12h7', cross: 'M10 2h4v5h6v4h-6v11h-4V11H4V7h6z', forms: 'M5 3h14v18H5zM8 7h8M8 11h8M8 15h4', family: 'M12 3l9 8M3 11l9-8M5 10v11h14V10M9 16h6', connect: 'M8 15l7-7M5 14l-2 2a4 4 0 0 0 6 6l4-4M10 6l4-4a4 4 0 0 1 6 6l-2 2' }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={icons[name] ?? icons.home} strokeLinecap="round" strokeLinejoin="round" /></svg>
}
export function ThemeToggle() {
  const [theme, setTheme] = useState(() => localStorage.getItem('omj-theme') === 'dark' ? 'dark' : 'light')
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('omj-theme', theme) }, [theme])
  return <button className="chms-theme-toggle" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">{theme === 'light' ? <path d="M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11z" /> : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1" /></>}</svg></button>
}
export function ChmsRoleMenu({ onSwitch }: { onSwitch?: (role: ChmsRole) => boolean }) { const { role, setRole, busy } = useChms(); return <label className="chms-role-selector"><span>Demo · Fictional data</span><select aria-label="ChMS role preview" value={role} disabled={busy} onChange={event => { const next = event.target.value as ChmsRole; go('/parish', () => { if (onSwitch && !onSwitch(next)) return false; setRole(next); return true }) }}>{ROLE_IDS.map(id => <option key={id} value={id}>{ROLE_LABELS[id]}</option>)}</select></label> }
export function ChmsDashboard({path = '/parish'}: {path?: string}) {
  const {role} = useChms()
  if (path === '/parish/sunday' || path.startsWith('/parish/sunday/')) return <Sunday path={path}/>
  return role === 'parishioner' ? <PortalPage/> : <ParishHome/>
}
export function ChmsPage({ path }: { path: string }) {
  const { context, error, notice, clearNotice } = useChms()
  const base = '/' + path.split('/').filter(Boolean)[0]
  if (!chmsNavAllowed(base, context)) return <Notice tone="danger" title="This workspace is not available">Your role has no access to this parish workspace. <Link href="/my-parish">Open My Parish</Link></Notice>
  const pages: Record<string, React.ReactNode> = { '/parish': <ChmsDashboard path={path} />, '/people': <PeoplePage path={path} />, '/stewardship': <StewardshipPage path={path} />, '/ministries': <MinistriesPage path={path} />, '/events': <EventsPage path={path} />, '/communications': <CommunicationsPage path={path} />, '/orthodox': <OrthodoxPage path={path} />, '/remembrance': <HeritagePage path={path} />, '/forms': <WorkflowsPage path={path} />, '/my-parish': <PortalPage path={path} />, '/connections': <IntegrationPage /> }
  return <div className="chms-page">{error && <Notice tone="danger" onDismiss={clearNotice}>{error}</Notice>}{notice && <Notice tone="success" onDismiss={clearNotice}>{notice}</Notice>}
    <WorkspaceBoundary key={base} path={path}>
      <Suspense fallback={<div className="chms-route-loading" role="status">Opening {CHMS_NAVIGATION.find(row => row.path === base)?.label || 'your page'}…</div>}>
        {pages[base]}
      </Suspense>
    </WorkspaceBoundary>
  </div>
}
export function IntegrationPage() {
  const { context } = useChms()
  const [actions, setActions] = useState<Array<{ action: string; capability: string; domain: string }>>([])
  const [error, setError] = useState('')
  useEffect(() => { void fetch('/api/chms/actions', { headers: { 'X-OM-Demo-Role': context.role, 'X-OM-Tenant': context.tenantId } }).then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error); setActions(data.actions) }).catch(reason => setError(String(reason.message))) }, [context.role, context.tenantId])
  return <><PageHeader title="Integrations & production readiness" subtitle="Clear product boundaries, governed service actions and explicit demonstration adapters." /><Notice tone="warning" title="Local demonstration, not a production parish service">The role selector is a fictional identity adapter. It is not Keycloak authentication. Payments, email, SMS, website publication and external records are not connected to live services.</Notice><Grid><Panel title="Orthodox Platform responsibilities"><dl className="chms-definitions"><dt>OrthodoxPlatform</dt><dd>Discovery, enrollment and sign-in entry.</dd><dt>OM Journey</dt><dd>People, stewardship, parish administration and operations.</dd><dt>OM Records</dt><dd>Authoritative sacramental records; Journey stores authorized references only.</dd><dt>OMAI / Keycloak / FreeIPA</dt><dd>Entitlements, application identity and system identity; not recreated here.</dd><dt>Workshop / Cemetery / Pastoral Care</dt><dd>Website publication, burial records and restricted pastoral services remain separate products.</dd><dt>MyOM / Chat / Files / Meetings / Calendar</dt><dd>Existing-service adapters pending verified contracts and configuration.</dd></dl></Panel><Panel title="Local persistence & safeguards"><p>ChMS commands use a serialized, atomic local JSON commit; existing operations retain their validated browser repository.</p><p>The API rechecks tenant, capability and record scope. Posted finances use exact cents and unique source references. Sensitive finance and ecclesiastical approvals stay under authorized human control.</p><p>OMBrain can eventually call the same catalog below, but cannot bypass those checks. Production requires real authentication, relational constraints, backups, verified service contracts and secure hosting.</p><p><Link href="/overview">Existing operations overview</Link> · <Link href="/stewardship">Stewardship management reports</Link></p></Panel></Grid><Panel title="Actions permitted in this fictional role">{error && <Notice tone="danger">{error}</Notice>}<DataTable columns={[{ key: 'action', label: 'Service action' }, { key: 'domain', label: 'Domain' }, { key: 'capability', label: 'Required permission' }]} rows={actions.map((action, index) => ({ ...action, id: String(index), tenantId: '1', createdAt: '', updatedAt: '' }))} /></Panel></>
}
