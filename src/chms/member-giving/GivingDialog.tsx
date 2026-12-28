import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError, DEMO_DATE, usd } from '../core'
import { Button, Field, nameOf, Notice } from '../ui'
import { availableCampaigns, giftDate, reviewGift, type GiftDraft, type PersonalGiving } from './giving'

export function GivingDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { busy } = useChms()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => {
    const modal = dialog.current!
    const trigger = document.activeElement
    modal.showModal()
    return () => {
      modal.close()
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    dialog.current!.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [title])
  return <dialog className="mg-dialog" aria-labelledby={id} ref={dialog} onCancel={e => {
    e.preventDefault()
    if (!busy) onClose()
  }}>
    <header className="mg-dialog-title">
      <h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>
      <button aria-label="Close" disabled={busy} onClick={onClose} type="button">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg>
      </button>
    </header>
    {children}
  </dialog>
}

export function GiftDialog({ profile, onClose, onHistory, destination }: {
  destination?: Pick<GiftDraft, 'fundId' | 'campaignId'>
  profile: PersonalGiving; onClose: () => void; onHistory: () => void
}) {
  const { state, context, command, busy, refresh, clearNotice } = useChms()
  const [draft, change] = useState<GiftDraft>({ amount: '', fundId: destination?.fundId ?? '', campaignId: destination?.campaignId ?? '', memorialName: '' })
  const [review, setReview] = useState<ReturnType<typeof reviewGift>>()
  const [separate, setSeparate] = useState(false)
  const [receipt, setReceipt] = useState('')
  const [error, setError] = useState('')
  const sending = useRef(false)
  const attempt = useRef<{ signature: string; key: string } | undefined>(undefined)
  const funds = profile.funds.filter(fund => fund.status === 'active')
  const selected = funds.find(fund => fund.id === draft.fundId)
  const campaigns = availableCampaigns(state, context, draft.fundId)
  const update = (patch: Partial<GiftDraft>) => { change({ ...draft, ...patch }); setError('') }
  const edit = () => { setReview(undefined); setSeparate(false); setError('') }
  function prepare() {
    if (busy || sending.current) return
    try {
      // An unchanged retry must replay the original command if its response was lost.
      const signature = JSON.stringify(draft)
      if (attempt.current?.signature !== signature) attempt.current = { signature, key: requestId() }
      setReview(reviewGift(state, context, draft, attempt.current.key))
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Check your gift details.') }
  }
  async function confirm() {
    if (!review || sending.current || busy || receipt || (review.matching && !separate)) return
    sending.current = true
    setError('')
    try {
      const { payload } = review
      const result = await command('giving.simulatePayment', payload, payload.paymentKey)
      clearNotice()
      setReceipt(result.record?.receiptNumber || 'Recorded')
    } catch (reason) {
      if (reason instanceof ChmsError && [403, 409].includes(reason.status)) await refresh().catch(() => {})
      setError(reason instanceof Error ? reason.message : 'The gift simulation could not be confirmed.')
    } finally { sending.current = false }
  }
  return <GivingDialog title={receipt ? 'Simulated gift recorded' : review ? 'Review simulated gift' : 'Simulate a gift'} onClose={onClose}>
    <div className="mg-dialog-body">
      <p className="mg-simulation">Fictional parish · {giftDate(DEMO_DATE)}<br/>
        {receipt ? 'No money was charged.' : 'No money will be charged. Leave out all payment details.'}</p>
      {!review ? <form autoComplete="off" onSubmit={event => { event.preventDefault(); prepare() }}>
        <div className="mg-entry">
          <Field label="Gift amount (USD)" inputMode="decimal" placeholder="0.00" value={draft.amount}
            required onChange={e => update({ amount: e.target.value })} />
          <Field label="Giving fund" kind="select" required placeholder="Choose a fund" value={draft.fundId} help={selected?.restriction}
            options={funds.map(fund => ({ value: fund.id, label: fund.name }))} onChange={e => update({ fundId: e.target.value, campaignId: '' })} />
          {campaigns.length > 0 && <Field label="Optional campaign" kind="select" placeholder="No campaign" value={draft.campaignId}
            options={campaigns.map(row => ({ value: row.id, label: row.name }))} onChange={e => update({ campaignId: e.target.value })} />}
          <Field label="Memorial dedication" placeholder="Name to remember" value={draft.memorialName} required={draft.fundId === 'f003'}
            help={draft.fundId === 'f003' ? 'Required for memorial gifts.' : 'Optional. Use a fictional name.'}
            onChange={e => update({ memorialName: e.target.value })} />
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
        <footer className="mg-actions"><Button tone="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>Review gift</Button></footer>
      </form> : <>
        <p className="mg-review-amount">{usd(review.amountCents)}</p>
        <dl className="mg-lines">
          <div><dt>Donor</dt><dd>{nameOf(profile.person)}</dd></div>
          <div><dt>Fund</dt><dd>{review.fundName}</dd></div>
          {review.campaignName && <div><dt>Campaign</dt><dd>{review.campaignName}</dd></div>}
          {review.payload.memorialName && <div><dt>In memory of</dt><dd>{review.payload.memorialName}</dd></div>}
          {receipt && <div><dt>Receipt</dt><dd>{receipt}</dd></div>}
        </dl>
        <p className="mg-muted">Recorded gifts appear in your annual statement. Only giving staff can post them to the parish ledger.</p>
        {receipt ? <footer className="mg-actions"><Button onClick={onHistory}>See in history</Button></footer> : <>
          {review.matching && <Notice tone="warning" title="A matching gift appears in your history">
            This amount and destination were already recorded today.
            <label className="mg-duplicate"><input type="checkbox" checked={separate} disabled={busy} onChange={e => setSeparate(e.target.checked)}/>
              I intend to record a separate simulated gift.</label>
          </Notice>}
          {error && <Notice tone="danger">{error} Retrying these details uses the same request to avoid duplicates.</Notice>}
          <footer className="mg-actions">
            <Button tone="secondary" onClick={edit} disabled={busy}>Edit details</Button>
            <Button busy={busy} disabled={Boolean(review.matching && !separate)} onClick={() => void confirm()}>Record simulated gift</Button>
          </footer>
        </>}
      </>}
    </div>
  </GivingDialog>
}
