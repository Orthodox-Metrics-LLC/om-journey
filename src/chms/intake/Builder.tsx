import { useRef, useState } from 'react'
import { useChms } from '../api'
import type { CollectionName } from '../core'
import { Button, Field, Notice, Panel, StatusBadge } from '../ui'
import { WORKFLOW_TYPES, validateWorkflowFields, workflowAssigneeRoles, workflowStaffAccess, type WorkflowField, type WorkflowFieldType, type WorkflowType } from '../modules/workflows'
import { useIntake } from './actions'
import { label, roleLabel } from './requests'
import { Question } from './Submission'

const fieldTypes: WorkflowFieldType[] = ['text', 'textarea', 'email', 'date', 'select', 'integer', 'money', 'reference', 'facility', 'asset', 'boolean']
const referenceChoices: CollectionName[] = ['people', 'ministries', 'events', 'funds', 'campaigns']
interface Design {
  type: WorkflowType
  title: string
  description: string
  isPublic: boolean
  assigneeRole: string
  fields: WorkflowField[]
}
const initial = (type: WorkflowType): Design => ({
  type, title: '', description: '', isPublic: true, assigneeRole: workflowAssigneeRoles(type).includes('secretary') ? 'secretary' : workflowAssigneeRoles(type)[0],
  fields: [{ key: 'details', label: 'Request details', type: 'textarea', required: true }],
})

function FieldSettings({ field, change }: { field: WorkflowField; change: (update: WorkflowField) => void }) {
  function setType(type: WorkflowFieldType) {
    change({ key: field.key, label: field.label, required: field.required, help: field.help, type,
      ...(type === 'select' ? { options:['Choice 1','Choice 2'] } : type === 'reference' ? { collection:'people' as const } : {}),
    })
  }
  return <>
    <Field label="Question label" value={field.label} required maxLength={100} onChange={event => change({ ...field, label:event.target.value })}/>
    <div className="iq-pair">
      <Field label="Field type" kind="select" value={field.type} options={fieldTypes.map(value => ({ value, label: label(value) }))}
        onChange={event => setType(event.target.value as WorkflowFieldType)}/>
      <Field label="Required?" kind="select" value={String(field.required)} options={[{ value:'true', label:'Required' },{ value:'false', label:'Optional' }]}
        onChange={event => change({ ...field, required:event.target.value === 'true' })}/>
    </div>
    <Field label="Help text" value={field.help || ''} maxLength={300} onChange={event => change({ ...field, help:event.target.value })}/>
    {field.type === 'select' && <Field label="Choices, one per line" kind="textarea" value={(field.options || []).join('\n')} required
      onChange={event => change({ ...field, options:event.target.value.split('\n') })}/>}
    {field.type === 'reference' && <Field label="Referenced domain collection" kind="select" value={field.collection || 'people'}
      options={referenceChoices.map(value => ({ value, label: label(value) }))} onChange={event => change({ ...field, collection:event.target.value as CollectionName })}/>}
    {['text','textarea','email'].includes(field.type) && <Field label="Maximum text length (optional)" type="number" value={field.maxLength ?? ''} min={1} max={4000} step="1"
      onChange={event => change({ ...field, maxLength:event.target.value ? Number(event.target.value) : undefined })}/>}
    {['integer','money'].includes(field.type) && <div className="iq-pair">{(['min','max'] as const).map(key => <Field key={key}
      label={(key === 'min' ? 'Minimum' : 'Maximum') + (field.type === 'money' ? ' amount in cents (optional)' : ' number (optional)')}
      type="number" min={0} max={100000000} step="1" value={field[key] ?? ''} onChange={event => change({ ...field, [key]:event.target.value ? Number(event.target.value) : undefined })}/>)}</div>}
    <Field label="Stable field key" value={field.key} required maxLength={50} help="Start with a lowercase letter. Use letters, digits and underscores. Keep existing keys for connected workflows."
      onChange={event => change({ ...field, key:event.target.value })}/>
  </>
}

