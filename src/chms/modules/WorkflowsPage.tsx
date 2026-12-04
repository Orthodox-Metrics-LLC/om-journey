import { useEffect, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { can, decimal, DEMO_NOW, ROLE_LABELS } from '../core'
import type { ChmsRow, CollectionName } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, Link, MetricCard, Notice, PageHeader, Panel, PersonName, StatusBadge, nameOf } from '../ui'
import { WORKFLOW_HANDOFFS, WORKFLOW_TYPES, validateWorkflowFields, workflowAnswer, workflowAssigneeRoles, workflowCanManage, workflowExport, workflowStaffAccess } from './workflows'
import type { WorkflowField, WorkflowFieldType, WorkflowType } from './workflows'

const typeLabel = (type: string) => type.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ')
const lifecycle = ['submitted', 'assigned', 'in_review', 'approved', 'rejected', 'completed', 'cancelled']
const isOpen = (row: ChmsRow) => ['submitted', 'assigned', 'in_review'].includes(row.status)
function routeId(path: string): string { try { return path.startsWith('/forms/') ? decodeURIComponent(path.split('/')[2] ?? '') : '' } catch { return '' } }
function options(rows: ChmsRow[]) { return [{ value: '', label: 'Choose a parish record' }, ...rows.map(row => ({ value: row.id, label: nameOf(row) }))] }
function fieldRecords(field: WorkflowField, state: ReturnType<typeof useChms>['state'], context: ReturnType<typeof useChms>['context']) {
  return (field.collection ? state.collections[field.collection] : []).filter(row => {
    if (field.collection === 'people') return can(context, 'people.manage') || row.id === context.personId || row.householdId === context.householdId
    if (field.collection === 'events') return row.status === 'published' && (!row.end || row.end > DEMO_NOW) && (row.visibility === 'public' || can(context, 'events.manage'))
    return !['inactive', 'archived', 'closed'].includes(row.status)
  })
}
function SchemaInput({ field, value, onChange }: { field: WorkflowField; value: string; onChange: (value: string) => void }) {
  const { state, context } = useChms()
  const isSelect = ['select', 'reference', 'facility', 'asset', 'boolean'].includes(field.type)
  let choices = field.options ? [{ value: '', label: 'Choose an answer' }, ...field.options.map(value => ({ value, label: value }))] : undefined
  if (field.type === 'reference') choices = options(fieldRecords(field, state, context))
  if (field.type === 'boolean') choices = [{ value: '', label: 'Choose yes or no' }, { value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]
  if (field.type === 'facility' || field.type === 'asset') choices = [{ value: '', label: 'Choose an existing operations record' }, ...(state.settings.operationsCatalog?.[field.type === 'facility' ? 'facilities' : 'assets'] ?? []).filter((row: any) => row.tenant_id === context.tenantId && !['inactive', 'retired', 'disposed'].includes(row.status)).map((row: any) => ({ value: row.id, label: row.name }))]
  return <Field label={field.label} kind={isSelect ? 'select' : field.type === 'textarea' ? 'textarea' : 'text'} type={field.type === 'date' ? 'date' : field.type === 'email' ? 'email' : ['integer', 'money'].includes(field.type) ? 'number' : 'text'} value={value} onChange={event => onChange(event.target.value)} required={field.required} options={choices} help={field.help || (field.type === 'money' ? 'USD; at most two decimal places. Saved as exact integer cents.' : field.type === 'boolean' && field.required ? 'Required consent must be answered Yes.' : ['asset', 'facility'].includes(field.type) ? 'Uses the synchronized operations catalog; no original records are changed.' : undefined)} min={field.type === 'money' ? field.min !== undefined ? decimal(field.min) : '0.01' : field.min} max={field.type === 'money' && field.max !== undefined ? decimal(field.max) : field.max} step={field.type === 'money' ? '0.01' : field.type === 'integer' ? '1' : undefined} />
}
function UseForm({ form, onSubmitted }: { form: ChmsRow; onSubmitted: (id: string) => void }) {
  const { state, context, command, busy } = useChms()
  const [values, setValues] = useState<Record<string, string>>({})
  const [personId, setPersonId] = useState(context.personId)
  const [error, setError] = useState('')
  const people = state.collections.people.filter(row => can(context, 'people.manage') || row.id === context.personId || row.householdId === context.householdId)
  if (!people.some(row => row.id === context.personId)) people.push({ id: context.personId, tenantId: context.tenantId, createdAt: '', updatedAt: '', name: 'My parish profile', householdId: context.householdId })
  const catalogNeeded = (form.fields as WorkflowField[]).some(field => ['facility', 'asset'].includes(field.type))
  return <Panel title={form.title}>
    <p>{form.description}</p><Notice title="Persistent local intake">The requester is determined by your parish identity, not by the person picker. Select yourself or a permitted family member. Review approval is not a financial posting, sacramental authorization or confirmed reservation.</Notice>
    {catalogNeeded && !(state.settings.operationsCatalog?.facilities?.length) && <Notice tone="warning">The existing operations catalog has not been synchronized. An operations coordinator must open Events or the operations bridge to sync it before a facility request can be submitted.</Notice>}
    <form className="chms-form" onSubmit={async event => { event.preventDefault(); setError(''); try { const result = await command('workflows.submit', { formId: form.id, personId, data: values }); if (result.record) onSubmitted(result.record.id) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Request could not be submitted.') } }}>
      <Field label="Request concerns" kind="select" value={personId} options={options(people)} required onChange={event => setPersonId(event.target.value)} help="This does not change the authenticated requester or grant another family's access." />
      <div className="chms-form-grid">{(form.fields as WorkflowField[]).map(field => <SchemaInput key={field.key} field={field} value={values[field.key] ?? ''} onChange={value => setValues(previous => ({ ...previous, [field.key]: value }))} />)}</div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="chms-form-actions"><Button type="submit" busy={busy}>Submit request</Button></div>
    </form>
  </Panel>
}
function RequestDetail({ record, onBack }: { record: ChmsRow; onBack: () => void }) {
  const { state, context, command, busy } = useChms()
  const [actionError, setActionError] = useState('')
  const [relatedId, setRelatedId] = useState(record.relatedRecordId ?? '')
  const [handoffNotice, setHandoffNotice] = useState('')
  const manager = workflowCanManage(context, record), requester = record.requesterPersonId === context.personId
  const run = state.collections.workflowRuns.find(row => row.id === record.workflowRunId)
  const handoff = WORKFLOW_HANDOFFS[record.formType as WorkflowType]
  const staff = workflowStaffAccess(context, record.formType) || manager
  const canAssign = manager && !(record.assigneeRole === context.role && ['ministry_leader', 'maintenance'].includes(context.role))
  const linked = handoff.collection ? state.collections[handoff.collection].filter(row => {
    if (handoff.collection === 'people') return row.id === record.personId
    if (row.personId && row.personId !== record.personId || row.householdId && row.householdId !== record.householdId) return false
    if (row.eventId && record.data.eventId && row.eventId !== record.data.eventId) return false
    if (row.ministryId && record.data.ministryId && row.ministryId !== record.data.ministryId) return false
    if (handoff.collection === 'reservations' && record.data.facilityId && row.facilityId !== record.data.facilityId) return false
    if (handoff.collection === 'financialRequests' && row.type !== 'reimbursement') return false
    if (handoff.collection === 'worshipRequests') { const type = record.formType === 'memorial' ? 'memorial' : record.data.requestType === 'Wedding' ? 'marriage_preparation' : 'baptism_preparation'; if (row.type !== type) return false }
    return !['rejected', 'cancelled', 'void', 'voided', 'declined'].includes(row.status)
  }) : []
  async function act(action: string, payload: Record<string, any>) { setActionError(''); try { return await command(action, payload) } catch (reason) { setActionError(reason instanceof Error ? reason.message : 'Action could not be saved.'); return undefined } }
  async function createDomainRecord(action: string, payload: Record<string, any>) { const result = await act(action, payload); if (result?.record) { setRelatedId(result.record.id); setHandoffNotice(`${result.message} Related record: ${result.record.id}. Add completion notes and explicitly complete this intake when ready.`) } }
  return <>
    <Panel title={`${record.formTitle} · ${record.id}`} action={<Button tone="quiet" onClick={onBack}>Back to request queue</Button>}>
      <Actions><StatusBadge value={record.status} /><span>Form version {record.formVersion}</span><span>Assigned: {ROLE_LABELS[record.assigneeRole as keyof typeof ROLE_LABELS] ?? 'Unassigned'}</span></Actions>
      <p>Request for <PersonName id={record.personId} /></p>
      <DataTable columns={[{ key: 'label', label: 'Question' }, { key: 'answer', label: 'Submitted answer' }]} rows={(record.schemaSnapshot as WorkflowField[]).map(field => ({ id: field.key, tenantId: record.tenantId, createdAt: record.createdAt, updatedAt: record.updatedAt, label: field.label, answer: workflowAnswer(field, record.data?.[field.key]) }))} />
      {record.reviewDecision && <Notice title={record.reviewDecision === 'approve' ? 'Intake review approved' : 'Intake review rejected'} tone={record.reviewDecision === 'approve' ? 'success' : 'warning'}>{record.reviewReason}</Notice>}
      {record.relatedRecordId && <p>Related {record.relatedCollection}: <strong>{record.relatedRecordId}</strong>. <Link href={handoff.href}>Open the authoritative domain</Link></p>}
      {actionError && <Notice tone="danger">{actionError}</Notice>}
    </Panel>
    {manager && isOpen(record) && <Grid>
      {canAssign && <Panel title="Staff assignment"><ActionForm key={`assign-${record.id}-${record.assigneeRole}`} action="workflows.assign" fields={[{ key: 'assigneeRole', label: 'Assign staff role', kind: 'select', required: true, options: workflowAssigneeRoles(record.formType).map(role => ({ value: role, label: ROLE_LABELS[role] })) }]} initialValues={{ id: record.id, assigneeRole: record.assigneeRole }} submitLabel="Save assignment" /></Panel>}
      <Panel title="Review outcome">{['submitted', 'assigned'].includes(record.status) && <Button tone="secondary" busy={busy} onClick={() => { void act('workflows.startReview', { id: record.id }) }}>Start review</Button>}
        <ActionForm key={`review-${record.id}`} action="workflows.review" fields={[{ key: 'decision', label: 'Intake decision', kind: 'select', required: true, defaultValue: 'approve', options: [{ value: 'approve', label: 'Approve intake review' }, { value: 'reject', label: 'Reject request' }] }, { key: 'reason', label: 'Reason visible to requester', kind: 'textarea', required: true }]} initialValues={{ id: record.id }} submitLabel="Record review decision" />
        <p>This is a form review outcome only. Domain approvals, conflicts, capacity and financial controls still apply.</p>
      </Panel>
    </Grid>}
    {record.status === 'approved' && <Panel title="Next action and completion">
      <Notice tone="warning" title="Domain authority remains separate">{handoff.authority}</Notice>
      {can(context, handoff.capability) ? <p><Link href={handoff.href}>{handoff.label}</Link></p> : <p>The next domain action requires {handoff.capability}. Assigned staff must perform that action in its domain; this form does not grant additional authority.</p>}
      {manager && record.formType === 'volunteer' && can(context, 'ministries.manage') && !linked.length && !relatedId && <Button tone="secondary" busy={busy} onClick={() => { void createDomainRecord('ministries.apply', { ministryId: record.data.ministryId, personId: record.personId, availability: record.data.availability }) }}>Create ministry application from this intake</Button>}
      {manager && record.formType === 'event-registration' && can(context, 'events.manage') && !linked.length && !relatedId && <Button tone="secondary" busy={busy} onClick={() => { void createDomainRecord('events.register', { eventId: record.data.eventId, personId: record.personId, householdId: record.data.attendees > 1 ? record.householdId : '', count: record.data.attendees }) }}>Register the requested family through Events</Button>}
      {handoffNotice && <Notice tone="success">{handoffNotice}</Notice>}
      {manager && <form className="chms-form" onSubmit={async event => { event.preventDefault(); const form = new FormData(event.currentTarget); await act('workflows.complete', { id: record.id, notes: String(form.get('notes') ?? ''), relatedRecordId: relatedId }) }}>
        {handoff.collection && can(context, handoff.capability) && <Field label={`Related ${handoff.collection} record (optional)`} kind="select" value={relatedId} options={[{ value: '', label: 'Intake closure only — no linked domain record' }, ...linked.map(row => ({ value: row.id, label: `${row.id} · ${nameOf(row)} · ${row.status ?? 'record'}` })), ...(relatedId && !linked.some(row => row.id === relatedId) ? [{ value: relatedId, label: relatedId }] : [])]} onChange={event => setRelatedId(event.target.value)} help="Only persisted records with matching person/family and event/ministry scope can be linked. No domain approval is implied." />}
        <Field name="notes" label="Completion notes" kind="textarea" required help={record.formType === 'maintenance' ? 'Include the stable task ID from the existing maintenance repository when applicable.' : 'Explain the real follow-up performed or why this was closed as intake only.'} />
        <div className="chms-form-actions"><Button type="submit" busy={busy}>Complete intake workflow</Button></div>
      </form>}
    </Panel>}
    {!['completed', 'rejected', 'cancelled'].includes(record.status) && (manager || requester) && <Panel title="Notes and follow-up">
      <ActionForm key={`note-${record.id}`} action="workflows.note" initialValues={{ id: record.id }} fields={[{ key: 'notes', label: 'Follow-up note', kind: 'textarea', required: true }, { key: 'visibility', label: 'Note visibility', kind: 'select', defaultValue: 'requester', options: [{ value: 'requester', label: 'Visible to requester and authorized staff' }, ...(manager ? [{ value: 'staff', label: 'Private — authorized staff only' }] : [])] }]} submitLabel="Add persistent note" />
    </Panel>}
    {requester && isOpen(record) && <Panel title="Withdraw your request"><ActionForm key={`cancel-${record.id}`} action="workflows.cancel" initialValues={{ id: record.id }} fields={[{ key: 'reason', label: 'Withdrawal reason', kind: 'textarea', required: true }]} submitLabel="Withdraw request" /></Panel>}
    <Grid>
      <Panel title="Completion and review history"><DataTable columns={[{ key: 'at', label: 'When', render: row => formatParishDate(row.at, state.settings.timezone, 'date') }, { key: 'event', label: 'Action', render: row => String(row.event).replaceAll('_', ' ') }, { key: 'to', label: 'Status', render: row => <StatusBadge value={row.to} /> }, { key: 'notes', label: 'Notes' }, ...(staff ? [{ key: 'actorRole', label: 'Staff role' }] : [])]} rows={(run?.history ?? []).map((entry: any) => ({ ...entry, id: `${record.id}-${entry.sequence}`, tenantId: record.tenantId, createdAt: entry.at, updatedAt: entry.at }))} empty="No history is available to this identity." /></Panel>
      <Panel title="Local request notifications"><p>Persisted in-app notices only. No email, SMS or external send occurs.</p>{(run?.notifications ?? []).length === 0 ? <p>No notifications addressed to your identity or staff role.</p> : (run?.notifications ?? []).map((notification: any) => <div key={notification.id}><p><StatusBadge label={notification.read ? 'Read' : 'Unread'} tone={notification.read ? 'neutral' : 'info'} /> {notification.message}</p>{!notification.read && <Button tone="quiet" busy={busy} onClick={() => { void act('workflows.acknowledge', { id: record.id, notificationId: notification.id }) }}>Mark notification read</Button>}</div>)}</Panel>
    </Grid>
  </>
}
const fieldTypes: WorkflowFieldType[] = ['text', 'textarea', 'email', 'date', 'select', 'integer', 'money', 'reference', 'facility', 'asset', 'boolean']
const referenceChoices: CollectionName[] = ['people', 'ministries', 'events', 'funds', 'campaigns']
function FormBuilder() {
  const { state, context, command, busy } = useChms()
  const available = state.collections.forms.filter(row => workflowStaffAccess(context, row.type))
  const [editing, setEditing] = useState('')
  const [type, setType] = useState<WorkflowType>('new-member')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [isPublic, setPublic] = useState(true)
  const [assigneeRole, setAssignee] = useState('secretary')
  const [fields, setFields] = useState<WorkflowField[]>([{ key: 'details', label: 'Request details', type: 'textarea', required: true }])
  const [error, setError] = useState(''), [saved, setSaved] = useState('')
  const selected = available.find(row => row.id === editing)
  function load(id: string) { setEditing(id); setError(''); setSaved(''); const form = available.find(row => row.id === id); if (form) { setType(form.type); setTitle(form.title); setDescription(form.description); setPublic(form.isPublic); setAssignee(form.assigneeRole); setFields(structuredClone(form.fields)) } else { setType('new-member'); setTitle(''); setDescription(''); setPublic(true); setAssignee('secretary'); setFields([{ key: 'details', label: 'Request details', type: 'textarea', required: true }]) } }
  function change(index: number, update: Partial<WorkflowField>) { setFields(previous => previous.map((field, n) => n === index ? { ...field, ...update } : field)) }
  function changeType(index: number, next: WorkflowFieldType) { setFields(previous => previous.map((field, n) => { if (n !== index) return field; const { options: oldOptions, collection, min, max, maxLength, ...basic } = field; return { ...basic, type: next, ...(next === 'select' ? { options: ['Choice 1', 'Choice 2'] } : next === 'reference' ? { collection: 'people' as const } : {}) } })) }
  async function publish(status: string) { setError(''); setSaved(''); try { const result = await command('workflows.setFormStatus', { id: editing, status }); setSaved(result.message) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Form status was not saved.') } }
  return <Panel title="Reusable schema builder">
    <Notice title="Versioned forms">Use the field controls to build a real schema. Existing submissions retain their original schema version. New forms start as drafts; publication and archiving are explicit persistent actions. Form type determines sensitive access and cannot be changed after creation.</Notice>
    <Field label="Edit an existing form or create a new one" kind="select" value={editing} options={[{ value: '', label: 'Create a new reusable form' }, ...available.map(row => ({ value: row.id, label: `${row.title} · v${row.version} · ${row.status}` }))]} onChange={event => load(event.target.value)} />
    {selected && <Actions><StatusBadge value={selected.status} />{selected.status !== 'published' && <Button tone="secondary" busy={busy} onClick={() => { void publish('published') }}>Publish saved version</Button>}{selected.status !== 'archived' && <Button tone="quiet" busy={busy} onClick={() => { void publish('archived') }}>Archive form</Button>}{selected.status === 'published' && <Button tone="quiet" busy={busy} onClick={() => { void publish('draft') }}>Stop accepting requests</Button>}</Actions>}
    <form className="chms-form" onSubmit={async event => { event.preventDefault(); setError(''); setSaved(''); try { const validated = validateWorkflowFields(fields); const result = await command('workflows.saveForm', { ...(editing ? { id: editing } : {}), type, title, description, fields: validated, isPublic, assigneeRole }); setSaved(result.message); if (result.record) setEditing(result.record.id) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Form schema was not saved.') } }}>
      <div className="chms-form-grid">
        <Field label="Workflow type" kind="select" value={type} disabled={Boolean(editing)} options={WORKFLOW_TYPES.filter(value => workflowStaffAccess(context, value)).map(value => ({ value, label: typeLabel(value) }))} onChange={event => { const next = event.target.value as WorkflowType; setType(next); setAssignee(workflowAssigneeRoles(next)[0]) }} />
        <Field label="Form title" value={title} required onChange={event => setTitle(event.target.value)} />
        <Field label="Description and purpose" kind="textarea" value={description} required onChange={event => setDescription(event.target.value)} />
        <Field label="Who can submit?" kind="select" value={String(isPublic)} options={[{ value: 'true', label: 'Public to signed-in parish identities' }, { value: 'false', label: 'Authorized staff only' }]} onChange={event => setPublic(event.target.value === 'true')} />
        <Field label="Default staff assignment" kind="select" value={assigneeRole} options={workflowAssigneeRoles(type).map(role => ({ value: role, label: ROLE_LABELS[role] }))} onChange={event => setAssignee(event.target.value)} />
      </div>
      {fields.map((field, index) => <Panel key={index} title={`Field ${index + 1}`} action={<Button tone="quiet" disabled={fields.length <= 1} onClick={() => setFields(previous => previous.filter((_, n) => n !== index))}>Remove field {index + 1}</Button>}>
        <div className="chms-form-grid">
          <Field label="Stable field key" value={field.key} required help="Start with a lowercase letter; letters, numbers and underscore only. Identity and status keys are forbidden." onChange={event => change(index, { key: event.target.value })} />
          <Field label="Question label" value={field.label} required onChange={event => change(index, { label: event.target.value })} />
          <Field label="Field type" kind="select" value={field.type} options={fieldTypes.map(value => ({ value, label: typeLabel(value) }))} onChange={event => changeType(index, event.target.value as WorkflowFieldType)} />
          <Field label="Required?" kind="select" value={String(field.required)} options={[{ value: 'true', label: 'Required' }, { value: 'false', label: 'Optional' }]} onChange={event => change(index, { required: event.target.value === 'true' })} />
          <Field label="Help text" value={field.help ?? ''} onChange={event => change(index, { help: event.target.value })} />
          {field.type === 'select' && <Field label="Choices, one per line" kind="textarea" value={(field.options ?? []).join('\n')} required onChange={event => change(index, { options: event.target.value.split('\n') })} />}
          {field.type === 'reference' && <Field label="Referenced domain collection" kind="select" value={field.collection ?? 'people'} options={referenceChoices.map(value => ({ value, label: typeLabel(value) }))} onChange={event => change(index, { collection: event.target.value as CollectionName })} />}
          {['text', 'textarea', 'email'].includes(field.type) && <Field label="Maximum text length (optional)" type="number" value={field.maxLength ?? ''} min={1} max={4000} step="1" onChange={event => change(index, { maxLength: event.target.value ? Number(event.target.value) : undefined })} />}
          {['integer', 'money'].includes(field.type) && <><Field label={field.type === 'money' ? 'Minimum amount in cents (optional)' : 'Minimum number (optional)'} type="number" value={field.min ?? ''} min={0} step="1" onChange={event => change(index, { min: event.target.value ? Number(event.target.value) : undefined })} /><Field label={field.type === 'money' ? 'Maximum amount in cents (optional)' : 'Maximum number (optional)'} type="number" value={field.max ?? ''} min={0} step="1" onChange={event => change(index, { max: event.target.value ? Number(event.target.value) : undefined })} /></>}
        </div>
      </Panel>)}
      <Actions><Button tone="secondary" disabled={fields.length >= 30} onClick={() => setFields(previous => [...previous, { key: `question${previous.length + 1}`, label: 'New question', type: 'text', required: false }])}>Add schema field</Button><Button type="submit" busy={busy}>{editing ? 'Save new form version' : 'Save reusable draft'}</Button></Actions>
      {error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}
    </form>
    <Panel title="Current form preview"><p>{title || 'Untitled form'} · {fields.length} schema fields</p><DataTable columns={[{ key: 'label', label: 'Question' }, { key: 'type', label: 'Input type' }, { key: 'requiredLabel', label: 'Validation' }]} rows={fields.map((field, index) => ({ ...field, id: `preview-${index}`, tenantId: context.tenantId, createdAt: '', updatedAt: '', requiredLabel: field.required ? 'Required' : 'Optional' }))} /></Panel>
  </Panel>
}
export default function WorkflowsPage({ path = '/forms' }: { path?: string }) {
  const { state, context } = useChms()
  const [mode, setMode] = useState<'queue' | 'submit' | 'builder'>('queue')
  const [selectedId, setSelectedId] = useState(routeId(path))
  const [formId, setFormId] = useState('')
  const [search, setSearch] = useState(''), [status, setStatus] = useState(''), [formType, setFormType] = useState('')
  useEffect(() => { setSelectedId(routeId(path)) }, [path])
  useEffect(() => { setMode('queue'); setSelectedId(routeId(path)); setFormId('') }, [context.actorId, path])
  const records = state.collections.submissions
  const forms = state.collections.forms.filter(row => row.status === 'published' && (row.isPublic || workflowStaffAccess(context, row.type)))
  const selected = records.find(row => row.id === selectedId)
  const chosen = forms.find(row => row.id === formId) ?? forms[0]
  const filtered = records.filter(row => (!status || row.status === status) && (!formType || row.formType === formType) && `${row.id} ${row.formTitle} ${row.personId} ${row.status} ${row.assigneeRole}`.toLowerCase().includes(search.toLowerCase()))
  const unread = state.collections.workflowRuns.reduce((total, run) => total + (run.notifications ?? []).filter((notification: any) => !notification.read).length, 0)
  const staff = can(context, 'forms.read') || context.role === 'ministry_leader' || context.role === 'maintenance'
  if (!can(context, 'portal.self')) return <Notice tone="danger">Forms are not available for your identity. No request data can be accessed.</Notice>
  return <>
    <PageHeader title="Forms & Requests" subtitle={staff ? 'A shared intake foundation: schema-driven forms, authorized staff queues and visible follow-up.' : 'Submit parish requests for yourself or your family, and follow your own submissions.'} secondaryActions={<DownloadButton filename="parish-request-queue.csv" content={() => workflowExport({ submissions: filtered })}>Export visible queue</DownloadButton>} primaryAction={<Button onClick={() => { setSelectedId(''); setMode('submit') }}>New request</Button>} />
    <Grid><MetricCard label="Open requests" value={records.filter(isOpen).length} context="Submitted, assigned or in review · authorized records only" /><MetricCard label="Reviewed, awaiting follow-up" value={records.filter(row => row.status === 'approved').length} context="Intake approval only; no domain approval implied" /><MetricCard label="Published forms" value={forms.length} context="Forms available to your parish identity" /><MetricCard label="Unread local notices" value={unread} context="Persisted notifications addressed to you or your role" /></Grid>
    <Actions><Button tone={mode === 'queue' ? 'primary' : 'quiet'} onClick={() => { setSelectedId(''); setMode('queue') }}>Request queue</Button><Button tone={mode === 'submit' ? 'primary' : 'quiet'} onClick={() => { setSelectedId(''); setMode('submit') }}>Use a form</Button>{can(context, 'forms.manage') && <Button tone={mode === 'builder' ? 'primary' : 'quiet'} onClick={() => { setSelectedId(''); setMode('builder') }}>Build / manage forms</Button>}</Actions>
    {selectedId ? selected ? <RequestDetail key={`${context.actorId}-${selected.id}`} record={selected} onBack={() => setSelectedId('')} /> : <Panel title="Request unavailable"><Notice tone="warning">This request is missing or outside your authorized projection. The service enforces access even if a record URL is guessed.</Notice><Button tone="secondary" onClick={() => setSelectedId('')}>Return to visible requests</Button></Panel> : mode === 'builder' && can(context, 'forms.manage') ? <FormBuilder key={context.actorId} /> : mode === 'submit' ? <><Panel title="Choose a reusable parish form"><Field label="Form" kind="select" value={chosen?.id ?? ''} options={forms.map(row => ({ value: row.id, label: row.title }))} onChange={event => setFormId(event.target.value)} /></Panel>{chosen ? <UseForm key={`${context.actorId}-${chosen.id}-${chosen.version}`} form={chosen} onSubmitted={id => { setSelectedId(id); setMode('queue') }} /> : <Notice tone="warning">No published forms are available to your role. Existing submissions are retained.</Notice>}</> : <Panel title={staff ? 'Authorized staff and own request queue' : 'My submitted requests'}>
      <div className="chms-form-grid"><Field label="Search requests" value={search} onChange={event => setSearch(event.target.value)} /><Field label="Status filter" kind="select" value={status} options={[{ value: '', label: 'All statuses' }, ...lifecycle.map(value => ({ value, label: typeLabel(value.replaceAll('_', '-')) }))]} onChange={event => setStatus(event.target.value)} /><Field label="Form type filter" kind="select" value={formType} options={[{ value: '', label: 'All form types' }, ...WORKFLOW_TYPES.map(value => ({ value, label: typeLabel(value) }))]} onChange={event => setFormType(event.target.value)} /></div>
      <DataTable columns={[{ key: 'id', label: 'Request' }, { key: 'formTitle', label: 'Form' }, { key: 'personId', label: 'Person', render: row => <PersonName id={row.personId} /> }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }, { key: 'assigneeRole', label: 'Staff assignment', render: row => ROLE_LABELS[row.assigneeRole as keyof typeof ROLE_LABELS] ?? 'Unassigned' }, { key: 'createdAt', label: 'Submitted', render: row => formatParishDate(row.createdAt, state.settings.timezone, 'date') }]} rows={filtered} onSelect={row => setSelectedId(row.id)} empty="No visible requests match these filters. Submit a published form to begin." />
      <p>Finance and clergy details are restricted by the service. Parishioners receive only submissions they personally requested, including permitted family requests; they cannot browse other families or private staff notes.</p>
    </Panel>}
  </>
}
