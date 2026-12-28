import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { can, decimal, DEMO_DATE, type ChmsRow } from '../core'
import { ActionForm, Button, Field, Grid, go, Link, nameOf, Notice, Panel, StatusBadge, type FieldSpec } from '../ui'
import { REQUEST_TYPES } from '../modules/orthodox'
import type { WorkflowField } from '../modules/workflows'
import { portalContactPayload, portalFormPayload, portalRequestPayload, portalSummary } from '../modules/portal'
import { dayText } from '../modules/event-calendar'
import { human } from '../home/day'
import { ChmsIcon } from '../ChmsApp'
import FamilyReply from './FamilyReply'

const yesNo = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]
const options = (records: ChmsRow[], label = 'Choose an option') => [{ value: '', label }, ...records.map(row => ({ value: row.id, label: nameOf(row) }))]
/** Render the actual published form schema. Never send a made-up details field. */
function WorkflowSubmissionForm({ form, personId }: { form: ChmsRow; personId: string }) {
  const { state, context, command } = useChms(), summary = portalSummary(state, context), person = summary.family.find(row => row.id === personId) ?? summary.person
  const schema: WorkflowField[] = Array.isArray(form.fields) ? form.fields : []
  const fields: FieldSpec[] = schema.map(field => {
    const spec: FieldSpec = { key: field.key, label: field.label, required: field.required, help: field.help }
    if (field.type === 'boolean') { spec.options = [{ value: '', label: 'Choose yes or no' }, ...yesNo] }
    else if (field.type === 'select') spec.options = [{ value: '', label: 'Choose an option' }, ...(field.options ?? []).map(value => ({ value, label: value }))]
    else if (field.type === 'reference') {
      const records = field.collection === 'people' ? summary.family : field.collection ? state.collections[field.collection].filter(row => !['inactive', 'cancelled', 'completed', 'archived', 'closed', 'draft'].includes(row.status)) : []
      spec.options = options(records, 'Choose a permitted record')
    } else if (field.type === 'facility' || field.type === 'asset') {
      const catalog = state.settings.operationsCatalog?.[field.type === 'facility' ? 'facilities' : 'assets'] ?? []
      spec.options = [{ value: '', label: 'Choose an existing parish resource' }, ...catalog.filter((row: any) => row.tenant_id === context.tenantId && !['inactive', 'retired', 'disposed'].includes(row.status)).map((row: any) => ({ value: String(row.id), label: String(row.name) }))]
      spec.help = spec.options.length > 1 ? field.help : 'The parish office must synchronize the existing operations catalog before this resource can be selected.'
    } else if (field.type === 'textarea') spec.kind = 'textarea'
    else if (field.type === 'integer' || field.type === 'money') { spec.type = 'number'; spec.step = field.type === 'money' ? '0.01' : '1'; spec.min = field.min === undefined ? field.type === 'money' ? 0.01 : 0 : field.type === 'money' ? Number(decimal(field.min)) : field.min; spec.max = field.max === undefined ? undefined : field.type === 'money' ? Number(decimal(field.max)) : field.max }
    else spec.type = field.type === 'date' || field.type === 'email' ? field.type : 'text'
    return spec
  })
  if (!fields.length) return <Notice tone="warning">The parish office needs to finish setting up this form.</Notice>
  return <><p className="chms-inline-note">{form.description}</p><ActionForm key={`${form.id}-${form.version}-${person.id}`} title={nameOf(form)} fields={fields} initialValues={Object.fromEntries(schema.map(field => [field.key, ['firstName', 'lastName', 'email', 'address', 'birthDate', 'ecclesiasticalName'].includes(field.key) ? person[field.key] ?? '' : field.key === 'visitDate' ? DEMO_DATE : '']))} onSubmit={values => command('workflows.submit', portalFormPayload(state, context, form.id, person.id, Object.fromEntries(schema.map(field => [field.key, values[field.key]]))))} submitLabel="Submit form for parish review" /></>
}