export default function Builder() {
  const { state, context } = useChms()
  const types = WORKFLOW_TYPES.filter(value => workflowStaffAccess(context, value))
  const forms = state.collections.forms.filter(row => workflowStaffAccess(context, row.type))
  const designer = useRef<HTMLDivElement>(null)
  const [id, select] = useState('')
  const [draft, setDraft] = useState(() => initial(types[0]))
  const [dirty, setDirty] = useState(false)
  const [active, expand] = useState(0)
  const [preview, show] = useState(false)
  const { save, error, problem, busy, confirmDiscard } = useIntake(dirty)
  const selected = forms.find(row => row.id === id)
  const { fields } = draft
  function edit(values: Partial<Design>) { setDraft({ ...draft, ...values }); setDirty(true); problem('') }
  function load(next: string) {
    if (next === id || !confirmDiscard()) return
    const row = forms.find(item => item.id === next)
    select(next)
    setDraft(row ? { type:row.type, title:row.title, description:row.description, assigneeRole:row.assigneeRole, isPublic:row.isPublic, fields:row.fields } : initial(types[0]))
    setDirty(false)
    expand(0)
    show(false)
    problem('')
  }
  function add() {
    let n = fields.length + 1
    while (fields.some(field => field.key === 'question' + n)) n++
    edit({ fields: [...fields, { key:'question' + n, label:'New question', type:'text', required:false }] })
    expand(fields.length)
    requestAnimationFrame(() => designer.current?.parentElement?.querySelector<HTMLInputElement>('.iq-question:last-of-type input')?.focus())
  }
  function move(index: number, target: number) {
    const values = fields.slice()
    const [field] = values.splice(index, 1)
    values.splice(target, 0, field)
    edit({ fields: values })
    expand(target)
  }
  async function saveVersion() {
    try {
      const validated = validateWorkflowFields(fields)
      const result = await save('workflows.saveForm', { ...(id ? { id } : {}), ...draft, fields:validated })
      if (!result) return
      if (result.record) select(result.record.id)
      requestAnimationFrame(() => {
        designer.current?.focus({ preventScroll:true })
        designer.current?.scrollIntoView({ block:'start' })
      })
      setDraft({ ...draft, title:draft.title.trim(), description:draft.description.trim(), fields:validated })
      setDirty(false)
    } catch (reason) { problem(reason instanceof Error ? reason.message : 'Check the questions and try again.') }
  }
  function publish(status: string) {
    if (!selected || dirty) return
    if (status !== 'published' && !window.confirm('Stop accepting new submissions on this form? Existing requests will be kept.')) return
    void save('workflows.setFormStatus', { id, status })
  }
  return <>
    <div ref={designer} tabIndex={-1} className="iq-target">
    <Panel title="Manage forms">
      <Field label="Edit an existing form or create a new one" kind="select" value={id} disabled={busy}
        options={[{ value:'',label:'Create a new form' }, ...forms.map(row => ({ value:row.id,label:row.title + ' · v' + row.version + ' · ' + row.status }))]}
        onChange={event => load(event.target.value)}/>
      {selected && <div className="iq-row">
        <span><StatusBadge value={selected.status}/> · Saved version {selected.version}</span>
        <div className="iq-buttons">
          {selected.status !== 'published' && <Button disabled={dirty || busy} onClick={() => publish('published')}>Publish saved version</Button>}
          {selected.status !== 'archived' && <Button tone="quiet" disabled={dirty || busy} onClick={() => publish('archived')}>Archive form</Button>}
          {selected.status === 'published' && <Button tone="secondary" disabled={dirty || busy} onClick={() => publish('draft')}>Stop accepting requests</Button>}
        </div>
      </div>}
    </Panel>
    </div>
    <div className="iq-mobile iq-buttons"><Button tone="secondary" aria-pressed={preview} onClick={() => show(!preview)}>{preview ? 'Back to editing' : 'Preview form'}</Button></div>
    <div className="iq-layout iq-builder" data-preview={preview}>
      <form onSubmit={event => { event.preventDefault(); void saveVersion() }}>
        <fieldset disabled={busy}>
          <Panel title="Form purpose" action={dirty && <small>Unsaved changes</small>}>
            <Field label="Form title" required maxLength={150} value={draft.title} onChange={event => edit({ title:event.target.value })}/>
            <Field label="Description and purpose" required kind="textarea" maxLength={700} rows={3} value={draft.description} onChange={event => edit({ description:event.target.value })}/>
            <Field label="Workflow type" kind="select" value={draft.type} disabled={!!id} options={types.map(value => ({value, label:label(value)}))}
              help="This controls staff access and follow-up. The type is fixed after the first save."
              onChange={event => { const type = event.target.value as WorkflowType; edit({ type, assigneeRole:initial(type).assigneeRole }) }}/>
            <div className="iq-pair">
              <Field label="Who can submit?" kind="select" value={String(draft.isPublic)} options={[{ value:'true', label:'Signed-in members' }, {value:'false',label:'Authorized staff only'}]}
                onChange={event => edit({ isPublic:event.target.value === 'true' })}/>
              <Field label="Default staff assignment" kind="select" value={draft.assigneeRole} options={workflowAssigneeRoles(draft.type).map(value => ({ value, label:roleLabel(value) }))}
                onChange={event => edit({ assigneeRole:event.target.value })}/>
            </div>
          </Panel>
          <Panel title="Questions" action={<span className="chms-count">{fields.length} of 30</span>}>
            {fields.map((field, index) => <details key={index} open={index === active} className="iq-question"
              onToggle={event => { if (event.currentTarget.open) expand(index) }}>
              <summary>{index + 1}. {field.label || 'Untitled question'}{field.required && ' *'}</summary>
              <FieldSettings field={field} change={next => edit({ fields:fields.map((item,n) => n === index ? next : item) })}/>
              <div className="iq-buttons">
                <Button tone="secondary" disabled={!index} onClick={() => move(index, index - 1)}>Move up</Button>
                <Button tone="secondary" disabled={index === fields.length - 1} onClick={() => move(index, index + 1)}>Move down</Button>
                <Button tone="quiet" disabled={fields.length <= 1} onClick={() => {
                  edit({ fields:fields.filter((_,n) => n !== index) })
                  expand(Math.max(0, index - 1))
                }}>Remove field {index + 1}</Button>
              </div>
            </details>)}
            <Button tone="secondary" disabled={fields.length >= 30} onClick={add}>Add schema field</Button>
            <p>{!id ? 'New forms start as drafts. Publish a saved form when it is ready.' : selected?.status === 'published' ?
              'Saving updates the published form immediately. Existing requests keep their original questions.' :
              'Save your changes before publishing. Existing requests keep their original questions.'}</p>
            {error && <Notice tone="danger">{error}</Notice>}
            <Button type="submit" disabled={!!id && !dirty} busy={busy}>{id ? 'Save new form version' : 'Save reusable draft'}</Button>
          </Panel>
        </fieldset>
      </form>
      <aside className="iq-preview">
        <Panel title="Current form preview">
          <h3>{draft.title || 'Untitled form'}</h3>
          <p>{draft.description || 'Explain what parish staff will review.'}</p>
          <small>{roleLabel(draft.assigneeRole)} · {fields.length} {fields.length === 1 ? 'question' : 'questions'}</small>
          <fieldset disabled>{fields.map((field,index) => <Question key={index} type={draft.type} field={field} value="" onChange={() => {}}/>)}</fieldset>
        </Panel>
      </aside>
    </div>
  </>
}
