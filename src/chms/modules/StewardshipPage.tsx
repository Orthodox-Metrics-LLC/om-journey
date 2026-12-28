import MemberFunds from '../member-giving/MemberFunds'
import DepositDesk, { deposits } from '../stewardship/DepositDesk'
import { useDepositReceipt, receiptPath } from '../stewardship/receipt-return'
import GivingRegister from '../stewardship/GivingRegister'
import { depositProgress } from '../stewardship/deposit'
import '../stewardship/stewardship.css'
import { useEffect, useState } from 'react'
import FinanceDesk, { ledgerPath } from '../stewardship/FinanceDesk'
import { Tabs } from '../../components/omj'
import { useChms } from '../api'
import { can, decimal, DEMO_DATE } from '../core'
import { ActionForm, Actions, Button, DataTable, download, Grid, Notice, go, Panel, PersonName, StatusBadge, usd } from '../ui'
import type { FieldSpec } from '../ui'

const amount: FieldSpec = { key: 'amount', label: 'Amount (USD)', required: true, help: 'Enter dollars with at most two decimal places. Stored as exact integer cents.' }
const fund: FieldSpec = { key: 'fundId', label: 'Designated fund', collection: 'funds', required: true, defaultValue: 'f001' }
const campaign: FieldSpec = { key: 'campaignId', label: 'Campaign (optional)', collection: 'campaigns', help: 'Building campaign c001 belongs to restricted fund f002.' }
const donorFields: FieldSpec[] = [{ key: 'personId', label: 'Person donor (optional)', collection: 'people' }, { key: 'householdId', label: 'Household donor (optional)', collection: 'households', help: 'Leave both blank for anonymous staff-recorded gifts. A person’s household is resolved automatically.' }]
const date: FieldSpec = { key: 'date', label: 'Gift / expense date', type: 'date', required: true, defaultValue: DEMO_DATE }
const giftFields: FieldSpec[] = [...donorFields, amount, date, fund, { key: 'method', label: 'Method', required: true, kind: 'select', defaultValue: 'cash', options: [{ value: 'cash', label: 'Cash' }, { value: 'check', label: 'Check' }, { value: 'simulated_online', label: 'Simulated online — no live payment' }] }, { key: 'batchId', label: 'Cash/check batch', collection: 'givingBatches', help: 'Requires an open batch with matching date and method. Online simulations have no batch.' }, campaign, { key: 'eventId', label: 'Related event (optional)', collection: 'events' }, { key: 'memorialName', label: 'Memorial dedication (optional)' }, { key: 'memo', label: 'Private giving memo', kind: 'textarea' }]
function currentPath(path?: string) { if (path?.includes('?') || typeof window === 'undefined') return path ?? ''; return !path || path === window.location.pathname ? (path ?? window.location.pathname) + window.location.search : path }
function query(path?: string) { return new URLSearchParams(currentPath(path).split('?')[1] ?? '') }

