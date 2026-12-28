import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow, usd } from '../core'
import { human } from '../home/day'
import { matchesSearch } from '../modules/event-calendar'
import { monthlyCouncilReport } from '../modules/stewardship'
import { ActionForm, Button, DataTable, download, Field, type FieldSpec, go, Link, Notice, Panel, StatusBadge } from '../ui'
import CouncilReview, { PeriodPicker } from './CouncilReview'
import { batchDate, choice, option, useCashier } from './GiftEntry'
import './finance.css'

const finance = '/stewardship/finance'
const requestsPath = finance+'/requests'
export const ledgerPath = (id:string) => finance+'/ledger/'+encodeURIComponent(id)
const amount:FieldSpec = {key:'amount',label:'Amount (USD)',required:true}
const date:FieldSpec = {key:'date',label:'Expense date',type:'date',required:true,defaultValue:DEMO_DATE}
const statuses = ['submitted','approved','paid','rejected','voided']
const statusLabel = (value:string) => value === 'paid' ? 'Recorded' : human(value)

function RequestForm() {
  const {state:{collections}} = useChms()
  const {commit,mark,busy,error} = useCashier(row => go(requestsPath+'/'+row.id))
  const funds = collections.funds.filter(row => row.status === 'active')
  const [fundId,choose] = useState('')
  const fund = funds.find(row => row.id === fundId)
  const [input,update] = useState({type:'reimbursement',amount:'',date:DEMO_DATE,payee:'',purpose:'',evidenceReference:''})
  const bind = (key:keyof typeof input) => ({
    value:input[key],onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>) => update({...input,[key]:event.target.value})
  })
  return <Panel title="Request an expense">
    <form className="chms-form" onChange={mark} onSubmit={e => {
      e.preventDefault()
      void commit('finance.submitRequest',{...input,fundId})
    }}>
      <fieldset disabled={busy} className="cashier-fields">
        <Field label="Request type" required kind="select" options={['reimbursement','invoice','purchase','expense'].map(value=>choice(value,human(value)))} {...bind('type')}/>
        <Field label="Expense date" type="date" max={DEMO_DATE} required {...bind('date')}/>
        <Field label="Payee" required {...bind('payee')}/>
        <Field label="Amount (USD)" required inputMode="decimal" placeholder="0.00" {...bind('amount')}/>
        <Field label="Designated fund" kind="select" required options={[choice('','Choose a fund'),...funds.map(option)]} value={fundId} onChange={e=>choose(e.target.value)}/>
        <Field label="Invoice or evidence reference" {...bind('evidenceReference')}/>
      </fieldset>
      {fund?.restricted && <Notice tone="warning">{fund.restriction || 'Restricted fund. Check the proposed use.'}</Notice>}
      <Field label="Purpose and designated use" required kind="textarea" {...bind('purpose')}/>
      <p className="finance-help">An independent reviewer will see this request. Use fictional details and an invoice reference only.</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="cashier-buttons">
        <Button type="submit" busy={busy}>Submit for independent approval</Button>
        <Button tone="quiet" disabled={busy} onClick={() => go(requestsPath)}>Cancel</Button>
      </div>
    </form>
  </Panel>
}

function RequestDetail({row}:{row:ChmsRow}) {
  const {state:{collections},context} = useChms()
  const mine = row.requestedBy === context.actorId || row.personId === context.personId
  const canReview = can(context,'finance.approve') && !mine
  const fund = collections.funds.find(f => f.id === row.fundId)
  return <Panel title={row.payee} action={<Button tone="quiet" onClick={() => go(requestsPath)}>Back to requests</Button>}>
    <div className="finance-pair"><span>{human(row.type)} · {row.id}</span><StatusBadge value={statusLabel(row.status)}/></div>
    <p>{row.purpose}</p>
    <div className="deposit-totals">
      <div><small>Amount</small><strong>{usd(row.amountCents)}</strong></div>
      <div><small>Fund</small><strong>{fund?.name || row.fundId}</strong></div>
      <div><small>Requested</small><strong>{batchDate(row.date)}</strong></div>
    </div>
    {fund?.restricted && <Notice tone="warning">{fund.restriction || 'Restricted fund'}</Notice>}
    <dl className="chms-definitions">
      <dt>Evidence</dt><dd>{row.evidenceReference || 'None supplied'}</dd>
      <dt>Review</dt><dd>{row.reviewReason || 'Awaiting an independent decision'}</dd>
    </dl>
    {row.status === 'submitted' && (canReview ?
      <ActionForm key={row.id} title="Independent review" action="finance.reviewRequest" initialValues={{id:row.id}}
        fields={[{key:'decision',label:'Decision',kind:'select',required:true,options:[choice('','Choose a decision'),choice('approved','Approve'),choice('rejected','Reject')]},
          {key:'reason',label:'Independent review reason',kind:'textarea',required:true,help:'The requester can read your reason.'}]}
        submitLabel="Save decision"/> :
      <Notice>{mine ? 'Another person must review your request.' : 'An authorized independent reviewer must decide on this request.'}</Notice>)}
    {row.status === 'approved' && (can(context,'finance.manage') ?
      <ActionForm key={'record-'+row.id} title="Record the approved expense" action="finance.recordExpense"
        initialValues={{requestId:row.id}} fields={[date]} submitLabel="Record approved expense (no transfer)"/> :
      <Notice>Approved. The treasurer can record this expense.</Notice>)}
    {row.status === 'paid' && <Notice tone="success">The expense is recorded in the parish ledger. No funds were transferred.</Notice>}
    {row.postedEntryId && can(context,'finance.read') && <Button tone="secondary" onClick={() => go(ledgerPath(row.postedEntryId))}>View ledger entry</Button>}
  </Panel>
}

