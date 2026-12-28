import { useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { can, ChmsError, type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice } from '../ui'
import { focusTarget } from '../worship/RequestDraft'
import { removalReasons, type MemorialConnection } from './memorial-connection'
import { readableDate } from './remembrance'
import { memorialSubject } from './scheduled-visits'
import { useSources } from './useSources'

const guidance: Record<MemorialConnection,string> = {
  linked:'OM Cemetery has a confirmed sample placement for this profile.',
  check_household:'The linked profile no longer matches this request’s household or service date. It stays off the visit sheet.',
  check_placement:'Check the placement in OM Cemetery. This profile stays off the visit sheet until the location is confirmed.',
  no_placement:'No grave is confirmed for this profile. The memorial can stay connected without a cemetery visit.',
}

function reviewedDate(request:ChmsRow) {
  try {
    return (request.scheduleDate ? 'confirmed' : 'requested')+' date of '+readableDate(request.scheduleDate || request.requestedDate)
  } catch { return 'service details' }
}

// A new source read always unmounts this review. Confirmation cannot follow
// another household, a stale ceremony date or a corrected placement.
function VerifiedConnection({request, connection, reviewKey, reload}:{
  request:ChmsRow; connection:MemorialConnection; reviewKey?:string; reload:() => Promise<void>
}) {
  const {state, context, busy, command} = useChms()
  const person = memorialSubject(state,context)(request)
  const priest = context.role === 'priest' && can(context,'worship.clergy') && !!reviewKey
  const [open,show] = useState(false)
  const [reason,choose] = useState('')
  const [checked,check] = useState(false)
  const [problem,report] = useState<'stale'|'uncertain'>()
  const [key] = useState(requestId)
  const pending = useRef(false)
  const region = useRef<HTMLDivElement>(null)
  const review = (value:boolean) => {
    choose('');check(false);show(value)
    requestAnimationFrame(() => focusTarget(region.current?.querySelector(value ? 'select' : 'button')))
  }
  const remove = async () => {
    if (!priest || !checked || !reason || pending.current || busy || problem === 'stale' || document.hidden) return
    pending.current = true
    const detail = region.current?.closest('.worship-detail')
    try {
      await command('orthodox.disconnectMemorial',{
        id:request.id,reason,expectedRevision:state.revision,expectedHistoryLength:request.history?.length ?? 0,reviewKey,
      },key)
      requestAnimationFrame(() => focusTarget(detail?.querySelector('.rem-connect h2')))
    } catch (error) {
      report(error instanceof ChmsError ? 'stale' : 'uncertain')
      requestAnimationFrame(() => focusTarget(region.current))
    } finally { pending.current = false }
  }
  if (problem || !!person !== (connection !== 'check_household')) return <div ref={region}>
    {problem === 'uncertain' ? <Notice tone="warning"
      action={<Button tone="secondary" disabled={busy} onClick={remove}>Retry removal</Button>}>
      We couldn’t confirm whether the connection was removed. Retry to check the same change.
    </Notice> : <Notice tone="warning" action={<Button tone="secondary" disabled={busy} onClick={reload}>Refresh request</Button>}>
      The connection needs a fresh review. Check the latest request before continuing.
    </Notice>}
  </div>
  return <>
    {person && <Link href={'/remembrance/'+encodeURIComponent(person.id)}>Remembrance for {nameOf(person)} →</Link>}
    <p>{guidance[connection]}</p>
    {priest ? <div ref={region} className="rem-correction">
      {!open ? <Button tone="secondary" disabled={busy} onClick={() => review(true)}>Review connection</Button> :
        <form autoComplete="off" onSubmit={event => {event.preventDefault();void remove()}}>
          <h3>Remove this profile connection?</h3>
          <p>Use this for an incorrect or uncertain identity. A missing grave alone needs no change.</p>
          <Field kind="select" label="Reason for removal" required disabled={busy}
            help="The reason stays in the priest’s review history." value={reason} placeholder="Choose a reason"
            options={[...removalReasons]} onChange={event => {choose(event.target.value);check(false)}}/>
          <div className="rem-connect-confirm">
            <label><input type="checkbox" required disabled={busy || !reason} checked={checked}
              onChange={event => check(event.target.checked)}/>
              I checked the names and {reviewedDate(request)}. Keep the service unchanged.</label>
          </div>
          <p>The request will stay off visit sheets until reconnected. OM Records and OM Cemetery stay unchanged.</p>
          <div className="rem-correction-actions">
            <Button tone="danger" type="submit" disabled={busy || !checked || !reason} busy={pending.current}>Remove connection</Button>
            <Button tone="quiet" disabled={busy} onClick={() => review(false)}>Keep connection</Button>
          </div>
        </form>}
    </div> : <p>If the identity is incorrect, ask the priest to review this connection.</p>}
  </>
}

export function LinkedMemorial({request}:{request:ChmsRow}) {
  const {busy} = useChms()
  const {connection,error,reviewKey,reload} = useSources({requestId:request.id})
  if (error) return <Notice tone="warning" action={<Button tone="secondary" disabled={busy} onClick={reload}>Refresh request</Button>}>{error}</Notice>
  if (!connection) return <p role="status">Checking this memorial connection…</p>
  return <VerifiedConnection key={reviewKey ?? connection} request={request} connection={connection} reviewKey={reviewKey} reload={reload}/>
}