export default function StewardshipPage({ path }: { path?: string } = {}) {
  const { state, context, command, busy, error } = useChms()
  const [,routeChanged] = useState(0)
  const [period, setPeriod] = useState('2026-10')
  const route = currentPath(path).split('?')[0].replace(/\/$/,'')
  const params = query(path)
  const section = route.split('/')[2] || ''
  const giftId = (section === 'receipts' ? route.split('/')[3] : params.get('contribution')) ?? ''
  const receipt = useDepositReceipt(context.actorId,route,giftId)
  const setGiftId = (id:string) => id ? go(receiptPath(id)) : receipt.close()
  const [localError, setLocalError] = useState('')
  useEffect(() => {
    const refresh = () => routeChanged(n => n+1)
    window.addEventListener('omj:route-pushed', refresh)
    window.addEventListener('popstate', refresh)
    return () => {
      window.removeEventListener('omj:route-pushed', refresh)
      window.removeEventListener('popstate', refresh)
    }
  }, [])
  if (context.role === 'parishioner' && section === 'funds') return <MemberFunds/>
  const givingManage = can(context, 'giving.manage'), givingRead = can(context, 'giving.read'), givingSelf = can(context, 'giving.self')
  const financeRead = can(context,'finance.read')
  const contributions = state.collections.contributions
  const gift = contributions.find(row => row.id === giftId)
  const batch = gift?.batchId ? state.collections.givingBatches.find(row => row.id === gift.batchId) : undefined
  const mayPost = !gift?.batchId || !!batch && depositProgress(batch,contributions).balanced
  const hasGiving = givingRead || givingSelf
  const fromGiving = givingManage && params.get('from') === 'giving' &&
    (route === deposits+'/new' || route === '/stewardship/give')
  const depositDesk = <DepositDesk inspect={receipt.inspect} path={route} onPeriod={setPeriod} online={params.get('online') === '1'}
    cancel={fromGiving ? () => go('/stewardship/giving') : undefined}/>
  const tab = !hasGiving || section === 'finance' || params.get('tab') === 'finance' || params.has('request') ? 'finance'
    : givingManage && !fromGiving && ['deposits','give'].includes(section) ? 'deposits'
    : section === 'funds' ? 'funds' : section === 'statements' || (!section && !giftId && !givingRead) ? 'statements'
    : 'giving'
  const setTab = (next:string) => go('/stewardship/'+next)
  const fundName = (id: string) => state.collections.funds.find(row => row.id === id)?.name ?? id
  const householdName = (id: string) => state.collections.households.find(row => row.id === id)?.name ?? `Household ${id}`
  const submit = async (action: string, payload: Record<string, any>, filename?: string) => {
    setLocalError('')
    try { const result = await command(action, payload); if (filename && result.csv) download(filename, result.csv); return result }
    catch (reason) { setLocalError(reason instanceof Error ? reason.message : 'Action failed.'); throw reason }
  }
  const click = (action: string, payload: Record<string, any>, filename?: string) => { void submit(action, payload, filename).catch(() => {}) }
  const formAction = (action: string, filename?: string) => (values: Record<string, any>) => submit(action, values, filename)
  const statementFields: FieldSpec[] = [{ key: 'personId', label: 'Statement person', collection: 'people', options: givingRead ? undefined : [{ value: context.personId, label: 'My personal giving' }], required: true, defaultValue: context.personId }, { key: 'year', label: 'Calendar year', required: true, defaultValue: '2026', type: 'number', min: 1900, max: 9999 }]
  const selfDonors = givingManage ? donorFields : [{ key: 'personId', label: 'Person donor', options: [{ value: context.personId, label: 'My personal giving' }], defaultValue: context.personId, required: true } satisfies FieldSpec]

  const givingContent = <>
    <div hidden={!!giftId || fromGiving}>
      <GivingRegister inDetail={!!giftId || fromGiving} period={period} month={setPeriod} open={setGiftId}/>
    </div>
    {fromGiving && depositDesk}
    {giftId && !gift && <Notice>Receipt unavailable. <Button tone="quiet" onClick={() => setGiftId('')}>Return to giving</Button></Notice>}
      {gift && <Panel title={`Contribution ${gift.receiptNumber}`} action={<StatusBadge value={gift.status} />}>
        <div className="chms-breadcrumb"><span>Contribution register</span><span aria-hidden="true"> / </span><span>{gift.receiptNumber}</span></div>
        <div className="chms-identity"><h3>{gift.personId ? <PersonName id={gift.personId} /> : gift.householdId ? householdName(gift.householdId) : 'Anonymous'}</h3><p>{usd(gift.amountCents)} · {gift.date} · {fundName(gift.fundId)}</p></div>
        <p className="chms-inline-note">{gift.method === 'simulated_online' ? 'Simulated online gift — no live payment.' : `${gift.method === 'cash' ? 'Cash' : 'Check'} gift${gift.batchId ? ` · batch ${gift.batchId}` : ''}.`} {gift.status === 'recorded' && 'Recorded is not posted. Cash/check batches must be reconciled before posting.'}</p>
        {gift.memo && <p><strong>Private memo:</strong> {gift.memo}</p>}
        {gift.memorialName && <p><strong>Memorial:</strong> {gift.memorialName}</p>}
        {gift.voidReason && <p><strong>Void reason:</strong> {gift.voidReason}</p>}
        {gift.correctionOfId && <p>Corrects source contribution {gift.correctionOfId}</p>}
        <Actions>
          {givingManage && gift.status === 'recorded' && <Button busy={busy} disabled={!mayPost} onClick={() => click('giving.post', { id: gift.id })}>Post contribution</Button>}
          <Button tone="secondary" busy={busy} onClick={() => click('giving.receipt', { id: gift.id }, `${gift.receiptNumber}.csv`)}>Download acknowledgment</Button>
          {gift.postedEntryId && financeRead && <Button tone="quiet" onClick={() => { go(ledgerPath(gift.postedEntryId)) }}>View source-linked ledger entry</Button>}
          {batch && givingManage && <Button tone="secondary" onClick={() => receipt.fromDeposit ? receipt.close() : go(deposits+'/'+batch.id)}>Open deposit</Button>}
          <Button tone="quiet" onClick={() => setGiftId('')}>Close detail</Button>
        </Actions>
        {givingManage && gift.status !== 'void' && <details>
          <summary>Reasoned void or correction</summary>
          <Notice tone="warning">A posted ledger row cannot be edited. Void creates a reversal. Corrections preserve the original and require a new explicit posting. Cash/check corrections require an open matching batch.</Notice>
          <ActionForm key={`void-${gift.id}`} title="Void contribution" action="giving.void" initialValues={{ id: gift.id }} fields={[{ key: 'reason', label: 'Reason', required: true, kind: 'textarea' }, { ...date, label: 'Reversal date' }]} submitLabel="Void with reason" />
          <ActionForm key={`correct-${gift.id}`} title="Record replacement correction" action="giving.correct" initialValues={{ id: gift.id, personId: gift.personId, householdId: gift.householdId, amount: decimal(gift.amountCents), date: gift.date, fundId: gift.fundId, method: gift.method, campaignId: gift.campaignId, memo: gift.memo ?? '', memorialName: gift.memorialName ?? '' }} fields={[{ key: 'reason', label: 'Correction reason', required: true, kind: 'textarea' }, { key: 'voidDate', label: 'Original reversal date', type: 'date', defaultValue: DEMO_DATE, required: true }, ...giftFields]} submitLabel="Preserve original and record replacement" onSuccess={result => setGiftId(result.record.id)} />
        </details>}
      </Panel>}
  </>
  const statements = (
      <Grid>
        <Panel title="Annual personal giving statements">
          <Notice>Person-attributed gifts only. Household-only and anonymous gifts are not duplicated on personal statements. This is a fictional acknowledgment, not a tax certification.</Notice>
          <ActionForm key={`statement-${context.actorId}`} fields={statementFields} onSubmit={formAction('giving.statement', 'giving-statement.csv')} submitLabel="Generate and download annual statement" />
        </Panel>
        <Panel title="Combined household acknowledgment">
          <Notice>A combined family acknowledgment includes person and household-attributed gifts once each. Do not add its total to personal statements.</Notice>
          <ActionForm key={`household-statement-${context.actorId}`} fields={[{ key: 'householdId', label: 'Household', collection: 'households', options: givingRead ? undefined : [{ value: context.householdId, label: 'My household' }], defaultValue: context.householdId, required: true }, { key: 'year', label: 'Calendar year', type: 'number', required: true, defaultValue: '2026', min: 1900, max: 9999 }]} onSubmit={formAction('giving.householdStatement', 'household-giving-statement.csv')} submitLabel="Generate combined household acknowledgment" />
        </Panel>
      </Grid>
  )
  const designations = <>
      <Panel title="Campaigns and designated funds">
        <p className="chms-intro">Campaign progress is received giving, not ledger posting. Designations limit how restricted funds may be used.</p>
        <DataTable rows={state.collections.campaigns} empty="No campaigns are available. Gifts can still be designated to an available fund." columns={[{ key: 'name', label: 'Campaign' }, { key: 'goalCents', label: 'Goal', render: row => usd(row.goalCents) }, { key: 'receivedCents', label: 'Received', render: row => usd(row.receivedCents) }, { key: 'pledgedCents', label: 'Pledged', render: row => usd(row.pledgedCents) }, { key: 'progress', label: 'Goal progress', render: row => `${row.goalCents ? (100 * row.receivedCents / row.goalCents).toFixed(1) : '0'}%` }]} />
        <h3>Fund designations</h3>
        <DataTable rows={state.collections.funds} empty="No designated funds are available in your parish scope." columns={[{ key: 'name', label: 'Fund' }, { key: 'restriction', label: 'Designation / restriction' }, { key: 'restricted', label: 'Restricted', render: row => row.restricted ? 'Yes' : 'No' }]} />
      </Panel>
      {givingSelf && <Panel title="Pledges and simulated recurring giving">
        <Notice>Plans and installments are local simulations. Saving a plan does not schedule or charge a live payment; each simulated installment is an explicit action.</Notice>
        <h3>Campaign pledges</h3>
        <DataTable rows={state.collections.pledges} empty="No pledges in your authorized records. Use Make a campaign pledge below to record a commitment without taking payment." columns={[{ key: 'id', label: 'Pledge' }, { key: 'campaignId', label: 'Campaign' }, { key: 'amountCents', label: 'Pledged', render: row => usd(row.amountCents) }, { key: 'fulfilledCents', label: 'Attributed received', render: row => usd(row.fulfilledCents) }, { key: 'endDate', label: 'Through' }]} />
        <details><summary>Make a campaign pledge</summary><ActionForm action="giving.pledge" fields={[...selfDonors, amount, { ...fund, defaultValue: 'f002' }, { ...campaign, required: true, defaultValue: 'c001' }, { key: 'startDate', label: 'Start date', type: 'date', required: true, defaultValue: DEMO_DATE }, { key: 'endDate', label: 'End date', type: 'date', required: true, defaultValue: '2027-10-31' }]} submitLabel="Save pledge" /></details>
        <h3>Simulated recurring plans</h3>
        <DataTable rows={state.collections.recurringGifts} empty="No simulated recurring plans in your authorized records. Create a simulated plan below; no payment will be scheduled." columns={[{ key: 'id', label: 'Simulated plan' }, { key: 'amountCents', label: 'Amount', render: row => usd(row.amountCents) }, { key: 'frequency', label: 'Frequency' }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }, { key: 'cancel', label: 'Action', render: row => row.status === 'active' ? <Button tone="quiet" busy={busy} onClick={() => click('giving.cancelRecurring', { id: row.id })}>Cancel plan</Button> : 'Cancelled' }]} />
        <details><summary>Create a simulated recurring plan</summary><ActionForm action="giving.recurring" fields={[...selfDonors, amount, fund, campaign, { key: 'frequency', label: 'Frequency', kind: 'select', defaultValue: 'monthly', options: [{ value: 'monthly', label: 'Monthly' }, { value: 'weekly', label: 'Weekly' }] }, { key: 'startDate', label: 'Start date', type: 'date', defaultValue: DEMO_DATE, required: true }, { key: 'endDate', label: 'Optional end date', type: 'date' }, { key: 'memo', label: 'Dedication / memo', kind: 'textarea' }]} submitLabel="Save simulated plan" /></details>
        <details><summary>Simulate a one-time online gift</summary><ActionForm action="giving.simulatePayment" fields={[...selfDonors, amount, date, fund, campaign, { key: 'paymentKey', label: 'Unique simulation reference', required: true, help: 'Reuse the same reference only to retry the exact same simulated payment.' }, { key: 'memo', label: 'Dedication / memo', kind: 'textarea' }]} submitLabel="Simulate gift — no live charge" onSuccess={result => setGiftId(result.record.id)} /></details>
        <details><summary>Simulate one recurring installment</summary><ActionForm action="giving.simulatePayment" fields={[{ key: 'recurringGiftId', label: 'Recurring plan', collection: 'recurringGifts', required: true }, date, { key: 'paymentKey', label: 'Unique simulation reference', required: true }]} submitLabel="Simulate installment — no live charge" onSuccess={result => setGiftId(result.record.id)} /></details>
      </Panel>}
  </>

  const financeContent = <FinanceDesk period={period} onPeriod={setPeriod} path={route} request={params.get('request') || ''}/>
  const sections = [
    ...(hasGiving ? [{id:'giving',label:'Giving',content:givingContent}] : []),
    ...(givingManage ? [{id:'deposits',label:'Deposits',content:depositDesk}]:[]),
    ...(hasGiving ? [{id:'statements',label:'Statements',content:statements},{id:'funds',label:'Funds & plans',content:designations}] : []),
    {id:'finance',label:'Finance',content:financeContent},
  ]
  return <div className="steward-desk">
    <header className="steward-title">
      <h1>Stewardship &amp; Finance</h1>
      <span>Fictional data · No live transfers</span>
    </header>
    {localError && localError !== error && <Notice tone="danger">{localError}</Notice>}
    <Tabs className="chms-section-tabs" kind="page" label="Stewardship sections" value={tab} onChange={setTab} items={sections.map(item => item.id === tab ? item : {...item,content:null})}/>
  </div>
}
