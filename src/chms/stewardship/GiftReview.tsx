import { useEffect, useRef } from 'react'
import { useChms } from '../api'
import { DEMO_DATE, type ChmsRow, usd } from '../core'
import { Button, Field, nameOf, Notice } from '../ui'
import { dayText } from '../modules/event-calendar'
import { giftChanged } from './deposit'

const recordedOn = (day:string) => dayText(day,{month:'short',day:'numeric',year:'numeric'})
export const methodName = (method:string) => method === 'cash' ? 'Cash' : method === 'check' ? 'Check' : 'Online simulation'
export function useDonorName() {
  const {state:{collections}} = useChms()
  return (row:ChmsRow) => {
    const name = row.personId ? collections.people.find(person => person.id === row.personId)
      : collections.households.find(home => home.id === row.householdId)
    if (name) return nameOf(name)
    return row.personId || row.householdId ? 'Protected parish identity' : 'Anonymous'
  }
}

type ReasonProps = {
  original:ChmsRow; reason:string; date:string
  setReason:(value:string)=>void; setDate:(value:string)=>void
}
export function GiftReason({original,reason,date,setReason,setDate}:ReasonProps) {
  return <fieldset className="cashier-fields gift-reason">
    <Field label="Reason" kind="textarea" rows={2} required maxLength={1000} value={reason}
      autoComplete="off" onChange={event => setReason(event.target.value)} help="Visible to staff who can read giving records."/>
    <Field label={original.status === 'posted' ? 'Reversal date' : 'Void date'} type="date"
      min={original.date} max={DEMO_DATE} required value={date} onChange={event => setDate(event.target.value)}/>
  </fieldset>
}

export function ReceiptError({error,onReload}:{error:string;onReload:()=>void}) {
  const {busy,refresh} = useChms()
  if (!error) return null
  const reload = async () => {
    try { await refresh(); onReload() }
    catch { /* The provider shows its read error. Keep the review open. */ }
  }
  return <Notice tone="danger" action={error.includes(giftChanged) &&
    <Button busy={busy} tone="secondary" onClick={reload}>Review latest receipt</Button>}>{error}</Notice>
}

type Summary = {
  amountCents:number; date:string; method:string; donor:string; fundId:string
  eventId?:string; campaignId?:string; memorialName?:string; memo?:string; batch?:string
}
function Comparison({title,record}:{title:string;record:Summary}) {
  const {state:{collections}} = useChms()
  const fund = collections.funds.find(row => row.id === record.fundId)
  const event = collections.events.find(row => row.id === record.eventId)
  const campaign = collections.campaigns.find(row => row.id === record.campaignId)
  return <section>
    <h3>{title}</h3>
    <strong>{usd(record.amountCents)}</strong>
    <b>{record.donor}</b>
    <span>{recordedOn(record.date)} · {methodName(record.method)}</span>
    <span>{fund?.name || 'Fund unavailable'}</span>
    {campaign && <span>{nameOf(campaign)}</span>}
    {record.batch && <span>{record.batch}</span>}
    {event && <span>{nameOf(event)}</span>}
    {record.memorialName && <span>In memory of {record.memorialName}</span>}
    {record.memo && <span>Memo · {record.memo}</span>}
  </section>
}
type ReviewProps = {
  original:ChmsRow; replacement:Summary; newBatch:boolean; date:string; reason:string
  busy:boolean; error:string; edit:()=>void; save:()=>void; close:()=>void
}
export default function GiftReview({original,replacement,newBatch,date,reason,busy,error,edit,save,close}:ReviewProps) {
  const {state:{collections}} = useChms()
  const donor = useDonorName()
  const source = collections.givingBatches.find(batch => batch.id === original.batchId)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus({preventScroll:true})
    title.current?.scrollIntoView({block:'start'})
  },[])
  return <div className="gift-review">
    <h2 tabIndex={-1} ref={title}>Review correction</h2>
    <div className="gift-comparison">
      <Comparison title="Original · will be void" record={{
        amountCents:original.amountCents,date:original.date,method:original.method,donor:donor(original),
        fundId:original.fundId,campaignId:original.campaignId,eventId:original.eventId,
        memorialName:original.memorialName,memo:original.memo,batch:source?.name
      }}/>
      <Comparison title="Replacement · unposted" record={replacement}/>
    </div>
    <p><b>Reason</b> · {reason}</p>
    <Notice tone="warning">
      {original.status === 'posted' ?
        'The original ledger entry stays. A reversal of '+usd(-original.amountCents)+' will be added on '+recordedOn(date)+'. ' :
        'The original receipt will be voided on '+recordedOn(date)+'. '}
      {newBatch && 'A new deposit will open for this correction. '}
      {source && 'Recount the original deposit. '}
      {replacement.batch ? 'Reconcile before posting the replacement.' : 'Post the replacement separately.'}
    </Notice>
    <ReceiptError error={error} onReload={close}/>
    <div className="cashier-buttons">
      <Button busy={busy} onClick={save} disabled={error.includes(giftChanged)}>Save correction</Button>
      <Button tone="secondary" disabled={busy} onClick={edit}>Keep editing</Button>
      <Button tone="quiet" disabled={busy} onClick={close}>Cancel</Button>
    </div>
  </div>
}
