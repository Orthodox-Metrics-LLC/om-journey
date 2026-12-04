import { useEffect, useMemo, useRef, useState } from 'react'
import { Tabs } from '../../components/omj'
import { useChms } from '../api'
import { can, decimal, DEMO_DATE, safeCsv } from '../core'
import { ActionForm, Actions, Button, DataTable, download, Field, Grid, Link, MetricCard, Notice, PageHeader, Panel, PersonName, StatusBadge, usd } from '../ui'
import type { FieldSpec } from '../ui'
import { exactSum } from '../management-report'
import { ACTIVITY_MONTHS, monthlyCouncilReport } from './stewardship'

const amount: FieldSpec = { key: 'amount', label: 'Amount (USD)', required: true, help: 'Enter dollars with at most two decimal places. Stored as exact integer cents.' }
const fund: FieldSpec = { key: 'fundId', label: 'Designated fund', collection: 'funds', required: true, defaultValue: 'f001' }
const campaign: FieldSpec = { key: 'campaignId', label: 'Campaign (optional)', collection: 'campaigns', help: 'Building campaign c001 belongs to restricted fund f002.' }
const donorFields: FieldSpec[] = [{ key: 'personId', label: 'Person donor (optional)', collection: 'people' }, { key: 'householdId', label: 'Household donor (optional)', collection: 'households', help: 'Leave both blank for anonymous staff-recorded gifts. A person’s household is resolved automatically.' }]
const date: FieldSpec = { key: 'date', label: 'Gift / expense date', type: 'date', required: true, defaultValue: DEMO_DATE }
const giftFields: FieldSpec[] = [...donorFields, amount, date, fund, { key: 'method', label: 'Method', required: true, kind: 'select', defaultValue: 'cash', options: [{ value: 'cash', label: 'Cash' }, { value: 'check', label: 'Check' }, { value: 'simulated_online', label: 'Simulated online — no live payment' }] }, { key: 'batchId', label: 'Cash/check batch', collection: 'givingBatches', help: 'Requires an open batch with matching date and method. Online simulations have no batch.' }, campaign, { key: 'eventId', label: 'Related event (optional)', collection: 'events' }, { key: 'memorialName', label: 'Memorial dedication (optional)' }, { key: 'memo', label: 'Private giving memo', kind: 'textarea' }]
function currentPath(path?: string) { if (path?.includes('?') || typeof window === 'undefined') return path ?? ''; return !path || path === window.location.pathname ? (path ?? window.location.pathname) + window.location.search : path }
function query(path?: string) { return new URLSearchParams(currentPath(path).split('?')[1] ?? '') }

