import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, usd, type ChmsRow } from '../core'
import { Button, download, go, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { depositProgress, giftChanged, giftReview } from './deposit'
import { deposits } from './DepositDesk'
import { ledgerPath } from './FinanceDesk'
import GiftEntry, { batchDate, useCashier } from './GiftEntry'
import { GiftReason, methodName, ReceiptError, useDonorName } from './GiftReview'
import './receipt.css'

function VoidGift({gift,close}:{gift:ChmsRow; close:()=>void}) {
  const [reason,setReason] = useState('')
  const [date,setDate] = useState<string>(DEMO_DATE)
  const [confirmed,confirm] = useState(false)
  const donor = useDonorName()
  const {mark,commit,error,busy,abandon} = useCashier(close)
  const heading = useRef<HTMLHeadingElement>(null)
  const posted = gift.status === 'posted'
  const ready = reason.trim() && date >= gift.date && date <= DEMO_DATE && confirmed && !error.includes(giftChanged)
  useEffect(() => {
    heading.current?.focus({preventScroll:true})
    heading.current?.scrollIntoView({block:'start'})
  },[])
  return <Panel className="receipt-void">
    <h2 ref={heading} tabIndex={-1}>Void contribution</h2>
    <div className="cashier-preview">
      <div><strong>{donor(gift)}</strong><small>{gift.receiptNumber} · {batchDate(gift.date)}</small></div>
      <strong>{usd(gift.amountCents)}</strong>
    </div>
    <Notice tone="warning">
      {posted ? 'A '+usd(-gift.amountCents)+' reversal will offset the original ledger entry. ' :
        'The receipt will be marked void and excluded from giving totals. '}
      {gift.batchId && 'Recount this deposit afterward. '}No money is transferred.
    </Notice>
    <form className="chms-form" onSubmit={e => {
      e.preventDefault()
      if (ready) void commit('giving.void',{id:gift.id,review:giftReview(gift),reason:reason.trim(),date})
    }} onChange={mark}>
      <GiftReason original={gift} reason={reason} date={date}
        setReason={next => {setReason(next);confirm(false)}} setDate={next => {setDate(next);confirm(false)}}/>
      <label className="cashier-duplicate">
        <input type="checkbox" checked={confirmed} required disabled={busy} onChange={e => confirm(e.target.checked)}/>
        I verified this receipt and want to void it without a replacement.
      </label>
      <ReceiptError error={error} onReload={close}/>
      <div className="cashier-buttons">
        <Button tone="danger" busy={busy} type="submit" disabled={!ready}>Void with reason</Button>
        <Button tone="quiet" disabled={busy} onClick={() => abandon(close)}>Cancel</Button>
      </div>
    </form>
  </Panel>
}

type Props = {
  gift:ChmsRow; depositOrigin:boolean; close:()=>void
  open:(row:ChmsRow)=>void
}

export default function Receipt({gift,depositOrigin,close,open}:Props) {
  const {state:{collections},busy,context,command} = useChms()
  const donor = useDonorName()
  const [editing,edit] = useState<{action:'correct'|'void';original:ChmsRow}>()
  const focus = useRef<'correct'|'void' | undefined>(undefined)
  const correctButton = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  const manage = can(context,'giving.manage')
  const staff = can(context,'giving.read')
  const batch = collections.givingBatches.find(row => row.id === gift.batchId)
  const original = staff && collections.contributions.find(row => row.id === gift.correctionOfId)
  const replacement = staff && collections.contributions.find(row => row.id === gift.replacementContributionId)
  const fund = collections.funds.find(row => row.id === gift.fundId)
  const campaign = collections.campaigns.find(row => row.id === gift.campaignId)
  const service = collections.events.find(row => row.id === gift.eventId)
  const canPost = !gift.batchId || !!batch && depositProgress(batch,collections.contributions).balanced
  const posting = manage && gift.status === 'recorded'
  const deposit = (id:string) => go(deposits+'/'+encodeURIComponent(id))
  const downloadReceipt = async () => {
    try {
      const {csv} = await command('giving.receipt',{id:gift.id})
      if (csv) download(gift.receiptNumber+'.csv',csv)
    } catch { /* The provider announces the command error. */ }
  }
  const finish = () => { focus.current = editing?.action; edit(undefined) }
  useEffect(() => {
    if (editing || !focus.current) return
    const button = correctButton.current?.querySelector<HTMLButtonElement>('[data-change="'+focus.current+'"]') ??
      back.current?.querySelector<HTMLButtonElement>('button')
    focus.current = undefined
    button?.focus()
  },[editing])
  if (editing && manage) {
    // Freeze what the cashier reviewed, including during a concurrent read.
    const prior = editing.original
    if (JSON.stringify(giftReview(gift)) !== JSON.stringify(giftReview(prior))) {
      return <Notice tone="warning" action={<Button tone="secondary" onClick={finish}>Review latest receipt</Button>}>{giftChanged}</Notice>
    }
    return editing.action === 'correct' ?
      <GiftEntry correction={prior} initial={batch} onCancel={finish} onSave={open}/> :
      <VoidGift gift={prior} close={finish}/>
  }
  const reviewBatch = () => batch && (depositOrigin ? close() : deposit(batch.id))
  return <article className="receipt-work" aria-label="Giving receipt">
    <div className="receipt-back" ref={back}>
      <Button tone="quiet" onClick={close} aria-label="Close detail"><span aria-hidden="true">← </span>Close detail</Button>
      <span>{depositOrigin && batch ? batch.name : 'Gift register'}</span>
    </div>
    <div className="receipt-layout">
      <Panel className="receipt-paper">
        <div className="receipt-id">
          <h2>Contribution <span>{gift.receiptNumber}</span></h2>
          <StatusBadge value={gift.status}/>
        </div>
        <strong>{usd(gift.amountCents)}</strong>
        <h3>{donor(gift)}</h3>
        <p>{batchDate(gift.date)} · {methodName(gift.method)}</p>
        <dl>
          <dt>Fund</dt><dd>{fund?.name || 'Fund unavailable'}</dd>
          {campaign && <><dt>Campaign</dt><dd>{nameOf(campaign)}</dd></>}
          {service && <><dt>Event</dt><dd>{nameOf(service)}</dd></>}
          {batch && manage && <><dt>Deposit</dt><dd>{batch.name}</dd></>}
          {gift.memorialName && <><dt>In memory of</dt><dd>{gift.memorialName}</dd></>}
          {gift.memo && staff && <><dt>Private memo</dt><dd>{gift.memo}</dd></>}
          {gift.voidReason && staff && <><dt>Void reason</dt><dd>{gift.voidReason}</dd></>}
          {gift.correctionReason && staff && <><dt>Correction</dt><dd>{gift.correctionReason}</dd></>}
          {gift.voidDate && <><dt>Voided</dt><dd>{batchDate(gift.voidDate)}</dd></>}
        </dl>
        {gift.method === 'simulated_online' && <small>Simulated online gift · No live payment</small>}
      </Panel>
      <div className="receipt-steps">
        {posting && !canPost && <Notice>Check the deposit count before posting this contribution.</Notice>}
        {posting && canPost && <Button busy={busy} onClick={() => void command('giving.post',{id:gift.id}).catch(() => {})}>Post contribution</Button>}
        {batch && manage && <Button tone={posting && !canPost ? 'primary' : 'secondary'} onClick={reviewBatch}>Open deposit</Button>}
        <Button tone={posting ? 'secondary' : 'primary'} busy={busy} onClick={downloadReceipt}>
          {gift.status === 'void' ? 'Download voided receipt' : 'Download acknowledgment'}
        </Button>
        {original && <Button tone="secondary" onClick={() => open(original)}>View original · {usd(original.amountCents)}</Button>}
        {original && manage && original.batchId && original.batchId !== gift.batchId &&
          collections.givingBatches.some(row => row.id === original.batchId && row.status === 'discrepancy') &&
          <Button tone="secondary" onClick={() => deposit(original.batchId)}>Recount original deposit</Button>}
        {replacement && <Button tone="secondary" onClick={() => open(replacement)}>View replacement · {usd(replacement.amountCents)}</Button>}
        {gift.postedEntryId && can(context,'finance.read') &&
          <Button tone="quiet" onClick={() => go(ledgerPath(gift.postedEntryId))}>View source-linked ledger entry</Button>}
        {manage && gift.status !== 'void' && <div className="receipt-adjust" ref={correctButton}>
          <Button tone="secondary" data-change="correct" disabled={busy} onClick={() => edit({action:'correct',original:gift})}>Correct gift</Button>
          <Button tone="quiet" data-change="void" disabled={busy} onClick={() => edit({action:'void',original:gift})}>Void gift</Button>
        </div>}
      </div>
    </div>
  </article>
}
