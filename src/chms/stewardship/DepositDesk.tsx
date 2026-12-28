import {useState} from 'react'
import { useChms } from '../api'
import { type ChmsRow, usd } from '../core'
import { Button, Field, go, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { matchesSearch } from '../modules/event-calendar'
import { depositProgress, differenceFromCount, openForGifts } from './deposit'
import GiftEntry, { batchDate, NewDeposit, useCashier } from './GiftEntry'

export const deposits = '/stewardship/deposits'
const deposit = (id:string) => deposits+'/'+encodeURIComponent(id)
const gift = (id?:string) => id ? deposit(id)+'/give' : '/stewardship/give'

export function StartDeposit({start}:{start?:(path:string,source:HTMLButtonElement)=>void}) {
  const {state:{collections}} = useChms()
  const hasBatch = collections.givingBatches.some(openForGifts)
  const open = (path:string,source:HTMLButtonElement) => start ? start(path,source) : go(path)
  const add = <Button tone={hasBatch ? 'secondary' : 'primary'} onClick={e => open(deposits+'/new',e.currentTarget)}>
    Open a cash or check batch
  </Button>
  return <div className="cashier-buttons">
    {hasBatch ? <>
      <Button onClick={e => open(gift(),e.currentTarget)}>Record a contribution</Button>
      {add}
    </> : <>
      {add}
      <Button tone="secondary" onClick={e => open(gift()+'?online=1',e.currentTarget)}>Online demo</Button>
    </>}
  </div>
}

function List() {
  const {state:{collections}} = useChms()
  const [search,find] = useState('')
  const [showAll,history] = useState(false)
  const deposits = collections.givingBatches.map(batch => ({
    batch,...depositProgress(batch,collections.contributions)
  })).sort((a,b) => Number(a.done)-Number(b.done) || b.batch.date.localeCompare(a.batch.date))
  const open = deposits.filter(row => !row.done)
  const selected = (showAll ? deposits : open).filter(({batch}) => matchesSearch(search,[batch.name,batch.method,batch.date,batch.id]))
  return <Panel title="Deposits" action={<StartDeposit/>}>
    <div className="deposit-tools">
      <div className="cashier-segment" role="group" aria-label="Deposit status">
        <button type="button" aria-pressed={!showAll} onClick={() => history(false)}>To finish · {open.length}</button>
        <button type="button" aria-pressed={showAll} onClick={() => history(true)}>All · {deposits.length}</button>
      </div>
      <Field label="Find a deposit" type="search" value={search} onChange={e => find(e.target.value)} placeholder="Name, method or date"/>
    </div>
    {!selected.length && <p>{search ? 'No matching deposits.' : 'All caught up. Open a batch when the next offering comes in.'}</p>}
    {selected.map(({batch,received,done,balanced,remaining,count}) =>
      <button key={batch.id} type="button" className="deposit-row" onClick={() => go(deposit(batch.id))}>
        <span><strong>{batch.name}</strong><small>{batchDate(batch.date)} · {batch.method}</small></span>
        <span>{count} {count === 1 ? 'gift' : 'gifts'}<small>{done ? 'Posted' : balanced ? remaining+' to post' : batch.status === 'discrepancy' ? 'Check count' : 'In progress'}</small></span>
        <b>{usd(received)}</b>
      </button>)}
  </Panel>
}

function countMessage(value:number) {
  return value === 0 ? 'The totals match.' : value > 0 ? 'Count is short by '+usd(value) : 'Count is over by '+usd(-value)
}
function CountDeposit({batch,recorded}:{batch:ChmsRow;recorded:number}) {
  const [amount,enter] = useState('')
  const {commit,mark,busy,error} = useCashier(() => enter(''))
  const difference = differenceFromCount(recorded,amount)
  return <form className="deposit-count" onChange={mark} onSubmit={e => {
    e.preventDefault()
    if (difference !== null) void commit('giving.reconcile',{batchId:batch.id,expectedAmount:amount.trim()})
  }}>
    <Field label="Counted cash / check deposit total (USD)" value={amount} inputMode="decimal" placeholder="Enter your independent count"
      autoComplete="off" required disabled={busy} onChange={e => enter(e.target.value)}/>
    <Button type="submit" busy={busy} disabled={difference === null}>Reconcile counted amount</Button>
    <div role="status" data-discrepancy={Boolean(difference)}>{difference !== null ? countMessage(difference) :
      amount ? 'Enter a valid dollar amount.' : 'Count the deposit before posting any gifts.'}</div>
    {error && <Notice tone="danger">{error}</Notice>}
  </form>
}

function Batch({batch,inspect}:{batch:ChmsRow; inspect:DeskProps['inspect']}) {
  const {state:{collections},busy,command} = useChms()
  const gifts = collections.contributions.filter(row => row.batchId === batch.id).reverse()
  const progress = depositProgress(batch,gifts)
  const event = collections.events.find(row => row.id === batch.eventId)
  const people = new Map(collections.people.map(row => [row.id,nameOf(row)]))
  const households = new Map(collections.households.map(row => [row.id,nameOf(row)]))
  const donor = (row:ChmsRow) => row.personId ? people.get(row.personId) || 'Individual' : row.householdId ? households.get(row.householdId) || 'Household' : 'Anonymous'
  const next = progress.done ? 3 : progress.balanced ? 2 : progress.count ? 1 : 0
  return <div className="deposit-work">
    <div className="cashier-buttons">
      <Button tone="quiet" onClick={() => go(deposits)}>All deposits</Button>
      {openForGifts(batch) && <Button onClick={() => go(gift(batch.id))}>Record a contribution</Button>}
    </div>
    <Panel title={batch.name} action={<StatusBadge value={progress.done ? 'posted' : batch.status}/>}>
      <p>{batchDate(batch.date)} · {batch.method}{event ? ' · '+nameOf(event) : ''}</p>
      <ol className="deposit-flow" aria-label="Deposit progress">
        {['Record gifts','Reconcile','Post gifts'].map((label,index) => <li key={label} aria-current={next === index ? 'step' : undefined} data-done={index < next}>
          <span>{index < next ? '✓' : index+1}</span>{label}
        </li>)}
      </ol>
      <div className="deposit-totals">
        <div><small>Recorded · {progress.count}</small><strong>{usd(progress.received)}</strong></div>
        <div><small>Counted</small><strong>{batch.expectedAmountCents != null ? usd(batch.expectedAmountCents) : '—'}</strong></div>
        <div><small>Posted</small><strong>{usd(progress.posted)}</strong></div>
      </div>
      {progress.difference !== null && !progress.balanced &&
        <Notice tone="warning">{countMessage(progress.difference)} Check the gifts, then count again. Posting is locked.</Notice>}
      {batch.canAdd === false && ['open','discrepancy'].includes(batch.status) && <Notice>New gifts are unavailable for this deposit. Ask the person who opened it to check the source.</Notice>}
      {progress.done ? <Notice tone="success">{progress.count ? 'Deposit complete. All gifts are posted.' : 'Deposit complete. No active gifts remain.'}</Notice> :
        progress.balanced ? <Notice tone="success">Reconciled. Review and post the remaining {progress.remaining === 1 ? 'gift' : progress.remaining+' gifts'} below.</Notice> :
        progress.count > 0 || batch.status === 'discrepancy' ? <CountDeposit key={batch.id+'-'+progress.received} batch={batch} recorded={progress.received}/> :
        openForGifts(batch) && <p>Record your first gift to begin. The deposit date, method and service will carry over.</p>}
      {progress.balanced && <details className="deposit-recount">
        <summary>Recount this deposit</summary>
        <p>Enter the corrected count to check your deposit again. If a gift was missed, a difference lets you record it. Posted gifts keep their original ledger entries.</p>
        <CountDeposit batch={batch} recorded={progress.received}/>
      </details>}
    </Panel>
    {gifts.length > 0 && <Panel title="Gifts in this deposit">
      <table className="deposit-gifts" aria-label="Deposit gifts">
        <thead><tr><th scope="col">Donor &amp; receipt</th><th scope="col">Fund</th><th scope="col">Gift</th><th scope="col">Posting</th></tr></thead>
        <tbody>{gifts.map(row => <tr key={row.id}>
          <th scope="row"><strong>{donor(row)}</strong>
            <button type="button" data-receipt={row.id} onClick={event => inspect(row,event.currentTarget)}>{row.receiptNumber}</button>
          </th>
          <td>{collections.funds.find(fund => fund.id === row.fundId)?.name}</td>
          <td>{usd(row.amountCents)}</td>
          <td>{row.status === 'recorded' ?
            <Button size="sm" disabled={!progress.balanced || busy} onClick={() => void command('giving.post',{id:row.id}).catch(() => {})}>Post</Button> :
            <StatusBadge value={row.status}/>}</td>
        </tr>)}</tbody>
      </table>
    </Panel>}
  </div>
}

type DeskProps = {path:string; inspect:(gift:ChmsRow,source:HTMLButtonElement)=>void; onPeriod:(month:string)=>void; online?:boolean; cancel?:()=>void}
export default function DepositDesk({path,onPeriod,online,cancel,inspect}:DeskProps) {
  const {state} = useChms()
  const id = path.split('/')[3]
  const batch = state.collections.givingBatches.find(row => row.id === id)
  const back = () => go(batch ? deposit(batch.id) : deposits)
  const opened = (record:ChmsRow) => {onPeriod(record.date.slice(0,7)); go(deposit(record.id))}
  const added = (record:ChmsRow) => {onPeriod(record.date.slice(0,7)); go(record.batchId ? deposit(record.batchId) : '/stewardship/receipts/'+record.id)}
  if (id === 'new') return <NewDeposit onSave={opened} onCancel={cancel || back}/>
  if (id && !batch) return <Notice tone="warning">Deposit unavailable. <Button tone="quiet" onClick={back}>All deposits</Button></Notice>
  if (path.endsWith('/give') && (!batch || openForGifts(batch))) return <GiftEntry key={path} initial={batch} onlineDemo={online} onCancel={cancel || back} onSave={added} open={() => go(deposits+'/new')}/>
  return batch ? <Batch key={batch.id} batch={batch} inspect={inspect}/> : <List/>
}