export default function StewardshipPage({ path }: { path?: string } = {}) {
  const { state, context, command, busy, error, notice } = useChms()
  const [tab, setTab] = useState(query(path).get('tab') === 'finance' || currentPath(path).includes('/finance') ? 'finance' : 'giving')
  const [period, setPeriod] = useState('2026-10')
  const [search, setSearch] = useState('')
  const [giftStatus, setGiftStatus] = useState('')
  const [page, setPage] = useState(0)
  const [giftId, setGiftId] = useState(query(path).get('contribution') ?? '')
  const [batchId, setBatchId] = useState('')
  const [requestId, setRequestId] = useState(query(path).get('request') ?? '')
  const [requestSearch, setRequestSearch] = useState('')
  const [requestStatus, setRequestStatus] = useState('')
  const [ledgerId, setLedgerId] = useState('')
  const [ledgerPage, setLedgerPage] = useState(0)
  const [localError, setLocalError] = useState('')
  const previousActor = useRef(context.actorId)
  useEffect(() => { const params = query(path); if (params.get('tab') === 'finance' || currentPath(path).includes('/finance')) setTab('finance'); if (params.get('contribution')) setGiftId(params.get('contribution')!); if (params.get('request')) { setRequestId(params.get('request')!); setTab('finance') } }, [path])
  useEffect(() => {
    if (previousActor.current === context.actorId) return
    previousActor.current = context.actorId
    setGiftId(''); setBatchId(''); setRequestId(''); setLedgerId(''); setLocalError('')
    setGiftStatus(''); setRequestSearch(''); setRequestStatus(''); setLedgerPage(0)
  }, [context.actorId])
  useEffect(() => {
    const route = () => { const params = query(); if (params.get('contribution')) { setGiftId(params.get('contribution')!); setTab('giving') } if (params.get('request')) { setRequestId(params.get('request')!); setTab('finance') } if (params.get('tab') === 'finance') setTab('finance') }
    window.addEventListener('omj:route-pushed', route); window.addEventListener('popstate', route)
    return () => { window.removeEventListener('omj:route-pushed', route); window.removeEventListener('popstate', route) }
  }, [])
  useEffect(() => { setPage(0) }, [period, search, giftStatus])
  useEffect(() => { setLedgerPage(0) }, [period])
  const givingManage = can(context, 'giving.manage'), givingRead = can(context, 'giving.read'), givingSelf = can(context, 'giving.self')
  const financeManage = can(context, 'finance.manage'), financeRead = can(context, 'finance.read'), financeSummary = can(context, 'finance.summary'), approve = can(context, 'finance.approve')
  const contributions = state.collections.contributions
  const gift = contributions.find(row => row.id === giftId)
  const batch = state.collections.givingBatches.find(row => row.id === batchId)
  const request = state.collections.financialRequests.find(row => row.id === requestId)
  const ledger = state.collections.financialEntries.find(row => row.id === ledgerId)
  const fundName = (id: string) => state.collections.funds.find(row => row.id === id)?.name ?? id
  const householdName = (id: string) => state.collections.households.find(row => row.id === id)?.name ?? `Household ${id}`
  const active = contributions.filter(row => row.status !== 'void')
  const monthContributions = contributions.filter(row => row.date.slice(0, 7) === period)
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    const matchingPeople = new Set(state.collections.people.filter(row => [row.firstName, row.lastName].filter(Boolean).join(' ').toLowerCase().includes(term)).map(row => row.id))
    const matchingHouseholds = new Set(state.collections.households.filter(row => String(row.name ?? '').toLowerCase().includes(term)).map(row => row.id))
    const matchingFunds = new Set(state.collections.funds.filter(row => String(row.name ?? '').toLowerCase().includes(term)).map(row => row.id))
    return contributions.filter(row => row.date.slice(0, 7) === period && (!giftStatus || row.status === giftStatus) && (!term || [row.id, row.personId, row.householdId, row.receiptNumber, row.fundId, row.method].some(value => String(value ?? '').toLowerCase().includes(term)) || matchingPeople.has(row.personId) || matchingHouseholds.has(row.householdId) || matchingFunds.has(row.fundId))).sort((a, b) => b.date.localeCompare(a.date))
  }, [contributions, period, search, giftStatus, state.collections.people, state.collections.households, state.collections.funds])
  const total = exactSum(active.filter(row => row.date.slice(0, 7) === period).map(row => row.amountCents))
  const posted = exactSum(active.filter(row => row.status === 'posted' && row.date.slice(0, 7) === period).map(row => row.amountCents))
  const report = financeRead || financeSummary ? monthlyCouncilReport(state, context, period) : undefined
  const requests = state.collections.financialRequests
  const visibleRequests = useMemo(() => {
    const term = requestSearch.trim().toLowerCase()
    return requests.filter(row => (!requestStatus || row.status === requestStatus) && (!term || [row.id, row.payee, row.purpose, row.type, row.evidenceReference, row.fundId].some(value => String(value ?? '').toLowerCase().includes(term))))
  }, [requests, requestSearch, requestStatus])
  const monthEntries = state.collections.financialEntries.filter(row => row.date.slice(0, 7) === period)
  const registerPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 40) - 1))
  const entryPage = Math.min(ledgerPage, Math.max(0, Math.ceil(monthEntries.length / 60) - 1))
  const submit = async (action: string, payload: Record<string, any>, filename?: string) => {
    setLocalError('')
    try { const result = await command(action, payload); if (filename && result.csv) download(filename, result.csv); return result }
    catch (reason) { setLocalError(reason instanceof Error ? reason.message : 'Action failed.'); throw reason }
  }
  const click = (action: string, payload: Record<string, any>, filename?: string) => { void submit(action, payload, filename).catch(() => {}) }
  const formAction = (action: string, filename?: string) => (values: Record<string, any>) => submit(action, values, filename)
  const statementFields: FieldSpec[] = [{ key: 'personId', label: 'Statement person', collection: 'people', required: true, defaultValue: context.personId }, { key: 'year', label: 'Calendar year', required: true, defaultValue: '2026', type: 'number', min: 1900, max: 9999 }]
  const selfDonors = givingManage ? donorFields : [{ key: 'personId', label: 'Person donor', collection: 'people', defaultValue: context.personId, required: true } satisfies FieldSpec]

  const givingContent = <>
    {givingRead || givingSelf ? <>
      <p className="chms-intro">{givingManage ? 'Record gifts, reconcile counted deposits, then post contributions explicitly. Open a receipt to review its source and acknowledgment.' : givingRead ? 'Review authorized giving records and download acknowledgments. Only explicitly posted gifts appear in the management ledger.' : 'Review your family’s gifts, manage pledges and download acknowledgments. All online giving here is simulated.'}</p>
      <div className="chms-summary-strip">
        <MetricCard label={givingRead ? 'Received this month' : 'Your family giving this month'} value={usd(total)} context={`${period} · voided gifts excluded`} className="chms-summary-item" />
        <MetricCard label="Explicitly posted" value={usd(posted)} context="Only posted contributions; voided gifts excluded" className="chms-summary-item" />
        <MetricCard label="Contributions" value={monthContributions.length} context="Visible records in the selected month, before search filters" className="chms-summary-item" />
      </div>
      <Panel title="Contribution register" action={<span className="chms-count">{filtered.length} matching</span>}>
        <div className="chms-toolbar">
          <Field label="Activity month" type="month" value={period} onChange={event => setPeriod(event.target.value || '2026-10')} />
          <Field label="Search receipt, ID, method or fund" placeholder="Receipt, donor name, ID or fund" value={search} onChange={event => setSearch(event.target.value)} />
          <Field label="Contribution status" kind="select" value={giftStatus} options={[{ value: '', label: 'All statuses' }, { value: 'recorded', label: 'Recorded' }, { value: 'posted', label: 'Posted' }, { value: 'void', label: 'Void' }]} onChange={event => setGiftStatus(event.target.value)} />
          {(search || giftStatus) && <Button tone="quiet" onClick={() => { setSearch(''); setGiftStatus('') }}>Clear contribution filters</Button>}
        </div>
        <p className="chms-inline-note">Select a receipt to open its detail. Monthly totals above include all authorized records for the month, not just search results.</p>
        <DataTable rows={filtered.slice(registerPage * 40, registerPage * 40 + 40)} empty={search || giftStatus ? 'No contributions match these filters. Clear the filters or choose another activity month.' : givingManage ? 'No contributions for this month. Choose another month, or use Record a contribution below to record a gift.' : 'No giving records for this month. Choose another activity month to review your available receipts.'} onSelect={row => setGiftId(row.id)} columns={[
          { key: 'receiptNumber', label: 'Receipt / open detail' },
          { key: 'date', label: 'Date' },
          { key: 'donor', label: 'Donor', render: row => row.personId ? <PersonName id={row.personId} /> : row.householdId ? householdName(row.householdId) : 'Anonymous' },
          { key: 'amountCents', label: 'Amount', render: row => usd(row.amountCents) },
          { key: 'fundId', label: 'Fund', render: row => <div className="chms-identity"><span>{fundName(row.fundId)}</span><small className="chms-muted">{row.fundId}</small></div> },
          { key: 'method', label: 'Method', render: row => row.method === 'simulated_online' ? 'Simulated online' : row.method },
          { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> },
        ]} />
        <div className="chms-toolbar">
          <Actions>
            <Button tone="quiet" disabled={registerPage === 0} onClick={() => setPage(registerPage - 1)}>Previous 40</Button>
            <span className="chms-muted">Page {registerPage + 1} of {Math.max(1, Math.ceil(filtered.length / 40))}</span>
            <Button tone="quiet" disabled={(registerPage + 1) * 40 >= filtered.length} onClick={() => setPage(registerPage + 1)}>Next 40</Button>
          </Actions>
          <Button tone="secondary" onClick={() => download(`giving-visible-${period}.csv`, safeCsv([['Receipt', 'Date', 'Person ID', 'Household ID', 'Fund', 'Method', 'Amount USD', 'Status'], ...filtered.map(row => [row.receiptNumber, row.date, row.personId, row.householdId, row.fundId, row.method, decimal(row.amountCents), row.status])]))}>Export visible register</Button>
        </div>
      </Panel>
      {giftId && !gift && <Notice>This contribution is not available in your authorized records. Select an available receipt from the register.</Notice>}
      {gift && <Panel title={`Contribution ${gift.receiptNumber}`} action={<StatusBadge value={gift.status} />}>
        <div className="chms-breadcrumb"><span>Contribution register</span><span aria-hidden="true"> / </span><span>{gift.receiptNumber}</span></div>
        <div className="chms-identity"><h3>{gift.personId ? <PersonName id={gift.personId} /> : gift.householdId ? householdName(gift.householdId) : 'Anonymous'}</h3><p>{usd(gift.amountCents)} · {gift.date} · {fundName(gift.fundId)}</p></div>
        <p className="chms-inline-note">{gift.method === 'simulated_online' ? 'Simulated online gift — no live payment.' : `${gift.method === 'cash' ? 'Cash' : 'Check'} gift${gift.batchId ? ` · batch ${gift.batchId}` : ''}.`} {gift.status === 'recorded' && 'Recorded is not posted. Cash/check batches must be reconciled before posting.'}</p>
        {gift.memo && <p><strong>Private memo:</strong> {gift.memo}</p>}
        {gift.memorialName && <p><strong>Memorial:</strong> {gift.memorialName}</p>}
        {gift.voidReason && <p><strong>Void reason:</strong> {gift.voidReason}</p>}
        {gift.correctionOfId && <p>Corrects source contribution {gift.correctionOfId}</p>}
        <Actions>
          {givingManage && gift.status === 'recorded' && <Button busy={busy} onClick={() => click('giving.post', { id: gift.id })}>Post contribution</Button>}
          <Button tone="secondary" busy={busy} onClick={() => click('giving.receipt', { id: gift.id }, `${gift.receiptNumber}.csv`)}>Download acknowledgment</Button>
          {gift.postedEntryId && financeRead && <Button tone="quiet" onClick={() => { setLedgerId(gift.postedEntryId); setTab('finance') }}>View source-linked ledger entry</Button>}
          <Button tone="quiet" onClick={() => setGiftId('')}>Close detail</Button>
        </Actions>
        {givingManage && gift.status !== 'void' && <details>
          <summary>Reasoned void or correction</summary>
          <Notice tone="warning">A posted ledger row cannot be edited. Void creates a reversal. Corrections preserve the original and require a new explicit posting. Cash/check corrections require an open matching batch.</Notice>
          <ActionForm key={`void-${gift.id}`} title="Void contribution" action="giving.void" initialValues={{ id: gift.id }} fields={[{ key: 'reason', label: 'Reason', required: true, kind: 'textarea' }, { ...date, label: 'Reversal date' }]} submitLabel="Void with reason" />
          <ActionForm key={`correct-${gift.id}`} title="Record replacement correction" action="giving.correct" initialValues={{ id: gift.id, personId: gift.personId, householdId: gift.householdId, amount: decimal(gift.amountCents), date: gift.date, fundId: gift.fundId, method: gift.method, campaignId: gift.campaignId, memo: gift.memo ?? '', memorialName: gift.memorialName ?? '' }} fields={[{ key: 'reason', label: 'Correction reason', required: true, kind: 'textarea' }, { key: 'voidDate', label: 'Original reversal date', type: 'date', defaultValue: DEMO_DATE, required: true }, ...giftFields]} submitLabel="Preserve original and record replacement" onSuccess={result => setGiftId(result.record.id)} />
        </details>}
      </Panel>}
      {givingManage && <Panel title="Record giving and reconcile batches">
        <p className="chms-intro">Cash/check workflow: open a matching-date batch → record gifts → reconcile the counted deposit → post each contribution. Recording alone never posts to the ledger.</p>
        <Grid>
          <details><summary>Open a cash or check batch</summary><p className="chms-inline-note">Start a separate batch for each date and payment method.</p><ActionForm action="giving.openBatch" fields={[{ key: 'name', label: 'Batch name', required: true }, date, { key: 'eventId', label: 'Sunday service (optional)', collection: 'events' }, { key: 'method', label: 'Batch method', kind: 'select', required: true, defaultValue: 'cash', options: [{ value: 'cash', label: 'Cash' }, { value: 'check', label: 'Check' }] }]} submitLabel="Open batch" onSuccess={result => setBatchId(result.record.id)} /></details>
          <details><summary>Record a contribution</summary><p className="chms-inline-note">Identify the donor, enter the gift and designation, then add any dedication or private memo. Anonymous staff-recorded gifts are supported.</p><ActionForm action="giving.record" fields={giftFields} submitLabel="Record gift (not posted)" onSuccess={result => setGiftId(result.record.id)} /></details>
        </Grid>
        <h3>Batch reconciliation</h3>
        <Field label="Select batch for reconciliation" kind="select" value={batchId} options={[{ value: '', label: 'Choose batch' }, ...state.collections.givingBatches.map(row => ({ value: row.id, label: `${row.name} — ${row.status}` }))]} onChange={event => setBatchId(event.target.value)} />
        {!batch && <p className="chms-empty-state">Choose a batch to compare recorded gifts with your counted cash/check deposit, or open a new batch above.</p>}
        {batch && <>
          <div className="chms-identity"><h3>{batch.name}</h3><p>{batch.date} · {batch.method} · <StatusBadge value={batch.status} /></p></div>
          <div className="chms-summary-strip">
            <div className="chms-summary-item"><span>Recorded total</span><strong>{usd(batch.actualAmountCents)}</strong></div>
            <div className="chms-summary-item"><span>Counted deposit</span><strong>{batch.expectedAmountCents == null ? 'Not counted' : usd(batch.expectedAmountCents)}</strong></div>
            <div className="chms-summary-item"><span>Recorded minus counted</span><strong>{batch.expectedAmountCents == null ? 'Not counted' : usd(exactSum([batch.actualAmountCents, -batch.expectedAmountCents]))}</strong></div>
          </div>
          <p className="chms-inline-note">{batch.status === 'reconciled' ? 'Totals match. Recorded contributions can now be explicitly posted below.' : 'Enter the deposit total you actually counted. Posting is blocked until recorded and counted totals match exactly.'}</p>
          <ActionForm key={`reconcile-${batch.id}-${state.revision}`} action="giving.reconcile" initialValues={{ batchId: batch.id }} fields={[{ key: 'expectedAmount', label: 'Counted cash / check deposit total (USD)', required: true, defaultValue: decimal(batch.expectedAmountCents ?? batch.actualAmountCents) }]} submitLabel="Reconcile counted amount" />
          <DataTable rows={contributions.filter(row => row.batchId === batch.id)} empty="No gifts in this batch yet. Record a contribution above using this batch’s date and method." onSelect={row => setGiftId(row.id)} columns={[{ key: 'receiptNumber', label: 'Contribution detail' }, { key: 'amountCents', label: 'Amount', render: row => usd(row.amountCents) }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }, { key: 'post', label: 'Posting', render: row => row.status === 'recorded' ? <Button size="sm" busy={busy} disabled={batch.status !== 'reconciled'} onClick={() => click('giving.post', { id: row.id })}>Post</Button> : row.status }]} />
        </>}
      </Panel>}
      <Grid>
        <Panel title="Annual personal giving statements">
          <Notice>Person-attributed gifts only. Household-only and anonymous gifts are not duplicated on personal statements. This is a fictional acknowledgment, not a tax certification.</Notice>
          <ActionForm key={`statement-${context.actorId}`} fields={statementFields} onSubmit={formAction('giving.statement', 'giving-statement.csv')} submitLabel="Generate and download annual statement" />
        </Panel>
        <Panel title="Combined household acknowledgment">
          <Notice>A combined family acknowledgment includes person and household-attributed gifts once each. Do not add its total to personal statements.</Notice>
          <ActionForm key={`household-statement-${context.actorId}`} fields={[{ key: 'householdId', label: 'Household', collection: 'households', defaultValue: context.householdId, required: true }, { key: 'year', label: 'Calendar year', type: 'number', required: true, defaultValue: '2026', min: 1900, max: 9999 }]} onSubmit={formAction('giving.householdStatement', 'household-giving-statement.csv')} submitLabel="Generate combined household acknowledgment" />
        </Panel>
      </Grid>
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
    </> : <Notice>Private giving records are not available for your parish role. Finance approvers can use the Finance tab; private donors remain protected.</Notice>}
  </>

  const financeContent = <>
    <p className="chms-intro">Submit a request, obtain independent approval, then record the approved expense. Every step is local; no payment or transfer is sent.</p>
    {report && <>
      <div className="chms-toolbar"><Field label="Report month" type="month" value={period} onChange={event => setPeriod(event.target.value || '2026-10')} /><span className="chms-inline-note">Month applies to posted totals, council report, budgets and ledger. Requests below cover all dates.</span></div>
      <div className="chms-summary-strip">
        <MetricCard label="Posted income" value={usd(report.incomeCents)} context={period} className="chms-summary-item" />
        <MetricCard label="Posted expense" value={usd(report.expenseCents)} context={period} className="chms-summary-item" />
        <MetricCard label="Management net" value={usd(report.netCents)} context="Posted activity, including reasoned reversals" className="chms-summary-item" />
      </div>
    </>}
    {!report && <Notice>Your role can submit and track its own requests but cannot view financial budgets, donor records or parish ledger totals.</Notice>}
    <Panel title="Reimbursements, invoices, purchases and expense requests" action={<span className="chms-count">{requests.length} authorized</span>}>
      <div className="chms-summary-strip">
        <div className="chms-summary-item"><span>Awaiting independent review</span><strong>{requests.filter(row => row.status === 'submitted').length}</strong></div>
        <div className="chms-summary-item"><span>Approved, not recorded</span><strong>{requests.filter(row => row.status === 'approved').length}</strong></div>
        <div className="chms-summary-item"><span>Expense recorded</span><strong>{requests.filter(row => row.status === 'paid').length}</strong></div>
      </div>
      <p className="chms-inline-note">Counts cover your authorized requests across all dates, before search filters. “Paid” is the recorded status in this demonstration, not evidence of a transfer.</p>
      <details><summary>Submit a financial request</summary><p className="chms-inline-note">Choose the request type, amount and designation, then identify the payee and purpose. Evidence is a textual reference only, not an attachment.</p><ActionForm action="finance.submitRequest" fields={[{ key: 'type', label: 'Request type', kind: 'select', defaultValue: 'reimbursement', options: ['reimbursement', 'invoice', 'purchase', 'expense'].map(value => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) })) }, amount, fund, date, { key: 'payee', label: 'Payee', required: true }, { key: 'purpose', label: 'Purpose and designated use', kind: 'textarea', required: true }, { key: 'evidenceReference', label: 'Invoice / evidence reference (not an upload)', help: 'Local textual reference only; no attachment or payment is sent.' }]} submitLabel="Submit for independent approval" onSuccess={result => setRequestId(result.record.id)} /></details>
      <div className="chms-toolbar">
        <Field label="Search financial requests" placeholder="Request ID, payee, purpose or reference" value={requestSearch} onChange={event => setRequestSearch(event.target.value)} />
        <Field label="Financial request status" kind="select" value={requestStatus} options={[{ value: '', label: 'All statuses' }, { value: 'submitted', label: 'Submitted' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: 'paid', label: 'Paid' }, { value: 'voided', label: 'Voided' }]} onChange={event => setRequestStatus(event.target.value)} />
        {(requestSearch || requestStatus) && <Button tone="quiet" onClick={() => { setRequestSearch(''); setRequestStatus('') }}>Clear request filters</Button>}
        <span className="chms-count">{visibleRequests.length} matching</span>
      </div>
      <DataTable rows={visibleRequests} empty={requestSearch || requestStatus ? 'No requests match these filters. Clear the filters to see all authorized requests.' : 'No financial requests in your authorized records. Use Submit a financial request above to begin independent review.'} onSelect={row => setRequestId(row.id)} columns={[{ key: 'id', label: 'Request detail' }, { key: 'type', label: 'Type' }, { key: 'date', label: 'Date' }, { key: 'purpose', label: 'Purpose', render: row => <div className="chms-identity"><span>{row.purpose}</span><small className="chms-muted">{row.payee}</small></div> }, { key: 'amountCents', label: 'Amount', render: row => usd(row.amountCents) }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }]} />
    </Panel>
    {requestId && !request && <Notice>This financial request is not available in your authorized records. Select an available request from the list.</Notice>}
    {request && <Panel title={`Financial request ${request.id}`} action={<StatusBadge value={request.status} />}>
      <div className="chms-breadcrumb"><span>Financial requests</span><span aria-hidden="true"> / </span><span>{request.id}</span></div>
      <div className="chms-identity"><h3>{request.payee}</h3><p>{request.purpose}</p></div>
      <div className="chms-summary-strip">
        <div className="chms-summary-item"><span>Requested amount</span><strong>{usd(request.amountCents)}</strong></div>
        <div className="chms-summary-item"><span>Designated fund</span><strong>{fundName(request.fundId)}</strong></div>
        <div className="chms-summary-item"><span>Request date</span><strong>{request.date}</strong></div>
      </div>
      <p><strong>Evidence reference:</strong> {request.evidenceReference || 'None recorded'}</p>
      <p><strong>Review:</strong> {request.reviewReason || 'Pending'}</p>
      {approve && request.status === 'submitted' && request.requestedBy !== context.actorId && request.personId !== context.personId ? <>
        <h3>Independent decision</h3><p className="chms-inline-note">Review the purpose, designation and evidence before approving or rejecting. A reason is required; approval does not send payment.</p>
        <ActionForm key={`review-${request.id}`} action="finance.reviewRequest" initialValues={{ id: request.id }} fields={[{ key: 'decision', label: 'Decision', kind: 'select', required: true, defaultValue: 'approved', options: [{ value: 'approved', label: 'Approve' }, { value: 'rejected', label: 'Reject' }] }, { key: 'reason', label: 'Independent review reason', kind: 'textarea', required: true }]} submitLabel="Commit independent decision" />
      </> : request.status === 'submitted' && <Notice>Independent priest, administrator or council approval is required. You cannot review your own request; treasurers do not have approval capability.</Notice>}
      {financeManage && request.status === 'approved' && <><h3>Record the approved expense</h3><p className="chms-inline-note">Uses the independently approved amount and fund. This creates a source-linked ledger entry without transferring funds.</p><ActionForm key={`expense-${request.id}`} action="finance.recordExpense" initialValues={{ requestId: request.id }} fields={[date]} submitLabel="Record approved expense (no transfer)" /></>}
      <Actions>{request.postedEntryId && financeRead && <Button tone="quiet" onClick={() => setLedgerId(request.postedEntryId)}>View immutable expense entry</Button>}<Button tone="quiet" onClick={() => setRequestId('')}>Close request</Button></Actions>
    </Panel>}
    {report && <Panel title="Monthly council management report">
      <p className="chms-intro">{period} · Compare posted activity with monthly fund budgets. This report excludes donor detail.</p>
      <Notice tone="warning">{report.boundary}</Notice>
      <DataTable rows={report.funds.map(row => ({ ...row, id: row.fundId, tenantId: context.tenantId, createdAt: '', updatedAt: '' }))} empty="No fund report rows are available for this parish scope." columns={[{ key: 'name', label: 'Fund' }, { key: 'incomeBudgetCents', label: 'Income budget', render: row => usd(row.incomeBudgetCents) }, { key: 'actualIncomeCents', label: 'Income actual', render: row => usd(row.actualIncomeCents) }, { key: 'expenseBudgetCents', label: 'Expense budget', render: row => usd(row.expenseBudgetCents) }, { key: 'actualExpenseCents', label: 'Expense actual', render: row => usd(row.actualExpenseCents) }, { key: 'managementBalanceCents', label: 'Management balance', render: row => usd(row.managementBalanceCents) }]} />
      <Actions><Button tone="secondary" busy={busy} onClick={() => click('finance.councilReport', { month: period }, `council-${period}.csv`)}>Generate council CSV</Button>{financeRead && <Button tone="secondary" busy={busy} onClick={() => click('finance.accountingExport', {}, 'management-accounting.csv')}>Export source-linked accounting CSV</Button>}</Actions>
    </Panel>}
    {financeManage && <Panel title="Budget administration">
      <p className="chms-intro">Maintain an income or expense budget for each designated fund and month. Saving updates the matching monthly fund/category budget.</p>
      <ActionForm key={`budget-${period}`} action="finance.saveBudget" initialValues={{ month: period }} fields={[{ key: 'month', label: 'Budget month', type: 'month', required: true, defaultValue: period }, fund, { key: 'category', label: 'Budget category', kind: 'select', defaultValue: 'expense', options: [{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }] }, amount]} submitLabel="Save monthly fund budget" />
      <h3>Budgets for {period}</h3>
      <DataTable rows={state.collections.budgets.filter(row => row.month === period)} empty="No budgets for this month. Save a monthly fund budget above to begin the comparison." columns={[{ key: 'fundId', label: 'Fund', render: row => fundName(row.fundId) }, { key: 'category', label: 'Category' }, { key: 'amountCents', label: 'Budget', render: row => usd(row.amountCents) }]} />
    </Panel>}
    {financeRead && <Panel title="Read-only management ledger" action={<span className="chms-count">{monthEntries.length} entries · {period}</span>}>
      <p className="chms-intro">Original operations finances are unchanged. This separate ledger contains contribution sources, approved expenses and append-only reversals.</p>
      <DataTable rows={monthEntries.slice(entryPage * 60, entryPage * 60 + 60)} empty="No posted ledger entries for this month. Choose another report month, or complete the explicit posting workflow for a gift or approved expense." onSelect={row => setLedgerId(row.id)} columns={[{ key: 'id', label: 'Entry detail' }, { key: 'date', label: 'Date' }, { key: 'kind', label: 'Kind' }, { key: 'fundId', label: 'Fund', render: row => fundName(row.fundId) }, { key: 'amountCents', label: 'Signed amount', render: row => usd(row.amountCents) }, { key: 'sourceContributionId', label: 'Contribution source' }, { key: 'sourceRequestId', label: 'Request source' }]} />
      <Actions><Button tone="quiet" disabled={entryPage === 0} onClick={() => setLedgerPage(entryPage - 1)}>Previous 60</Button><span className="chms-muted">Page {entryPage + 1} of {Math.max(1, Math.ceil(monthEntries.length / 60))}</span><Button tone="quiet" disabled={(entryPage + 1) * 60 >= monthEntries.length} onClick={() => setLedgerPage(entryPage + 1)}>Next 60</Button></Actions>
      <p className="chms-inline-note">Showing up to 60 entries per page for this month. The accounting CSV includes all authorized entries and full source links.</p>
      {ledger && <>
        <div className="chms-breadcrumb"><span>Management ledger</span><span aria-hidden="true"> / </span><span>{ledger.id}</span></div>
        <div className="chms-identity"><h3>{ledger.id}</h3><p>{ledger.kind} · {ledger.date} · {usd(ledger.amountCents)} · {fundName(ledger.fundId)}</p></div>
        <p><strong>Source:</strong> {ledger.sourceContributionId || ledger.sourceRequestId || ledger.reversesEntryId}</p>
        {ledger.sourceUrl && <p><Link href={ledger.sourceUrl}>Open full source record</Link></p>}
        {ledger.reversesEntryId && <p>Reverses immutable entry {ledger.reversesEntryId}. Reason: {ledger.reason}</p>}
        {financeManage && ledger.kind === 'expense' && !state.collections.financialEntries.some(row => row.reversesEntryId === ledger.id) && <><Notice tone="warning">Expense entries cannot be edited. A reasoned reversal preserves this entry; submit a new request for any correction.</Notice><ActionForm key={`expense-void-${ledger.id}`} action="finance.voidExpense" initialValues={{ id: ledger.id }} fields={[{ key: 'reason', label: 'Expense reversal reason', required: true, kind: 'textarea' }, date]} submitLabel="Append expense reversal" /></>}
        <Button tone="quiet" onClick={() => setLedgerId('')}>Close entry</Button>
      </>}
    </Panel>}
  </>
  return <div className="chms-page">
    <PageHeader title="Stewardship & financial administration" subtitle="Parish giving, designated funds and independently approved expenses." breadcrumb={<nav className="chms-breadcrumb" aria-label="Breadcrumb"><Link href="/parish">Parish workspace</Link><span aria-hidden="true"> / </span><span aria-current="page">Stewardship</span></nav>} context="Local fictional demonstration · no live payments or transfers" />
    {(error || localError) && <Notice tone="danger">{error || localError}</Notice>}
    {notice && <Notice tone="success">{notice}</Notice>}
    <Tabs className="chms-section-tabs" kind="page" label="Stewardship sections" value={tab} onChange={setTab} items={[{ id: 'giving', label: 'Giving', content: givingContent }, { id: 'finance', label: 'Finance', content: financeContent }]} />
    <p className="chms-inline-note">Seed activity months: {ACTIVITY_MONTHS[0]} through {ACTIVITY_MONTHS.at(-1)}. Choose any valid month for new activity and reports. New records persist through the local ChMS API; existing operations and IndexedDB are preserved.</p>
  </div>
}
