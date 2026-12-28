import { useEffect, useState } from 'react'
import { MemberResource } from '../member/MemberResource'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { can, ROLE_LABELS } from '../core'
import { Button, DataTable, Field, go, Link, Notice } from '../ui'
import { connectedServices, type Service } from './services'
import './connections.css'

// Small illuminated initials, one per task. All decoration is local to Journey.
function Emblem({ icon }: { icon: string }) {
  return <span className="cs-emblem" aria-hidden="true">
    <svg className="cs-arch" viewBox="0 0 72 80" fill="none">
      <path d="M2 77V36C2 16 16 7 36 2c20 5 34 14 34 34v41Z" fill="#173c5c"/>
      <path d="M6 73V36C6 18 19 11 36 6c17 5 30 12 30 30v37Z" stroke="#c5a46b" strokeWidth="1.3"/>
      <g stroke="#efd09a" strokeLinecap="round">
        <path d="M36 12v7m-3.5-3.5h7M18 27l3 2m33-2-3 2M15 44h3m36 0h3"/>
        <path d="M15 57q5 8 15 9m27-9q-5 8-15 9"/>
      </g>
      <g fill="#efd09a"><path d="M21 63q-7 2-8-2 5 0 8 2m3 1q-4-2-3-7 4 2 3 7m27-1q7 2 8-2-5 0-8 2m-3 1q4-2 3-7-4 2-3 7"/>
        <path d="m36 63 3 3-3 3-3-3Z"/>
      </g>
    </svg>
    <ChmsIcon name={icon}/>
  </span>
}

function ServicePanel({ service }: { service: Service }) {
  const { icon, title, purpose, main, more, next } = service
  return <section className="cs-card" aria-label={title}>
    <header><Emblem icon={icon}/><h2>{title}</h2></header>
    <p>{purpose}</p>
    {next && <div className="cs-next">
      <span>{next.description}</span>
      <button type="button" onClick={() => go('/orthodox/' + encodeURIComponent(next.requestId))}>
        {next.label}<ChmsIcon name="arrow"/>
      </button>
    </div>}
    <div className="cs-steps">
      {[main, more].map(action => action && <Link href={action.href} key={action.href}>
        {action.label}<ChmsIcon name="next"/>
      </Link>)}
    </div>
  </section>
}

type Action = { action: string; domain: string; capability: string }

function Catalog() {
  const { context } = useChms()
  const [query, search] = useState('')
  const [actions, setActions] = useState<Action[]>()
  const [error, failed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const res = await fetch('/api/chms/actions', {
          headers: { 'X-OM-Demo-Role': context.role, 'X-OM-Tenant': context.tenantId },
          cache: 'no-store', signal: controller.signal,
        })
        if (!res.ok) throw new Error()
        const response = await res.json()
        if (!Array.isArray(response.actions)) throw new Error()
        if (!controller.signal.aborted) setActions(response.actions)
      } catch {
        if (!controller.signal.aborted) failed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [context.role, context.tenantId, attempt])
  if (error) return <Notice tone="warning" action={<Button size="sm" onClick={() => { failed(false); retry(attempt + 1) }}>Try again</Button>}>
    The local action catalog could not be loaded.
  </Notice>
  if (!actions) return <p role="status">Loading available actions…</p>
  const searchTerm = query.trim().toLowerCase()
  const rows = actions.filter(row => [row.action, row.domain, row.capability].join(' ').toLowerCase().includes(searchTerm))
  return <div className="cs-catalog">
    <Field label="Find an action, domain or permission" type="search" value={query} onChange={event => search(event.target.value)}/>
    <span role="status">{rows.length} of {actions.length} actions</span>
    <DataTable label="Actions available to the parish administrator" columns={[
      { key: 'action', label: 'Service action' }, { key: 'domain', label: 'Domain' }, { key: 'capability', label: 'Required permission' },
    ]} rows={rows.map(row => ({ ...row, id: row.action, tenantId: context.tenantId, createdAt: '', updatedAt: '' }))}
      empty="No matching actions. Try a different search."/>
  </div>
}

function Administration() {
  const [open, toggle] = useState(false)
  return <details className="cs-technical" onToggle={event => toggle(event.currentTarget.open)}>
    <summary>Administrator guide &amp; action catalog</summary>
    {open && <>
      <div className="cs-guide">
        <section><h2>Where data lives</h2>
          <p>Journey keeps parish profiles, requests and authorized references. OM Records holds sacramental registers. OM Cemetery holds burial placements.</p>
          <p>This demo saves parish changes to a local file. Operations data stays in the browser.</p>
          <Link href="/overview">Operations overview <ChmsIcon name="arrow"/></Link>
        </section>
        <section><h2>Before live use</h2>
          <p>Role preview uses fictional identities. Live use requires verified parish access, service agreements, secure hosting and backups.</p>
          <p>Payments, messages, website publishing and record lookups use local examples. No external service receives these changes.</p>
          <Link href="/stewardship/finance">Stewardship reports <ChmsIcon name="arrow"/></Link>
        </section>
      </div>
      <h2>Available actions</h2>
      <p>The local API checks each action against the parish, role and record. Priest-only actions stay with clergy.</p>
      <Catalog/>
    </>}
  </details>
}

export default function ConnectionsPage() {
  const { context, role, state } = useChms()
  if (context.role !== role || state.tenantId !== context.tenantId) return <p role="status">Checking parish access…</p>
  const services = connectedServices(state, context)
  const panels = services.length > 0 ? <div className="cs-workflows">
      {services.map(service => <ServicePanel key={service.title} service={service}/>)}
    </div> : <Notice tone="warning">We couldn’t verify access to these services. Please contact the parish office.</Notice>
  const notice = <p>These services use fictional data. Nothing is sent outside Journey.</p>
  if (role === 'parishioner') return <div className="cs-page">
    <MemberResource title="Connected services">{notice}{panels}</MemberResource>
  </div>
  return <div className="cs-page">
    <header>
      <span className="cs-caption"><ChmsIcon name="connect"/>{ROLE_LABELS[role]}</span>
      <h1>Connected services</h1>
      {notice}
    </header>
    {panels}
    {role === 'administrator' && can(context, 'people.manage') && <Administration/>}
  </div>
}
