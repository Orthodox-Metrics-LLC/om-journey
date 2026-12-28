import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError, DEMO_DATE, usd, type CommandResult } from '../core'
import { Button, Field, nameOf, Notice } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import { availableCampaigns, confirmedGiftReceipt, finishGiftAttempt, giftDate, rememberGiftAttempt,
  reviewGiftAttempt, type GiftAttempt, type GiftDraft, type PersonalGiving } from './giving'
import type { GiftReceipt } from './receipt-focus'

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
  profile: PersonalGiving; onClose: () => void; onHistory: (target?: GiftReceipt) => void
}) {
  const { state, context, command, busy, refresh, checkWork, clearNotice } = useChms()
  const [draft, change] = useState<GiftDraft>({ amount: '', fundId: destination?.fundId ?? '', campaignId: destination?.campaignId ?? '', memorialName: '' })
  const [review, setReview] = useState<GiftAttempt>()
  const [separate, setSeparate] = useState(false)
  const [result, setResult] = useState<CommandResult>()
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const sending = useRef<AbortController | null>(null)
  const receipt = review && confirmedGiftReceipt(profile, review, result?.record)
  const needsConsent = review?.matching && !review.retry
  useProtectDraft(!result && !review?.retry && Boolean(draft.amount || draft.memorialName), busy, 'Discard these giving details?')
  useEffect(() => () => sending.current?.abort(), [])
  useEffect(() => {
    if (review && receipt) finishGiftAttempt(refresh, review)
    else if (result) void refresh().catch(() => {})
  }, [result, receipt, review, refresh])
  const funds = profile.funds.filter(fund => fund.status === 'active')
  const selected = funds.find(fund => fund.id === draft.fundId)
  const campaigns = availableCampaigns(state, context, draft.fundId)
  const update = (patch: Partial<GiftDraft>) => { change({ ...draft, ...patch }); setError('') }
  const edit = () => { setReview(undefined); setSeparate(false); setError('') }
  function prepare() {
    if (busy || sending.current) return
    try {
      setReview(reviewGiftAttempt(state, context, refresh, draft, requestId()))
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Check your gift details.') }
  }
  async function confirm() {
    if (!review || sending.current || busy || result || (needsConsent && !separate)) return
    const controller = new AbortController()
    sending.current = controller
    let sent = false
    setChecking(true)
    setError('')
    try {
      // Another tab may have recorded a gift after this review opened.
      const status = await checkWork(controller.signal)
      if (controller.signal.aborted) return
      if (status !== 'current' || (!review.retry && review.revision !== state.revision)) {
        edit()
        setError('Your parish view changed. Review the gift again before recording it.')
        return
      }
      const { payload } = review
      rememberGiftAttempt(refresh, review)
      sent = true
      const response = await command('giving.simulatePayment', payload, payload.paymentKey)
      if (controller.signal.aborted) return
      clearNotice()
      setResult(response)
    } catch (reason) {
      if (controller.signal.aborted) return
      if (!sent) {
        setError('We couldn’t check your current giving history. Please try again.')
        return
      }
      clearNotice()
      if (reason instanceof ChmsError && reason.status < 500) {
        if (!review.retry) finishGiftAttempt(refresh, review)
        edit()
        setError(reason.message)
      } else setReview({ ...review, retry: true })
      void refresh().catch(() => {})
    } finally {
      sending.current = null
      if (!controller.signal.aborted) setChecking(false)
    }
  }
  return <GivingDialog title={receipt ? 'Simulated gift recorded' : result ? 'Check your giving history' :
    review?.retry ? 'Confirm your earlier gift' : review ? 'Review simulated gift' : 'Simulate a gift'} onClose={onClose}>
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
        {result && !receipt ? <Notice tone="warning">We couldn’t verify a current receipt. Check your history or ask the parish office before trying again.</Notice>
          : review.retry && !receipt ? <Notice tone="warning" title="Confirmation was interrupted">
            Retry this same gift. If it was recorded, you’ll get the original receipt.
          </Notice> : <p className="mg-muted">Recorded gifts appear in your annual statement. Only giving staff can post them to the parish ledger.</p>}
        {result ? <footer className="mg-actions"><Button onClick={() => onHistory(
          receipt && result.record ? { id: result.record.id, receipt } : undefined
        )}>See in history</Button></footer> : <>
          {needsConsent && <Notice tone="warning" title="A matching gift appears in your history">
            This amount and destination were already recorded today.
            <label className="mg-duplicate"><input type="checkbox" checked={separate} disabled={busy || checking} onChange={e => setSeparate(e.target.checked)}/>
              I intend to record a separate simulated gift.</label>
          </Notice>}
          {error && <Notice tone="danger">{error}</Notice>}
          <footer className="mg-actions">
            <Button tone="secondary" onClick={edit} disabled={busy || checking}>Edit details</Button>
            <Button busy={busy || checking} disabled={Boolean(needsConsent && !separate)} onClick={() => void confirm()}>
              {review.retry ? 'Retry confirmation' : 'Record simulated gift'}
            </Button>
          </footer>
        </>}
      </>}
    </div>
  </GivingDialog>
}
