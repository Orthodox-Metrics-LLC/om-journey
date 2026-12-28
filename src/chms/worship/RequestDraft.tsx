import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError, type ChmsRow } from '../core'
import { human } from '../home/day'
import { MEMORIAL_CHANGED, RECIPIENT_CHANGED, REQUEST_CHANGED } from '../modules/orthodox'
import { dayText } from '../modules/event-calendar'
import { Button, Field, Notice, Panel } from '../ui'

type RequestAction = 'orthodox.reviewRequest' | 'orthodox.cancelRequest'
type Notes = { notes:string; question?:string; scheduleDate?:string; earlyCloseDate?:string }

export function focusTarget(node?: HTMLElement | null) {
  if (!node) return
  if (!node.matches('input, select, textarea, button, a')) node.tabIndex = -1
  node.focus({preventScroll:true})
  node.scrollIntoView({block:'start'})
}

function activity(request:ChmsRow, latest?:ChmsRow) {
  switch (latest?.decision) {
    case 'request_information': return 'The parish asked the family a question.'
    case 'family_reply': return 'The family answered a question.'
    case 'triage': return 'A reviewer added a new triage note.'
    case 'connect_memorial': return 'The memorial details were updated.'
    case 'disconnect_memorial': return 'The priest removed the profile connection. The service details stayed the same.'
    case 'approve':
    case 'schedule':
      return request.scheduleDate && Number.isFinite(Date.parse(request.scheduleDate + 'T12:00:00Z'))
        ? 'The priest confirmed '+dayText(request.scheduleDate,{month:'long',day:'numeric',year:'numeric'})+'.'
        : 'The priest approved the request.'
    case 'complete': return 'This request was marked complete.'
    case 'cancel': return 'This request was withdrawn.'
    case 'reject': return 'The priest declined this request.'
    default: return 'Current status · '+human(request.status)
  }
}

