import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { ChmsError, type ChmsRow } from '../core'
import { RefreshWork } from '../home/WorkUpdates'
import { dateLabel, detailLabel, fields } from '../member-family/details'
import { profileVersion } from '../modules/correction-scope'
import { Button, Field, go, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import { useCorrectionCheck } from './useCorrectionCheck'
import './corrections.css'

const list = '/people/corrections'
const requestLabel = (id:string) => id.replace(/^cor0*(\d+)$/,'Request #$1')
const fieldLabel = (key:string) => fields.find(field => field.key === key)?.label ?? 'Photo'

function Value({field,value,requested=false}:{field:string;value:string;requested?:boolean}) {
  if (!value) return <em>{requested ? 'Remove value' : 'Not provided'}</em>
  if (field === 'photoDataUrl') return /^data:image\/(png|jpeg|webp);base64,/.test(value)
    ? <img width="86" height="86" src={value} alt={requested ? 'Requested photo' : 'Profile photo'}/> : <>Photo unavailable</>
  return <>{detailLabel(field,value)}</>
}

function Comparison({request,person}:{request:ChmsRow;person:ChmsRow}) {
  const pending = request.status === 'pending'
  return <div className="pc-compare">{Object.keys(request.changes).map(field => {
    const before = request.before?.[field] ?? ''
    const current = person[field] ?? ''
    return <section key={field}>
      <h3>{fieldLabel(field)}</h3>
      <dl>
        <div><dt>{pending ? 'On file now' : 'At submission'}</dt>
          <dd><Value field={field} value={pending ? current : before}/></dd>
        </div>
        <div><dt>Requested</dt><dd><Value field={field} value={request.changes[field]} requested/></dd></div>
      </dl>
      {pending && current !== before && <p>At submission · <Value field={field} value={before}/></p>}
    </section>
  })}</div>
}

function Decision({id}:{id:string}) {
  const {state,command,busy,clearNotice} = useChms()
  const {status,recheck} = useCorrectionCheck()
  const request = state.collections.corrections.find(row => row.id === id)
  const person = state.collections.people.find(row => row.id === request?.personId)
  const requester = state.collections.people.find(row => row.id === request?.requesterPersonId)
  const version = person ? profileVersion(person) : -1
  const [draft,edit] = useState({decision:'',reason:'',version})
  const [problem,setProblem] = useState('')
  const [retry,setRetry] = useState(false)
  const flight = useRef(false)
  const receipt = useRef<{id:string; input:string} | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const seen = useRef('')
  const pending = request?.status === 'pending'
  const restricted = !!request?.restricted
  const dirty = !!request?.reviewer && pending && !restricted && !!(draft.decision || draft.reason)
  const changed = dirty && draft.version !== version
  useProtectDraft(dirty,dirty && busy,'Leave this correction and discard your review?')
  useEffect(() => {
    if (!pending || restricted || !request?.reviewer) {
      receipt.current = null
      setRetry(false)
      edit({decision:'',reason:'',version})
    }
  },[pending,restricted,request?.reviewer,version])
  useEffect(() => {
    if (status === 'checking') { seen.current = ''; return }
    const stage = status + (request?.status ?? '') + restricted
    const node = problem || changed ? feedback.current : seen.current !== stage ? title.current : null
    if (!node) return
    const frame = requestAnimationFrame(() => {
      seen.current = stage
      node.focus({preventScroll:true})
      node.scrollIntoView({block:'center'})
    })
    return () => cancelAnimationFrame(frame)
  },[status,problem,changed,request?.status,restricted])

  function update(patch:Partial<typeof draft>) {
    edit({...draft,...patch,version})
    setProblem('')
    setRetry(false)
  }
  async function decide() {
    if (busy || flight.current || changed || status !== 'ready' || !request?.reviewer || !pending) return
    if (!restricted && (!draft.decision || !draft.reason.trim() || request.stale && draft.decision === 'approve')) return
    const payload = restricted ? {id,decision:'reject',closeRestricted:true} :
      {id,decision:draft.decision,reason:draft.reason.trim(),expectedProfileVersion:version}
    const input = JSON.stringify(payload)
    if (receipt.current?.input !== input) receipt.current = {input,id:requestId()}
    setProblem('')
    flight.current = true
    try {
      await command('people.reviewCorrection',payload,receipt.current.id)
      clearNotice()
    } catch (error) {
      if (error instanceof ChmsError && [403,404,409].includes(error.status)) {
        setRetry(false)
        setProblem('This correction changed. Check the latest details before continuing.')
        recheck()
      } else if (error instanceof ChmsError && error.status < 500) {
        setRetry(false)
        setProblem(error.message)
      } else {
        setRetry(true)
        setProblem('We couldn’t confirm your decision. Retry the same review to check it safely.')
      }
    } finally { flight.current = false }
  }
  if (status === 'checking') return <p role="status">Checking this correction…</p>
  if (status === 'offline') return <Notice tone="warning" action={<Button onClick={recheck}>Check again</Button>}>We couldn’t verify access to this correction.</Notice>
  if (!request || !restricted && !person) return <h1 tabIndex={-1} ref={title}>This correction is unavailable.</h1>
  return <>
    <div className="pc-meta"><span>{requestLabel(id)} · {dateLabel(request.createdAt)}</span><StatusBadge value={request.status}/></div>
    <h1 ref={title} tabIndex={-1}>{restricted ? (pending ? 'Household access changed' : 'Correction closed') :
      pending ? 'Review changes for ' + nameOf(person) : (request.status === 'approved' ? 'Changes approved' : 'Changes declined') + ' · ' + nameOf(person)}</h1>
    {restricted ? <p>The original profiles and household could not be verified. Details are hidden. No profile changes can be made here.</p> : <>
      <p>{person?.birthDate && 'Born ' + person.birthDate.slice(0,4) + ' · '}Requested by {nameOf(requester)}</p>
      <div className="pc-note"><strong>Reason for the request</strong><p>{request.reason}</p></div>
      {pending && request.stale && <Notice tone="warning">A requested field changed after submission. Decline this request and ask for a fresh one.</Notice>}
      <Comparison request={request} person={person!}/>
      {!pending && <div className="pc-note"><strong>{request.officeOnly ? 'Office response' : 'Response to the family'}</strong><p>{request.reviewReason}</p></div>}
    </>}
    <div tabIndex={-1} ref={feedback}>
      {changed ? <Notice tone="warning" action={<Button tone="secondary" onClick={() => update({decision:''})}>Review current details</Button>}>
        The profile changed while you were reviewing it. Check the latest values above. Your note is still here.
      </Notice> : problem && pending && <Notice tone="warning">{problem}</Notice>}
    </div>
    {pending && (!request.reviewer ? <Notice>Another member of the parish office must review this request.</Notice> :
      restricted ? <Button tone="secondary" busy={busy} onClick={() => void decide()}>Close without changes</Button> :
      <form autoComplete="off" onSubmit={event => {event.preventDefault();void decide()}}>
        <Field kind="select" label="Review decision" value={changed ? '' : draft.decision} required disabled={busy || changed || retry}
          options={[{value:'',label:'Choose decision'},...(!request.stale ? [{value:'approve',label:'Approve changes'}] : []),
            {value:'reject',label:'Decline changes'}]} onChange={e => update({decision:e.target.value})}/>
        <Field kind="textarea" rows={3} label="Review reason" required maxLength={500} disabled={busy || changed || retry}
          help={request.officeOnly ? 'Only parish staff can see this response.' : nameOf(requester) + ' will see your response.'}
          value={draft.reason} onChange={e => update({reason:e.target.value})}/>
        <Button type="submit" busy={busy} disabled={changed || !draft.decision || !draft.reason.trim()}>{retry ? 'Retry review' : 'Commit review decision'}</Button>
      </form>)}
  </>
}

export default function CorrectionReview({path}:{path:string}) {
  const {state} = useChms()
  const rows = state.collections.corrections.slice().reverse()
  const open = rows.filter(row => row.status === 'pending')
  const closed = rows.filter(row => row.status !== 'pending')
  const id = path.startsWith(list + '/') ? path.slice(list.length+1) : ''
  const origin = useRef('')
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (id || !origin.current) return
    const target = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('.pc-item') ?? [])
      .find(button => button.getAttribute('aria-label') === origin.current)
    origin.current = ''
    const node = target?.closest('details:not([open])') ? root.current?.querySelector('h2') : target
    requestAnimationFrame(() => { node?.focus({preventScroll:true}); node?.scrollIntoView({block:'center'}) })
  },[id])
  function item(row:ChmsRow) {
    const person = state.collections.people.find(p => p.id === row.personId)
    const description = 'pc-' + row.id
    return <button type="button" key={row.id} className="pc-item" aria-label={row.id} aria-describedby={description}
      onClick={() => go(list+'/'+encodeURIComponent(row.id),() => { origin.current = row.id; return true })}>
      <span id={description}><strong>{person ? nameOf(person) : 'Household access changed'}</strong>
        <small>{row.restricted ? 'Details hidden' : Object.keys(row.changes).map(fieldLabel).join(' · ')} · {dateLabel(row.createdAt)}</small>
        <small>{row.id}{row.status === 'pending' && (!row.reviewer ? ' · Another reviewer needed' : row.stale ? ' · Profile changed' : '')}</small>
      </span>
      <StatusBadge value={row.status}/><ChmsIcon name="next"/>
    </button>
  }
  return <div className="pc-review" ref={root}>
    {id ? <>
      <Link className="pc-return" href={list}>← All corrections</Link>
      <Panel><Decision key={id} id={id}/></Panel>
    </> : <Panel>
      <div className="pc-top"><h2 tabIndex={-1}>Profile corrections</h2><RefreshWork/></div>
      <p>{open.length ? open.length + ' pending · Choose a request to compare the details.' : 'No corrections are waiting for review.'}</p>
      {open.map(item)}
      {!!closed.length && <details open={!open.length || undefined}><summary>Reviewed corrections ({closed.length})</summary>{closed.map(item)}</details>}
    </Panel>}
  </div>
}
