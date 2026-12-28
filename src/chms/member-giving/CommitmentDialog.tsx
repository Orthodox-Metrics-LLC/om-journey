import { useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError, DEMO_DATE, moneyCents, usd } from '../core'
import { Button, Field, nameOf, Notice } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import { GivingDialog } from './GivingDialog'
import { giftDate } from './giving'
import { installmentWindow, prepareChange, type Action, type Details, type MemberFundsView } from './funds'

const labels = {
  pledge: ['Make a pledge', 'Review pledge', 'Save pledge', 'Pledge saved'],
  plan: ['Create a simulated plan', 'Review plan', 'Save simulated plan', 'Simulated plan saved'],
  installment: ['Simulate an installment', 'Review installment', 'Record installment', 'Simulated installment recorded'],
  cancel: ['', 'Cancel this plan?', 'Confirm cancellation', 'Simulated plan cancelled'],
}

export function CommitmentDialog({ action, view, onClose }: {
  action: Action; view: MemberFundsView; onClose: () => void
}) {
  const { busy, command, refresh, clearNotice } = useChms()
  const [entryTitle, reviewTitle, confirmLabel, successTitle] = labels[action.kind]
  const { current, plans, profile, funds, campaigns } = view
  const plan = 'planId' in action ? plans.find(row => row.id === action.planId) : undefined
  const selecting = action.kind === 'plan'
  const pledge = action.kind === 'pledge' ? current.find(row => row.campaign.id === action.campaignId)?.campaign : undefined
  const period = plan && installmentWindow(plan, view)
  const [draft, setDraft] = useState<Details>(() => ({
    amount: '', fundId: pledge?.fundId ?? plan?.fundId ?? '', campaignId: pledge?.id ?? plan?.campaignId ?? '',
    startDate: DEMO_DATE, endDate: pledge?.endDate ?? '', frequency: 'monthly', memo: '',
    date: period?.max === DEMO_DATE ? DEMO_DATE : '',
  }))
  const [review, setReview] = useState(action.kind === 'cancel')
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [retry, setRetry] = useState(false)
  const update = (fields: Partial<Details>) => { setDirty(true); setDraft({ ...draft, ...fields }); setError('') }
  const fund = funds.find(row => row.id === draft.fundId)
  const campaign = campaigns.find(row => row.id === draft.campaignId)
  const choices = current.filter(row => row.campaign.fundId === draft.fundId)
  const attempt = useRef<{ signature: string; key: string } | undefined>(undefined)
  const sending = useRef(false)
  useProtectDraft(!done && dirty, busy, 'Discard these giving details?')
  const planChanged = 'planId' in action && !done && (!plan || plan.status !== 'active' || plan.simulated !== true)

  function prepare() {
    // Retrying the same confirmation must never create a second plan or gift.
    const signature = JSON.stringify(draft)
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: requestId() }
    const key = attempt.current.key
    return { ...prepareChange(view, action, draft, key), key }
  }
  function preview() {
    if (busy || sending.current) return
    try { prepare(); setError(''); setReview(true) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Check your details.') }
  }
  async function confirm() {
    if (busy || sending.current || !review || done) return
    sending.current = true
    let sent = false
    setError('')
    try {
      const next = prepare()
      sent = true
      const result = await command(next.action, next.payload, next.key)
      clearNotice()
      setDone(result.record?.receiptNumber || successTitle)
    } catch (reason) {
      if (reason instanceof ChmsError && [403, 409].includes(reason.status)) await refresh().catch(() => {})
      const uncertain = sent && (!(reason instanceof ChmsError) || reason.status >= 500)
      setRetry(uncertain)
      setError(uncertain ? 'The parish did not confirm this change. Retry to check without saving it twice.' :
        reason instanceof Error ? reason.message : 'Check your details.')
    } finally { sending.current = false }
  }

  return <GivingDialog title={done ? successTitle : review ? reviewTitle : entryTitle} onClose={() => {
    if (retry && !done) void refresh().catch(() => {})
    onClose()
  }}>
    <div className="mg-dialog-body">
      {planChanged ? <><Notice>This plan has changed. Return to your current plans to review it.</Notice>
        <footer className="mg-actions"><Button onClick={onClose}>Return to plans</Button></footer></> : <>
      <p className="mg-simulation">Fictional parish · {giftDate(DEMO_DATE)}<br/>
        {action.kind === 'cancel' ? 'Earlier gifts stay in your history. No more installments can be recorded on a cancelled plan.' :
          action.kind === 'plan' ? 'You choose each installment. Nothing runs automatically. Leave out payment details.' :
          action.kind === 'pledge' ? 'A pledge records your intention. No payment is scheduled or collected.' :
          'This records one simulated gift. No money is charged.'}</p>
      {!review ? <form autoComplete="off" onSubmit={event => { event.preventDefault(); preview() }}>
        <div className="mg-entry">
          {pledge && <div><strong>{pledge.name}</strong><p className="mg-muted">{fund?.name} · Through {giftDate(pledge.endDate)}</p></div>}
          {plan ? <>
            <div><strong>{usd(plan.amountCents)} · {plan.frequency}</strong>
              <p className="mg-muted">{fund?.name}{campaign && ' · ' + campaign.name}</p></div>
            <Field label="Installment date" type="date" min={period?.min} max={period?.max} value={draft.date} required
              help={period ? 'Choose a date from ' + giftDate(period.min) + ' through ' + giftDate(period.max) + '. One gift per ' +
                (plan.frequency === 'monthly' ? 'calendar month.' : 'seven days from the plan start.') : 'No available dates.'}
              onChange={event => update({ date: event.target.value })}/>
          </> : <>
            <Field label={selecting ? 'Amount per installment (USD)' : 'Pledge amount (USD)'} inputMode="decimal" value={draft.amount}
              placeholder="0.00" required onChange={event => update({ amount: event.target.value })}/>
            {selecting && <>
              <Field label="Frequency" kind="select" required value={draft.frequency}
                options={[{ value: 'monthly', label: 'Monthly' }, { value: 'weekly', label: 'Weekly' }]}
                onChange={event => update({ frequency: event.target.value })}/>
              <Field label="Giving fund" kind="select" required placeholder="Choose a fund" value={draft.fundId}
                options={funds.map(row => ({ value: row.id, label: row.name }))} help={fund?.restriction}
                onChange={event => update({ fundId: event.target.value, campaignId: '', endDate: '' })}/>
              {choices.length > 0 && <Field label="Optional campaign" kind="select" placeholder="No campaign" value={draft.campaignId}
                options={choices.map(({ campaign }) => ({ value: campaign.id, label: campaign.name }))}
                onChange={event => update({ campaignId: event.target.value, endDate: choices.find(row => row.campaign.id === event.target.value)?.campaign.endDate ?? '' })}/>}
            </>}
            <div className="mfund-dates">
              <Field label="Start date" type="date" value={draft.startDate} min={campaign?.startDate} max={campaign?.endDate}
                required onChange={event => update({ startDate: event.target.value })}/>
              <Field label={campaign ? 'End date' : 'End date (optional)'} type="date" value={draft.endDate} min={draft.startDate}
                max={campaign?.endDate} required={!!campaign} onChange={event => update({ endDate: event.target.value })}/>
            </div>
            {selecting && <Field label={fund?.id === 'f003' ? 'Memorial dedication' : 'Dedication (optional)'} value={draft.memo}
              required={fund?.id === 'f003'} maxLength={160} help="Use fictional names only." onChange={event => update({ memo: event.target.value })}/>}
          </>}
          {error && <Notice tone="danger">{error}</Notice>}
        </div>
        <footer className="mg-actions"><Button tone="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !!plan && !period}>{reviewTitle}</Button></footer>
      </form> : <>
        <p className="mg-review-amount">{usd(plan?.amountCents ?? moneyCents(draft.amount.trim().replace(/^\./, '0.')))}</p>
        <dl className="mg-lines">
          <div><dt>Donor</dt><dd>{plan && !plan.personId ? 'Your household' : nameOf(profile.person)}</dd></div>
          <div><dt>Fund</dt><dd>{profile.fundNames.get(draft.fundId) || 'Unavailable'}</dd></div>
          {campaign && <div><dt>Campaign</dt><dd>{campaign.name}</dd></div>}
          {(plan || selecting) && <div><dt>Frequency</dt><dd>{(plan?.frequency ?? draft.frequency) === 'monthly' ? 'Monthly' : 'Weekly'}</dd></div>}
          {action.kind === 'installment' ? <div><dt>Gift date</dt><dd>{giftDate(draft.date)}</dd></div> : <>
            <div><dt>Starts</dt><dd>{giftDate(plan?.startDate ?? draft.startDate)}</dd></div>
            {!!(plan?.endDate || draft.endDate) && <div><dt>Ends</dt><dd>{giftDate(plan?.endDate || draft.endDate)}</dd></div>}
          </>}
          {draft.memo.trim() && <div><dt>Dedication</dt><dd>{draft.memo.trim()}</dd></div>}
          {done && action.kind === 'installment' && <div><dt>Receipt</dt><dd>{done}</dd></div>}
        </dl>
        {error && <Notice tone="danger">{error}</Notice>}
        <footer className="mg-actions">{done ? <Button onClick={onClose}>Done</Button> : <>
          {!retry && (action.kind === 'cancel' ? <Button tone="secondary" onClick={onClose} disabled={busy}>Keep plan</Button> :
            <Button tone="secondary" onClick={() => { setReview(false); setError('') }} disabled={busy}>Edit details</Button>)}
          <Button busy={busy} tone={action.kind === 'cancel' ? 'danger' : 'primary'} onClick={() => void confirm()}>{retry ? 'Retry confirmation' : confirmLabel}</Button>
        </>}</footer>
      </>}
      </>}
    </div>
  </GivingDialog>
}
