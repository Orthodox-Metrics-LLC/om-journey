import { useEffect, useState } from 'react'
import { useChms } from './api'
import { can, ChmsRole, DEMO_DATE, ROLE_IDS, ROLE_LABELS, usd, ChmsRow } from './core'
import { Button, DataTable, Grid, Link, MetricCard, Notice, PageHeader, Panel, StatusBadge, go } from './ui'
import PeoplePage from './modules/PeoplePage'
import StewardshipPage from './modules/StewardshipPage'
import MinistriesPage from './modules/MinistriesPage'
import EventsPage from './modules/EventsPage'
import CommunicationsPage from './modules/CommunicationsPage'
import OrthodoxPage from './modules/OrthodoxPage'
import PortalPage from './modules/PortalPage'
import WorkflowsPage from './modules/WorkflowsPage'
import { exactSum } from './management-report'
import './chms.css'

export const CHMS_NAVIGATION = [
  { path: '/parish', label: 'Parish home', icon: 'home', capability: 'portal.self' },
  { path: '/people', label: 'People & Households', icon: 'people', capability: 'people.directory' },
  { path: '/stewardship', label: 'Stewardship & Finance', icon: 'giving', capability: 'giving.read' },
  { path: '/ministries', label: 'Ministries & Volunteers', icon: 'ministries', capability: 'ministries.read' },
  { path: '/events', label: 'Events & Calendar', icon: 'calendar', capability: 'events.read' },
  { path: '/communications', label: 'Communications', icon: 'message', capability: 'communications.read' },
  { path: '/orthodox', label: 'Orthodox Faith & Worship', icon: 'cross', capability: 'worship.read' },
  { path: '/forms', label: 'Forms & Requests', icon: 'forms', capability: 'forms.read' },
  { path: '/my-parish', label: 'My Parish', icon: 'family', capability: 'portal.self' },
  { path: '/connections', label: 'Integrations & Readiness', icon: 'connect', capability: 'portal.self' },
]
export const isChmsPath = (path: string) => CHMS_NAVIGATION.some(item => path === item.path || path.startsWith(item.path + '/'))
export function chmsNavAllowed(path: string, context: ReturnType<typeof useChms>['context']) { const item = CHMS_NAVIGATION.find(item => item.path === path); if (!item) return false; if (path === '/stewardship') return can(context, 'giving.read') || can(context, 'giving.self') || can(context, 'finance.summary'); if (path === '/forms') return can(context, 'forms.read') || can(context, 'forms.self'); return can(context, item.capability) }
export function operationsAllowed(role: ChmsRole) { return !['parishioner', 'ministry_leader'].includes(role) }
export function ChmsIcon({ name }: { name: string }) {
  const icons: Record<string, string> = { home: 'M3 11l9-8 9 8M5 9v12h14V9M9 21v-7h6v7', people: 'M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M20 21v-3a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 7', giving: 'M12 2v20M17 7c0-4-10-4-10 0s10 2 10 6-10 4-10 0', ministries: 'M12 9v12M6 21h12M4 9l8-6 8 6M6 11v7M18 11v7', calendar: 'M4 5h16v16H4zM8 2v6M16 2v6M4 10h16M8 14h2M14 14h2M8 18h2', message: 'M3 4h18v13H9l-6 4zM7 8h10M7 12h7', cross: 'M10 2h4v5h6v4h-6v11h-4V11H4V7h6z', forms: 'M5 3h14v18H5zM8 7h8M8 11h8M8 15h4', family: 'M12 3l9 8M3 11l9-8M5 10v11h14V10M9 16h6', connect: 'M8 15l7-7M5 14l-2 2a4 4 0 0 0 6 6l4-4M10 6l4-4a4 4 0 0 1 6 6l-2 2' }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={icons[name] ?? icons.home} strokeLinecap="round" strokeLinejoin="round" /></svg>
}
export function ThemeToggle() {
  const [theme, setTheme] = useState(() => localStorage.getItem('omj-theme') === 'dark' ? 'dark' : 'light')
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('omj-theme', theme) }, [theme])
  return <button className="chms-theme-toggle" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">{theme === 'light' ? <path d="M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11z" /> : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1" /></>}</svg></button>
}
export function ChmsRoleMenu({ onSwitch }: { onSwitch?: (role: ChmsRole) => boolean }) { const { role, setRole, busy } = useChms(); return <label className="chms-role-selector"><span>Fictional role preview</span><select aria-label="ChMS role preview" value={role} disabled={busy} onChange={event => { const next = event.target.value as ChmsRole; if (onSwitch && !onSwitch(next)) return; setRole(next); go('/parish') }}>{ROLE_IDS.map(id => <option key={id} value={id}>{ROLE_LABELS[id]}</option>)}</select></label> }
const roleTitles: Record<ChmsRole, string> = { priest: 'Parish life & clergy responsibilities', administrator: 'Your parish, connected', secretary: 'People, requests & parish life', treasurer: 'Stewardship & financial review', council: 'Parish council workspace', ministry_leader: 'Your ministry team', operations: 'Events & parish operations', maintenance: 'Your parish assignments', parishioner: 'Welcome to your parish' }
function upcoming(row: ChmsRow) { const date = String(row.start ?? row.startsAt ?? row.date ?? ''); return date.slice(0, 10) >= DEMO_DATE }
function pending(row: ChmsRow) { return !['completed', 'closed', 'cancelled', 'rejected', 'declined', 'approved', 'posted', 'void'].includes(String(row.status)) }
export function ChmsDashboard() {
  const { state, context, role } = useChms()
  const [queue, setQueue] = useState<'requests' | 'assignments'>('requests')
  const c = state.collections
  if (role === 'parishioner') return <PortalPage />
  const events = c.events.filter(upcoming).sort((a, b) => String(a.start ?? a.date).localeCompare(String(b.start ?? b.date)))
  const humanize = (value: unknown) => String(value ?? '').replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())
  const responsibilities: ChmsRow[] = [
    ...(chmsNavAllowed('/orthodox', context) ? c.worshipRequests.map(row => ({ ...row, kind: 'Faith & worship', destination: `/orthodox/${row.id}`, icon: 'cross', name: humanize(row.type ?? row.title) })) : []),
    ...(chmsNavAllowed('/forms', context) ? c.submissions.map(row => ({ ...row, kind: 'Form submission', destination: `/forms/${row.id}`, icon: 'forms', name: row.title ?? c.forms.find(form => form.id === row.formId)?.name ?? 'Parish request' })) : []),
    ...(chmsNavAllowed('/stewardship', context) ? c.financialRequests.map(row => ({ ...row, kind: 'Financial request', destination: '/stewardship', icon: 'giving', name: row.title ?? humanize(row.type) })) : []),
    ...(chmsNavAllowed('/ministries', context) ? c.ministryApplications.map(row => ({ ...row, kind: 'Volunteer application', destination: `/ministries/${row.ministryId}`, icon: 'ministries', name: c.ministries.find(ministry => ministry.id === row.ministryId)?.name ?? 'Volunteer application' })) : []),
  ].filter(pending)
  const assignments: ChmsRow[] = c.assignments.filter(row => pending(row) && (!row.personId || row.personId === context.personId || role !== 'maintenance')).map(row => ({ ...row, kind: 'Service assignment', destination: `/ministries/${row.ministryId}`, icon: 'ministries', name: row.role ?? row.title ?? c.ministries.find(ministry => ministry.id === row.ministryId)?.name ?? 'Parish service' }))
  const financialTotal = exactSum(c.financialEntries.filter(row => row.status === 'posted').map(row => row.direction === 'expense' ? -row.amountCents : row.amountCents))
  const activeQueue = queue === 'requests' ? responsibilities : assignments
  const workspaceHints: Record<string, string> = { '/people': 'Families, profiles & directory', '/stewardship': 'Giving, batches & reports', '/ministries': 'Teams, rosters & service', '/events': 'Calendar & registrations', '/communications': 'Announcements & audiences', '/orthodox': 'Requests & service preparation', '/forms': 'Intake & staff follow-up', '/my-parish': 'Your household & parish life' }
  const metricNavigation = (event: React.MouseEvent<HTMLAnchorElement>, destination: string) => { event.preventDefault(); go(destination) }
  return <div className="chms-page">
    <PageHeader title={roleTitles[role]} subtitle="Your parish at a glance. Pick up a request, prepare for an event or find the people you need." context={<span>Wednesday, November 4, 2026 · demonstration reference date</span>} primaryAction={can(context, 'people.manage') ? <Button onClick={() => go('/people/new')} icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 5v14M5 12h14" /></svg>}>Register a parish family</Button> : <Button tone="secondary" onClick={() => go('/my-parish')}>Open My Parish</Button>} />
    <div className="chms-metrics">
      {can(context, 'people.read') && <MetricCard label="Parishioners" value={c.people.length} context={`${c.households.length} visible households`} href="/people" onClick={event => metricNavigation(event, '/people')} />}
      {(can(context, 'finance.read') || can(context, 'finance.summary')) && <MetricCard label="ChMS management net" value={usd(financialTotal)} context="Posted activity · not a general ledger" href="/stewardship" onClick={event => metricNavigation(event, '/stewardship')} />}
      <MetricCard label="Upcoming parish events" value={events.length} context="Within your permitted audience" href={chmsNavAllowed('/events', context) ? '/events' : undefined} onClick={event => metricNavigation(event, '/events')} />
      <MetricCard label="Pending responsibilities" value={responsibilities.length + assignments.length} context={`${responsibilities.length} requests · ${assignments.length} assignments`} />
    </div>
    <div className="chms-dashboard-grid">
      <Panel title="Needs your attention" action={<span className="chms-count">{responsibilities.length + assignments.length}</span>}>
        <div className="chms-queue-switch" aria-label="Responsibility views"><Button tone="quiet" aria-pressed={queue === 'requests'} onClick={() => setQueue('requests')}>Requests <span className="chms-count">{responsibilities.length}</span></Button><Button tone="quiet" aria-pressed={queue === 'assignments'} onClick={() => setQueue('assignments')}>Assignments <span className="chms-count">{assignments.length}</span></Button></div>
        {activeQueue.slice(0, 5).map(row => <Link key={`${row.kind}-${row.id}`} href={row.destination} className="chms-list-row"><div className="chms-queue-kind"><ChmsIcon name={row.icon} /></div><span><strong>{String(row.name ?? 'Parish request')}</strong><small>{row.kind}</small></span><StatusBadge value={String(row.status ?? 'submitted')} /><span aria-hidden="true">›</span></Link>)}
        {activeQueue.length === 0 && <div className="chms-empty-state"><strong>{queue === 'requests' ? 'Your visible review queue is clear' : 'No open assignments in this view'}</strong><p>New work available to your role will appear here.</p></div>}
        <div className="chms-queue-footer">{can(context, 'forms.read') && <Link href="/forms">Forms & requests →</Link>}{can(context, 'ministries.read') && <Link href="/ministries">Volunteer schedules →</Link>}{can(context, 'worship.read') && <Link href="/orthodox">Faith & worship →</Link>}</div>
      </Panel>
      <Panel title="Coming up at the parish" action={chmsNavAllowed('/events', context) ? <Link href="/events">View calendar →</Link> : undefined}>
        <p className="chms-intro">The next events in your permitted parish calendar.</p>
        {events.slice(0, 5).map(event => { const date = String(event.start ?? event.date ?? '').slice(0, 10); const formatted = new Date(`${date}T12:00:00Z`); const valid = !Number.isNaN(formatted.getTime()); return <Link key={event.id} href={`/events/${event.id}`} className="chms-list-row"><div className="chms-date-block"><strong>{date.slice(8, 10)}</strong><span>{valid ? new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(formatted) : 'Event'}</span></div><span><strong>{event.title ?? event.name}</strong><small>{humanize(event.type ?? 'Parish event')} · {humanize(event.visibility ?? 'public')}</small></span><span aria-hidden="true">›</span></Link> })}
        {events.length === 0 && <div className="chms-empty-state"><strong>No upcoming events</strong><p>Your permitted calendar is clear from the demonstration reference date.</p></div>}
      </Panel>
    </div>
    <Panel title="Your workspaces" action={<span className="chms-dashboard-date">Available in your role</span>}><div className="chms-workspace-links">{CHMS_NAVIGATION.filter(item => !['/parish', '/connections'].includes(item.path) && chmsNavAllowed(item.path, context)).map(item => <Link key={item.path} href={item.path}><span className="side-icon"><ChmsIcon name={item.icon} /></span><span><strong>{item.label}</strong><small>{workspaceHints[item.path]}</small></span><span aria-hidden="true">↗</span></Link>)}</div></Panel>
  </div>
}
export function ChmsPage({ path }: { path: string }) {
  const { context, error, notice, clearNotice } = useChms()
  const base = '/' + path.split('/').filter(Boolean)[0]
  if (!chmsNavAllowed(base, context)) return <Notice tone="danger" title="This workspace is not available">Your role has no access to this parish workspace. <Link href="/my-parish">Open My Parish</Link></Notice>
  const pages: Record<string, React.ReactNode> = { '/parish': <ChmsDashboard />, '/people': <PeoplePage path={path} />, '/stewardship': <StewardshipPage path={path} />, '/ministries': <MinistriesPage path={path} />, '/events': <EventsPage path={path} />, '/communications': <CommunicationsPage path={path} />, '/orthodox': <OrthodoxPage path={path} />, '/forms': <WorkflowsPage path={path} />, '/my-parish': <PortalPage path={path} />, '/connections': <IntegrationPage /> }
  return <div className="chms-page">{error && <Notice tone="danger" onDismiss={clearNotice}>{error}</Notice>}{notice && <Notice tone="success" onDismiss={clearNotice}>{notice}</Notice>}{pages[base]}</div>
}
export function IntegrationPage() {
  const { context } = useChms()
  const [actions, setActions] = useState<Array<{ action: string; capability: string; domain: string }>>([])
  const [error, setError] = useState('')
  useEffect(() => { void fetch('/api/chms/actions', { headers: { 'X-OM-Demo-Role': context.role, 'X-OM-Tenant': context.tenantId } }).then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error); setActions(data.actions) }).catch(reason => setError(String(reason.message))) }, [context.role, context.tenantId])
  return <><PageHeader title="Integrations & production readiness" subtitle="Clear product boundaries, governed service actions and explicit demonstration adapters." /><Notice tone="warning" title="Local demonstration, not a production parish service">The role selector is a fictional identity adapter. It is not Keycloak authentication. Payments, email, SMS, website publication and external records are not connected to live services.</Notice><Grid><Panel title="Orthodox Platform responsibilities"><dl className="chms-definitions"><dt>OrthodoxPlatform</dt><dd>Discovery, enrollment and sign-in entry.</dd><dt>OM Journey</dt><dd>People, stewardship, parish administration and operations.</dd><dt>OM Records</dt><dd>Authoritative sacramental records; Journey stores authorized references only.</dd><dt>OMAI / Keycloak / FreeIPA</dt><dd>Entitlements, application identity and system identity; not recreated here.</dd><dt>Workshop / Cemetery / Pastoral Care</dt><dd>Website publication, burial records and restricted pastoral services remain separate products.</dd><dt>MyOM / Chat / Files / Meetings / Calendar</dt><dd>Existing-service adapters pending verified contracts and configuration.</dd></dl></Panel><Panel title="Local persistence & safeguards"><p>ChMS commands use a serialized, atomic local JSON commit; existing operations retain their validated browser repository.</p><p>The API rechecks tenant, capability and record scope. Posted finances use exact cents and unique source references. Sensitive finance and ecclesiastical approvals stay under authorized human control.</p><p>OMBrain can eventually call the same catalog below, but cannot bypass those checks. Production requires real authentication, relational constraints, backups, verified service contracts and secure hosting.</p><p><Link href="/overview">Existing operations overview</Link> · <Link href="/stewardship">Stewardship management reports</Link></p></Panel></Grid><Panel title="Actions permitted in this fictional role">{error && <Notice tone="danger">{error}</Notice>}<DataTable columns={[{ key: 'action', label: 'Service action' }, { key: 'domain', label: 'Domain' }, { key: 'capability', label: 'Required permission' }]} rows={actions.map((action, index) => ({ ...action, id: String(index), tenantId: '1', createdAt: '', updatedAt: '' }))} /></Panel></>
}