function ServiceRequest() {
  const { state, context, command, busy } = useChms()
  const { family } = portalSummary(state, context)
  const applicants = family.filter(row => !['deceased', 'transferred'].includes(row.status))
  const [type, choose] = useState('')
  const [personId, person] = useState(context.personId)
  const [date, changeDate] = useState('')
  const [names, changeNames] = useState('')
  const [notes, changeNotes] = useState('')
  const [review, preview] = useState(false)
  const [error, problem] = useState('')
  const dirty = useRef(false)
  const submitting = useRef(false)
  const mounted = useRef(false)
  const receipt = useRef({key:'', payload:''})
  useEffect(() => {
    mounted.current = true
    const guard = (e:Event) => {
      if (submitting.current || (dirty.current && !window.confirm('Discard your unsaved service request?'))) e.preventDefault()
    }
    const unload = (e:BeforeUnloadEvent) => { if (dirty.current) {e.preventDefault(); e.returnValue = true} }
    window.addEventListener('omj:before-route',guard)
    window.addEventListener('beforeunload',unload)
    return () => { mounted.current = false; window.removeEventListener('omj:before-route',guard); window.removeEventListener('beforeunload',unload) }
  },[])
  const submit = async () => {
    if (busy || submitting.current) return
    try {
      problem('')
      const payload = portalRequestPayload(state,context,{type,personId, requestedDate:date,names:type === 'memorial' ? names : '',notes})
      const signature = JSON.stringify(payload)
      if (receipt.current.payload !== signature) receipt.current = {key:requestId(), payload:signature}
      submitting.current = true
      await command('orthodox.submitRequest',payload,receipt.current.key)
      submitting.current = false
      if (!mounted.current) return
      dirty.current = false
      go('/my-parish/requests')
    } catch(reason) {
      if (mounted.current) problem(reason instanceof Error ? reason.message : 'Please check your request.')
    } finally { submitting.current = false }
  }
  return <Panel title={review ? 'Review your request' : 'Request a service'}>
    <p>The parish will review your preferred date. You’ll see the confirmed date once clergy schedule the service.</p>
    {review ? <div className="member-review">
      <h3>{human(type)}</h3>
      <p>{nameOf(applicants.find(row => row.id === personId))} · {dayText(date,{dateStyle:'full'})}</p>
      {type === 'memorial' && <p>{names}</p>}
      {notes && <p>{notes}</p>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="member-buttons">
        <Button busy={busy} onClick={() => void submit()}>Submit parish request</Button>
        <Button tone="secondary" disabled={busy} onClick={() => preview(false)}>Edit request</Button>
      </div>
    </div> : <form className="chms-form" onChange={() => {dirty.current = true}} onSubmit={e => {
      e.preventDefault()
      if (type === 'memorial' && !names.split(/[,\n]/).some(value => value.trim())) {problem('Add at least one name to remember.'); return}
      problem(''); preview(true)
    }}>
      <div className="chms-form-grid">
        <Field label="Request type" required kind="select" value={type} onChange={e => choose(e.target.value)}
          options={[{value:'',label:'Choose a service'}, ...REQUEST_TYPES.map(value => ({value,label:human(value)}))]}/>
        <Field label="Family applicant" required kind="select" value={personId} onChange={e => person(e.target.value)} options={options(applicants)}/>
        <Field label="Preferred date" type="date" required min={DEMO_DATE} value={date} onChange={e => changeDate(e.target.value)}/>
        {type === 'memorial' && <Field label="Names to remember" kind="textarea" required value={names} maxLength={2000} onChange={e => changeNames(e.target.value)} help="One name per line, or separate names with commas."/>}
        <Field label="Request details" kind="textarea" className="chms-field-wide" maxLength={2000} value={notes} onChange={e => changeNotes(e.target.value)} help="Use fictional details only. Leave out confidential pastoral information."/>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div><Button type="submit">Review request</Button></div>
    </form>}
  </Panel>
}

export default function MemberRequests({path}:{path:string}) {
  const { state, context, command } = useChms(), summary = portalSummary(state, context)
  const forms = state.collections.forms.filter(row => row.status === 'published' && row.isPublic === true)
  // Existing Visitor welcome is an explicit office-inquiry intake adapter until a dedicated contact type exists.
  const contactForm = forms.find(row => /contact/i.test(String(row.title))) ?? forms.find(row => row.type === 'visitor')
  const recipients = state.collections.people.filter(person => person.id !== context.personId && ['active', 'visitor', 'catechumen'].includes(person.status) && (context.role !== 'ministry_leader' || state.collections.volunteers.some(volunteer => volunteer.personId === person.id && volunteer.ministryId === context.ministryId && volunteer.status === 'active')))
  const [formId, setFormId] = useState(''), [personId, setPersonId] = useState(context.personId), selectedForm = forms.find(row => row.id === formId)
  const otherForms = forms.filter(row => row.id !== contactForm?.id)

  const action = path.split('/')[3]
  const serviceAllowed = can(context,'worship.read')
  const date = (value:string) => value && dayText(value,{dateStyle:'medium'})
  if (action) return <>
    <div className="member-back"><Link href="/my-parish/requests">All requests</Link></div>
    {action === 'service' ? (serviceAllowed ? <ServiceRequest/> : <Notice>Service requests are unavailable for this role.</Notice>) : action === 'contact' ? <Panel title="Contact the parish">
      <p>This demonstration saves a local draft or form. No live messages are sent.</p>
      {can(context, 'communications.manage') && recipients.length ? <ActionForm fields={[{ key: 'recipientId', label: 'Permitted parish contact', options: options(recipients), required: true }, { key: 'title', label: 'Subject', required: true }, { key: 'body', label: 'Message', required: true, kind: 'textarea' }]} onSubmit={values => command('communications.compose', portalContactPayload(state, context, values))} submitLabel="Save contact draft" /> : contactForm ? <><Notice>The parish office receives inquiries through the {nameOf(contactForm)} form.</Notice><WorkflowSubmissionForm form={contactForm} personId={context.personId} /></> : <Notice>The parish office has no contact form available.</Notice>}

    </Panel> : action === 'forms' ?
    <Panel title="Other parish forms" action={<span className="chms-count">{otherForms.length} available</span>}><p className="chms-inline-note">Choose the form and family member. The parish office reviews each submission.</p><div className="chms-form-grid"><Field kind="select" label="Parish form" value={formId} options={options(otherForms, 'Choose a parish form')} onChange={event => setFormId(event.target.value)} /><Field kind="select" label="Family applicant for this form" value={personId} options={summary.family.map(row => ({ value: row.id, label: nameOf(row) }))} onChange={event => setPersonId(event.target.value)} /></div>{selectedForm && <div className="mt-5"><WorkflowSubmissionForm form={selectedForm} personId={personId} /></div>}{!otherForms.length && <p>No other published parishioner forms are available. Use the request or contact options above, or ask the parish office which intake to use.</p>}</Panel>

    : <Notice>Choose an available request from All requests.</Notice>}
  </>
  return <>
    <div className="member-options">
      {[['service','cross','Request a service','Memorials, blessings and appointments'],['contact','message','Contact the parish','Ask the office a question'],['forms','forms','Parish forms','Choose a form for your family']].filter(([key]) => key !== 'service' || serviceAllowed).map(([key,icon,title,hint]) =>
        <Link key={key} className="member-summary member-help" href={'/my-parish/requests/'+key}><span className="member-emblem"><ChmsIcon name={icon}/></span>
          <div><strong>{title}</strong><small>{hint}</small></div><ChmsIcon name="next"/></Link>)}
    </div>
    <Grid>
      <Panel title="Family requests">
        {summary.requests.slice().reverse().sort((a,b) => Number(!!b.canReply) - Number(!!a.canReply)).map(row => <details key={row.id} className="member-history">
          <summary><strong>{human(row.type)}</strong><StatusBadge value={row.status}/>{row.canReply && <span className="member-question">Reply needed</span>}</summary>
          <p>{nameOf(summary.family.find(person => person.id === row.personId))} · {row.scheduleDate ? 'Scheduled for '+date(row.scheduleDate) : 'Requested for '+date(row.requestedDate)}</p>
          {row.names?.length > 0 && <p>{row.names.join(', ')}</p>}
          <FamilyReply request={row}/>
          {row.notifications?.filter((n:ChmsRow) => (!n.recipient || n.recipient === 'family') &&
            !(row.correspondence?.length && n.message === 'The parish has a question. Open this request to reply.')).map((n:ChmsRow) => <p key={n.id}>{n.message}</p>)}
        </details>)}
        {!summary.requests.length && <p>Your service requests will appear here.</p>}
      </Panel>
      <Panel title="Form submissions">
        {summary.submissions.slice().reverse().map(row => <article key={row.id} className="member-booking">
          <div className="member-row"><strong>{row.formTitle || nameOf(forms.find(form => form.id === row.formId))}</strong><StatusBadge value={row.status}/></div>
          {row.reviewReason && <p>{row.reviewReason}</p>}
        </article>)}
        {!summary.submissions.length && <p>Submitted forms and office inquiries will appear here.</p>}
      </Panel>
    </Grid>
  </>
}
