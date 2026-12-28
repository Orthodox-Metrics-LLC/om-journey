import { useState } from 'react'
import { useChms } from '../api'
import { can, decimal, safeCsv, usd, type ChmsRow } from '../core'
import { exactSum } from '../management-report'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { Button, DataTable, download, Field, go, nameOf, Panel, StatusBadge } from '../ui'
import { PeriodPicker } from './CouncilReview'
import { deposits, StartDeposit } from './DepositDesk'
import { batchDate, choice } from './GiftEntry'

type RegisterProps = { period:string; month:(period:string)=>void; open:(id:string)=>void }
export default function GivingRegister({period,month,open}:RegisterProps) {
  const {state:{collections},context} = useChms()
  const manage = can(context,'giving.manage')
  const [query,search] = useState('')
  const [status,filter] = useState('')
  const [fund,designate] = useState('')
  const [table,viewTable] = useState(false)
  const [page,turn] = useState(0)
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
  const clear = () => {filter('');designate('');search('');turn(0)}
  const exportCsv = () => download('giving-visible-'+period+'.csv',safeCsv([
    ['Receipt','Date','Person ID','Household ID','Fund','Method','Amount','Status'],
    ...found.map(row => [row.receiptNumber,row.date,row.personId,row.householdId,row.fundId,row.method,decimal(row.amountCents),row.status])
  ]))
  const current = Math.max(0,Math.min(page,Math.ceil(found.length/20)-1))
  const change = (value:string) => {
    if (/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(value)) {month(value);turn(0)}
  }
  const unfinished = collections.givingBatches.filter(row => row.status !== 'reconciled' ||
    collections.contributions.some(gift => gift.batchId === row.id && gift.status === 'recorded'))
  return <>
    <div className="giving-top">
      <PeriodPicker period={period} onMonth={change} name="Activity month"/>
      {manage && <StartDeposit/>}
    </div>
    {manage && unfinished.length > 0 && <button type="button" className="giving-remaining" onClick={() => go(deposits)}>
      {unfinished.length} {unfinished.length === 1 ? 'deposit needs' : 'deposits need'} attention across all months <b>Review deposits →</b>
    </button>}
    <div className="giving-photo" aria-label="Monthly giving">
      <div>
        <span>{can(context,'giving.read') ? 'Parish giving' : 'Household giving'} · {dayText(period+'-01',{month:'long',year:'numeric'})}</span>
        <strong>{usd(received)}</strong>
        <p>{gifts.length} {gifts.length === 1 ? 'gift' : 'gifts'} · {usd(posted)} posted</p>
        {posted !== received && <button type="button" onClick={() => {clear();filter('recorded')}}>{usd(received-posted)} to post →</button>}
      </div>
      {amounts.length > 0 && <div className="giving-splits" role="group" aria-label="Filter by fund">
        {amounts.map(group => <button key={group.id} type="button" aria-pressed={fund===group.id}
          onClick={() => {designate(group.id === fund ? '' : group.id);turn(0)}}>
          <span>{group.name}</span><b>{usd(group.amount)}</b>
          <span aria-hidden="true"><i style={{width:(received ? 100*group.amount/received : 0)+'%'}}/></span>
        </button>)}
      </div>}
    </div>
    <Panel title="Contribution register" action={<div className="cashier-buttons">
      <Button size="sm" tone="quiet" aria-pressed={table} onClick={() => viewTable(!table)}>{table ? 'List view' : 'Table view'}</Button>
      <Button size="sm" tone="secondary" disabled={!found.length} onClick={exportCsv}>Export view</Button>
    </div>}>
      <div className="giving-search">
        <Field label="Find a gift" type="search" autoComplete="off" value={query} onChange={e => {search(e.target.value);turn(0)}} placeholder="Donor, receipt or method"/>
        <Field label="Contribution status" kind="select" value={status} options={[choice('','All statuses'),choice('recorded','Recorded'),choice('posted','Posted'),choice('void','Void')]} onChange={e => {filter(e.target.value);turn(0)}}/>
      </div>
      <div className="giving-hits">
        <small role="status">{found.length} {found.length === 1 ? 'match' : 'matches'} · {usd(selectedTotal)} excluding voids{fund ? ' · '+funds.get(fund) : ''}</small>
        {filtered && <Button size="sm" tone="quiet" onClick={clear}>Clear filters</Button>}
      </div>
      {table ? <DataTable label="Contribution register" rows={found} onSelect={row => open(row.id)} columns={[
        {key:'receiptNumber',label:'Receipt'}, {key:'date',label:'Date'}, {key:'donor',label:'Donor'},
        {key:'amountCents',label:'Amount',render:row => usd(row.amountCents)}, {key:'fund',label:'Fund'}, {key:'via',label:'Method'},
        {key:'status',label:'Status',render:row => <StatusBadge value={row.status}/>}
      ]}/> : <>
        {found.slice(current*20,current*20+20).map(row => <button type="button" key={row.id} className="giving-row" onClick={() => open(row.id)}>
          <span><strong>{row.donor}</strong><small>{row.receiptNumber}</small></span>
          <span>{row.fund}<small>{batchDate(row.date)} · {row.via}</small></span>
          <span><StatusBadge value={row.status}/></span>
          <b>{usd(row.amountCents)}</b>
        </button>)}
        {!found.length && <p>{filtered ? 'Try a different name or clear the filters.' : 'No gifts recorded for this month.'}</p>}
        {found.length>20 && <div className="giving-pages">
          <Button tone="quiet" disabled={!current} onClick={() => turn(current-1)}>Previous</Button>
          <small>{current+1} / {Math.ceil(found.length/20)}</small>
          <Button tone="quiet" disabled={(current+1)*20 >= found.length} onClick={() => turn(current+1)}>Next</Button>
        </div>}
      </>}
    </Panel>
  </>
}
