import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { Button, Field, Grid, go, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { REQUEST_TYPES } from '../modules/orthodox'
import { portalRequestPayload, portalSummary } from '../modules/portal'
import { formatParishDate } from '../../domain/dates'
import MemberForms from './MemberForms'
import { privateIntake } from '../intake/privacy'
import { dateForForm, dateForService } from './request-history'
import { requestUpdates } from './updates'
import { RequestUpdates } from './RequestUpdates'
import './requests.css'
import { dayText } from '../modules/event-calendar'
import { human } from '../home/day'
import { ChmsIcon } from '../ChmsApp'
import FamilyReply from './FamilyReply'

const options = (records: ChmsRow[], label = 'Choose an option') => [{ value: '', label }, ...records.map(row => ({ value: row.id, label: nameOf(row) }))]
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
  const editor = useRef<HTMLDivElement>(null)
  const lastReview = useRef(review)
  useEffect(() => {
    if (review === lastReview.current) return
    lastReview.current = review
    const target = editor.current?.querySelector<HTMLElement>(review ? 'h2' : 'form select')
    if (!target) return
    if (review) target.tabIndex = -1
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
  }, [review])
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
  return <div ref={editor} className="mr-service-request"><Panel title={review ? 'Review your request' : 'Request a service'}>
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
  </Panel></div>
}

function FamilyRequest({ row, applicant, selected }: { row:ChmsRow; applicant:string; selected:boolean }) {
  const detail = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!selected || !detail.current) return
    detail.current.open = true
    detail.current.querySelector('summary')?.focus({preventScroll:true})
    detail.current.scrollIntoView({block:'start'})
  }, [selected])
  return <details ref={detail} className="member-history mr-family">
    <summary>
      <strong>{human(row.type)}</strong><StatusBadge value={row.status}/>
      {row.canReply && <span className="member-question">Reply needed</span>}
      <small>{[applicant, dateForService(row)].filter(Boolean).join(' · ')}</small>
    </summary>
    {row.names?.length > 0 && <p>{row.names.join(', ')}</p>}
    <FamilyReply request={row}/>
    {row.notifications?.filter((note:ChmsRow) => (!note.recipient || note.recipient === 'family') &&
      !(row.correspondence?.length && note.message === 'The parish has a question. Open this request to reply.')).map((note:ChmsRow) => <p key={note.id}>{note.message}</p>)}
    {row.status === 'scheduled' && <Link href="/my-parish/events">View my plans →</Link>}
  </details>
}

function MemberSubmission({ row, applicant }: { row:ChmsRow; applicant:string }) {
  const {state} = useChms()
  const inquiry = row.formType === 'office-inquiry'
  const requested = dateForForm(row)
  const submitted = formatParishDate(row.createdAt, state.settings.timezone, 'date')
  const run = state.collections.workflowRuns.find(item => item.id === row.workflowRunId && item.submissionId === row.id)
  const last = (run?.history || []).slice().reverse().find((event:ChmsRow) =>
    event.visibility === 'requester' && ['note_added','completed','review_approved','review_rejected'].includes(event.event) && event.notes)
  const update = last?.notes || row.reviewReason
  return <article className="member-booking mr-submission">
    <div className="member-row">
      <strong>{row.formTitle || 'Parish form'}</strong>
      <StatusBadge value={row.status} label={inquiry && row.status === 'completed' ? 'Answered' : undefined}/>
    </div>
    <small>{applicant} · {requested || 'Submitted ' + submitted}</small>
    {inquiry && row.data?.question && <p className="mr-excerpt">{row.data.question}</p>}
    {update && privateIntake(row) ? <p>Open this request to see its private update.</p> : update && <p className="mr-update"><strong>{row.reviewDecision === 'answer' ? 'Office reply' : 'Latest update'}</strong>{update}</p>}
    <Link href={'/forms/' + encodeURIComponent(row.id)}>View request &amp; notes <span className="omj-sr-only">for {row.formTitle} · {applicant} · {requested || submitted}</span><span aria-hidden="true"> →</span></Link>
  </article>
}

export default function MemberRequests({path}:{path:string}) {
  const { state, context } = useChms()
  const summary = portalSummary(state, context)
  const [, , , action, focusId] = path.split('/')
  const serviceAllowed = can(context,'worship.read')
  const applicant = (row: ChmsRow) => nameOf(summary.family.find(person => person.id === row.personId))
  if (action && action !== 'family') return <>
    <div className="member-back"><Link href="/my-parish/requests">All requests</Link></div>
    {action === 'service' ? (serviceAllowed ? <ServiceRequest/> : <Notice>Service requests are unavailable for this role.</Notice>) :
      action === 'contact' || action === 'forms' ? <MemberForms key={action} contact={action === 'contact'}/> :
        <Notice>Choose an available request from All requests.</Notice>}
  </>
  return <>
    <RequestUpdates updates={requestUpdates(state,context,summary)}/>
    <div className="member-options">
      {[['service','cross','Request a service','Memorials, blessings and appointments'],['contact','message','Contact the parish','Ask the office a question'],['forms','forms','Parish forms','Choose a form for your family']].filter(([key]) => key !== 'service' || serviceAllowed).map(([key,icon,title,hint]) =>
        <Link key={key} className="member-summary member-help" href={'/my-parish/requests/'+key}><span className="member-emblem"><ChmsIcon name={icon}/></span>
          <div><strong>{title}</strong><small>{hint}</small></div><ChmsIcon name="next"/></Link>)}
    </div>
    <Grid>
      <Panel title="Family requests">
        <p className="mr-subtitle">Services and appointments with clergy</p>
        {action === 'family' && !summary.requests.some(row => encodeURIComponent(row.id) === focusId) &&
          <Notice>This service is unavailable for your household.</Notice>}
        {summary.requests.slice().reverse().sort((a,b) => Number(!!b.canReply) - Number(!!a.canReply)).map(row =>
          <FamilyRequest key={row.id} row={row} applicant={applicant(row)} selected={action === 'family' && encodeURIComponent(row.id) === focusId}/>)}
        {!summary.requests.length && <p>Your service requests will appear here.</p>}
      </Panel>
      <Panel title="Form submissions">
        <p className="mr-subtitle">Office questions and forms · Service dates need clergy confirmation</p>
        {summary.submissions.slice().reverse().map(row =>
          <MemberSubmission key={row.id} row={row} applicant={applicant(row)}/>)}
        {!summary.submissions.length && <p>Submitted forms and office inquiries will appear here.</p>}
      </Panel>
    </Grid>
  </>
}
