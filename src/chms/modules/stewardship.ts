import { giftChanged, giftReview, serviceOnDate } from '../stewardship/deposit'
import { currentPerson, listedMember } from './member-scope'
import { eventVisible } from './events'
import { addRow, businessDate, can, ChmsError, DEMO_DATE, DEMO_NOW, findRow, makeRow, reference, requireCapability, rows, safeCsv, text, moneyCents, decimal, usd } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, Collections, CommandDefinition, DomainModule } from '../core'

export const STEWARDSHIP_COLLECTIONS: DomainModule['collections'] = ['contributions', 'givingBatches', 'campaigns', 'pledges', 'funds', 'recurringGifts', 'financialEntries', 'budgets', 'financialRequests']
export const ACTIVITY_MONTHS = Array.from({ length: 12 }, (_, n) => n < 2 ? `2025-${11 + n}` : `2026-${String(n - 1).padStart(2, '0')}`)
const methods = ['cash', 'check', 'simulated_online']
const requestTypes = ['reimbursement', 'invoice', 'purchase', 'expense']
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext) { if (context.tenantId !== state.tenantId) fail('Parish scope does not match.', 403) }
function sum(values: number[]): number { let result = 0; for (const value of values) { if (!Number.isSafeInteger(value) || !Number.isSafeInteger(result + value)) fail('Money total exceeds the exact integer-cent range.'); result += value } return result }
function month(value: unknown): string { const v = text(value, 'Month', true, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) fail('Month must use YYYY-MM.'); return v }
function dated(value: unknown): string { const date = businessDate(value); if (date > DEMO_DATE) fail('Financial activity cannot be after the demo business date.'); return date }
function pick(row: ChmsRow, fields: string[]): ChmsRow { return Object.fromEntries(['id', 'tenantId', 'createdAt', 'updatedAt', ...fields].filter(key => key in row).map(key => [key, structuredClone(row[key])])) as ChmsRow }
function publicEvent(event: ChmsRow) {
  return event.visibility === 'public' || (event.visibility == null && event.public === true)
}
function visibleGivingEvent(state: ChmsState, context: ChmsContext, event: ChmsRow) {
  // Earlier giving fixtures represented published public events as active.
  return eventVisible(state, context, event) ||
    (event.tenantId === context.tenantId && state.tenantId === context.tenantId && event.status === 'active' && publicEvent(event))
}
// A ledger posting keeps its original source even if the calendar invitation changes.
// Check each linked event once per response and never edit the persisted source.
function financialView(state: ChmsState, context: ChmsContext) {
  const visible = new Map<string, boolean>()
  const allowed = (id: string) => {
    if (!visible.has(id)) {
      const event = state.collections.events.find(row => row.id === id && row.tenantId === context.tenantId)
      visible.set(id, !!event && visibleGivingEvent(state, context, event))
    }
    return visible.get(id)
  }
  return (row: ChmsRow) => {
    const view = { ...row }
    // A payment fingerprint embeds the entire designation, including its event ID.
    delete view.sourcePaymentFingerprint
    if (view.eventId && !allowed(view.eventId)) delete view.eventId
    if (view.sourceEventId && !allowed(view.sourceEventId)) delete view.sourceEventId
    return view
  }
}
// A shared address or even a valid household roster never authorizes one
// person's private gifts, receipts or commitments for another person.
function memberDonor(state: ChmsState, context: ChmsContext) {
  const person = rows(state, 'people', context).find(row => row.id === context.personId)
  const home = rows(state, 'households', context).find(row => row.id === context.householdId)
  return can(context, 'giving.self') && currentPerson(person) && listedMember(person, home) &&
    (home?.status === undefined || home.status === 'active')
}
function ownDonor(context: ChmsContext, personId: string, householdId: string) {
  return personId ? personId === context.personId : !!householdId && householdId === context.householdId
}
function ownFamily(state: ChmsState, context: ChmsContext, personId: string, householdId = '') {
  if (can(context, 'giving.manage') || can(context, 'giving.read')) return
  if (!memberDonor(state,context) || !ownDonor(context,personId,householdId))
    fail('Choose your own giving record or a gift made in your household’s name.', 403)
}
function installmentPeriod(plan: ChmsRow, date: string) {
  return plan.frequency === 'monthly' ? date.slice(0, 7) :
    String(Math.floor((Date.parse(date + 'T12:00:00Z') - Date.parse(plan.startDate + 'T12:00:00Z')) / 604800000))
}
function donor(state: ChmsState, context: ChmsContext, payload: Record<string, any>, self = false) {
  if (self) ownFamily(state, context, payload.personId, payload.householdId)
  const person = reference(state, 'people', payload.personId, context, true)
  const household = reference(state, 'households', payload.householdId || person?.householdId, context, true)
  if (person && (!household || person.householdId !== household.id)) fail('The donor and household must belong to the same family.')
  return { personId: person?.id ?? '', householdId: household?.id ?? '', donorType: person ? 'person' : household ? 'household' : 'anonymous' }
}
function designation(state: ChmsState, context: ChmsContext, payload: Record<string, any>) {
  const fund = reference(state, 'funds', payload.fundId, context)!
  if (fund.status !== 'active') fail('This fund is not accepting activity.')
  const campaign = reference(state, 'campaigns', payload.campaignId, context, true)
  if (campaign && (campaign.status !== 'active' || campaign.fundId !== fund.id)) fail('Choose an active campaign assigned to the selected fund.')
  const event = reference(state, 'events', payload.eventId, context, true)
  if (event && (!visibleGivingEvent(state, context, event) || (!can(context, 'giving.manage') && !publicEvent(event)))) fail('This event is not available for giving.', 403)
  return { fundId: fund.id, campaignId: campaign?.id ?? '', eventId: event?.id ?? '' }
}
function validatedGift(state: ChmsState, context: ChmsContext, payload: Record<string, any>, self = false) {
  const identity = donor(state, context, payload, self)
  const amountCents = moneyCents(payload.amount), date = dated(payload.date)
  const person = identity.personId ? findRow(state, 'people', identity.personId, context) : undefined
  if (person?.status === 'deceased' && person.deceasedDate && date > person.deceasedDate) fail('A deceased donor cannot make a new gift after the recorded deceased date.')
  const method = payload.method === 'online' ? 'simulated_online' : text(payload.method, 'Method', true)
  if (!methods.includes(method)) fail('Choose cash, check or simulated online.')
  const batch = reference(state, 'givingBatches', payload.batchId, context, true)
  if (['cash', 'check'].includes(method)) {
    if (!batch || !['open', 'discrepancy'].includes(batch.status) || batch.method !== method || batch.date !== date) fail('Cash/check requires an open matching-method batch for the gift date.')
    if (batch.eventId) {
      const event = reference(state,'events',batch.eventId,context)!
      if (!eventVisible(state,context,event) || !serviceOnDate(event,date,state.settings.timezone)) fail('Check the service and deposit date before adding another gift.',409)
      if (payload.eventId && text(payload.eventId, 'Related event') !== event.id) fail('This deposit is already tied to another service.',409)
    }
  } else if (batch) fail('Simulated online gifts are not placed in cash/check batches.')
  const target = designation(state, context, payload)
  if (batch?.eventId) target.eventId = batch.eventId
  if (target.campaignId) { const campaign = reference(state, 'campaigns', target.campaignId, context)!; if (date < campaign.startDate || date > campaign.endDate) fail('Gift date must fall within the campaign period.') }
  const memo = text(payload.memo, 'Memo', false, 1000), memorialName = text(payload.memorialName, 'Memorial name', false, 160)
  if (target.fundId === 'f003' && !memo && !memorialName) fail('A memorial gift requires a memorial name or dedication memo.')
  return { ...identity, ...target, amountCents, date, method, batchId: batch?.id ?? '', memo, memorialName }
}
function insertGift(state: ChmsState, context: ChmsContext, fields: Record<string, any>) {
  const record = addRow(state, 'contributions', { ...fields, status: 'recorded', recordedBy: context.actorId, postedEntryId: '', voidReason: '', correctionOfId: fields.correctionOfId ?? '' }, 'gift')
  record.receiptNumber = `OM-${record.id}`
  return record
}
function postGift(state: ChmsState, context: ChmsContext, id: unknown) {
  const gift = reference(state, 'contributions', id, context)!
  const existing = rows(state, 'financialEntries', context).filter(row => row.sourceContributionId === gift.id)
  if (existing.length > 1) fail('Duplicate source posting requires administrator repair.', 409)
  if (existing.length && existing[0].kind !== 'contribution') fail('Contribution source is assigned to an invalid ledger kind.', 409)
  if (gift.status === 'void') fail('Voided contributions cannot be posted.', 409)
  if (existing.length) return { message: 'Contribution was already posted; no duplicate ledger entry was created.', record: existing[0], ids: [gift.id, existing[0].id] }
  if (gift.status !== 'recorded') fail('Only recorded contributions can be posted.', 409)
  if (gift.batchId) {
    const batch = reference(state, 'givingBatches', gift.batchId, context)!
    if (batch.status !== 'reconciled') fail('Reconcile the cash/check batch before posting.', 409)
    const received = sum(activeGifts(state,context).filter(row => row.batchId === batch.id).map(row => row.amountCents))
    if (batch.expectedAmountCents !== received || batch.reconciledAmountCents !== received ||
        batch.date !== gift.date || batch.method !== gift.method || (batch.eventId && gift.eventId !== batch.eventId)) {
      fail('Review this deposit again. Its amount or source has changed.',409)
    }
  }
  if (!Number.isSafeInteger(gift.amountCents) || gift.amountCents <= 0) fail('Contribution amount is invalid.')
  reference(state, 'funds', gift.fundId, context)
  donor(state, context, gift)
  reference(state, 'events', gift.eventId, context, true)
  const campaign = reference(state, 'campaigns', gift.campaignId, context, true)
  if (campaign && campaign.fundId !== gift.fundId) fail('Contribution campaign no longer matches its fund.', 409)
  const entry = addRow(state, 'financialEntries', { kind: 'contribution', direction: 'income', amountCents: gift.amountCents, date: gift.date, fundId: gift.fundId, campaignId: gift.campaignId, sourceContributionId: gift.id, sourceRequestId: '', sourcePersonId: gift.personId, sourceHouseholdId: gift.householdId, sourceBatchId: gift.batchId, sourceEventId: gift.eventId, sourceRecurringGiftId: gift.recurringGiftId ?? '', sourceReceiptNumber: gift.receiptNumber, sourceUrl: `/stewardship?contribution=${encodeURIComponent(gift.id)}`, status: 'posted', postedBy: context.actorId, boundary: 'management-ledger-not-general-ledger' }, 'fin')
  gift.status = 'posted'; gift.postedEntryId = entry.id; gift.updatedAt = DEMO_NOW
  return { message: 'Contribution explicitly posted to the local management ledger.', record: entry, ids: [gift.id, entry.id] }
}
function reverse(state: ChmsState, context: ChmsContext, entry: ChmsRow, reason: string, date: string) {
  if (entry.kind === 'reversal') fail('Reverse the original entry, not a reversal.')
  const prior = rows(state, 'financialEntries', context).find(row => row.reversesEntryId === entry.id)
  if (prior) fail('This entry has already been reversed.', 409)
  return addRow(state, 'financialEntries', { kind: 'reversal', direction: entry.direction, amountCents: -entry.amountCents, date, fundId: entry.fundId, sourceContributionId: '', sourceRequestId: '', reversesEntryId: entry.id, originalSourceContributionId: entry.sourceContributionId || '', originalSourceRequestId: entry.sourceRequestId || '', sourceUrl: entry.sourceUrl, status: 'posted', reason, postedBy: context.actorId, boundary: 'management-ledger-not-general-ledger' }, 'fin')
}
function voidGift(state: ChmsState, context: ChmsContext, payload: Record<string, any>) {
  const gift = reference(state, 'contributions', payload.id, context)!, reason = text(payload.reason, 'Void reason', true, 1000), date = dated(payload.date || DEMO_DATE)
  if (!['recorded', 'posted'].includes(gift.status)) fail('Only recorded or posted gifts can be voided.', 409)
  if (date < gift.date) fail('A reversal date cannot precede the original gift.')
  if (!Object.entries(giftReview(gift)).every(([key,value]) => payload.review?.[key] === value)) fail(giftChanged, 409)
  const entry = rows(state, 'financialEntries', context).find(row => row.sourceContributionId === gift.id && row.kind === 'contribution')
  if (gift.status === 'posted' && !entry) fail('Posted source entry is missing.', 409)
  const reversal = entry ? reverse(state, context, entry, reason, date) : undefined
  gift.status = 'void'; gift.voidReason = reason; gift.voidDate = date; gift.voidedBy = context.actorId; gift.reversalEntryId = reversal?.id ?? ''; gift.updatedAt = DEMO_NOW
  if (gift.batchId) { const batch = reference(state, 'givingBatches', gift.batchId, context)!; batch.status = 'discrepancy'; batch.updatedAt = DEMO_NOW }
  return { message: 'Contribution voided with a reason; any posted entry was preserved and offset by an immutable reversal.', record: gift, ids: [gift.id, ...(reversal ? [reversal.id] : [])] }
}
function activeGifts(state: ChmsState, context: ChmsContext) { return rows(state, 'contributions', context).filter(row => row.status !== 'void') }
const giftPublic = ['personId', 'householdId', 'donorType', 'amountCents', 'date', 'fundId', 'method', 'batchId', 'campaignId', 'eventId', 'status', 'receiptNumber', 'memorialName', 'postedEntryId', 'correctionOfId', 'voidDate']
// Statements can be downloaded and replayed after an invitation expires.
const statementGiftFields = giftPublic.filter(key => key !== 'eventId')
const ledgerFields = ['kind', 'direction', 'amountCents', 'date', 'fundId', 'campaignId', 'sourceContributionId', 'sourceRequestId', 'sourcePersonId', 'sourceHouseholdId', 'sourceBatchId', 'sourceEventId', 'sourceRecurringGiftId', 'sourceReceiptNumber', 'sourceUrl', 'status', 'postedBy', 'reversesEntryId', 'originalSourceContributionId', 'originalSourceRequestId', 'reason', 'boundary']

