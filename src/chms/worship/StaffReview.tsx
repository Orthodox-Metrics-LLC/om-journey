import { useParishBack } from '../home/useParishReturn'
import { useId, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { useChms } from '../api'
import { previouslyScheduled } from '../member/request-history'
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
import { decisionHelp, nextStep, recipientStatus, type Decision } from './review'
import { focusTarget, useRequestDraft } from './RequestDraft'
import './review.css'

const format = (date:string) => date && Number.isFinite(Date.parse(date + 'T12:00:00Z'))
  ? dayText(date,{month:'short',day:'numeric',year:'numeric'}) : '—'
const blank = { notes:'', question:'', scheduleDate:'', earlyCloseDate:'' }

function DecisionEditor({ request, choices, compose, onSaved }:{
  request:ChmsRow; choices:Decision[]; compose:Ref<() => void>; onSaved:() => void
}) {
  const { context } = useChms()
  const priest = context.role === 'priest'
  const {values,edit,editor,busy,dirty,save,stale,warning,error,seeChanges} = useRequestDraft(
    request,'orthodox.reviewRequest',{...blank,decision:choices[0]}, value => choices.includes(value.decision),
  )
  const {decision} = values
  const asking = decision === 'request_information'
  const privateReview = priest && decision !== 'triage' && !asking
  const date = decision === 'approve' || decision === 'schedule'
  const early = decision === 'complete' && request.scheduleDate > DEMO_DATE
  const acknowledged = values.earlyCloseDate === request.scheduleDate
  const submitLabel = early ? 'Close request early' : !priest ? 'Save administrative triage' : asking ? 'Post question in My Parish' : 'Save priest decision'
  const reset = (next: Decision) => {
    // A priest-only reason must never follow a switch into an office note
    // or a question shared with the family.
    edit({...blank,decision:next})
  }
  useImperativeHandle(compose, () => () => {
    if (!priest || !choices.includes('request_information')) return
    if (stale) { seeChanges(); return }
    if (!asking && dirty &&
        !window.confirm('Your private review is saved. Discard the unfinished processing decision to draft a question?')) {
      const fields = editor.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      if (fields) focusTarget(Array.from(fields).find(input => input.value))
      return
    }
    if (!asking) reset('request_information')
    requestAnimationFrame(() => focusTarget(editor.current?.querySelector('textarea')))
  })
  if (!choices.length && !dirty) return null
  const submit = async () => {
    const saved = await save({decision,notes:values.notes,...(asking ? {question:values.question} : {}),
      ...(date ? {scheduleDate:values.scheduleDate} : early ? {earlyCloseDate:values.earlyCloseDate} : {})})
    if (saved) onSaved()
  }
  return <Panel title={priest ? 'Priest review' : 'Administrative triage'}>
    <form ref={editor} className="chms-form wr-editor" autoComplete="off" onSubmit={event => { event.preventDefault(); void submit() }}>
      {warning}
      <Field label="Processing decision" kind="select" value={decision} disabled={busy || stale}
        options={(stale ? [decision] : choices).map(value => ({value,label:human(value)}))} help={decisionHelp[decision]} onChange={event => {
          const next = event.target.value as Decision
          if (next !== decision && (!dirty || window.confirm('Discard this unfinished decision and change the action?'))) reset(next)
        }}/>
      {asking && <div className="wr-family-question">
        <Field label="Question for the family" required kind="textarea" maxLength={1500} disabled={busy} readOnly={stale} rows={3}
          help="The household can reply from My Parish. Leave out private notes and register details."
          value={values.question} onChange={event => edit({...values,question:event.target.value})}/>
      </div>}
      <Field label={privateReview ? 'Review reason — clergy decision notes remain priest-only' :
        'Administrative triage notes — visible to queue staff, not the household'}
        required kind="textarea" maxLength={2000} disabled={busy} readOnly={stale} rows={3} value={values.notes}
        onChange={event => edit({...values,notes:event.target.value})}/>
      {date && <Field label={decision === 'schedule' ? 'Confirmed date — required' : 'Confirmed date — optional; leave empty for approval only'}
        type="date" required={decision === 'schedule'} min={DEMO_DATE} disabled={busy} readOnly={stale}
        value={values.scheduleDate} onChange={event => edit({...values,scheduleDate:event.target.value})}/>}
      {early && <div className="wr-early">
        <strong>Scheduled for {format(request.scheduleDate)}</strong>
        <p>Closing early removes this request from upcoming family plans{request.type === 'memorial' ? ' and any planned grave visit' : ''}. It won’t change an appointment outside Journey.</p>
        <label>
          <input type="checkbox" required checked={acknowledged} disabled={busy || stale}
            onChange={event => edit({...values,earlyCloseDate:event.target.checked ? request.scheduleDate : ''})}/>
          <span>I want to close this demo request before {format(request.scheduleDate)}.</span>
        </label>
      </div>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="chms-form-actions">
        {stale ? <Button tone="secondary" onClick={seeChanges}>Review changes</Button> :
          <Button type="submit" busy={busy} disabled={early && !acknowledged}>{submitLabel}</Button>}
      </div>
    </form>
  </Panel>
}

export default function StaffReview({request, close, children}:{
  request:ChmsRow; close:() => void; children:ReactNode
}) {
  const { context, state } = useChms()
  const home = useParishBack()
  const recipient = recipientStatus(state,request)
  const plan = nextStep(request,context.role,recipient)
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
  const hasRecords = priest && recipient === 'current' && supportsRecords(request)
  const memorial = request.type === 'memorial' && (request.departedPersonId || request.memorialReviewRequired ||
    ['submitted','triaged','information_requested','approved','scheduled'].includes(request.status))
  const conversation = !!request.correspondence?.length
  const saved = () => requestAnimationFrame(() => {
    // Show the applicant, dates and updated decision together after saving.
    step.current?.focus({preventScroll:true})
    work.current?.scrollIntoView({block:'start'})
  })
  const review = () => {
    const conflict = decision.current?.querySelector<HTMLElement>('.wr-change')
    if (conflict) { focusTarget(conflict); return }
    const select = decision.current?.querySelector('select')
    focusTarget(select)
    // On stacked layouts, keep a short answer and the decision in view
    // together. Longer messages remain one tap away via Latest reply.
    const reply = discussion.current?.querySelector<HTMLElement>('li:last-child')
    if (!reply || !select) return
    const bounds = reply.getBoundingClientRect()
    const field = select.getBoundingClientRect()
    if (bounds.bottom < field.top && field.bottom - bounds.top < window.innerHeight - 164) {
      reply.scrollIntoView({block:'start'})
    }
  }
  const jumpHistory = () => focusTarget(history.current?.querySelector('h2'))
  const returnToReview = plan.action && <button type="button" className="wr-back" onClick={review}>Back to decision <span aria-hidden="true">↑</span></button>
  return <div className="wr-staff">
    <div className="wr-work" ref={work}>
      <div>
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
            <div className={request.scheduleDate && !previouslyScheduled(request) ? 'worship-confirmed' : ''}><small>{previouslyScheduled(request) ? 'Previously scheduled' : 'Confirmed date'}</small><strong>{request.scheduleDate ? format(request.scheduleDate) : 'Not confirmed'}</strong></div>
          </div>
          <div className="wr-next" ref={step} tabIndex={-1} role="group" aria-describedby={reasonId}
            aria-label={request.scheduleDate ? plan.title+' · '+format(request.scheduleDate) : plan.title}>
            <strong>{plan.title}</strong>
            <p id={reasonId}>{plan.reason}</p>
            {recipient !== 'current' && !['cancelled','rejected','completed'].includes(request.status) &&
              <Link href={'/people/'+request.personId}>Review applicant profile</Link>}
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
          <Button tone="quiet" onClick={home ?? close}>{home ? 'Back to Parish home' : 'Close request detail'}</Button>
        </Panel>
        {conversation && <div ref={discussion} className="wr-conversation">
          <Panel title="Family conversation">
            <FamilyReply key={request.id} request={request}/>
            {plan.action && <button type="button" className="wr-back" onClick={review}>Go to decision</button>}
          </Panel>
        </div>}
      </div>
      <div>
        <div ref={decision} className="wr-decision">
          <DecisionEditor request={request} choices={plan.decisions} compose={compose} onSaved={saved}/>
        </div>
        {!plan.action && <div ref={history} className="wr-history">{children}</div>}
      </div>
    </div>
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
