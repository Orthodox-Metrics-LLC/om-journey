import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import type { ChmsRow } from '../core'
import { Button, DataTable, Field, Notice, Panel, StatusBadge } from '../ui'
import { formatParishDate } from '../../domain/dates'
import { audienceLabel, audienceOf, channels, eligibleRule, isFuture, isPublicPost, type Audience, type Source } from './desk'
import { useAction, type AudienceCheck } from './actions'

export function Letter({ source, live = false }: { source: Source; live?: boolean }) {
  const { state } = useChms()
  return <article className="cd-letter" data-channel={source.channel} aria-label={live ? 'Message preview' : 'Saved message'}>
    <div className="cd-masthead"><span aria-hidden="true">✦</span>{state.settings.parishName}</div>
    <div className="cd-letter-body" tabIndex={0} role="region" aria-label="Message text">
      <small>{channels[source.channel]}</small>
      <h3>{source.title.trim() || 'Your title'}</h3>
      <p>{source.body.trim() || 'Your message will appear here as you type.'}</p>
    </div>
  </article>
}

export function Reach({ audience, check }: { audience: Audience; check: AudienceCheck }) {
  const { context } = useChms()
  const { current, stale, error, preview, busy } = check
  const [query, search] = useState('')
  const guests = current?.recipients.filter(person => (person.name + ' ' + person.personId).toLowerCase().includes(query.trim().toLowerCase())) || []
  return <div className="cd-reach">
    <p>{eligibleRule(audience.channel)} Only people listed as active, visitors or catechumens qualify.</p>
    {isPublicPost(audience) && <p className="cd-public"><strong>Public parish post.</strong> Members can read it in My Parish even if excluded from notifications.</p>}
    <Button tone="secondary" busy={busy} disabled={audience.audienceKind !== 'all' && !audience.audienceId}
      onClick={() => { search(''); void preview() }}>Preview eligible audience</Button>
    {error && <Notice tone="danger">{error}</Notice>}
    {stale && <p role="status">Parish records have changed. Check the audience again.</p>}
    {current && <div className="cd-checked">
      <div role="status" className="cd-numbers">
        <div><strong>{current.eligibleCount}</strong>Eligible</div>
        <div><strong>{current.excludedCount}</strong>Excluded</div>
        <div><strong>{current.candidateCount}</strong>Candidates</div>
      </div>
      {current.candidateCount > 0 && <progress aria-label="Eligible recipients" max={current.candidateCount} value={current.eligibleCount} />}
      {!current.eligibleCount ? <p role="status">No eligible recipients. You can save a draft, but simulation needs at least one recipient.</p> :
        <details><summary>Review eligible people ({current.eligibleCount})</summary>
          <Field label="Find a recipient" type="search" value={query} onChange={event => search(event.target.value)}/>
          <DataTable label="Eligible fictional recipients" rows={guests.map(row => ({ id: row.personId, tenantId: context.tenantId, createdAt: '', updatedAt: '', ...row }))}
            columns={[{ key: 'name', label: 'Name' }, { key: 'personId', label: 'Person ID' }]} empty="No people match this search."/>
        </details>}
    </div>}
  </div>
}

interface ReviewProps {
  row: ChmsRow
  check: AudienceCheck
  close: () => void
  copy: () => void
  history: () => void
  fromComposer?: boolean
}