// Bind the draft to the request the person read, even if the app receives
// a new projection while they type. Only an explicit review moves that point.
export function useRequestDraft<T extends Notes>(
  request: ChmsRow, action: RequestAction, initial: T, stillAllowed: (value:T) => boolean,
) {
  const { command, refresh, busy } = useChms()
  const [draft, write] = useState<{values:T; expected:number}>()
  const [error, fail] = useState('')
  const [conflict, check] = useState<'loading' | 'check' | ''>('')
  const pending = useRef(false)
  const retry = useRef({signature:'',key:''})
  const changeNotice = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLFormElement>(null)
  const count = request.history?.length ?? 0
  const values = draft?.values ?? initial
  const expected = draft?.expected ?? count
  const dirty = !!(values.notes || values.question || values.scheduleDate || values.earlyCloseDate)
  const changed = expected !== count
  const allowed = stillAllowed(values)
  const stale = !!draft && (changed || !!conflict || !allowed)
  const edit = (values:T) => {
    if (stale) return
    fail('')
    write({values,expected})
  }
  const clear = () => {
    write(undefined)
    check('')
    fail('')
    retry.current = {signature:'',key:''}
  }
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
  const seeChanges = () => focusTarget(changeNotice.current)
  const loadLatest = async () => {
    check('loading')
    try { await refresh() }
    catch { /* Keep the original version and allow another read. */ }
    finally {
      check('check')
      requestAnimationFrame(seeChanges)
    }
  }
  const save = async (fields: Record<string,string>) => {
    if (pending.current || busy || stale || !allowed || !draft) return false
    pending.current = true
    fail('')
    const payload = {id:request.id,expectedHistoryLength:expected,...fields}
    try {
      const signature = JSON.stringify(payload)
      if (signature !== retry.current.signature) retry.current = {signature,key:requestId()}
      await command(action,payload,retry.current.key)
      clear()
      return true
    } catch (reason) {
      if (reason instanceof ChmsError && (reason.status === 409 && [REQUEST_CHANGED, RECIPIENT_CHANGED].includes(reason.message) ||
          reason.status === 400 && reason.message === MEMORIAL_CHANGED)) await loadLatest()
      else fail(reason instanceof Error ? reason.message : 'Unable to save your review.')
      return false
    } finally { pending.current = false }
  }
  const resume = () => {
    if (!changed || !allowed) return
    write({values:values.earlyCloseDate ? {...values,earlyCloseDate:''} : values,expected:count})
    check('')
    fail('')
    requestAnimationFrame(() => focusTarget(editor.current?.querySelector('textarea')))
  }
  const discard = () => {
    if (dirty && !window.confirm('Discard this unsaved draft?')) return
    const detail = editor.current?.closest('.worship-detail,.member-withdraw')
    clear()
    requestAnimationFrame(() => focusTarget(editor.current?.querySelector('select, textarea') ?? detail?.querySelector('h2')))
  }
  const waiting = conflict === 'loading'
  const latest = request.history?.at(-1)
  const warning = stale && <div className="wr-change" role="alert" ref={changeNotice} tabIndex={-1}>
    <strong>This request changed</strong>
    {waiting ? <p>Getting the latest activity…</p> : !changed && !allowed ?
      <p>{request.memorialReviewRequired ? 'Review the memorial connection in Remembrance.' : 'The applicant’s household needs review.'} Your draft is still here. Nothing was sent.</p> : !changed ?
      <><p>We couldn’t verify the latest activity. Your draft is still here.</p>
        <Button tone="secondary" onClick={loadLatest}>Refresh request</Button></> :
      <>
        <p>{activity(request,latest)}</p>
        {latest?.notes && action === 'orthodox.reviewRequest' && <div className="wr-change-note">
          <strong>{latest.decision === 'cancel' ? 'Withdrawal reason' :
            ['triage','request_information'].includes(latest.decision) ? 'Staff note' : 'Priest-only note'}</strong>
          <p>{latest.notes}</p>
        </div>}
        {request.correspondence?.length > 0 && (count - expected > 1 || ['request_information','family_reply'].includes(latest?.decision)) && <button className="wr-back" type="button" onClick={() =>
          focusTarget(editor.current?.closest('.worship-detail,.member-withdraw')?.querySelector('.family-reply li:last-child'))}>
          Read the latest message
        </button>}
        <p>{allowed ? 'Compare the update with your draft. You can edit before saving.' :
          'This action is no longer available. You can still read or copy your draft.'}</p>
        {allowed && <Button tone="secondary" onClick={resume}>Continue with my draft</Button>}
      </>}
    {!waiting && <Button tone="quiet" onClick={discard}>Discard draft</Button>}
  </div>
  return {values,edit,editor,busy,dirty,save,stale,warning,error,seeChanges}
}

export function Withdrawal({request,closed,standalone=false}:{request:ChmsRow; closed:boolean; standalone?:boolean}) {
  const {values,edit,editor,busy,dirty,save,stale,warning,error,seeChanges} = useRequestDraft(
    request,'orthodox.cancelRequest',{notes:''},() => !closed,
  )
  const disclosure = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if (stale && disclosure.current) disclosure.current.open = true },[stale])
  if (closed && !dirty) return null
  const form = <Panel title={standalone ? 'Withdraw request' : 'Withdrawal'}>
      <p className="chms-inline-note">Cancellation closes this request and retains its history. It does not change an external appointment.</p>
      <form ref={editor} className="chms-form wr-editor" onSubmit={async event => {
        event.preventDefault()
        const detail = editor.current?.closest('.worship-detail,.member-withdraw')
        if (await save(values)) requestAnimationFrame(() => focusTarget(detail?.querySelector('h2')))
      }}>
        {warning}
        <Field kind="textarea" label="Cancellation reason" value={values.notes} maxLength={1000} autoComplete="off"
          required disabled={busy} readOnly={stale} onChange={event => edit({notes:event.target.value})}/>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="chms-form-actions">
          {stale ? <Button tone="secondary" onClick={seeChanges}>Review changes</Button> :
            <Button type="submit" busy={busy}>Cancel request, retain history</Button>}
        </div>
      </form>
    </Panel>
  return standalone ? <section className="worship-withdraw">{form}</section> : <details className="worship-withdraw" ref={disclosure}>
    <summary>Withdraw request</summary>
    {form}
  </details>
}
