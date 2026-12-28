import { useEffect, useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { can, ChmsError, type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel, PersonName, StatusBadge } from '../ui'
import { workflowAnswer, workflowAssigneeRoles, workflowCanManage, workflowStaffAccess, type WorkflowField } from '../modules/workflows'
import { useIntake } from './actions'
import EventIntake from './EventIntake'
import { ReviewActivity, useRequestReview } from './ReviewActivity'
import ReadRequestUpdates from '../member/ReadRequestUpdates'
import { careField, privateIntake } from './privacy'
import { canOpenHandoff, handoffFor, independentReview, label, maintenanceSummary, nextAction, open, ownRequest, relatedRecords, roleLabel, terminal } from './requests'

function Answers({ record, next }: { record: ChmsRow; next?: () => void }) {
  const { state, context } = useChms()
  const schema: WorkflowField[] = record.schemaSnapshot
  function answer(field: WorkflowField) {
    const value = record.data?.[field.key]
    if (field.type === 'reference' && field.collection) {
      const row = state.collections[field.collection].find(row => row.id === value && row.tenantId === context.tenantId)
      if (row && nameOf(row) !== value) return nameOf(row) + ' · ' + row.id
    }
    if (field.type === 'date' && value) return formatParishDate(value, state.settings.timezone, 'date')
    if (field.type === 'facility' || field.type === 'asset') {
      const items = state.settings.operationsCatalog?.[field.type === 'facility' ? 'facilities' : 'assets'] || []
      const row = items.find((item: { id: string; tenant_id: string }) => item.id === value && item.tenant_id === context.tenantId)
      if (row) return row.name + ' · ' + row.id
    }
    return workflowAnswer(field, value)
  }
  const ordinary = schema.filter(field => !careField(field.key))
  const care = schema.filter(field => careField(field.key) && Object.hasOwn(record.data, field.key))
  const render = (fields: WorkflowField[]) => <dl className="iq-answers">{fields.map(field =>
    <div key={field.key}><dt>{field.label}</dt><dd>{answer(field)}</dd></div>)}</dl>
  return <Panel title="Submitted answers" action={<span className="chms-count">Form version {record.formVersion}</span>}>
    {render(ordinary)}
    {!!care.length && <details className="iq-care">
      <summary>Private care details</summary>
      <small>For authorized care only. Keep these details out of notes, messages and reports.</small>
      {render(care)}
    </details>}
    {record.careRestricted && <small>Private care details are restricted. Ask the parish office for assistance.</small>}
    {!schema.length && !record.careRestricted && <p>No questions are available for this version.</p>}
    {next && <Button tone="secondary" onClick={next}>Continue to decision</Button>}
  </Panel>
}

function History({ record, staff }: { record: ChmsRow; staff: boolean }) {
  const { state } = useChms()
  const run = state.collections.workflowRuns.find(row => row.id === record.workflowRunId && row.submissionId === record.id)
  const history = (run?.history || []).filter((row: ChmsRow) => staff || row.visibility === 'requester').slice().reverse()
  const notices: ChmsRow[] = run?.notifications || []
  const { busy, save, error } = useIntake(false)
  return <>
    <Panel title="Completion and review history">
      <ol className="iq-history">
        {history.map((event: ChmsRow) => <li key={event.sequence} data-visibility={event.visibility}>
          <div className="iq-row">
            <strong>{label(event.event)}</strong>
            {staff && <span className="iq-visibility">{event.visibility === 'staff' ? 'Private staff note' : 'Requester can see this'}</span>}
          </div>
          <small>{formatParishDate(event.at, state.settings.timezone)}{staff && event.actorRole ? ' · ' + roleLabel(event.actorRole) : ''} · {label(event.to)}</small>
          <p>{event.notes}</p>
        </li>)}
      </ol>
      {!history.length && <p>No history is available for this request.</p>}
    </Panel>
    {!!notices.length && <Panel title="Local request notifications" action={<span className="chms-count">{notices.filter(note => !note.read).length} unread</span>}>
      {notices.map(note => <div key={note.id} className="iq-row iq-notice">
        <span>{note.message}<small>{formatParishDate(note.at, state.settings.timezone)}</small></span>
        {note.read ? <StatusBadge label="Read"/> :
          <Button tone="secondary" disabled={busy} onClick={() => void save('workflows.acknowledge', { id: record.id, notificationId: note.id })}>Mark notification read</Button>}
      </div>)}
      {error && <Notice tone="danger">{error}</Notice>}
    </Panel>}
  </>
}

export default function RequestDetail({ record }: { record: ChmsRow }) {
  const { state, context, refresh } = useChms()
  const { id } = record
  const manager = workflowCanManage(context, record)
  const checkpoint = useRequestReview(manager ? record : undefined)
  const { blocked, expectedHistoryLength } = checkpoint
  const requester = ownRequest(context, record)
  const staff = manager || workflowStaffAccess(context, record.formType)
  const family = record.formType === 'new-member'
  const inquiry = record.formType === 'office-inquiry'
  const maintenance = record.formType === 'maintenance'
  const defaultDecision = inquiry ? 'answer' : 'approve'
  const approved = record.status === 'approved'
  const review = open(record)
  const independent = independentReview(context, record)
  const handoff = handoffFor(record)
  const access = canOpenHandoff(context, record)
  const repair = maintenance && approved ? maintenanceSummary(state, context, record) : undefined
  const assign = manager && !['ministry_leader','maintenance'].includes(context.role)
  const matches = approved ? relatedRecords(state, context, record) : []
  const assignees = workflowAssigneeRoles(record.formType)
  const outdated = !assignees.includes(record.assigneeRole)
  const [assigneeChoice, setAssignment] = useState<string | null>(null)
  const assignment = assigneeChoice ?? (outdated ? '' : record.assigneeRole)
  const [decision, setDecision] = useState<string>(defaultDecision)
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState({ requester: '', staff: '' })
  const [visibility, setVisibility] = useState<'requester' | 'staff'>(manager ? 'staff' : 'requester')
  const [withdrawal, setWithdrawal] = useState('')
  const [completion, setCompletion] = useState('')
  const [related, link] = useState('')
  const [created, setCreated] = useState('')
  const [attendees, setAttendees] = useState<string[]>([])
  const bookingReceipt = useRef<HTMLParagraphElement>(null)
  const heading = useRef<HTMLElement>(null)
  const reply = useRef<HTMLDivElement>(null)
  const firstReview = manager && review && !inquiry && !independent && record.status !== 'in_review'
  const answers = useRef<HTMLDivElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const activity = useRef<HTMLDivElement>(null)
  const assignmentSection = useRef<HTMLDivElement>(null)
  function focusStep(target: HTMLElement | null) {
    target?.focus({ preventScroll:true })
    target?.scrollIntoView({ block:'start' })
  }
  function jumpToStep() {
    if (record.reviewDecision === 'answer') return focusStep(reply.current)
    if (terminal(record) || !manager) return focusStep(activity.current)
    if (independent && review && assign) return focusStep(assignmentSection.current)
    focusStep(firstReview ? answers.current : actions.current)
  }
  const hasNote = !!(notes.staff || notes.requester)
  const changedAssignment = !!assignment && assignment !== record.assigneeRole
  const choosingParty = !!attendees.length && !matches.length
  const dirty = (!terminal(record) || blocked) && (hasNote || choosingParty || !!(reason || withdrawal || completion || related) || changedAssignment || decision !== defaultDecision)
  const { busy, error, save } = useIntake(dirty)
  const [initialStatus] = useState(record.status)
  useEffect(() => { if (!blocked && record.status !== initialStatus) heading.current?.focus() }, [record.status, initialStatus, blocked])

  useEffect(() => {
    if (created && record.formType === 'event-registration') {
      bookingReceipt.current?.focus({preventScroll:true})
      bookingReceipt.current?.scrollIntoView({block:'center'})
    }
  },[created,record.formType])

  function otherDraft(present: boolean) {
    return !present || window.confirm('This will discard other unsaved changes on this request. Continue?')
  }
  async function decide() {
    if (blocked || !otherDraft(changedAssignment || !!withdrawal || (decision !== 'approve' && hasNote))) return
    if (await save('workflows.review', { id, decision, reason, expectedHistoryLength }, checkpoint.conflict)) {
      setAssignment(null)
      setReason('')
      setDecision(defaultDecision)
      setWithdrawal('')
    }
  }
  async function addNote() {
    if (await save('workflows.note', { id, notes: notes[visibility], visibility })) {
      setNotes(current => ({ ...current, [visibility]: '' }))
      setVisibility(manager ? 'staff' : 'requester')
    }
  }
  async function createApplication() {
    const result = await save('ministries.apply', { ministryId: record.data.ministryId, personId: record.personId, availability: record.data.availability })
    if (result?.record) { link(result.record.id); setCreated(result.record.id) }
  }
  async function register(party: Record<string,unknown>) {
    if (blocked || !approved || !manager || !access || matches.length) return
    const result = await save('events.register', { ...party, intakeId:id, expectedHistoryLength }, reason => {
      if (checkpoint.conflict(reason)) return true
      if (reason instanceof ChmsError && [400,409].includes(reason.status)) void refresh().catch(() => {})
      return false
    })
    if (result?.record && !result.record.requiresParticipantReview && result.record.status !== 'cancelled') {
      setAttendees([])
      link(result.record.id)
      setCreated(result.record.id)
    }
  }
  const eventRequest = record.formType === 'event-registration' && record.data.eventId && Number.isSafeInteger(record.data.attendees)
  const booking = eventRequest ? matches.find(row => row.id === related) : undefined
  const missingParty = eventRequest && !!related && !booking
  const drafts: [string, string][] = [
    [inquiry ? 'Office reply' : 'Review reason', reason], ['Completion notes', completion],
    ['Private staff note', notes.staff], ['Requester-visible note', notes.requester], ['Withdrawal reason', withdrawal],
  ]
  return <>
    <section className="iq-overview" tabIndex={-1} ref={heading} aria-label="Request overview">
      <div className="iq-row">
        <div><small>{id} · {formatParishDate(record.createdAt, state.settings.timezone)}</small><h2>{record.formTitle}</h2></div>
        <StatusBadge value={record.status}/>
      </div>
      <div className="iq-person">
        <div><small>Request for</small><strong><PersonName id={record.personId}/></strong></div>
        {record.personId !== record.requesterPersonId && <div><small>Submitted by</small><strong><PersonName id={record.requesterPersonId}/></strong></div>}
        <div><small>Assigned staff role</small><strong>{roleLabel(record.assigneeRole)}</strong></div>
        <div><small>{terminal(record) ? 'Outcome' : 'Next step'}</small>{manager || terminal(record)
          ? <button type="button" className="iq-jump" onClick={jumpToStep}>{nextAction(context,record)} <span aria-hidden="true">↓</span></button>
          : <strong>{nextAction(context,record)}</strong>}</div>
      </div>
      {requester && <div className="iq-linked"><Link href="/my-parish/requests">My parish requests →</Link></div>}
      {record.reviewDecision && <div className="iq-result iq-target" tabIndex={-1} ref={reply} data-private={privateIntake(record)}><strong>{record.reviewDecision === 'answer' ? 'Parish office reply' : record.reviewDecision === 'approve' ? 'Intake review approved' : 'Intake review rejected'}</strong>
        <p>{record.reviewReason}</p></div>}
      {requester && <ReadRequestUpdates record={record} jump={() => {
        activity.current?.focus({preventScroll:true})
        activity.current?.scrollIntoView({block:'start'})
      }}/>}
      {record.relatedRecordId && <div className="iq-row iq-linked">
        <span>Linked record · <strong>{record.relatedRecordId}</strong></span>
        {family && can(context, 'people.directory') ? <Link href={'/people/' + encodeURIComponent(record.relatedRecordId)}>Open family profile</Link> :
          access && <Link href={handoff.href}>{handoff.label}</Link>}
      </div>}
    </section>
    {error && <Notice tone="danger">{error}</Notice>}
    <div className="iq-details" data-private={privateIntake(record)} data-closed={terminal(record)} data-approved={approved}>
      <div className="iq-answers-column">
        <div className="iq-target" tabIndex={-1} ref={answers} role="region" aria-label="Submitted answers">
          <Answers record={record} next={firstReview ? () => focusStep(actions.current) : undefined}/>
        </div>
        {manager && review && assign && <Panel title="Staff assignment">
          <div ref={assignmentSection} className="iq-target" tabIndex={-1}><form onSubmit={async event => {
            event.preventDefault()
            if (!blocked && await save('workflows.assign', { id, assigneeRole: assignment })) setAssignment(null)
          }}>
            {outdated && <Notice>The previous assignment no longer has access. Choose an authorized reviewer.</Notice>}
            <Field label="Assign staff role" kind="select" required value={assignment} options={[
              ...(outdated ? [{ value:'',label:'Choose a reviewer' }] : []), ...assignees.map(value => ({ value, label:roleLabel(value) }))]}
              onChange={event => setAssignment(event.target.value)} disabled={busy || blocked}/>
            {record.status === 'in_review' && <small>Saving changes the status from In review to Assigned.</small>}
            <Button type="submit" tone="secondary" busy={busy} disabled={blocked}>Save assignment</Button>
          </form></div>
        </Panel>}
      </div>
      <div className="iq-action-column iq-target" ref={actions} tabIndex={-1}>
        {manager && !terminal(record) && <ReviewActivity review={checkpoint} drafts={drafts} onAccept={() => {
          requestAnimationFrame(() => actions.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus())
        }}/>}
        {manager && approved && !blocked && reason && <details className="iq-review-activity">
          <summary>Unsubmitted review draft</summary>
          <p>{reason}</p>
          <Button tone="quiet" onClick={() => { setReason(''); setDecision(defaultDecision) }}>Discard this draft</Button>
        </details>}
        {manager && review && <Panel title={inquiry ? 'Answer the question' : 'Review outcome'}>
          {independent ? <p>Another authorized staff member must review this sensitive request. Assign it to a different reviewer.</p> :
          <form onSubmit={event => { event.preventDefault(); void decide() }}>
            <fieldset disabled={busy || blocked}>
              {record.status !== 'in_review' && <div className="iq-start">
                <p>Need more time? Start a review to let the requester know. You can also record a decision now.</p>
                <Button tone="secondary" onClick={() => void save('workflows.startReview', { id })}>Start review</Button>
              </div>}
              <Field label="Intake decision" kind="select" value={decision} required onChange={event => setDecision(event.target.value)}
                options={[...(inquiry ? [{value:'answer',label:'Reply and close'}] : []),
                  { value:'approve', label:inquiry ? 'Keep open for follow-up' : 'Approve intake review' }, { value:'reject', label:'Reject request' }]}/>
              <Field label={decision === 'answer' ? 'Reply visible to requester' : 'Reason visible to requester'} kind="textarea" rows={3} required maxLength={2000} value={reason}
                onChange={event => setReason(event.target.value)}
                help={decision === 'answer' ? 'Your reply closes this question and appears in My Parish. No live message is sent.' :
                  decision === 'reject' ? 'Rejection closes this request. Explain the decision to the requester.' :
                  maintenance ? 'Explain what the parish will check next. Approval does not create a repair task.' :
                  inquiry ? 'Let the requester know what happens next.' : 'Explain the next step. Any registration, payment or clergy approval happens separately.'}/>
              <Button tone={decision === 'reject' ? 'danger' : 'primary'} type="submit" busy={busy}>{decision === 'answer' ? 'Reply and close' : 'Record review decision'}</Button>
            </fieldset>
          </form>}
        </Panel>}
        {!manager && review && <Panel title={inquiry ? 'Waiting for the parish office' : 'Awaiting review'}><p>{inquiry ? 'Your question is with the parish office.' : 'The parish will review the submitted answers.'} Follow the timeline for updates{requester ? ' or add a note below.' : '.'}</p></Panel>}
        {approved && family && <Panel title="Welcome the household">
          {manager && access && !blocked ? <><p>Check the family profile, add any relatives and choose a first follow-up.</p>
            <Link href={handoff.href} className="iq-primary">Review this household →</Link></> :
            <p>The office can now review the household and complete registration.</p>}
        </Panel>}
        {approved && maintenance && !manager && <Panel title="Awaiting maintenance follow-up">
          <p>The parish has reviewed this report. Updates appear here.{requester && ' You can add a note below.'}</p>
        </Panel>}
        {approved && !family && (!maintenance || manager) && <Panel title={maintenance ? 'Maintenance follow-up' : 'Next action and completion'}>
          {maintenance && (repair ? <>
            {repair.detail && <p><strong>{repair.detail}</strong></p>}
            {!blocked && <Link className="iq-primary" href={handoff.href}>{handoff.label}<span aria-hidden="true"> →</span></Link>}
            <p>Check for an existing task under your separate Operations demo profile, then return here to update the requester.</p>
          </> : <p>Ask the Operations coordinator to confirm the repair plan before you close this request.</p>)}
          <p>{handoff.authority}</p>
          {!created && !!matches.length && <p className="iq-success">{matches.length === 1 ? 'One matching record is available.' : matches.length + ' matching records are available.'} Check the record before linking it below.</p>}
          {manager && access && eventRequest && <EventIntake record={record} matches={matches} others={attendees}
            blocked={blocked || !!missingParty} choose={setAttendees} register={party => void register(party)}/>}
          {manager && access && record.formType === 'volunteer' && record.data.ministryId && record.data.availability && !matches.length && !related &&
            <Button busy={busy} disabled={blocked} onClick={() => void createApplication()}>Create ministry application from this intake</Button>}
          {access && !inquiry && !maintenance && <p><Link href={handoff.href}>{handoff.label} →</Link></p>}
          {manager && !access && !maintenance && <p>Coordinate this action with the responsible staff. You can close the intake once follow-up is documented.</p>}
          {created && related === created && !missingParty && <p role="status" className="iq-success" ref={bookingReceipt} tabIndex={-1}>
            {booking ? 'Booking ' + label(booking.status).toLowerCase() + ' · ' : 'Created '}{created}. Add completion notes to finish the intake.
          </p>}
          {missingParty && <Notice tone="warning">The selected booking needs review. Check the event roster or clear the link to close intake only.</Notice>}
          {manager && <form onSubmit={event => {
            event.preventDefault()
            if (blocked || missingParty) return
            if (choosingParty ? !window.confirm('Close this request without registering the selected attendees? Unsaved notes will also be discarded.') : !otherDraft(hasNote)) return
            void save('workflows.complete', { id, notes: completion, relatedRecordId: related, expectedHistoryLength }, checkpoint.conflict)
          }}>
            <fieldset disabled={busy || blocked}>
              {handoff.collection && access && <Field label={'Related ' + handoff.collection + ' record (optional)'} kind="select" value={related} onChange={event => link(event.target.value)}
                options={[{ value:'', label:'Close intake only · no linked record' }, ...matches.map(row => ({ value: row.id, label: [row.id, row.status].filter(Boolean).join(' · ') })),
                  ...(missingParty ? [{ value:related,label:'Booking needs review',disabled:true }] :
                    !eventRequest && created && !matches.some(item => item.id === created) ? [{ value: created, label: created }] : [])]}
                help="The requester can see the linked record ID."/>}
              <Field label="Completion notes" name="notes" kind="textarea" rows={3} required maxLength={2000} value={completion}
                onChange={event => setCompletion(event.target.value)} help={maintenance ? 'The requester sees this update. Explain the next step and include a confirmed task number only if appropriate.' : 'Visible to the requester. Explain what was done and any remaining steps.'}/>
              <Button type="submit" busy={busy} disabled={!!missingParty}>{maintenance ? 'Close parish request' : 'Complete intake workflow'}</Button>
            </fieldset>
          </form>}
        </Panel>}
        {!terminal(record) && (manager || requester) && <Panel title="Notes and follow-up">
          <form onSubmit={event => { event.preventDefault(); void addNote() }}>
            <fieldset disabled={busy || blocked}>
              {manager && <Field label="Note visibility" kind="select" required value={visibility} onChange={event => setVisibility(event.target.value as 'staff' | 'requester')}
                options={[{ value:'staff', label:'Private — authorized staff only' }, { value:'requester', label:'Visible to requester and authorized staff' }]}/>}
              <Field label="Follow-up note" kind="textarea" rows={3} required maxLength={2000} value={notes[visibility]}
                onChange={event => setNotes({ ...notes, [visibility]: event.target.value })} help={!manager ? 'You and authorized parish staff can see this note.' : visibility === 'staff' ? 'Only authorized staff can see this note.' : 'The requester and authorized staff can see this note.'}/>
              {!!notes[visibility === 'staff' ? 'requester' : 'staff'] && <p className="iq-other">A separate {visibility === 'staff' ? 'requester' : 'private staff'} draft is waiting. Switch visibility to return to it.</p>}
              <Button type="submit" tone="secondary" busy={busy}>{manager ? 'Add persistent note' : 'Add a note'}</Button>
            </fieldset>
          </form>
        </Panel>}
        {requester && review && <details className="iq-withdraw">
          <summary>Withdraw your request</summary>
          <form onSubmit={event => {
            event.preventDefault()
            if (otherDraft(hasNote || !!reason || changedAssignment)) void save('workflows.cancel', { id, reason: withdrawal })
          }}>
            <Field label="Withdrawal reason" kind="textarea" value={withdrawal} required maxLength={2000} disabled={busy} onChange={event => setWithdrawal(event.target.value)} help="Withdrawal closes this request."/>
            <Button type="submit" tone="danger" busy={busy}>Withdraw request</Button>
          </form>
        </details>}
      </div>
      <div className="iq-activity iq-target" ref={activity} tabIndex={-1}>
        {manager && terminal(record) && blocked && <ReviewActivity review={checkpoint} drafts={drafts}/>}
        <History record={record} staff={staff}/>
      </div>
    </div>
  </>
}
