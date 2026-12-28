import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { decimal, DEMO_DATE, moneyCents, type ChmsRow } from '../core'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { Button, Field, nameOf, Notice, Panel, usd } from '../ui'
import GiftReview, { GiftReason, methodName } from './GiftReview'
import { giftReview, designationOptions, openForGifts, serviceOnDate } from './deposit'

export const batchDate = (day:string) => dayText(day,{month:'short', day:'numeric', year:'numeric'})
export const choice = (value:string,label:string) => ({value,label})
export const option = (row:ChmsRow) => choice(row.id,nameOf(row))
const types = ['Person','Household','Anonymous'] as const
const editable = (amount:string) => {
  try {return moneyCents(amount.trim())} catch {return 0}
}

// A lost response must be safe to retry, even for two otherwise identical offerings.
export function useCashier(save:(record:ChmsRow)=>void) {
  const {command,busy} = useChms()
  const [error,problem] = useState('')
  const receipt = useRef({signature:'',id:''})
  const processing = useRef(false)
  const dirty = useRef(false)
  const mark = () => {dirty.current = true; problem('')}
  useEffect(() => {
    const leaving = (event:Event) => {
      if (!event.defaultPrevented && (processing.current || (dirty.current && !window.confirm('Discard this unfinished entry?')))) event.preventDefault()
    }
    const unloading = (event:BeforeUnloadEvent) => {
      if (processing.current || dirty.current) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('omj:before-route',leaving)
    window.addEventListener('beforeunload',unloading)
    return () => {
      window.removeEventListener('omj:before-route',leaving)
      window.removeEventListener('beforeunload',unloading)
    }
  },[])
  const commit = async (action:string,payload:Record<string,unknown>) => {
    if (busy || processing.current) return
    processing.current = true
    problem('')
    const signature = JSON.stringify([action,payload])
    try {
      if (receipt.current.signature !== signature) receipt.current = {signature,id:requestId()}
      const result = await command(action,payload,receipt.current.id)
      dirty.current = false
      processing.current = false
      receipt.current = {signature:'',id:''}
      save(result.record!)
    } catch (reason) {
      problem(reason instanceof Error ? reason.message : 'Could not save. Try this entry again.')
    } finally { processing.current = false }
  }
  const abandon = (done:()=>void) => {
    if (!processing.current && (!dirty.current || window.confirm('Discard this unfinished entry?'))) {
      dirty.current = false
      done()
    }
  }
  return {busy,mark,error,commit,abandon}
}

type EntryProps = {onSave:(record:ChmsRow)=>void; onCancel:()=>void}

export function NewDeposit({onSave,onCancel}:EntryProps) {
  const {state} = useChms()
  const {busy,mark,commit,error} = useCashier(onSave)
  const [date, setDate] = useState(DEMO_DATE)
  const [method, setMethod] = useState('cash')
  const [eventId, service] = useState('')
  const [name, setName] = useState('')
  const events = state.collections.events.filter(event => serviceOnDate(event,date,state.settings.timezone))
  const chosen = events.find(event => event.id === eventId)
  const existing = state.collections.givingBatches.filter(batch => openForGifts(batch) && batch.date === date && batch.method === method)
  return <Panel title="New deposit" className="cashier">
    <form className="chms-form" onChange={mark} onSubmit={event => {
      event.preventDefault()
      void commit('giving.openBatch',{name:name.trim(),date,method,eventId})
    }}>
      <fieldset disabled={busy} className="cashier-fields">
        <Field label="Gift / expense date" type="date" value={date} required max={DEMO_DATE} onChange={e => {setDate(e.target.value); service('')}}/>
        <Field label="Batch method" required kind="select" value={method} options={[choice('cash','Cash'),choice('check','Check')]} onChange={e => setMethod(e.target.value)}/>
        <Field label="Sunday service (optional)" kind="select" options={[choice('',events.length ? 'No linked service' : 'No services on this date'),...events.map(option)]}
          value={eventId} onChange={e => service(e.target.value)}/>
        <Field label="Batch name" value={name} required maxLength={160} placeholder={chosen ? nameOf(chosen) : 'Sunday offering'} onChange={e => setName(e.target.value)}/>
      </fieldset>
      {chosen && <p>New gifts in this deposit will be linked to {nameOf(chosen)}.</p>}
      {existing.length > 0 && <Notice>Already open for this date and method — {existing.map(row => row.name).join(', ')}. Continue only for a separate deposit.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="cashier-buttons"><Button type="submit" busy={busy} disabled={!name.trim()}>Open batch</Button><Button tone="quiet" disabled={busy} onClick={onCancel}>Cancel</Button></div>
    </form>
  </Panel>
}

type GiftProps = EntryProps & {
  initial?:ChmsRow; onlineDemo?:boolean
} & ({ correction:ChmsRow; open?:never } | {correction?:never; open:()=>void})

export default function GiftEntry({initial,onlineDemo,onSave,onCancel,open,correction}:GiftProps) {
  const {state:{collections}} = useChms()
  const {busy,mark,commit,error,abandon} = useCashier(onSave)
  const [batchId,setBatch] = useState<string>(initial && openForGifts(initial) ? initial.id : onlineDemo ? 'online' : '')
  const [onlineDate,setDate] = useState<string>(correction?.date || DEMO_DATE)
  const [identity,setIdentity] = useState<typeof types[number]>(!correction || correction.personId ? 'Person' :
    correction.householdId ? 'Household' : 'Anonymous')
  const [party,setParty] = useState<string>(correction?.personId || correction?.householdId || '')
  const [query,search] = useState('')
  const [amount,setAmount] = useState(correction ? decimal(correction.amountCents) : '')
  const [fundId,setFund] = useState<string>(correction?.fundId || collections.funds.find(row => row.status === 'active' && row.id === 'f001')?.id || '')
  const [campaignId,setCampaign] = useState<string>(correction?.campaignId || '')
  const [eventId,setEvent] = useState<string>(correction?.eventId || '')
  const [memo,setMemo] = useState<string>(correction?.memo || '')
  const [memorialName,setMemorial] = useState<string>(correction?.memorialName || '')
  const [replacementMethod,changeMethod] = useState<string>(correction?.method || '')
  const [nameOverride,nameDeposit] = useState<string>()
  const [reason,setReason] = useState('')
  const [voidDate,setVoidDate] = useState<string>(DEMO_DATE)
  const [review,preview] = useState(false)
  const heading = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (correction && !review) {
      heading.current?.focus({preventScroll:true})
      heading.current?.scrollIntoView({block:'start'})
    }
  },[correction,review])
  const [again,confirm] = useState(false)
  // A dedication or private memo belongs to this donor alone.
  const switchDonor = (next:string) => {
    if (next !== party || identity === 'Anonymous') {
      setMemo('')
      setMemorial('')
      confirm(false)
    }
    setParty(next)
  }
  const batches = collections.givingBatches.filter(openForGifts).sort((a,b) => b.date.localeCompare(a.date))
  const online = correction ? replacementMethod === 'simulated_online' : batchId === 'online'
  const eligible = correction ? batches.filter(row => row.method === replacementMethod && row.date === onlineDate) : batches
  const batch = eligible.find(row => row.id === batchId)
  const date = batch?.date ?? onlineDate
  const method = correction ? replacementMethod : batch?.method ?? (online ? 'simulated_online' : '')
  const addBatch = !!correction && !online && (batchId === 'new' || (batchId === '' && !eligible.length))
  const batchName = nameOverride ?? (date ? 'Correction · '+batchDate(date)+' · '+methodName(method) : '')
  const resetSource = () => { setBatch(''); nameDeposit(undefined) }
  const fund = collections.funds.find(item => item.id === fundId && item.status === 'active')
  const events = collections.events.filter(row => row.status === 'published')
  const campaigns = designationOptions(collections.campaigns,fundId,date)
  const named = identity !== 'Anonymous'
  const people = identity === 'Person' ? collections.people.filter(row => !(row.status === 'deceased' && row.deceasedDate && date > row.deceasedDate)) : collections.households
  const found = named ? people.filter(row => matchesSearch(query,[row.id,nameOf(row),row.ecclesiasticalName || '',row.householdId || '']))
    .sort((a,b) => nameOf(a).localeCompare(nameOf(b)) || a.id.localeCompare(b.id)) : []
  const selected = found.find(row => row.id === party)
  const personId = identity === 'Person' ? party : ''
  const householdId = identity === 'Household' ? party : ''
  const cents = editable(amount)
  const repeated = named && selected && collections.contributions.some(row => row.id !== correction?.id && row.status !== 'void' && row.date === date &&
    row.amountCents === cents && row.method === method && row.fundId === fundId &&
    (personId ? row.personId === personId : !row.personId && row.householdId === householdId))
  const hasSource = online || batch || addBatch
  const validCampaign = !campaignId || campaigns.some(row => row.id === campaignId)
  const validEvent = batch?.eventId || !eventId || events.some(row => row.id === eventId)
  const ready = hasSource && (!addBatch || batchName.trim()) && (!named || selected) && cents && fund && date &&
    date <= DEMO_DATE && validCampaign && validEvent && (fundId !== 'f003' || memorialName.trim() || memo.trim()) &&
    (!repeated || again) && (!correction || (reason.trim() && voidDate >= correction.date && voidDate <= DEMO_DATE))
  const payload = {
    date,method,amount:amount.trim(),fundId,campaignId,personId,householdId,batchId:batch?.id || '',
    eventId:batch?.eventId || eventId,memorialName:memorialName.trim(),memo:memo.trim(),
    ...(addBatch && {newBatchName:batchName.trim()})
  }
  const cancel = () => correction ? abandon(onCancel) : onCancel()
  if (correction && review && ready) return <GiftReview original={correction} reason={reason.trim()} date={voidDate}
    newBatch={addBatch} busy={busy} error={error} edit={() => preview(false)} close={onCancel}
    replacement={{
      ...payload, amountCents:cents, donor:selected ? nameOf(selected) : 'Anonymous',
      batch:addBatch ? 'New deposit · '+batchName.trim() : batch?.name
    }}
    save={() => void commit('giving.correct',{...payload,id:correction.id,review:giftReview(correction),reason:reason.trim(),voidDate})}/>
  return <Panel title={correction ? undefined : 'Record a gift'} className="cashier">
    {correction && <div className="gift-lead" ref={heading} role="group" aria-label="Replacement details" tabIndex={-1}>
      <h2>Correct contribution</h2>
      <p>{correction.receiptNumber} · {usd(correction.amountCents)}</p>
    </div>}
    <form className="chms-form" onSubmit={event => {
      event.preventDefault()
      if (!ready) return
      if (correction) preview(true)
      else void commit('giving.record',payload)
    }} onChange={event => {mark(); if (!(event.target instanceof HTMLInputElement && event.target.type === 'checkbox')) confirm(false)}}>
      {correction ? <>
        <fieldset className="cashier-fields" disabled={busy}>
          <Field label="Replacement date" type="date" required value={date} max={DEMO_DATE}
            onChange={e => {setDate(e.target.value);resetSource()}}/>
          <Field label="Replacement method" kind="select" value={replacementMethod} required
            options={['cash','check','simulated_online'].map(method => choice(method,methodName(method)))}
            onChange={e => {changeMethod(e.target.value);resetSource()}}/>
        </fieldset>
        {!online && date && <>
          {(eligible.length > 0 || !addBatch) && <Field label="Replacement deposit" kind="select" required value={batch || addBatch ? batchId : ''}
            options={[choice('','Choose a deposit'),...eligible.map(option),choice('new','Open a separate deposit')]}
            onChange={e => setBatch(e.target.value)}/>}
          {addBatch && <div className="gift-new-batch">
            <Field label="New batch name" maxLength={160} value={batchName} onChange={e => nameDeposit(e.target.value)} required
              help={(eligible.length ? '' : 'No matching deposit is open. ')+'This '+method+' deposit opens only when you save the correction.'}/>
          </div>}
        </>}
      </> : <fieldset className="cashier-fields" disabled={busy}>
        <Field label="Gift source" kind="select" required value={batchId}
          options={[choice('','Choose a source'),...batches.map(row => choice(row.id,row.name+' · '+row.method+' · '+batchDate(row.date))),choice('online','Online simulation')]}
          onChange={e => { setBatch(e.target.value); setCampaign(''); setEvent('') }}/>
        {batch ? <div className="cashier-source"><span>{batchDate(date)} · {method}</span><strong>{collections.events.find(row => row.id === batch.eventId)?.title || batch.name}</strong></div>
          : online ? <Field label="Gift / expense date" type="date" required value={date} max={DEMO_DATE} onChange={e => {setDate(e.target.value);setCampaign('')}}/>
          : <div><Button tone="secondary" onClick={open}>New cash or check batch</Button></div>}
      </fieldset>}
      {hasSource && <>
        {online && <Notice>This simulates a local contribution. No payment will be taken.</Notice>}
        <div className="cashier-segment" role="group" aria-label="Donor type">
          {types.map(type => <button type="button" disabled={busy} key={type} aria-pressed={identity === type} onClick={() => {
            if (identity !== type) {mark();setIdentity(type);switchDonor('');setMemo('');setMemorial('');search('');confirm(false)}
          }}>{type}</button>)}
        </div>
        {named ? <fieldset className="cashier-fields" disabled={busy}>
          <Field label={identity === 'Person' ? 'Find a donor' : 'Find a household'} type="search" autoComplete="off" value={query}
            onChange={e => {search(e.target.value);switchDonor('')}} placeholder="Name or ID"/>
          <Field label={identity === 'Person' ? 'Person donor' : 'Household donor'} kind="select" required value={party} onChange={e => switchDonor(e.target.value)}
            options={[choice('',found.length ? 'Choose from '+found.length : 'No matches'),...found.map(row => choice(row.id,nameOf(row)+' · '+row.id))]}/>
        </fieldset> : <Notice>This gift will have no named donor and will stay off family statements.</Notice>}
        <fieldset className="cashier-fields" disabled={busy}>
          <Field label="Amount (USD)" value={amount} required placeholder="0.00" inputMode="decimal" autoComplete="off" maxLength={18}
            onChange={e => setAmount(e.target.value)} error={amount && !cents && !amount.endsWith('.') ? 'Enter a positive dollar amount with up to two decimal places.' : ''}/>
          <Field label="Designated fund" kind="select" required value={fundId}
            options={[choice('','Choose a fund'), ...collections.funds.filter(row => row.status === 'active').map(option)]}
            onChange={e => {setFund(e.target.value); setCampaign('')}}/>
          {(campaigns.length > 0 || !validCampaign) && <Field label="Campaign (optional)" kind="select" value={campaignId} onChange={e => setCampaign(e.target.value)}
            error={!validCampaign ? 'The previous campaign is unavailable on this date. Choose another or remove it.' : ''}
            options={[choice('','No campaign'),...(!validCampaign ? [choice(campaignId,'Unavailable campaign')] : []),...campaigns.map(option)]}/>}
          {!batch?.eventId && <Field label="Related event (optional)" kind="select" value={eventId} onChange={e => setEvent(e.target.value)}
            error={!validEvent ? 'The original event is unavailable. Choose another or remove it.' : ''}
            options={[choice('','No event'),...(!validEvent ? [choice(eventId,'Unavailable event')] : []),...events.map(option)]}/>}
          <Field label="Memorial dedication (optional)" value={memorialName} onChange={e => setMemorial(e.target.value)} maxLength={160}
            help={fundId === 'f003' ? 'Enter a dedication or memo for the memorial fund.' : undefined}/>
          <Field label="Private giving memo" value={memo} onChange={e => setMemo(e.target.value)} maxLength={1000}/>
        </fieldset>
        {repeated && <label className="cashier-duplicate"><input type="checkbox" checked={again} disabled={busy} onChange={e => confirm(e.target.checked)}/>
          This donor has a matching gift on the same date. I verified this is a separate contribution.</label>}
        <div className="cashier-preview">
          <div><strong>{named ? selected ? nameOf(selected) : 'Choose the donor' : 'Anonymous'}</strong><small>{fund?.name} · {addBatch ? batchName : batch?.name || 'Online simulation'}</small></div>
          <strong>{usd(cents)}</strong>
        </div>
      </>}
      {correction && hasSource && <GiftReason original={correction} reason={reason} date={voidDate} setReason={setReason} setDate={setVoidDate}/>}
      {!correction && error && <Notice tone="danger">{error}</Notice>}
      <div className="cashier-buttons">
        <Button type="submit" disabled={!ready} busy={busy}>{correction ? 'Review correction' : 'Record gift (not posted)'}</Button>
        <Button tone="quiet" disabled={busy} onClick={cancel}>Cancel</Button>
      </div>
    </form>
  </Panel>
}