/** Source-linked, read-only management ledger adapter. It never writes to the original operations repository. */
export function contributionLedgerProjection(state: ChmsState, context: ChmsContext): ChmsRow[] {
  scope(state, context); requireCapability(context, 'finance.read')
  const view = financialView(state, context)
  return rows(state, 'financialEntries', context).filter(row => row.kind === 'contribution' || row.kind === 'reversal' && row.originalSourceContributionId).map(row => view(pick(row, ledgerFields)))
}
export function annualStatement(state: ChmsState, context: ChmsContext, personId: string, year: number | string) {
  scope(state, context)
  if (!can(context, 'giving.read') && !can(context, 'giving.self')) fail('Giving statements are not available for this role.', 403)
  const person = reference(state, 'people', personId, context)!
  ownFamily(state, context, person.id, person.householdId)
  const value = text(year, 'Year', true, 4); if (!/^\d{4}$/.test(value) || +value < 1900 || +value > 9999) fail('Use a four-digit statement year.')
  const gifts = activeGifts(state, context).filter(row => row.personId === person.id && row.date.startsWith(value + '-')).map(row => pick(row, statementGiftFields))
  const totalCents = sum(gifts.map(row => row.amountCents))
  const csv = safeCsv([['St. Mark Parish fictional giving statement', value], ['Person ID', person.id], ['Donor', [person.firstName, person.lastName].filter(Boolean).join(' ')], ['Receipt', 'Date', 'Fund', 'Amount USD', 'Method', 'Status'], ...gifts.map(row => [row.receiptNumber, row.date, row.fundId, decimal(row.amountCents), row.method, row.status]), ['Total', '', '', decimal(totalCents)]])
  return { personId: person.id, year: +value, totalCents, formattedTotal: usd(totalCents), gifts, csv, disclaimer: 'Fictional local acknowledgment, not tax advice. Person-attributed gifts only; household-only gifts are not duplicated onto personal statements. No goods/services valuation is implemented.' }
}
export function householdStatement(state: ChmsState, context: ChmsContext, householdId: string, year: number | string) {
  scope(state, context)
  if (!can(context, 'giving.read') && !can(context, 'giving.self')) fail('Giving statements are not available for this role.', 403)
  const household = reference(state, 'households', householdId, context)!
  ownFamily(state, context, '', household.id)
  const value = text(year, 'Year', true, 4); if (!/^\d{4}$/.test(value) || +value < 1900 || +value > 9999) fail('Use a four-digit statement year.')
  const combined = activeGifts(state, context).filter(row => row.householdId === household.id && row.date.startsWith(value + '-'))
  const gifts = combined.filter(row => can(context, 'giving.read') || ownDonor(context,row.personId,row.householdId))
    .map(row => pick(row, statementGiftFields))
  const totalCents = sum(combined.map(row => row.amountCents))
  const detail = gifts.length < combined.length ? [[`Includes all ${combined.length} gifts. Other members’ personal receipts are private.`]] : []
  const csv = safeCsv([['Fictional combined household acknowledgment', household.name, value], ...detail, ['Receipt', 'Date', 'Person ID (blank = household gift)', 'Fund', 'Amount USD', 'Method', 'Status'], ...gifts.map(row => [row.receiptNumber, row.date, row.personId, row.fundId, decimal(row.amountCents), row.method, row.status]), ['Total', '', '', '', decimal(totalCents)]])
  return { householdId: household.id, year: +value, totalCents, formattedTotal: usd(totalCents), totalGiftCount: combined.length, gifts, csv, disclaimer: 'Combined family acknowledgment includes personal and household-attributed gifts once each. It is not additive to personal statements and is not a tax certification.' }
}
function summaryEntries(state: ChmsState, context: ChmsContext): ChmsRow[] {
  const grouped = new Map<string, number[]>()
  for (const row of rows(state, 'financialEntries', context)) {
    const key = `${row.date.slice(0, 7)}|${row.fundId}|${row.direction}`
    grouped.set(key, [...(grouped.get(key) ?? []), row.amountCents])
  }
  return [...grouped].map(([key, values]) => { const [period, fundId, direction] = key.split('|'); return makeRow(`summary-${period}-${fundId}-${direction}`, { month: period, date: `${period}-01`, fundId, direction, amountCents: sum(values), kind: 'aggregate', status: 'posted', boundary: 'management-ledger-not-general-ledger' }) })
}
export function monthlyCouncilReport(state: ChmsState, context: ChmsContext, period: string) {
  scope(state, context); if (!can(context, 'finance.read') && !can(context, 'finance.summary')) fail('Financial reports are not available for this role.', 403)
  const selectedMonth = month(period), ledger = rows(state, 'financialEntries', context).filter(row => row.date.slice(0, 7) === selectedMonth)
  const budgets = rows(state, 'budgets', context).filter(row => row.month === selectedMonth)
  const funds = rows(state, 'funds', context).map(fund => {
    const actualIncomeCents = sum(ledger.filter(row => row.fundId === fund.id && row.direction === 'income').map(row => row.amountCents))
    const actualExpenseCents = sum(ledger.filter(row => row.fundId === fund.id && row.direction === 'expense').map(row => row.amountCents))
    const incomeBudgetCents = sum(budgets.filter(row => row.fundId === fund.id && row.category === 'income').map(row => row.amountCents))
    const expenseBudgetCents = sum(budgets.filter(row => row.fundId === fund.id && row.category === 'expense').map(row => row.amountCents))
    const through = rows(state, 'financialEntries', context).filter(row => row.fundId === fund.id && row.date.slice(0, 7) <= selectedMonth)
    return { fundId: fund.id, name: fund.name, restricted: fund.restricted, actualIncomeCents, actualExpenseCents, incomeBudgetCents, expenseBudgetCents, incomeVarianceCents: sum([actualIncomeCents, -incomeBudgetCents]), expenseVarianceCents: sum([expenseBudgetCents, -actualExpenseCents]), netCents: sum([actualIncomeCents, -actualExpenseCents]), managementBalanceCents: sum(through.map(row => row.direction === 'income' ? row.amountCents : -row.amountCents)) }
  })
  const incomeCents = sum(funds.map(row => row.actualIncomeCents)), expenseCents = sum(funds.map(row => row.actualExpenseCents)), netCents = sum([incomeCents, -expenseCents])
  const csv = safeCsv([['Month', 'Fund', 'Restricted', 'Income budget USD', 'Income actual USD', 'Income variance USD', 'Expense budget USD', 'Expense actual USD', 'Expense favorable variance USD', 'Net USD', 'Management balance USD'], ...funds.map(row => [selectedMonth, row.name, row.restricted, decimal(row.incomeBudgetCents), decimal(row.actualIncomeCents), decimal(row.incomeVarianceCents), decimal(row.expenseBudgetCents), decimal(row.actualExpenseCents), decimal(row.expenseVarianceCents), decimal(row.netCents), decimal(row.managementBalanceCents)])])
  return { month: selectedMonth, funds, incomeCents, expenseCents, netCents, csv, boundary: 'Management report only: zero opening balances, cash-style posted activity, no double-entry GL, accruals, bank integration or fund-accounting certification. Donor detail is excluded.' }
}
export function accountingCsv(state: ChmsState, context: ChmsContext) {
  scope(state, context); requireCapability(context, 'finance.read')
  return safeCsv([['Entry ID', 'Date', 'Kind', 'Direction', 'Fund', 'Amount USD', 'Contribution ID', 'Request ID', 'Reverses ID', 'Source URL'], ...rows(state, 'financialEntries', context).map(row => [row.id, row.date, row.kind, row.direction, row.fundId, decimal(row.amountCents), row.sourceContributionId, row.sourceRequestId, row.reversesEntryId, row.sourceUrl])])
}
type ReplayScope = 'pledges' | 'recurringGifts' | 'contributions' | 'acknowledgment'
function command(capability: string, run: CommandDefinition['run'], replayScope?: ReplayScope): CommandDefinition {
  const execute: CommandDefinition['run'] = (state, context, payload) => {
    scope(state, context)
    requireCapability(context, capability)
    const result = run(state, context, payload)
    return result.record ? { ...result, record: financialView(state, context)(result.record) } : result
  }
  if (!replayScope) return { capability, run: execute }
  return { capability, run: execute, replay(state, context, payload, previous) {
    // Download actions are read-only. Rebuild them without another audit entry
    // or cached private rows, but never silently retarget a changed receipt.
    if (replayScope === 'acknowledgment') {
      const fresh = execute(state,context,payload)
      if (previous.householdId !== fresh.householdId || previous.personId !== fresh.personId)
        fail('This statement is no longer available.', 403)
      const originals = new Map(rows(state,'contributions',context).map(gift => [gift.id,gift]))
      for (const prior of previous.gifts ?? []) {
        const gift = originals.get(prior.id)
        if (!gift || prior.personId !== gift.personId || prior.householdId !== gift.householdId)
          fail('This statement is no longer available.', 403)
      }
      return fresh
    }
    const record = project(state,context)[replayScope]!.find(row => row.id === previous.record?.id)
    if (!record) fail('This giving record is no longer available.', 403)
    return { message: previous.message, record }
  } }
}
function createBatch(state:ChmsState, context:ChmsContext, p:Record<string,any>) {
  const method = text(p.method, 'Method', true); if (!['cash', 'check'].includes(method)) fail('Batches support cash or check only.')
  const date = dated(p.date)
  const event = reference(state,'events',p.eventId,context,true)
  if (event && !eventVisible(state,context,event)) fail('This service is unavailable for this role.',403)
  if (event && !serviceOnDate(event,date,state.settings.timezone)) fail('Choose a published service taking place on the deposit date.')
  return addRow(state, 'givingBatches', { name: text(p.name, 'Batch name', true, 160), date, method, eventId:event?.id ?? '', status: 'open', expectedAmountCents: null, reconciledAmountCents: null, openedBy: context.actorId }, 'batch')
}