function Requests({id}:{id:string}) {
  const {state:{collections}} = useChms()
  const [query,search] = useState('')
  const [status,filter] = useState('')
  const rows = collections.financialRequests
  const found = rows.filter(row => (!status || row.status===status) &&
    matchesSearch(query,[row.id,row.payee,row.type,row.purpose,row.evidenceReference,row.fundId]))
    .sort((a,b) => statuses.indexOf(a.status)-statuses.indexOf(b.status) || b.date.localeCompare(a.date))
  if (id === 'new') return <RequestForm/>
  if (id) {
    const row = rows.find(item => item.id === id)
    return row ? <RequestDetail row={row} key={id}/> : <Notice>Request unavailable. <Link href={requestsPath}>All requests</Link></Notice>
  }
  return <Panel title="Expense requests" action={<Button onClick={() => go(requestsPath+'/new')}>Submit a financial request</Button>}>
    <div className="giving-search">
      <Field label="Search financial requests" type="search" placeholder="Payee, purpose or ID" value={query} onChange={e => search(e.target.value)}/>
      <Field label="Financial request status" kind="select" value={status} options={[choice('','All statuses'),...statuses.map(id =>
        choice(id,statusLabel(id)+' ('+rows.filter(row => row.status===id).length+')'))]} onChange={e=>filter(e.target.value)}/>
    </div>
    <div className="giving-hits"><small role="status">{found.length} requests · All dates</small>
      {(query || status) && <Button tone="quiet" size="sm" onClick={() => {search('');filter('')}}>Clear filters</Button>}</div>
    {!found.length && <p>{query || status ? 'Try another search or status.' : 'No requests yet.'}</p>}
    {found.map(row => <button key={row.id} type="button" className="giving-row" onClick={() => go(requestsPath+'/'+row.id)}>
      <span><strong>{row.payee}</strong><small>{human(row.type)} · {row.id}</small></span>
      <span>{row.purpose}<small>{batchDate(row.date)}</small></span>
      <span><StatusBadge value={statusLabel(row.status)}/></span>
      <b>{usd(row.amountCents)}</b>
    </button>)}
  </Panel>
}

function Budgets({period}:{period:string}) {
  const {state:{collections}} = useChms()
  const funds = collections.funds.filter(row => row.status === 'active')
  const name = (id:string) => funds.find(f => f.id === id)?.name || id
  return <Panel title={'Budgets · '+period}>
    <ActionForm key={period} action="finance.saveBudget" initialValues={{month:period}}
      fields={[{key:'fundId',label:'Designated fund',kind:'select',required:true,options:[choice('','Choose a fund'),...funds.map(option)]},
        {key:'category',label:'Budget category',kind:'select',required:true,options:[choice('','Choose a category'),choice('income','Income'),choice('expense','Expense')]},amount]}
      submitLabel="Save monthly fund budget"/>
    <p className="finance-help">Saving replaces the selected fund’s budget for that category and month.</p>
    <DataTable rows={collections.budgets.filter(row => row.month === period)} empty="No budgets for this month." columns={[
      {key:'fundId',label:'Fund',render:row => name(row.fundId),sortValue:row => name(row.fundId)},
      {key:'category',label:'Category',render:row=>human(row.category)},
      {key:'amountCents',label:'Budget',render:row=>usd(row.amountCents)},
    ]}/>
  </Panel>
}

