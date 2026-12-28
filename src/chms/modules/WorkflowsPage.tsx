import { useEffect, useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { can } from '../core'
import { Button, DownloadButton, Field, go, Notice, Panel, StatusBadge } from '../ui'
import { WORKFLOW_TYPES, workflowExport, workflowStaffAccess } from './workflows'
import { blankFilters, defaultView, label, lifecycle, nextAction, requestQueue, roleLabel, type Filters, type View } from '../intake/requests'
import RequestDetail from '../intake/RequestDetail'
import Submission from '../intake/Submission'
import Builder from '../intake/Builder'
import '../intake/intake.css'

function route(path: string) {
  try { return decodeURIComponent(path.split('/')[2] || '') } catch { return '' }
}

export default function WorkflowsPage({ path = '/forms' }: { path?: string }) {
  const { context } = useChms()
  if (!can(context, 'portal.self')) return <Notice tone="danger">Forms are unavailable for your role.</Notice>
  return <Desk key={context.actorId} view={route(path)}/>
}

function Desk({ view }: { view: string }) {
  const { state, context, busy, clearNotice } = useChms()
  const [filters, setFilters] = useState(blankFilters)
  const [layout, setLayout] = useState(defaultView)
  const [limit, show] = useState(15)
  const lastRow = useRef('')
  const records = state.collections.submissions
  const forms = state.collections.forms.filter(row => row.status === 'published' && (row.isPublic || workflowStaffAccess(context, row.type)))
  const staff = can(context, 'forms.read') || ['ministry_leader', 'maintenance'].includes(context.role)
  const manage = can(context, 'forms.manage')
  const selected = records.find(row => row.id === view)
  const builder = view === 'manage' && manage
  const submit = view === 'new'
  const queue = !view

  useEffect(() => {
    if (queue && lastRow.current) {
      const row = document.getElementById('intake-' + lastRow.current)
      if (row) row.focus()
      else document.getElementById('intake-queue-status')?.focus()
      lastRow.current = ''
    }
  }, [queue])
  function navigate(path: string, focus = '') {
    go(path, () => { lastRow.current = focus || lastRow.current; clearNotice(); return true })
  }
  const back = () => navigate('/forms')
  return <div className="intake-desk">
    <header className="iq-row iq-top">
      <div><h1>{submit ? 'New request' : builder ? 'Form designer' : 'Forms & Requests'}</h1>
        {queue && <p>{staff ? 'Review submissions, coordinate the next step and follow each request to completion.' : 'Start a parish request or follow an existing one.'}</p>}
      </div>
      <div className="iq-buttons">
        {queue ? <>
          {manage && <Button tone="secondary" disabled={busy} onClick={() => navigate('/forms/manage')}>Build / manage forms</Button>}
          <Button disabled={busy || !forms.length} onClick={() => navigate('/forms/new')}>New request</Button>
        </> : <Button tone="secondary" disabled={busy} onClick={back}>Back to request queue</Button>}
      </div>
    </header>
    {queue ? <RequestQueue staff={staff} filters={filters} layout={layout} setLayout={setLayout} limit={limit} showMore={() => show(limit + 15)}
      change={values => { show(15); setFilters(values) }}
      open={id => navigate('/forms/' + encodeURIComponent(id), id)}/> :
      submit ? <Submission forms={forms}/> :
      builder ? <Builder/> :
      selected ? <RequestDetail key={selected.id} record={selected}/> :
      <Panel title="Request unavailable"><p>This request is missing or outside your current access.</p><Button onClick={back}>Return to visible requests</Button></Panel>}
  </div>
}

interface QueueProps {
  staff: boolean
  filters: Filters
  layout: View
  setLayout: (layout:View) => void
  limit: number
  showMore: () => void
  change: (filters: Filters) => void
  open: (id: string) => void
}

function RequestQueue({ staff, filters, layout, setLayout, limit, showMore, change, open }: QueueProps) {
  const { state, context } = useChms()
  const records = state.collections.submissions
  const { results, peopleNames, counts, unread } = requestQueue(state, context, filters, layout)
  const extraCount = [filters.status, filters.type, filters.role].filter(Boolean).length
  const [expanded, setExpanded] = useState(extraCount > 0)
  const chips = [
    { id: 'all', title: 'All requests' },
    ...(staff ? [{ id: 'mine', title: 'My role' }] : []),
    { id: 'open', title: staff ? 'Needs review' : 'Awaiting review' },
    { id: 'follow', title: 'Follow-up' },
    { id: 'unread', title: 'Unread' },
    { id: 'closed', title: 'Closed' },
  ]
  const filtered = Object.keys(blankFilters).some(key => filters[key as keyof Filters] !== blankFilters[key as keyof Filters])
  const roles = [...new Set<string>(records.map(row => row.assigneeRole))]
  return <>
    <div className="iq-filters" role="group" aria-label="Visible request summary">
      {chips.map(item => <button key={item.id} type="button" aria-pressed={filters.segment === item.id}
        onClick={() => change({ ...filters, segment: item.id, status: '' })}>
        <span>{item.title}</span><strong>{counts[item.id]}</strong>
      </button>)}
    </div>
    <Panel title={staff ? 'Request queue' : 'My submitted requests'} action={<DownloadButton filename="parish-request-queue.csv"
      content={() => workflowExport({ submissions: results })}>Export visible queue</DownloadButton>}>
      <div className="iq-search" data-open={expanded}>
        <Field label="Search requests" type="search" placeholder="Form, person, role or ID" value={filters.search} onChange={event => change({ ...filters, search: event.target.value })}/>
        <Button tone="secondary" className="iq-more-filters" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Hide filters' : 'More filters'}{extraCount ? ' (' + extraCount + ')' : ''}
        </Button>
        <Field label="Status filter" kind="select" value={filters.status} options={[{value:'',label:'All statuses'}, ...lifecycle.map(value => ({ value, label: label(value) }))]}
          onChange={event => change({ ...filters, status: event.target.value, segment: event.target.value ? 'all' : filters.segment })}/>
        <Field label="Form type filter" kind="select" value={filters.type} options={[{value:'',label:'All form types'}, ...WORKFLOW_TYPES.map(value => ({ value, label: label(value) }))]}
          onChange={event => change({ ...filters, type: event.target.value })}/>
        {staff && <Field label="Assignment filter" kind="select" value={filters.role} options={[{value:'',label:'All roles'}, ...roles.map(value => ({ value, label: roleLabel(value) }))]}
          onChange={event => change({ ...filters, role: event.target.value })}/>}
      </div>
      <div className="iq-row iq-match">
        <span id="intake-queue-status" role="status" tabIndex={-1}>{results.length} of {records.length} requests{staff && layout.sort === 'priority' ? ' · Your open assignments first' : ''}</span>
        <div className="iq-buttons">
          {filtered && <Button tone="quiet" onClick={() => change(blankFilters)}>Clear filters</Button>}
          <details className="iq-options">
            <summary>Sort &amp; layout</summary>
            <Field label="Sort by" kind="select" value={layout.sort} onChange={event => setLayout({ ...layout, sort:event.target.value, descending:false })}
              options={[{value:'priority', label:'Open work first'}, {value:'createdAt',label:'Submission date'}, {value:'id',label:'Request ID'},
                {value:'formTitle',label:'Form title'}, {value:'person',label:'Person'}, {value:'status',label:'Status'}, {value:'assignment',label:'Staff assignment'}]}/>
            {layout.sort !== 'priority' && <Field label="Order" kind="select" value={String(layout.descending)}
              options={[{value:'false',label:'Ascending'}, {value:'true',label:'Descending'}]}
              onChange={event => setLayout({ ...layout, descending:event.target.value === 'true' })}/>}
            <Button tone="secondary" aria-pressed={layout.compact} onClick={() => setLayout({ ...layout, compact:!layout.compact })}>Compact rows</Button>
          </details>
        </div>
      </div>
      <ol className="iq-list" data-compact={layout.compact}>
        {results.slice(0,limit).map(row => <li key={row.id}>
          <button type="button" id={'intake-' + row.id} onClick={() => open(row.id)}>
            <span className="iq-identity">
              <strong>{row.formTitle}</strong>
              <span>{peopleNames.get(row.personId) || 'Parish profile'} · {row.id}</span>
              <small>{formatParishDate(row.createdAt, state.settings.timezone, 'date')} · {label(row.formType)} · v{row.formVersion}</small>
            </span>
            <span className="iq-routing">
              <span><StatusBadge value={row.status}/>{!!unread.get(row.id) && <small className="iq-unread">{unread.get(row.id)} unread</small>}</span>
              <small>{roleLabel(row.assigneeRole)}</small>
            </span>
            <span className="iq-step">{nextAction(context, row)} <span aria-hidden="true">›</span></span>
          </button>
        </li>)}
      </ol>
      {results.length > limit && <Button tone="secondary" onClick={showMore}>Show more requests</Button>}
      {!results.length && <div className="iq-empty">
        <h3>{records.length ? 'No matching requests' : 'No requests yet'}</h3>
        <p>{records.length ? 'Try another name, form or status.' : 'Requests you can access will appear here.'}</p>
        {filtered && <Button tone="secondary" onClick={() => change(blankFilters)}>Show all visible requests</Button>}
      </div>}
    </Panel>
  </>
}