const commands: DomainModule['commands'] = {
  'giving.openBatch': command('giving.manage', (state, context, p) => ({
    message:'Contribution batch opened.', record:createBatch(state,context,p)
  })),
  'giving.record': command('giving.manage', (state, context, p) => ({ message: 'Contribution recorded with a local receipt; posting remains explicit.', record: insertGift(state, context, validatedGift(state, context, p)) })),
  'giving.reconcile': command('giving.manage', (state, context, p) => {
    const batch = reference(state, 'givingBatches', p.batchId, context)!
    if (!['open', 'discrepancy', 'reconciled'].includes(batch.status)) fail('This batch cannot be reconciled.', 409)
    const expectedAmountCents = moneyCents(p.expectedAmount, true), actualAmountCents = sum(activeGifts(state, context).filter(row => row.batchId === batch.id).map(row => row.amountCents))
    Object.assign(batch, { expectedAmountCents, reconciledAmountCents: actualAmountCents, differenceCents: sum([actualAmountCents, -expectedAmountCents]), status: expectedAmountCents === actualAmountCents ? 'reconciled' : 'discrepancy', reconciledBy: context.actorId, reconciledAt: DEMO_NOW, updatedAt: DEMO_NOW })
    return { message: batch.status === 'reconciled' ? 'Batch reconciled exactly; contributions can now be posted.' : 'Batch discrepancy saved; posting is blocked until totals match.', record: batch }
  }),
  'giving.post': command('giving.manage', (state, context, p) => postGift(state, context, p.id)),
  'giving.void': command('giving.manage', voidGift),
  'giving.correct': command('giving.manage', (state, context, p) => {
    const original = reference(state, 'contributions', p.id, context)!
    if (!['recorded', 'posted'].includes(original.status)) fail('Only recorded or posted gifts can be corrected.', 409)
    const reason = text(p.reason, 'Correction reason', true, 1000)
    // Commands commit a cloned state only after the full action succeeds.
    // A failed review must not leave an empty deposit or reverse a ledger row.
    if (p.newBatchName !== undefined && p.batchId) fail('Choose one deposit for this correction.')
    const created = p.newBatchName === undefined ? undefined :
      createBatch(state,context,{name:p.newBatchName,method:p.method,date:p.date})
    const fields = validatedGift(state, context, created ? { ...p, batchId:created.id } : p)
    const result = voidGift(state, context, { id: original.id, review: p.review, reason, date: p.voidDate || DEMO_DATE })
    const replacement = insertGift(state, context, { ...fields, correctionOfId: original.id, correctionReason: reason })
    original.replacementContributionId = replacement.id
    return { message: 'Correction saved. Review the replacement before posting.', record:replacement,
      ids:[...(result.ids ?? []), ...(created ? [created.id] : []), replacement.id] }
  }),
  'giving.pledge': command('giving.self', (state, context, p) => {
    const identity = donor(state, context, p, true); if (!identity.personId && !identity.householdId) fail('Pledges require a person or household.')
    const target = designation(state, context, p); if (!target.campaignId) fail('Choose a campaign for this pledge.')
    const startDate = businessDate(p.startDate || DEMO_DATE), endDate = businessDate(p.endDate); if (endDate < startDate) fail('Pledge end date must not precede start date.')
    const campaign = reference(state, 'campaigns', target.campaignId, context)!
    if (startDate < campaign.startDate || endDate > campaign.endDate) fail('Pledge dates must fall within the campaign period.')
    if (rows(state, 'pledges', context).some(row => row.status === 'active' && row.campaignId === target.campaignId && row.personId === identity.personId && row.householdId === identity.householdId)) fail('This donor already has an active pledge for the campaign.', 409)
    const record = addRow(state, 'pledges', { ...identity, ...target, amountCents: moneyCents(p.amount), startDate, endDate, status: 'active', createdBy: context.actorId }, 'pledge')
    return { message: 'Stewardship pledge saved; no payment has been taken.', record }
  }, 'pledges'),
  'giving.recurring': command('giving.self', (state, context, p) => {
    const identity = donor(state, context, p, true); if (!identity.personId && !identity.householdId) fail('Recurring gifts require a person or household.')
    if (identity.personId && ['deceased', 'transferred', 'inactive'].includes(reference(state, 'people', identity.personId, context)!.status)) fail('Recurring giving requires an active donor.')
    const target = designation(state, context, p), startDate = businessDate(p.startDate || DEMO_DATE), endDate = p.endDate ? businessDate(p.endDate) : ''
    if (endDate && endDate < startDate) fail('Recurring end date must not precede start date.')
    const frequency = text(p.frequency || 'monthly', 'Frequency'); if (!['monthly', 'weekly'].includes(frequency)) fail('Choose monthly or weekly recurrence.')
    const memo = text(p.memo, 'Memo', false, 1000); if (target.fundId === 'f003' && !memo) fail('Memorial recurring gifts require a dedication memo.')
    const record = addRow(state, 'recurringGifts', { ...identity, ...target, amountCents: moneyCents(p.amount), startDate, endDate, frequency, memo, status: 'active', simulated: true, createdBy: context.actorId, paymentHistory: [] }, 'recur')
    return { message: 'Simulated recurring plan saved. It does not schedule or charge a live payment.', record }
  }, 'recurringGifts'),
  'giving.cancelRecurring': command('giving.self', (state, context, p) => {
    const record = reference(state, 'recurringGifts', p.id, context)!; ownFamily(state, context, record.personId, record.householdId)
    if (record.status !== 'active') fail('Only active plans can be cancelled.', 409)
    record.status = 'cancelled'; record.updatedAt = DEMO_NOW
    return { message: 'Simulated recurring plan cancelled.', record }
  }, 'recurringGifts'),
  'giving.simulatePayment': command('giving.self', (state, context, p) => {
    const key = text(p.paymentKey, 'Simulation payment key', true, 120), date = dated(p.date || DEMO_DATE)
    const plan = reference(state, 'recurringGifts', p.recurringGiftId, context, true)
    if (plan) { ownFamily(state, context, plan.personId, plan.householdId); if (plan.status !== 'active' || date < plan.startDate || plan.endDate && date > plan.endDate) fail('Payment date is outside an active recurring plan.') }
    const fields = validatedGift(state, context, plan ? { ...plan, amount: decimal(plan.amountCents), method: 'simulated_online', date } : { ...p, method: 'simulated_online', batchId: '' }, true)
    const paymentFingerprint = JSON.stringify({ ...fields, recurringGiftId: plan?.id ?? '' })
    const prior = rows(state, 'contributions', context).find(row => row.sourcePaymentKey === key)
    if (prior) {
      ownFamily(state, context, prior.personId, prior.householdId)
      if (prior.sourcePaymentFingerprint && prior.sourcePaymentFingerprint !== paymentFingerprint) fail('Simulation key was already used for changed payment details.', 409)
      if (prior.simulatedBy !== context.actorId || prior.date !== date || prior.amountCents !== fields.amountCents || prior.fundId !== fields.fundId || prior.personId !== fields.personId || prior.householdId !== fields.householdId || prior.recurringGiftId !== (plan?.id ?? '') || prior.campaignId !== fields.campaignId || prior.eventId !== fields.eventId) fail('Simulation key was already used for a different payment.', 409)
      return { message: 'Simulation already recorded; no duplicate gift was created.', record: prior }
    }
    if (plan) {
      const period = installmentPeriod(plan, date)
      if ((plan.paymentHistory ?? []).some((attempt: any) => attempt.period === period)) fail('This recurring period already has a successful simulated payment.', 409)
      plan.paymentHistory = [...(plan.paymentHistory ?? []), { key, date, period }]; plan.updatedAt = DEMO_NOW
    }
    const record = insertGift(state, context, { ...fields, sourcePaymentKey: key, sourcePaymentFingerprint: paymentFingerprint, recurringGiftId: plan?.id ?? '', simulatedBy: context.actorId, simulated: true })
    return { message: 'Successful payment simulated locally. No card, bank or payment provider was contacted; posting remains explicit.', record }
  }, 'contributions'),
  'giving.statement': command('portal.self', (state, context, p) => {
    const statement = annualStatement(state, context, text(p.personId || context.personId, 'Person', true), p.year)
    return { message: `Annual statement generated for ${statement.year}: ${statement.formattedTotal}.`, ...statement, ids: statement.gifts.map(row => row.id) }
  }, 'acknowledgment'),
  'giving.householdStatement': command('portal.self', (state, context, p) => {
    const statement = householdStatement(state, context, text(p.householdId || context.householdId, 'Household', true), p.year)
    return { message: `Combined household acknowledgment generated for ${statement.year}: ${statement.formattedTotal}.`, ...statement, ids: statement.gifts.map(row => row.id) }
  }, 'acknowledgment'),
  'giving.receipt': command('portal.self', (state, context, p) => {
    if (!can(context, 'giving.read') && !can(context, 'giving.self')) fail('Giving receipts are not available for this role.', 403)
    const gift = reference(state, 'contributions', p.id, context)!; ownFamily(state, context, gift.personId, gift.householdId)
    return { message: 'Local giving acknowledgment generated.', record: pick(gift, giftPublic), csv: safeCsv([['Receipt', 'Date', 'Amount USD', 'Fund', 'Status'], [gift.receiptNumber, gift.date, decimal(gift.amountCents), gift.fundId, gift.status]]) }
  }, 'acknowledgment'),
  'finance.saveBudget': command('finance.manage', (state, context, p) => {
    const fund = reference(state, 'funds', p.fundId, context)!; if (fund.status !== 'active') fail('Choose an active budget fund.')
    const period = month(p.month), category = text(p.category, 'Category', true); if (!['income', 'expense'].includes(category)) fail('Budget category must be income or expense.')
    const fields = { month: period, fundId: fund.id, category, amountCents: moneyCents(p.amount, true), savedBy: context.actorId, updatedAt: DEMO_NOW }
    const existing = rows(state, 'budgets', context).find(row => row.month === period && row.fundId === fund.id && row.category === category)
    const record = existing ? Object.assign(existing, fields) : addRow(state, 'budgets', fields, 'budget')
    return { message: 'Monthly management budget saved.', record }
  }),
  'finance.submitRequest': command('portal.self', (state, context, p) => {
    const person = reference(state, 'people', context.personId, context)!, fund = reference(state, 'funds', p.fundId, context)!
    if (person.householdId !== context.householdId) fail('Requester family identity does not match.', 403)
    if (fund.status !== 'active') fail('Choose an active fund.')
    const type = text(p.type, 'Request type', true); if (!requestTypes.includes(type)) fail('Choose reimbursement, invoice, purchase or expense.')
    const record = addRow(state, 'financialRequests', { type, personId: person.id, requestedBy: context.actorId, amountCents: moneyCents(p.amount), date: dated(p.date || DEMO_DATE), fundId: fund.id, purpose: text(p.purpose, 'Purpose', true, 1000), payee: text(p.payee, 'Payee', true, 160), evidenceReference: text(p.evidenceReference, 'Evidence reference', false, 300), status: 'submitted', reviewReason: '' }, 'request')
    return { message: 'Financial request submitted for independent approval. No payment was sent.', record }
  }),
  'finance.reviewRequest': command('finance.approve', (state, context, p) => {
    const record = reference(state, 'financialRequests', p.id, context)!
    if (record.requestedBy === context.actorId || record.personId === context.personId) fail('You cannot approve or reject your own financial request.', 403)
    if (record.status !== 'submitted') fail('Only submitted requests can be reviewed.', 409)
    if (!['approved', 'rejected'].includes(p.decision)) fail('Choose approved or rejected.')
    Object.assign(record, { status: p.decision, reviewReason: text(p.reason, 'Review reason', true, 1000), reviewedBy: context.actorId, reviewedAt: DEMO_NOW, updatedAt: DEMO_NOW })
    return { message: `Financial request ${p.decision}; no payment was sent.`, record }
  }),
  'finance.recordExpense': command('finance.manage', (state, context, p) => {
    const request = reference(state, 'financialRequests', p.requestId, context)!
    const prior = rows(state, 'financialEntries', context).find(row => row.sourceRequestId === request.id && row.kind === 'expense')
    if (prior && request.status === 'paid') return { message: 'Expense already recorded; no duplicate ledger row was created.', record: prior }
    if (request.status !== 'approved' || !request.reviewedBy || request.reviewedBy === request.requestedBy) fail('An independently approved request is required.', 409)
    if (p.amount !== undefined && moneyCents(p.amount) !== request.amountCents) fail('The recorded expense must equal the approved amount.')
    if (p.fundId && p.fundId !== request.fundId) fail('The recorded expense must use the approved fund.')
    const fund = reference(state, 'funds', request.fundId, context)!
    reference(state, 'people', request.personId, context)
    if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0) fail('Approved amount is outside the exact-money range.')
    const date = dated(p.date || DEMO_DATE); if (date < request.date) fail('Expense date cannot precede the request.')
    if (fund.restricted) {
      const balanceCents = sum(rows(state, 'financialEntries', context).filter(row => row.fundId === fund.id && row.date <= date).map(row => row.direction === 'income' ? row.amountCents : -row.amountCents))
      if (balanceCents < request.amountCents) fail('Restricted-fund expense exceeds its posted management balance on the expense date.', 409)
    }
    const record = addRow(state, 'financialEntries', { kind: 'expense', direction: 'expense', amountCents: request.amountCents, date, fundId: request.fundId, sourceRequestId: request.id, sourceContributionId: '', sourceUrl: `/stewardship?tab=finance&request=${encodeURIComponent(request.id)}`, status: 'posted', postedBy: context.actorId, boundary: 'management-ledger-not-general-ledger' }, 'fin')
    request.status = 'paid'; request.postedEntryId = record.id; request.updatedAt = DEMO_NOW
    return { message: 'Approved expense recorded in the local management ledger; no funds were transferred.', record, ids: [request.id, record.id] }
  }),
  'finance.voidExpense': command('finance.manage', (state, context, p) => {
    const entry = reference(state, 'financialEntries', p.id, context)!; if (entry.kind !== 'expense') fail('Choose an original expense entry.')
    const reason = text(p.reason, 'Void reason', true, 1000), date = dated(p.date || DEMO_DATE); if (date < entry.date) fail('Reversal date cannot precede the expense.')
    const record = reverse(state, context, entry, reason, date), request = reference(state, 'financialRequests', entry.sourceRequestId, context)!
    request.status = 'voided'; request.voidReason = reason; request.reversalEntryId = record.id; request.updatedAt = DEMO_NOW
    return { message: 'Expense offset by an immutable reasoned reversal. Submit a new request for any correction.', record, ids: [entry.id, record.id, request.id] }
  }),
  'finance.councilReport': command('portal.self', (state, context, p) => ({ message: 'Donor-free monthly council management report generated.', ...monthlyCouncilReport(state, context, p.month) })),
  'finance.accountingExport': command('finance.read', (state, context) => ({ message: 'Source-linked management accounting CSV generated.', csv: accountingCsv(state, context) })),
}