function Ledger({period,selected,id}:{period:string;selected?:ChmsRow;id:string}) {
  const {state:{collections},context,busy,command} = useChms()
  const [query,search] = useState('')
  const close = () => go(finance+'/ledger')
  const name = (id:string) => collections.funds.find(f => f.id === id)?.name || id
  const exportAll = async () => {
    try { const file = await command('finance.accountingExport',{})
      if (file.csv) download('management-accounting.csv',file.csv)
    } catch { /* Announced by the command provider. */ }
  }
  if (id && !selected) return <Notice>Entry unavailable. <Link href={finance+'/ledger'}>Return to ledger</Link></Notice>
  if (selected) {
    const row = selected
    const reversed = collections.financialEntries.find(item => item.reversesEntryId === row.id)
    return <Panel title={'Ledger entry '+row.id} action={<Button tone="quiet" onClick={close}>Close entry</Button>}>
      <div className="deposit-totals">
        <div><small>{human(row.kind)}</small><strong>{usd(row.amountCents)}</strong></div>
        <div><small>Fund</small><strong>{name(row.fundId)}</strong></div>
        <div><small>Posted date</small><strong>{batchDate(row.date)}</strong></div>
      </div>
      <p>Source · {row.sourceContributionId || row.sourceRequestId || row.reversesEntryId}</p>
      {row.sourceUrl?.startsWith('/stewardship?') && <p><Link href={row.sourceUrl}>Open full source record</Link></p>}
      {row.reversesEntryId && <p>Reverses <Link href={ledgerPath(row.reversesEntryId)}>{row.reversesEntryId}</Link> · {row.reason}</p>}
      {reversed && <p>Reversed by <Link href={ledgerPath(reversed.id)}>{reversed.id}</Link>.</p>}
      {can(context,'finance.manage') && row.kind === 'expense' && !reversed && <details key={row.id} className="deposit-recount">
        <summary>Reverse this expense</summary>
        <Notice tone="warning">The original entry remains in the ledger. A correction requires a new request.</Notice>
        <ActionForm action="finance.voidExpense" initialValues={{id:row.id}} fields={[
          {key:'reason',label:'Expense reversal reason',required:true,kind:'textarea'},{...date,label:'Reversal date'},
        ]} submitLabel="Append expense reversal"/>
      </details>}
    </Panel>
  }
  const rows = collections.financialEntries.filter(row => row.date.slice(0,7) === period &&
    matchesSearch(query,[row.id,row.kind,name(row.fundId),row.sourceRequestId,row.sourceContributionId,row.reversesEntryId]))
  return <Panel title="Management ledger" action={<Button tone="secondary" busy={busy} onClick={() => void exportAll()}>Export all months</Button>}>
    <Field label="Find an entry" type="search" value={query} onChange={e=>search(e.target.value)} placeholder="Fund, type, entry or source ID"/>
    <p className="finance-help">{rows.length} matching entries · {period}. Export includes all dates and source links.</p>
    <DataTable label="Ledger" rows={rows} empty="No matching entries for this month." onSelect={row => go(ledgerPath(row.id))} columns={[
      {key:'id',label:'Entry detail'}, {key:'date',label:'Date'}, {key:'kind',label:'Kind',render:row=>human(row.kind)},
      {key:'fundId',label:'Fund',render:row=>name(row.fundId),sortValue:row=>name(row.fundId)},
      {key:'amountCents',label:'Signed amount',render:row=>usd(row.amountCents)},
      {key:'source',label:'Source',render:row=>row.sourceContributionId || row.sourceRequestId || row.reversesEntryId},
    ]}/>
  </Panel>
}

export default function FinanceDesk({period,onPeriod,path,request}:{period:string;onPeriod:(month:string)=>void;path:string;request:string}) {
  const {state,context} = useChms()
  const body = useRef<HTMLDivElement>(null)
  const read = can(context,'finance.read')
  const report = read || can(context,'finance.summary')
  const submitted = state.collections.financialRequests.filter(row => row.status === 'submitted').length
  const sections = [
    ...(report ? [choice('report','Council report')] : []),
    choice('requests',submitted ? 'Requests ('+submitted+')' : 'Requests'),
    ...(can(context,'finance.manage') ? [choice('budgets','Budgets')] : []),
    ...(read ? [choice('ledger','Ledger')] : []),
  ]
  const [, , ,section,detail] = path.split('/')
  const choiceId = request ? 'requests' : section
  const view = sections.find(row => row.value === choiceId)?.value || sections[0].value
  const id = request || (view === section ? detail : '') || ''
  const ledger = view === 'ledger' && read && id ? state.collections.financialEntries.find(row => row.id === id) : undefined
  const month = ledger?.date.slice(0,7) || period
  useEffect(() => { if (ledger && month !== period) onPeriod(month) }, [ledger,month,period,onPeriod])
  useEffect(() => {
    if (id && body.current) body.current.focus({preventScroll:true})
  },[view,id])
  function changeMonth(next:string) {
    if (view === 'ledger' && id) {
      go(finance+'/ledger',() => {onPeriod(next);return true})
    } else onPeriod(next)
  }
  return <>
    <nav className="finance-switch" aria-label="Finance views">
      {sections.map(row => <button key={row.value} type="button" aria-pressed={view === row.value}
        onClick={() => go(finance+'/'+row.value)}>{row.label}</button>)}
    </nav>
    <div ref={body} tabIndex={-1} className="finance-body" aria-label={sections.find(row => row.value === view)?.label} role="region">
      {['ledger','budgets'].includes(view) && <div className="giving-top"><PeriodPicker period={month} onMonth={changeMonth}/></div>}
      {view === 'report' && report && <CouncilReview report={monthlyCouncilReport(state,context,month)} onMonth={onPeriod}/>}
      {view === 'requests' && <Requests id={id}/>}
      {view === 'budgets' && <Budgets period={month}/>}
      {view === 'ledger' && read && <Ledger period={month} selected={ledger} id={id}/>}
    </div>
  </>
}
