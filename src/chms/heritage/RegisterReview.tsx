import { useEffect, useId, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import type { ChmsRow } from '../core'
import { Button, nameOf } from '../ui'
import { readableDate } from './remembrance'
import { reviewableLink, type RegisterPreview, type ReviewOutcome } from './register'
import type { useReferenceAccess } from './useReferenceAccess'

type ReviewProps = {
  request: ChmsRow
  subject: ChmsRow
  row: ChmsRow
  access: ReturnType<typeof useReferenceAccess>
  draftQuestion: () => void
  resume?: string
}

const eventName = {
  baptism: 'Baptism', reception: 'Reception', chrismation: 'Chrismation',
  baptism_and_chrismation: 'Baptism and chrismation', marriage: 'Marriage',
}
const outcomes = { reviewed: 'Reference reviewed', follow_up: 'Needs clarification' } as const

function profileBirth(value:string) {
  try { return 'Born ' + readableDate(value) } catch { return 'Birth date unavailable' }
}

function Comparison({ subject, card }: { subject: ChmsRow; card: RegisterPreview['card'] }) {
  if (!card) return <p>This link has no sample entry. You can review the reference itself or check the parish register separately.</p>
  return <>
    <div className="rr-compare">
      <div>
        <small>Parish profile</small>
        <strong>{nameOf(subject)}</strong>
        {card.kind !== 'marriage' && <span>{profileBirth(subject.birthDate)}</span>}
      </div>
      <div>
        <small>Fictional register{card.kind === 'marriage' && ' · ' + card.party}</small>
        <strong>{card.name}</strong>
        {card.kind !== 'marriage' && <span>Born {readableDate(card.birthDate)}</span>}
        <span>{eventName[card.kind]} · {readableDate(card.date)}</span>
      </div>
    </div>
    {card.kind === 'marriage' && <p>A name may have changed. A past entry cannot establish current marital status.</p>}
  </>
}

function ReviewCard({ preview, subject, request, close, save, draftQuestion, id }: {
  preview:RegisterPreview; subject:ChmsRow; request:ChmsRow; close:() => void; id:string
  save:(outcome:ReviewOutcome, draft:boolean) => void; draftQuestion:() => void
}) {
  const { busy } = useChms()
  const previous = preview.previous?.outcome
  const [outcome, choose] = useState<ReviewOutcome | undefined>(previous)
  const panel = useRef<HTMLElement>(null)
  const canAsk = ['submitted','triaged'].includes(request.status)
  const draft = outcome === 'follow_up' && canAsk
  const draftOnly = draft && outcome === previous
  let guidance = 'Only the priest sees your choice. This does not approve the request or issue a certificate.'
  if (outcome === 'follow_up') {
    guidance = canAsk ? 'Draft a separate question for the family. Nothing from this review will be copied or sent.' :
      request.status === 'information_requested' ? 'The parish has already requested information. Check the family’s reply before continuing.' :
      'Check privately with the household before continuing. The approved request stays unchanged.'
  }
  useEffect(() => {
    panel.current?.focus({preventScroll:true})
    panel.current?.scrollIntoView({block:'nearest'})
  }, [])
  return <section className="rr-review" id={id} tabIndex={-1} aria-label="Private reference review" ref={panel}
    onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); close() } }}>
    <header>
      <ChmsIcon name="book"/>
      <h4>Review for this request</h4>
      <small>Priest only · Hides in 45 seconds</small>
    </header>
    {request.names?.length > 0 && <p>Names on the request · {request.names.join(', ')}</p>}
    <Comparison subject={subject} card={preview.card}/>
    {previous && <div className="rr-previous">
      <strong>Last review · {outcomes[previous]}</strong>
    </div>}
    <fieldset disabled={busy}>
      <legend>{previous ? 'Change the private review' : 'Private review'}</legend>
      {(Object.keys(outcomes) as ReviewOutcome[]).map(value => <label key={value}>
        <input type="radio" name={id} checked={outcome === value} value={value} onChange={() => choose(value)}/>
        {outcomes[value]}
      </label>)}
    </fieldset>
    <p className="rr-explanation">{guidance}</p>
    <footer>
      <Button tone="quiet" disabled={busy} onClick={close}>Close</Button>
      {draftOnly ? <Button disabled={busy} onClick={draftQuestion}>Draft a question</Button> :
        <Button disabled={busy || !outcome || outcome === previous} onClick={() => outcome && save(outcome, draft)}>
          {draft ? 'Save & draft a question' : 'Save private review'}
        </Button>}
    </footer>
  </section>
}

export default function RegisterReview({ request, subject, row, access, draftQuestion, resume }: ReviewProps) {
  const { command, state, busy, refresh } = useChms()
  const control = useRef<HTMLButtonElement>(null)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const id = useId()
  if (!reviewableLink(row, request)) return null
  const current = access.selected?.id === row.id && access.selected.requestId === request.id ? access.selected : undefined
  const reviewed = row.reviewedFor?.includes(request.id)
  const title = current?.pending ? 'Checking…' : current?.preview ? 'Hide review' : resume ? 'Resume review' : reviewed ? 'Open review' : 'Review'
  const action = current?.pending ? 'Checking' : current?.preview || reviewed ? title + ' of' : 'Review'
  const close = () => {
    access.hide()
    requestAnimationFrame(() => {
      if (!control.current?.isConnected) return
      control.current.focus({preventScroll:!!resume})
      if (resume) control.current.closest('li')?.scrollIntoView({block:'center'})
    })
  }
  async function save(outcome:ReviewOutcome, draft:boolean) {
    if (!current?.preview || pending.current || busy) return
    pending.current = true
    setError('')
    try {
      await command('orthodox.reviewReference', {
        id:row.id, personId:subject.id, requestId:request.id, outcome, expectedRevision:state.revision,
      }, requestId())
      if (draft && control.current?.isConnected && document.visibilityState === 'visible') {
        access.hide()
        draftQuestion()
      } else close()
    } catch (reason) {
      close()
      setError(reason instanceof Error ? reason.message : 'Could not save your review. Refresh and try again.')
    } finally { pending.current = false }
  }
  return <>
    <Button size="sm" tone="secondary" disabled={busy} aria-expanded={!!current?.preview}
      aria-label={resume ? title+' · '+resume : action + ' ' + row.type + ' reference'} aria-controls={current?.preview ? id : undefined}
      icon={reviewed && !current ? <ChmsIcon name="book"/> : undefined}
      onClick={event => {
        control.current = event.currentTarget
        setError('')
        if (current?.pending || current?.preview) close()
        else void access.reveal(row, request)
      }}>{title}</Button>
    {(error || current?.error) && <div className="rr-error" role="alert">
      {error || current?.error}
      <Button size="sm" tone="quiet" onClick={() => {
        close()
        setError('')
        void refresh().catch(() => setError('Could not refresh. Try again.'))
      }}>Refresh view</Button>
    </div>}
    {current?.preview && <ReviewCard preview={current.preview} subject={subject} request={request} close={close}
      id={id} save={save} draftQuestion={() => { access.hide(); draftQuestion() }}/>}
  </>
}