export function Review({ row, check, close, copy, history, fromComposer }: ReviewProps) {
  const { state } = useChms()
  const { busy, error, run, setError } = useAction()
  const [cancelling, cancel] = useState(false)
  const headline = useRef<HTMLDivElement>(null)
  const recheck = useRef<HTMLDivElement>(null)
  const sent = row.status === 'sent'
  const canSend = ['draft', 'scheduled'].includes(row.status)
  const waiting = isFuture(row)
  const scheduled = formatParishDate(row.sendAt, state.settings.timezone)
  const audience = audienceOf(row)
  const read = state.collections.deliveries.filter(delivery => delivery.messageId === row.id && delivery.readAt).length
  useEffect(() => { headline.current?.focus() }, [row.id, row.status])
  useEffect(() => { if (check.current) setError('') }, [check.current,setError])
  useEffect(() => { if (error) recheck.current?.focus() }, [error])
  function confirmSend() {
    if (check.current?.eligibleCount) void run('communications.send',{id:row.id,reviewId:check.current.reviewId}, check.reset)
  }
  return <div className="cd-layout cd-review">
    <Panel>
      <div className="cd-heading" tabIndex={-1} ref={headline}>
        <h2>{sent ? 'Simulation complete' : row.status === 'cancelled' ? 'Campaign cancelled' : row.status === 'scheduled' ? 'Scheduled message' : 'Draft saved'}</h2>
        <StatusBadge value={row.status}/>
      </div>
      <dl className="cd-meta">
        <div><dt>Title</dt><dd>{row.title}</dd></div>
        <div><dt>Channel</dt><dd>{channels[row.channel]}</dd></div>
        <div><dt>Audience</dt><dd>{audienceLabel(state, row)}</dd></div>
        {row.sendAt && <div><dt>Scheduled</dt><dd>{scheduled} · {state.settings.timezone}</dd></div>}
      </dl>
      {sent && <>
        <div className="cd-numbers" role="status">
          <div><strong>{row.recipientCount}</strong>Simulated</div>
          <div><strong>{row.excludedCount}</strong>Excluded</div>
          <div><strong>{read}</strong>Visible reads</div>
        </div>
        {row.reviewedCount > row.recipientCount && <Notice tone="warning">
          {row.reviewedCount - row.recipientCount} fewer than the {row.reviewedCount} reviewed. Only people still in the audience and eligible at confirmation were included.
        </Notice>}
        <p>No live message was sent. History shows the records you can access for this campaign.</p>
        <Button onClick={history}>View delivery history</Button>
      </>}
      {canSend && <>
        {error && !check.current && <div ref={recheck} tabIndex={-1}><Notice tone="danger">{error}</Notice></div>}
        <Reach audience={audience} check={check}/>
        {waiting ? <p className="cd-hint">Queued for {scheduled} parish time. The demo clock is fixed. Future messages wait for an authorized queue run.</p> :
          <p className="cd-hint">{check.current ? 'We recheck eligibility at confirmation. Anyone who no longer qualifies is skipped. New recipients require another preview.' : 'Nothing delivered. Preview the audience to enable simulation.'}</p>}
        {!cancelling ? <div className="cd-buttons">
          <Button busy={busy} disabled={waiting || !check.current?.eligibleCount} onClick={confirmSend}>Confirm SIMULATED send</Button>
          <Button tone="quiet" disabled={busy} onClick={() => cancel(true)}>Cancel unsent</Button>
        </div> : <div className="cd-cancel">
          <p>Cancel this {row.status === 'draft' ? 'draft' : 'scheduled message'}? The original will stay in your campaign history.</p>
          <div className="cd-buttons"><Button tone="danger" busy={busy} onClick={() => void run('communications.cancel', { id: row.id })}>Confirm cancellation</Button>
            <Button tone="secondary" disabled={busy} onClick={() => cancel(false)}>Keep message</Button></div>
        </div>}
      </>}
      {error && (check.current || !canSend) && <Notice tone="danger">{error}</Notice>}
      <footer className="cd-buttons">
        <Button tone="secondary" disabled={busy} onClick={copy}>Reuse message</Button>
        <Button tone="quiet" disabled={busy} onClick={close}>{fromComposer ? 'New message' : 'Close message'}</Button>
      </footer>
      <small>Reuse makes a new copy. Any existing scheduled message stays in the queue until cancelled.</small>
    </Panel>
    <Letter source={{ title: row.title, body: row.body, channel: row.channel }}/>
  </div>
}