function seed(): Partial<Collections> {
  const collections = Object.fromEntries(STEWARDSHIP_COLLECTIONS.map(name => [name, []])) as Partial<Collections>
  collections.funds = [makeRow('f001', { name: 'General parish fund', restricted: false, restriction: 'General parish ministry', status: 'active' }), makeRow('f002', { name: 'Building restoration', restricted: true, restriction: 'Building restoration only', status: 'active' }), makeRow('f003', { name: 'Memorial gifts', restricted: true, restriction: 'Memorial ministry and remembrance', status: 'active' })]
  collections.campaigns = [makeRow('c001', { name: 'Restore our parish home', fundId: 'f002', goalCents: 15000000, startDate: '2025-11-01', endDate: '2027-10-31', status: 'active' })]
  const pid = (n: number) => `p${String(n).padStart(3, '0')}`, hid = (n: number) => `h${String(n).padStart(3, '0')}`
  const householdFor = (n: number) => hid(n <= 120 ? n : n <= 240 ? n - 120 : n - 240)
  for (const [index, period] of ACTIVITY_MONTHS.entries()) {
    const date = `${period}-15`
    for (const method of ['cash', 'check']) collections.givingBatches!.push(makeRow(`batch-${period}-${method}`, { name: `${period} Sunday ${method}`, method, date, status: 'reconciled', expectedAmountCents: 0, reconciledAmountCents: 0, differenceCents: 0, reconciledAt: DEMO_NOW, reconciledBy: 'seed-treasurer' }))
    for (let n = 1; n <= 300; n++) {
      const method = methods[(n + index) % 3], fundId = n % 11 === 0 ? 'f003' : n % 4 === 0 ? 'f002' : 'f001', amountCents = 1500 + ((n * 137 + index * 211) % 13500)
      const id = `gift-${period}-${String(n).padStart(3, '0')}`, entryId = `fin-${period}-${String(n).padStart(3, '0')}`, batchId = method === 'simulated_online' ? '' : `batch-${period}-${method}`
      // The shared people seed records these adults deceased on 2026-08-12. Later family gifts belong to the household, not the deceased person.
      const householdOnly = n % 17 === 0 || n > 9 && n <= 240 && n % 43 === 0 && date > '2026-08-12', anonymous = n % 29 === 0
      const gift = makeRow(id, { personId: anonymous || householdOnly ? '' : pid(n), householdId: anonymous ? '' : householdFor(n), donorType: anonymous ? 'anonymous' : householdOnly ? 'household' : 'person', amountCents, date, fundId, method, batchId, campaignId: fundId === 'f002' ? 'c001' : '', eventId: '', memo: fundId === 'f003' ? 'In memory of a fictional loved one' : 'Fictional parish stewardship', memorialName: fundId === 'f003' ? 'Departed parish family' : '', status: 'posted', postedEntryId: entryId, receiptNumber: `OM-${id}`, recordedBy: 'seed-treasurer', simulated: method === 'simulated_online', voidReason: '', correctionOfId: '' })
      collections.contributions!.push(gift)
      collections.financialEntries!.push(makeRow(entryId, { kind: 'contribution', direction: 'income', amountCents, date, fundId, campaignId: gift.campaignId, sourceContributionId: id, sourceRequestId: '', sourcePersonId: gift.personId, sourceHouseholdId: gift.householdId, sourceBatchId: batchId, sourceEventId: '', sourceReceiptNumber: gift.receiptNumber, sourceUrl: `/stewardship?contribution=${id}`, status: 'posted', postedBy: 'seed-treasurer', boundary: 'management-ledger-not-general-ledger' }))
    }
    // Reconciled historical cash/check deposits match their recorded contribution rows exactly.
    for (const method of ['cash', 'check']) {
      const batch = collections.givingBatches!.find(row => row.id === `batch-${period}-${method}`)!
      batch.expectedAmountCents = sum(collections.contributions!.filter(row => row.batchId === batch.id).map(row => row.amountCents)); batch.reconciledAmountCents = batch.expectedAmountCents
    }
    for (const fund of collections.funds!) for (const category of ['income', 'expense']) collections.budgets!.push(makeRow(`budget-${period}-${fund.id}-${category}`, { month: period, fundId: fund.id, category, amountCents: category === 'income' ? fund.id === 'f001' ? 1800000 : 400000 : fund.id === 'f001' ? 1200000 : 150000, savedBy: 'seed-treasurer' }))
    const requestId = `request-${period}`, expenseId = `fin-expense-${period}`
    collections.financialRequests!.push(makeRow(requestId, { type: 'invoice', personId: 'p006', requestedBy: 'seed-operations', amountCents: 650000 + index * 5000, date: `${period}-20`, fundId: 'f001', purpose: 'Fictional parish utilities and supplies', payee: 'Demo parish services', evidenceReference: `fictional-invoice-${period}`, status: 'paid', reviewedBy: 'seed-priest', reviewReason: 'Approved fictional monthly operations expense', reviewedAt: DEMO_NOW, postedEntryId: expenseId }))
    collections.financialEntries!.push(makeRow(expenseId, { kind: 'expense', direction: 'expense', amountCents: 650000 + index * 5000, date: `${period}-20`, fundId: 'f001', sourceRequestId: requestId, sourceContributionId: '', sourceUrl: `/stewardship?tab=finance&request=${requestId}`, status: 'posted', postedBy: 'seed-treasurer', boundary: 'management-ledger-not-general-ledger' }))
  }
  // Include person-attributed rows for donors whose regular gifts above were household-only or anonymous.
  for (let n = 1; n <= 300; n++) if (n % 17 === 0 || n % 29 === 0) {
    const id = `gift-person-${String(n).padStart(3, '0')}`, entryId = `fin-person-${String(n).padStart(3, '0')}`
    collections.contributions!.push(makeRow(id, { personId: pid(n), householdId: householdFor(n), donorType: 'person', amountCents: 2500, date: '2026-10-15', fundId: 'f001', method: 'simulated_online', batchId: '', campaignId: '', eventId: '', memo: 'Fictional personal gift', memorialName: '', status: 'posted', postedEntryId: entryId, receiptNumber: `OM-${id}`, simulated: true, recordedBy: 'seed-treasurer', correctionOfId: '' }))
    collections.financialEntries!.push(makeRow(entryId, { kind: 'contribution', direction: 'income', amountCents: 2500, date: '2026-10-15', fundId: 'f001', sourceContributionId: id, sourceRequestId: '', sourcePersonId: pid(n), sourceHouseholdId: householdFor(n), sourceReceiptNumber: `OM-${id}`, sourceUrl: `/stewardship?contribution=${id}`, status: 'posted', postedBy: 'seed-treasurer', boundary: 'management-ledger-not-general-ledger' }))
  }
  for (let n = 1; n <= 24; n++) collections.pledges!.push(makeRow(`pledge${String(n).padStart(3, '0')}`, { personId: pid(n), householdId: hid(n), donorType: 'person', campaignId: 'c001', fundId: 'f002', amountCents: 250000 + n * 10000, startDate: '2025-11-01', endDate: '2027-10-31', status: 'active', createdBy: 'seed-donor' }))
  for (let n = 1; n <= 18; n++) { const fundId = n % 11 === 0 ? 'f003' : n % 4 === 0 ? 'f002' : 'f001'; collections.recurringGifts!.push(makeRow(`recur${String(n).padStart(3, '0')}`, { personId: pid(n), householdId: hid(n), donorType: 'person', fundId, campaignId: fundId === 'f002' ? 'c001' : '', eventId: '', amountCents: 5000 + n * 500, startDate: '2025-11-01', endDate: '', frequency: 'monthly', memo: fundId === 'f003' ? 'In memory of a fictional loved one' : 'Fictional monthly plan', status: 'active', simulated: true, createdBy: 'seed-donor', paymentHistory: [] })) }
  for (const plan of collections.recurringGifts!) {
    for (const gift of collections.contributions!.filter(row => row.personId === plan.personId && row.fundId === plan.fundId && row.method === 'simulated_online')) {
      gift.amountCents = plan.amountCents; gift.recurringGiftId = plan.id; gift.sourcePaymentKey = `seed-${plan.id}-${gift.date}`; gift.simulatedBy = 'seed-donor'
      plan.paymentHistory.push({ key: gift.sourcePaymentKey, date: gift.date, period: gift.date.slice(0, 7) })
      const entry = collections.financialEntries!.find(row => row.sourceContributionId === gift.id)!
      entry.amountCents = gift.amountCents; entry.sourceRecurringGiftId = plan.id
    }
  }
  return collections
}
function project(state: ChmsState, context: ChmsContext): Partial<Collections> {
  scope(state, context)
  const view = financialView(state, context)
  const result = Object.fromEntries(STEWARDSHIP_COLLECTIONS.map(name => [name, []])) as Partial<Collections>
  const givingStaff = can(context, 'giving.read'), givingSelf = can(context, 'giving.self'), financeStaff = can(context, 'finance.read'), financeSummary = can(context, 'finance.summary'), approver = can(context, 'finance.approve')
  // Verify the context's family against the actual graph before projecting private self-service records.
  const actor = rows(state, 'people', context).find(row => row.id === context.personId)
  const member = givingSelf && !givingStaff && memberDonor(state,context)
  const own = (row: ChmsRow) => member && ownDonor(context,row.personId,row.householdId)
  const gifts = activeGifts(state, context)
  result.funds = rows(state, 'funds', context).map(row => pick(row, ['name', 'restricted', 'restriction', 'status']))
  result.campaigns = rows(state, 'campaigns', context).map(row => ({ ...pick(row, ['name', 'fundId', 'goalCents', 'startDate', 'endDate', 'status']), receivedCents: sum(gifts.filter(gift => gift.campaignId === row.id).map(gift => gift.amountCents)), pledgedCents: sum(rows(state, 'pledges', context).filter(pledge => pledge.campaignId === row.id && pledge.status === 'active').map(pledge => pledge.amountCents)) }))
  if (givingStaff || givingSelf) {
    result.contributions = rows(state, 'contributions', context).filter(row => givingStaff || own(row)).map(row => view(pick(row, givingStaff ? [...giftPublic, 'memo', 'recordedBy', 'voidReason', 'voidedBy', 'reversalEntryId', 'replacementContributionId', 'correctionReason', 'sourcePaymentKey', 'recurringGiftId', 'simulated'] : [...giftPublic, 'simulated'])))
    result.pledges = rows(state, 'pledges', context).filter(row => givingStaff || own(row)).map(row => ({ ...pick(row, ['personId', 'householdId', 'donorType', 'fundId', 'campaignId', 'amountCents', 'startDate', 'endDate', 'status']), fulfilledCents: sum(gifts.filter(gift => gift.campaignId === row.campaignId && gift.date >= row.startDate && gift.date <= row.endDate && (row.personId ? gift.personId === row.personId : !gift.personId && gift.householdId === row.householdId)).map(gift => gift.amountCents)) }))
    result.recurringGifts = rows(state, 'recurringGifts', context).filter(row => givingStaff || own(row)).map(row => ({
      ...pick(row, ['personId', 'householdId', 'donorType', 'fundId', 'campaignId', 'amountCents', 'startDate', 'endDate', 'frequency', 'status', 'simulated']),
      ...(member && { currentPeriodRecorded: (row.paymentHistory ?? []).some((attempt: { period: string }) => attempt.period === installmentPeriod(row, DEMO_DATE)) }),
    }))
  }
  if (givingStaff) result.givingBatches = rows(state,'givingBatches',context).map(row => {
    const batch = view(pick(row,['name','date','method','status','eventId','expectedAmountCents','reconciledAmountCents','differenceCents','reconciledAt','reconciledBy']))
    const event = row.eventId ? rows(state,'events',context).find(item => item.id === batch.eventId) : undefined
    const canAdd = can(context,'giving.manage') && ['open','discrepancy'].includes(row.status) &&
      (!row.eventId || !!event && serviceOnDate(event,row.date,state.settings.timezone))
    return {...batch,canAdd,actualAmountCents:sum(gifts.filter(gift => gift.batchId === row.id).map(gift => gift.amountCents))}
  })
  if (financeStaff || financeSummary) {
    result.financialEntries = financeStaff ? rows(state, 'financialEntries', context).map(row => view(pick(row, ledgerFields))) : summaryEntries(state, context)
    result.budgets = rows(state, 'budgets', context).map(row => pick(row, ['month', 'fundId', 'category', 'amountCents']))
  }
  result.financialRequests = rows(state, 'financialRequests', context).filter(row => financeStaff || approver || row.requestedBy === context.actorId && actor?.householdId === context.householdId && row.personId === actor.id).map(row => pick(row, ['type', 'personId', 'requestedBy', 'amountCents', 'date', 'fundId', 'purpose', 'payee', 'evidenceReference', 'status', 'reviewReason', 'reviewedBy', 'reviewedAt', 'postedEntryId', 'voidReason', 'reversalEntryId']))
  return result
}
export const stewardshipModule: DomainModule = { id: 'stewardship', collections: STEWARDSHIP_COLLECTIONS, seed, commands, project }
