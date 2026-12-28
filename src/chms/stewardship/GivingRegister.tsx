import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, decimal, safeCsv, usd, type ChmsRow } from '../core'
import { exactSum } from '../management-report'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { Button, DataTable, download, Field, go, nameOf, Panel, StatusBadge, useTableOrder, type Column } from '../ui'
import { PeriodPicker } from './CouncilReview'
import { deposits, StartDeposit } from './DepositDesk'
import { batchDate, choice } from './GiftEntry'
import { useRecordPages } from '../RecordPages'

const columns: Column[] = [
  {key:'receiptNumber',label:'Receipt'}, {key:'date',label:'Date'}, {key:'donor',label:'Donor'},
  {key:'amountCents',label:'Amount',render:row => usd(row.amountCents)}, {key:'fund',label:'Fund'}, {key:'via',label:'Method'},
  {key:'status',label:'Status',render:row => <StatusBadge value={row.status}/>}
]

type RegisterProps = { period:string; month:(period:string)=>void; open:(id:string)=>void; inDetail:boolean }
export default function GivingRegister({period,month,open,inDetail}:RegisterProps) {
  const {state:{collections},context} = useChms()
  const manage = can(context,'giving.manage')
  const [query,search] = useState('')
  const [status,filter] = useState('')
  const [fund,designate] = useState('')
  const [breakdown,showBreakdown] = useState(false)
  const [table,viewTable] = useState(false)
  const origin = useRef<{source:HTMLButtonElement; scroll:number} | null>(null)
  const register = useRef<HTMLDivElement>(null)
  function start(path:string, source:HTMLButtonElement) {
    origin.current = {source, scroll:window.scrollY}
    go(path+(path.includes('?') ? '&' : '?')+'from=giving')
  }
  function inspect(row:ChmsRow, source:HTMLButtonElement) {
    origin.current = {source, scroll:window.scrollY}
    open(row.id)
  }
  useEffect(() => {
    const previous = origin.current
    if (!previous || inDetail) return
    origin.current = null
    requestAnimationFrame(() => {
      if (!register.current?.getClientRects().length) return
      if (previous.source.isConnected) {
        window.scrollTo(0,previous.scroll)
        previous.source.focus({preventScroll:true})
      } else {
        // The cashier may have posted or voided the last match in this filter.
        register.current.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
      }
    })
  }, [inDetail])
  const people = new Map(collections.people.map(row => [row.id,nameOf(row)]))
  const homes = new Map(collections.households.map(row => [row.id,nameOf(row)]))
  const funds = new Map(collections.funds.map(row => [row.id,nameOf(row)]))
  const entries = collections.contributions.filter(row => row.date.slice(0,7) === period).map<ChmsRow>(row => ({
    ...row, donor:row.personId ? people.get(row.personId) || 'Individual' : row.householdId ? homes.get(row.householdId) || 'Household' : 'Anonymous',
    fund:funds.get(row.fundId) || row.fundId, via:row.method === 'simulated_online' ? 'Simulated online' : row.method
  })).reverse().sort((a,b) => b.date.localeCompare(a.date))
  const gifts = entries.filter(row => row.status !== 'void')
  const received = exactSum(gifts.map(row => row.amountCents))
  const posted = exactSum(gifts.filter(row => row.status === 'posted').map(row => row.amountCents))
  const amounts = [...funds].map(([id,name]) => ({
    id,name,amount:exactSum(gifts.filter(row => row.fundId === id).map(row => row.amountCents))
  })).filter(group => group.amount || group.id === fund).sort((a,b) => b.amount-a.amount)
  const found = entries.filter(row => (!fund || fund === row.fundId) && (!status || status === row.status) &&
    matchesSearch(query,[row.receiptNumber,row.id,row.personId || '',row.householdId || '',row.fund,row.fundId,row.donor,row.via]))
  const selectedTotal = exactSum(found.filter(row => row.status !== 'void').map(row => row.amountCents))
  const filtered = Boolean(query || status || fund)
  const clear = () => {filter('');designate('');search('')}
  const order = useTableOrder(found,columns)
  const page = useRecordPages('Gifts',found.length,JSON.stringify([period,fund,status,query]),{singular:'gift'})
  const exportCsv = () => download('giving-visible-'+period+'.csv',safeCsv([
    ['Receipt','Date','Person ID','Household ID','Fund','Method','Amount','Status'],
    ...order.ordered.map(row => [row.receiptNumber,row.date,row.personId,row.householdId,row.fundId,row.method,decimal(row.amountCents),row.status])
  ]))
  const change = (value:string) => {
    if (/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(value)) {month(value)}
  }
  const unfinished = collections.givingBatches.filter(row => row.status !== 'reconciled' ||
    collections.contributions.some(gift => gift.batchId === row.id && gift.status === 'recorded'))
  return <div ref={register}>
    <div className="giving-top">
      <PeriodPicker period={period} onMonth={change} name="Activity month"/>
      {manage && <StartDeposit start={start}/>}
    </div>
    {manage && unfinished.length > 0 && <button type="button" className="giving-remaining" onClick={() => go(deposits)}>
      {unfinished.length} {unfinished.length === 1 ? 'deposit needs' : 'deposits need'} attention across all months <b>Review deposits →</b>
    </button>}
    <div className="giving-photo" role="group" aria-label="Monthly giving">
      <div>
        <span>{can(context,'giving.read') ? 'Parish giving' : 'Household giving'} · {dayText(period+'-01',{month:'long',year:'numeric'})}</span>
        <strong>{usd(received)}</strong>
        <p>{gifts.length} {gifts.length === 1 ? 'gift' : 'gifts'} · {usd(posted)} posted</p>
        {posted !== received && <button type="button" onClick={() => {clear();filter('recorded')}}>{usd(received-posted)} to post →</button>}
      </div>
      {amounts.length > 0 && <button type="button" className="giving-breakdown" aria-expanded={breakdown}
        aria-controls="giving-splits" onClick={() => showBreakdown(!breakdown)}>
        <span aria-hidden="true">{amounts.map(group => <i key={group.id} style={{flexGrow:group.amount}}/>)}</span>
        {breakdown ? 'Hide funds' : fund ? '1 fund selected' : 'By fund'} <b aria-hidden="true">{breakdown ? '−' : '+'}</b>
      </button>}
      {amounts.length > 0 && <div className="giving-splits" id="giving-splits" role="group" aria-label="Filter by fund">
        {amounts.map(group => <button key={group.id} type="button" aria-pressed={fund===group.id}
          onClick={() => {designate(group.id === fund ? '' : group.id)}}>
          <span>{group.name}</span><b>{usd(group.amount)}</b>
          <span aria-hidden="true"><i style={{width:(received ? 100*group.amount/received : 0)+'%'}}/></span>
        </button>)}
      </div>}
    </div>
    <Panel className="giving-register" title="Gift register" action={<div className="cashier-buttons">
      <Button size="sm" tone="quiet" aria-label={table ? 'List view' : 'Table view'} title={table ? 'List view' : 'Table view'} onClick={() => viewTable(!table)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
          {table ? <path d="M8 6h13M8 12h13M8 18h13M3 6h2M3 12h2M3 18h2"/> : <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M10 10v10"/></>}
        </svg>
        <span>{table ? 'List view' : 'Table view'}</span>
      </Button>
      <Button size="sm" tone="secondary" disabled={!found.length} onClick={exportCsv} title="Download all matching gifts as CSV" aria-label="Export view">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M12 3v13m-5-5 5 5 5-5M4 16v4h16v-4"/>
        </svg>
        <span>Export view</span>
      </Button>
    </div>}>
      <div className="giving-search">
        <Field label="Find a gift" type="search" autoComplete="off" value={query} onChange={e => search(e.target.value)} placeholder="Name, ID"/>
        <Field label="Contribution status" kind="select" value={status} options={[choice('','All'),choice('recorded','Recorded'),choice('posted','Posted'),choice('void','Void')]} onChange={e => filter(e.target.value)}/>
      </div>
      {filtered && <div className="giving-hits">
        <small role="status">{found.length} {found.length === 1 ? 'match' : 'matches'} · {usd(selectedTotal)} excluding voids{fund ? ' · '+funds.get(fund) : ''}</small>
        <Button size="sm" tone="quiet" onClick={clear}>Clear filters</Button>
      </div>}
      {table ? <DataTable label="Contribution register" rows={found} onSelect={inspect} columns={columns} order={order} pageView={page}/> : <>
        {order.description && <button type="button" className="chms-text-button" onClick={() => {
          order.reset()
          page.reset()
        }}>Sorted by {order.description} · Clear sort</button>}
        {found.length > 25 && page.controls}
        {order.ordered.slice(page.start,page.end).map(row => <button type="button" key={row.id} className="giving-row" onClick={event => inspect(row,event.currentTarget)}>
          <span><strong>{row.donor}</strong><small>{row.receiptNumber}</small></span>
          <span>{row.fund}<small>{batchDate(row.date)} · {row.via}</small></span>
          <span><StatusBadge value={row.status}/></span>
          <b>{usd(row.amountCents)}</b>
        </button>)}
        {!found.length && <p>{filtered ? 'Try a different name or clear the filters.' : 'No gifts recorded for this month.'}</p>}
      </>}
      {page.footer}
    </Panel>
  </div>
}
