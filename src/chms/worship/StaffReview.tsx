import { useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { requestId, useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { DEMO_DATE, type ChmsRow } from '../core'
import { Button, Field, Link, Notice, Panel, PersonName, StatusBadge } from '../ui'
import { human } from '../home/day'
import { dayText } from '../modules/event-calendar'
import ConnectMemorial from '../heritage/ConnectMemorial'
import RequestRecords from '../heritage/RequestRecords'
import { supportsRecords } from '../heritage/register'
import FamilyReply from '../member/FamilyReply'
import { serviceIcon } from './service-icons'
import { decisionHelp, nextStep, type Decision } from './review'
import './review.css'

function focusTarget(node?: HTMLElement | null) {
  if (!node) return
  if (!node.matches('input, select, textarea, button, a')) node.tabIndex = -1
  node.focus({preventScroll:true})
  node.scrollIntoView({block:'start'})
}

const format = (date:string) => date && Number.isFinite(Date.parse(date + 'T12:00:00Z'))
  ? dayText(date,{month:'short',day:'numeric',year:'numeric'}) : '—'
const blank = { notes:'', question:'', scheduleDate:'' }

function DecisionEditor({ request, choices, compose, onSaved }:{
  request:ChmsRow; choices:Decision[]; compose:Ref<() => void>; onSaved:() => void
}) {
  const { command, context, busy } = useChms()
  const priest = context.role === 'priest'
  const [decision, choose] = useState(choices[0])
  const [values, change] = useState(blank)
  const [error, fail] = useState('')
  const pending = useRef(false)
  const editor = useRef<HTMLFormElement>(null)
  const retry = useRef({ signature:'', key:'' })
  const dirty = !!(values.notes || values.question || values.scheduleDate)
  const asking = decision === 'request_information'
  const privateReview = priest && decision !== 'triage' && !asking
  const date = decision === 'approve' || decision === 'schedule'
  const submitLabel = !priest ? 'Save administrative triage' : asking ? 'Post question in My Parish' : 'Save priest decision'
  const reset = (next: Decision) => {
    // A priest-only reason must never follow a switch into an office note
    // or a question shared with the family.
    choose(next)
    fail('')
    change(blank)
    retry.current = { signature:'', key:'' }
  }
  useImperativeHandle(compose, () => () => {
    if (!priest || !choices.includes('request_information')) return
    if (!asking && dirty &&
        !window.confirm('Your private review is saved. Discard the unfinished processing decision to draft a question?')) {
      const fields = editor.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      if (fields) focusTarget(Array.from(fields).find(input => input.value))
      return
    }
    if (!asking) reset('request_information')
    requestAnimationFrame(() => focusTarget(editor.current?.querySelector('textarea')))
  })
  useEffect(() => {
    if (!dirty) return
    const leave = (event:Event) => {
      if (!event.defaultPrevented && (pending.current || !window.confirm('Discard this unfinished request review?'))) event.preventDefault()
    }
    const unload = (event:BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route',leave)
    window.addEventListener('beforeunload',unload)
    return () => {
      window.removeEventListener('omj:before-route',leave)
      window.removeEventListener('beforeunload',unload)
    }
  },[dirty])
  const submit = async () => {
    if (pending.current || busy || !choices.includes(decision)) return
    pending.current = true
    fail('')
    const payload = { id:request.id, decision, notes:values.notes, ...(asking ? {question:values.question} : {}),
      ...(date ? {scheduleDate:values.scheduleDate} : {}) }
    try {
      const signature = JSON.stringify(payload)
      if (signature !== retry.current.signature) retry.current = {signature,key:requestId()}
      await command('orthodox.reviewRequest',payload,retry.current.key)
      reset(choices[0])
      onSaved()
    } catch (reason) { fail(reason instanceof Error ? reason.message : 'Unable to save your review.') }
    finally { pending.current = false }
  }
  return <form ref={editor} className="chms-form wr-editor" onSubmit={event => { event.preventDefault(); void submit() }}>
    <Field label="Processing decision" kind="select" value={decision} disabled={busy}
      options={choices.map(value => ({value,label:human(value)}))} help={decisionHelp[decision]} onChange={event => {
        const next = event.target.value as Decision
        if (next !== decision && (!dirty || window.confirm('Discard this unfinished decision and change the action?'))) reset(next)
      }}/>
    {asking && <div className="wr-family-question">
      <Field label="Question for the family" required kind="textarea" maxLength={1500} disabled={busy} rows={3}
        help="The household can reply from My Parish. Leave out private notes and register details."
        value={values.question} onChange={event => change({...values,question:event.target.value})}/>
    </div>}
    <Field label={privateReview ? 'Review reason — clergy decision notes remain priest-only' :
      'Administrative triage notes — visible to queue staff, not the household'}
      required kind="textarea" maxLength={2000} disabled={busy} rows={3} value={values.notes}
      onChange={event => change({...values,notes:event.target.value})}/>
    {date && <Field label={decision === 'schedule' ? 'Confirmed date — required' : 'Confirmed date — optional; leave empty for approval only'}
      type="date" required={decision === 'schedule'} min={DEMO_DATE} disabled={busy}
      value={values.scheduleDate} onChange={event => change({...values,scheduleDate:event.target.value})}/>}
    {error && <Notice tone="danger">{error}</Notice>}
    <div className="chms-form-actions"><Button type="submit" busy={busy}>{submitLabel}</Button></div>
  </form>
}

export default function StaffReview({request, close, children}:{
  request:ChmsRow; close:() => void; children:ReactNode
}) {
  const { context } = useChms()
  const plan = nextStep(request,context.role)
  const priest = context.role === 'priest'
  const reasonId = useId()
  const work = useRef<HTMLDivElement>(null)
  const step = useRef<HTMLDivElement>(null)
  const decision = useRef<HTMLDivElement>(null)
  const related = useRef<HTMLDivElement>(null)
  const discussion = useRef<HTMLDivElement>(null)
  const history = useRef<HTMLDivElement>(null)
  const compose = useRef<(() => void) | null>(null)
  if (!plan) return null
  const hasRecords = priest && supportsRecords(request)
  const memorial = request.type === 'memorial' && (request.departedPersonId ||
    ['submitted','triaged','information_requested','approved','scheduled'].includes(request.status))
  const conversation = !!request.correspondence?.length
  const decisionTitle = priest ? 'Priest review' : 'Administrative triage'
  const saved = () => requestAnimationFrame(() => {
    // Show the applicant, dates and updated decision together after saving.
    step.current?.focus({preventScroll:true})
    work.current?.scrollIntoView({block:'start'})
  })
  const review = () => focusTarget(decision.current?.querySelector('select'))
  const jumpHistory = () => focusTarget(history.current?.querySelector('h2'))
  const returnToReview = plan.action && <button type="button" className="wr-back" onClick={review}>Back to decision <span aria-hidden="true">↑</span></button>
  return <div className="wr-staff">
    <div className="wr-work" ref={work}>
      <Panel className="wr-summary">
        <div className="wr-heading">
          <span className="worship-symbol" data-kind={request.type} aria-hidden="true"><ChmsIcon name={serviceIcon(request.type)}/></span>
          <h2>{human(request.type)}</h2><StatusBadge value={request.status}/>
        </div>
        <div className="worship-subject">
          <Link href={'/people/'+request.personId}><PersonName id={request.personId}/></Link>
          <small>{request.id}</small>
        </div>
        <div className="worship-dates" aria-label="Request dates">
          <div><small>Requested date</small><strong>{format(request.requestedDate)}</strong></div>
          <div className={request.scheduleDate ? 'worship-confirmed' : ''}><small>Confirmed date</small><strong>{request.scheduleDate ? format(request.scheduleDate) : 'Not confirmed'}</strong></div>
        </div>
        <div className="wr-next" ref={step} tabIndex={-1} role="group" aria-describedby={reasonId}
          aria-label={request.scheduleDate ? plan.title+' · '+format(request.scheduleDate) : plan.title}>
          <strong>{plan.title}</strong>
          <p id={reasonId}>{plan.reason}</p>
          {plan.action && <Button onClick={review}>{plan.action} <span aria-hidden="true">↓</span></Button>}
        </div>
        <div className="wr-shortcuts" role="group" aria-label="Request sections">
          {conversation && <button type="button" onClick={() => focusTarget(discussion.current?.querySelector('li:last-child'))}>
            {request.correspondence.at(-1)?.kind === 'answer' ? 'Latest reply' : 'Conversation'}
          </button>}
          {(hasRecords || memorial) && <button type="button" onClick={() => focusTarget(related.current?.querySelector('h2'))}>
            {hasRecords ? 'Review OM Records' : 'Remembrance'}
          </button>}
          <button type="button" onClick={jumpHistory}>History</button>
        </div>
        <dl className="wr-facts">
          {request.names?.length > 0 && <><dt>Names</dt><dd>{request.names.join(' · ')}</dd></>}
          <dt>Applicant notes</dt><dd>{request.notes || 'None supplied'}</dd>
        </dl>
        <Button tone="quiet" onClick={close}>Close request detail</Button>
      </Panel>
      {plan.action && <div ref={decision} className="wr-decision">
        <Panel title={decisionTitle}>
          <DecisionEditor key={request.status} request={request} choices={plan.decisions} compose={compose} onSaved={saved}/>
        </Panel>
      </div>}
      {!plan.action && <div ref={history} className="wr-history">{children}</div>}
    </div>
    {conversation && <div ref={discussion}>
      <Panel title="Family conversation">
        <FamilyReply key={request.id} request={request}/>
        {returnToReview}
      </Panel>
    </div>}
    {(hasRecords || memorial) && <div ref={related} className="wr-related">
      {hasRecords && <RequestRecords request={request} draftQuestion={() => compose.current?.()}/>}
      {memorial && <ConnectMemorial request={request}/>}
      {returnToReview}
    </div>}
    {plan.action && <div ref={history} className="wr-history">
      {children}
      {returnToReview}
    </div>}
  </div>
}
