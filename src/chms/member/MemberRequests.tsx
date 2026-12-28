import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { Button, Grid, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { MemberNavigationLink } from './EventBreadcrumb'
import ServiceRequest from './ServiceRequest'
import { ServiceReturn } from './ServiceReturn'
import { portalSummary } from '../modules/portal'
import { formatParishDate } from '../../domain/dates'
import MemberForms from './MemberForms'
import { privateIntake } from '../intake/privacy'
import { dateForForm, dateForService } from './request-history'
import { requestUpdates, serviceDecisions } from './updates'
import { welcomeHint } from './welcome-forms'
import { RequestUpdates } from './RequestUpdates'
import './requests.css'
import { human } from '../home/day'
import { ChmsIcon } from '../ChmsApp'
import FamilyReply from './FamilyReply'
import { Withdrawal } from '../worship/RequestDraft'
import '../worship/review.css'

const requestClosed = (row:ChmsRow) => ['completed','rejected','cancelled'].includes(row.status)

// Acknowledge the decisions this family actually opened. If a second
// decision arrives during a save, it still has its own unread notice.
function ServiceDecisions({row,unread}:{row:ChmsRow;unread:ChmsRow[]}) {
  const {command,busy,clearNotice} = useChms()
  const [result,show] = useState<'read'|'failed'|'saving'|'draft'>()
  const status = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (result === 'read' || result === 'failed' || result === 'draft') status.current?.focus({preventScroll:true})
  },[result])
  async function mark() {
    if (busy || result === 'saving') return
    if (document.querySelector('.family-reply-form[data-decision-open=true]')) {
      show('draft')
      return
    }
    show('saving')
    try {
      for (const note of unread) {
        await command('orthodox.readNotification',{collection:'worshipRequests',id:row.id,notificationId:note.id})
        clearNotice()
      }
      show('read')
    } catch { show('failed') }
  }
  if (!unread.length && !result) return null
  return <div className="mr-decision">
    {unread.length > 0 && <Button tone="secondary" disabled={busy} busy={result === 'saving'} onClick={() => void mark()}>
      Mark {unread.length === 1 ? 'update' : 'updates'} read
    </Button>}
    <p role="status" ref={status} tabIndex={-1}>{result === 'draft' ? 'Finish your draft reply before marking updates read.' :
      result === 'failed' ? 'Couldn’t mark this update read. Check your connection and try again.' :
      result === 'read' ? unread.length ? 'Another update arrived. Check the new status above.' : 'Updates marked as read.' : null}</p>
  </div>
}

function FamilyRequest({ row, applicant, selected }: { row:ChmsRow; applicant:string; selected:boolean }) {
  const detail = useRef<HTMLDetailsElement>(null)
  const unread = serviceDecisions(row)
  const declined = row.status === 'rejected'
  const notices:ChmsRow[] = (row.notifications ?? []).filter((note:ChmsRow) =>
    (!note.recipient || note.recipient === 'family') &&
    !(row.correspondence?.length && note.message === 'The parish has a question. Open this request to reply.'))
  useEffect(() => {
    if (!selected || !detail.current) return
    detail.current.open = true
    detail.current.querySelector('summary')?.focus({preventScroll:true})
    detail.current.scrollIntoView({block:'start'})
  }, [selected])
  return <details ref={detail} className="member-history mr-family">
    <summary>
      <strong>{human(row.type)}</strong><StatusBadge value={row.status} label={declined ? 'Not approved' : undefined}/>
      {row.canReply ? <span className="member-question">Reply needed</span> : unread.length > 0 && <span className="member-question">New update</span>}
      <small>{[applicant, dateForService(row)].filter(Boolean).join(' · ')}</small>
    </summary>
    {row.names?.length > 0 && <p>{row.names.join(', ')}</p>}
    <small>Request {row.id}</small>
    {row.notes && <p className="member-submitted-note"><strong>Request details</strong>{row.notes}</p>}
    <FamilyReply request={row}/>
    {declined ? <div className="mr-next-step">
      <p>The parish couldn’t approve this request. You can ask the office about another option.</p>
      <Link href="/my-parish/requests/contact">Ask about next steps →</Link>
      <small>You choose what to share. The question opens blank.</small>
    </div> : !!notices.length && <p>{notices.at(-1)?.message}</p>}
    {notices.length > 1 && <details>
      <summary>Earlier updates</summary>
      {notices.slice(0,-1).map(note => <p key={note.id}>{note.message}</p>)}
    </details>}
    <ServiceDecisions row={row} unread={unread}/>
    <div className="member-request-links">
      {row.status === 'scheduled' && <MemberNavigationLink href="/my-parish/events">View my plans →</MemberNavigationLink>}
      {!requestClosed(row) && <Link href={'/my-parish/requests/withdraw/'+encodeURIComponent(row.id)}>Withdraw request</Link>}
    </div>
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
  if (action === 'withdraw') {
    const row = summary.requests.find(request => encodeURIComponent(request.id) === focusId)
    if (!serviceAllowed || !row) return <>
      <Notice tone="warning">This service is unavailable for your household.</Notice>
      <Link href="/my-parish/requests">All requests</Link>
    </>
    return <div className="member-withdraw">
      <div className="member-back"><Link href={'/my-parish/requests/family/'+focusId}>Back to request</Link></div>
      <Panel>
        <h2 tabIndex={-1}>{human(row.type)}</h2>
        <p>{applicant(row)} · {dateForService(row)}</p>
        <small>Request {row.id}</small>
        {row.notes && <p className="member-submitted-note"><strong>Request details</strong>{row.notes}</p>}
        {row.names?.length > 0 && <p>{row.names.join(', ')}</p>}
        {requestClosed(row) ? <p role="status">This request is {row.status}.</p> :
          row.status === 'scheduled' && <p>Withdrawing removes this date from your upcoming family plans.</p>}
      </Panel>
      <FamilyReply request={row} readOnly/>
      <Withdrawal key={row.id} request={row} closed={requestClosed(row)} standalone/>
    </div>
  }
  if (action && action !== 'family') return <>
    <div className="member-back"><Link href="/my-parish/requests">All requests</Link></div>
    {action === 'service' ? (serviceAllowed ? <ServiceRequest/> : <Notice>Service requests are unavailable for this role.</Notice>) :
      action === 'contact' || action === 'forms' ? <MemberForms key={action} contact={action === 'contact'}/> :
        <Notice>Choose an available request from All requests.</Notice>}
  </>
  return <>
    <RequestUpdates updates={requestUpdates(state,context,summary)}/>
    <div className="member-options">
      {[['service','cross','Request a service','Memorials, blessings, meetings and certificates'],['contact','message','Contact the parish','Ask the office a question'],['forms','forms','Parish forms',welcomeHint(state,context) || 'Preparation forms, parish activities and more']].filter(([key]) => key !== 'service' || serviceAllowed).map(([key,icon,title,hint]) =>
        <Link key={key} className="member-summary member-help" href={'/my-parish/requests/'+key}><span className="member-emblem"><ChmsIcon name={icon}/></span>
          <div><strong>{title}</strong><small>{hint}</small></div><ChmsIcon name="next"/></Link>)}
    </div>
    <Grid>
      <Panel title="Family requests">
        <p className="mr-subtitle">Services and appointments with clergy</p>
        <ServiceReturn>
          {action === 'family' && !summary.requests.some(row => encodeURIComponent(row.id) === focusId) &&
            <Notice>This service is unavailable for your household.</Notice>}
          {summary.requests.slice().reverse().sort((a,b) => Number(!!b.canReply) - Number(!!a.canReply)).map(row =>
            <FamilyRequest key={row.id} row={row} applicant={applicant(row)} selected={action === 'family' && encodeURIComponent(row.id) === focusId}/>)}
          {!summary.requests.length && <p>Your service requests will appear here.</p>}
        </ServiceReturn>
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
