import { giftReview } from '../src/chms/stewardship/deposit'
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, ChmsError, createState, demoContext, emptyCollections, makeRow, projectState } from '../src/chms/core'
import type { ChmsContext, ChmsRow, ChmsState } from '../src/chms/core'
import { accountingCsv, ACTIVITY_MONTHS, annualStatement, contributionLedgerProjection, householdStatement, monthlyCouncilReport, STEWARDSHIP_COLLECTIONS, stewardshipModule } from '../src/chms/modules/stewardship'

function fixture(seed = false): ChmsState {
  const state = createState(seed ? [stewardshipModule] : [])
  for (let n = 1; n <= 120; n++) state.collections.households.push(makeRow(`h${String(n).padStart(3, '0')}`, { name: `Fictional household ${n}`, status: 'active' }))
  for (let n = 1; n <= 300; n++) state.collections.people.push(makeRow(`p${String(n).padStart(3, '0')}`, { firstName: `Fictional${n}`, lastName: 'Person', householdId: `h${String(n <= 120 ? n : n <= 240 ? n - 120 : n - 240).padStart(3, '0')}`, status: 'active' }))
  for (const home of state.collections.households) home.memberIds = state.collections.people.filter(person => person.householdId === home.id).map(person => person.id)
  if (!seed) {
    const base = stewardshipModule.seed()
    state.collections.funds = structuredClone(base.funds!)
    state.collections.campaigns = structuredClone(base.campaigns!)
  }
  state.collections.events.push(makeRow('e001', { name: 'Festival', visibility: 'public', status: 'active' }), makeRow('e002', { name: 'Private gathering', visibility: 'private', status: 'active' }))
  return state
}
const admin = demoContext('administrator'), treasurer = demoContext('treasurer'), council = demoContext('council'), priest = demoContext('priest'), parishioner = demoContext('parishioner')
let commandNumber = 0
function act(state: ChmsState, action: string, payload: Record<string, any> = {}, context: ChmsContext = admin, commandId = `stewardship-test-${++commandNumber}`) {
  return applyCommand(state, [stewardshipModule], context, action, payload, commandId)
}
function rejects(state: ChmsState, action: string, payload: Record<string, any>, context = admin, status?: number) {
  const before = JSON.stringify(state)
  assert.throws(() => act(state, action, payload, context), (error: unknown) => error instanceof ChmsError && (!status || error.status === status))
  assert.equal(JSON.stringify(state), before, 'rejection must preserve the source state')
}
function receipt(state:ChmsState,id:string) {
  return { id, review:giftReview(state.collections.contributions.find(row => row.id === id)!) }
}
function onlineGift(overrides: Record<string, any> = {}) { return { personId: 'p009', householdId: 'h009', amount: '123.45', date: '2026-10-15', fundId: 'f001', method: 'simulated_online', ...overrides } }
function record(state = fixture(), overrides: Record<string, any> = {}) {
  const output = act(state, 'giving.record', onlineGift(overrides), treasurer)
  return { state: output.state, gift: output.result.record! }
}
function openBatch(state: ChmsState, method = 'cash') {
  const output = act(state, 'giving.openBatch', { name: 'Sunday count', date: '2026-10-15', method }, treasurer)
  return { state: output.state, batch: output.result.record! }
}

 test('seed covers twelve connected months, all 300 person IDs and 120 households with exact cents and unique sources', () => {
  const state = fixture(true), gifts = state.collections.contributions, entries = state.collections.financialEntries
  assert.deepEqual([...new Set(gifts.map(row => row.date.slice(0, 7)))].sort(), ACTIVITY_MONTHS)
  assert.equal(new Set(gifts.filter(row => row.personId).map(row => row.personId)).size, 300)
  assert.equal(new Set(gifts.filter(row => row.householdId).map(row => row.householdId)).size, 120)
  assert.ok(gifts.some(row => row.donorType === 'anonymous'))
  assert.ok(gifts.some(row => row.donorType === 'household'))
  for (const gift of gifts) {
    assert.ok(Number.isSafeInteger(gift.amountCents) && gift.amountCents > 0)
    if (gift.personId) assert.ok(state.collections.people.some(row => row.id === gift.personId && row.householdId === gift.householdId))
    assert.equal(entries.filter(row => row.sourceContributionId === gift.id).length, 1)
    assert.equal(entries.find(row => row.id === gift.postedEntryId)?.amountCents, gift.amountCents)
  }
  for (const batch of state.collections.givingBatches) assert.equal(batch.reconciledAmountCents, gifts.filter(row => row.batchId === batch.id).reduce((total, row) => total + row.amountCents, 0))
  assert.deepEqual(state.collections.funds.map(row => row.id), ['f001', 'f002', 'f003'])
  assert.equal(state.collections.campaigns[0].id, 'c001')
})

test('exact decimal amounts, required references and donor-household relationships are validated', () => {
  for (const amount of ['0', '-1', '1.234', 'NaN', '1e3', '9007199254740992', '=1+1']) rejects(fixture(), 'giving.record', onlineGift({ amount }), treasurer, 400)
  rejects(fixture(), 'giving.record', onlineGift({ personId: 'missing' }), treasurer, 404)
  rejects(fixture(), 'giving.record', onlineGift({ householdId: 'h010' }), treasurer, 400)
  rejects(fixture(), 'giving.record', onlineGift({ fundId: 'missing' }), treasurer, 404)
  rejects(fixture(), 'giving.record', onlineGift({ fundId: 'f001', campaignId: 'c001' }), treasurer, 400)
  rejects(fixture(), 'giving.record', onlineGift({ date: '2026-02-30' }), treasurer, 400)
  rejects(fixture(), 'giving.record', onlineGift({ date: '2026-11-05' }), treasurer, 400)
  rejects(fixture(), 'giving.record', onlineGift({ eventId: 'missing' }), treasurer, 404)
  const gift = record(fixture(), { amount: '0.29', status: 'posted', postedEntryId: 'fake', tenantId: 'evil' }).gift
  assert.equal(gift.amountCents, 29); assert.equal(gift.status, 'recorded'); assert.equal(gift.postedEntryId, ''); assert.equal(gift.tenantId, '1')
})

test('anonymous and household donors resolve without fake authentication identities', () => {
  const a = record(fixture(), { personId: '', householdId: '' }).gift
  assert.equal(a.donorType, 'anonymous'); assert.equal(a.personId, '')
  const h = record(fixture(), { personId: '', householdId: 'h001' }).gift
  assert.equal(h.donorType, 'household')
  assert.equal(record(fixture(), { householdId: '' }).gift.householdId, 'h009')
})

test('memorial and campaign status/date constraints are enforced', () => {
  rejects(fixture(), 'giving.record', onlineGift({ fundId: 'f003' }), treasurer, 400)
  assert.equal(record(fixture(), { fundId: 'f003', memorialName: 'Fictional loved one' }).gift.memorialName, 'Fictional loved one')
  const state = fixture(); state.collections.funds[0].status = 'inactive'
  rejects(state, 'giving.record', onlineGift(), treasurer, 400)
  rejects(fixture(), 'giving.record', onlineGift({ fundId: 'f002', campaignId: 'c001', date: '2025-10-30' }), treasurer, 400)
  const deceased = fixture(); deceased.collections.people.find(row => row.id === 'p009')!.status = 'deceased'; deceased.collections.people.find(row => row.id === 'p009')!.deceasedDate = '2026-09-01'
  rejects(deceased, 'giving.record', onlineGift(), treasurer, 400)
})

test('cash/check batches reconcile exactly and block posting while discrepant', () => {
  let state = fixture(); const opened = openBatch(state); state = opened.state
  rejects(state, 'giving.record', onlineGift({ method: 'check', batchId: opened.batch.id }), treasurer, 400)
  rejects(state, 'giving.record', onlineGift({ method: 'cash', batchId: opened.batch.id, date: '2026-10-16' }), treasurer, 400)
  rejects(state, 'giving.record', onlineGift({ method: 'cash' }), treasurer, 400)
  const recorded = record(state, { method: 'cash', batchId: opened.batch.id }); state = recorded.state
  rejects(state, 'giving.post', { id: recorded.gift.id }, treasurer, 409)
  state = act(state, 'giving.reconcile', { batchId: opened.batch.id, expectedAmount: '123.46' }, treasurer).state
  assert.equal(state.collections.givingBatches[0].status, 'discrepancy'); assert.equal(state.collections.givingBatches[0].differenceCents, -1)
  rejects(state, 'giving.post', { id: recorded.gift.id }, treasurer, 409)
  state = act(state, 'giving.reconcile', { batchId: opened.batch.id, expectedAmount: '123.45' }, treasurer).state
  state = act(state, 'giving.post', { id: recorded.gift.id }, treasurer).state
  assert.equal(state.collections.contributions[0].status, 'posted')
  assert.equal(state.collections.financialEntries[0].amountCents, 12345)
  rejects(state, 'giving.record', onlineGift({ method: 'cash', batchId: opened.batch.id }), treasurer, 400)
})

test('posting has unique sourceContributionId even with new command IDs and command retries', () => {
  let { state, gift } = record()
  const posted = act(state, 'giving.post', { id: gift.id }, treasurer, 'stable-post'); state = posted.state
  const retry = act(state, 'giving.post', { id: gift.id }, treasurer, 'stable-post')
  assert.equal(retry.state.revision, state.revision)
  state = act(state, 'giving.post', { id: gift.id }, treasurer, 'another-post').state
  assert.equal(state.collections.financialEntries.filter(row => row.sourceContributionId === gift.id).length, 1)
  rejects(state, 'giving.post', { id: 'other' }, treasurer, 404)
})

test('command IDs cannot be reused with changed payload or actor', () => {
  const result = act(fixture(), 'giving.record', onlineGift(), treasurer, 'stable-record')
  assert.throws(() => act(result.state, 'giving.record', onlineGift({ amount: '123.46' }), treasurer, 'stable-record'), (error: unknown) => error instanceof ChmsError && error.status === 409)
  assert.throws(() => act(result.state, 'giving.record', onlineGift(), admin, 'stable-record'), (error: unknown) => error instanceof ChmsError && error.status === 409)
})

test('posted contribution rows are immutable and voids append one negative reversal', () => {
  let { state, gift } = record(); state = act(state, 'giving.post', { id: gift.id }, treasurer).state
  const original = structuredClone(state.collections.financialEntries[0])
  state = act(state, 'giving.void', { ...receipt(state,gift.id), reason: 'Duplicate envelope', date: '2026-10-20' }, treasurer).state
  assert.deepEqual(state.collections.financialEntries[0], original)
  assert.equal(state.collections.financialEntries[1].amountCents, -12345)
  assert.equal(state.collections.financialEntries[1].reversesEntryId, original.id)
  assert.equal(state.collections.financialEntries[1].sourceContributionId, '')
  assert.equal(state.collections.financialEntries[1].originalSourceContributionId, gift.id)
  assert.equal(monthlyCouncilReport(state, council, '2026-10').incomeCents, 0)
  rejects(state, 'giving.void', { ...receipt(state,gift.id), reason: 'Again' }, treasurer, 409)
  rejects(state, 'giving.post', { id: gift.id }, treasurer, 409)
  assert.equal(annualStatement(state, parishioner, 'p009', 2026).totalCents, 0)
})

test('correction preserves original source link, reverses posted original and requires explicit replacement posting', () => {
  let { state, gift } = record(); state = act(state, 'giving.post', { id: gift.id }, treasurer).state
  const original = structuredClone(state.collections.financialEntries[0])
  const corrected = act(state, 'giving.correct', { ...onlineGift({ amount: '100.01' }), ...receipt(state,gift.id), reason: 'Count corrected', voidDate: '2026-10-20' }, treasurer); state = corrected.state
  assert.equal(corrected.result.record!.correctionOfId, gift.id)
  assert.equal(corrected.result.record!.status, 'recorded')
  assert.deepEqual(state.collections.financialEntries[0], original)
  assert.equal(state.collections.financialEntries.length, 2)
  state = act(state, 'giving.post', { id: corrected.result.record!.id }, treasurer).state
  assert.equal(monthlyCouncilReport(state, council, '2026-10').incomeCents, 10001)
  assert.equal(annualStatement(state, parishioner, 'p009', '2026').totalCents, 10001)
})

test('invalid corrections and reasonless or backdated voids are atomic', () => {
  const { state, gift } = record()
  rejects(state, 'giving.void', { ...receipt(state,gift.id), reason: '' }, treasurer, 400)
  rejects(state, 'giving.void', { ...receipt(state,gift.id), reason: 'Test', date: '2026-10-14' }, treasurer, 400)
  rejects(state, 'giving.correct', { ...onlineGift({ amount: 'invalid' }), ...receipt(state,gift.id), reason: 'Test' }, treasurer, 400)
  assert.equal(state.collections.contributions[0].status, 'recorded')
})

test('giving commands enforce tenant and role even when the module runner is called directly', () => {
  const state = fixture()
  rejects(state, 'giving.record', onlineGift(), parishioner, 403)
  rejects(state, 'giving.record', onlineGift(), council, 403)
  rejects(state, 'giving.record', onlineGift(), { ...admin, tenantId: 'other' }, 403)
  assert.throws(() => stewardshipModule.commands['giving.record'].run(state, council, onlineGift()), (error: unknown) => error instanceof ChmsError && error.status === 403)
  assert.throws(() => stewardshipModule.project(state, { ...admin, tenantId: 'other' }), (error: unknown) => error instanceof ChmsError && error.status === 403)
  const cross = fixture(); cross.collections.funds[0].tenantId = 'other'
  rejects(cross, 'giving.record', onlineGift(), treasurer, 404)
})

test('self-service online simulations validate own family, private events and persistent payment references', () => {
  let state = fixture()
  const payload = { personId: 'p009', amount: '10.29', fundId: 'f001', date: '2026-10-15', paymentKey: 'simulation-001', eventId: 'e001' }
  state = act(state, 'giving.simulatePayment', payload, parishioner).state
  assert.equal(state.collections.contributions[0].amountCents, 1029); assert.equal(state.collections.contributions[0].simulated, true)
  state = act(state, 'giving.simulatePayment', payload, parishioner).state
  assert.equal(state.collections.contributions.length, 1)
  rejects(state, 'giving.simulatePayment', { ...payload, amount: '11.29' }, parishioner, 409)
  rejects(state, 'giving.simulatePayment', { ...payload, personId: 'p010', paymentKey: 'other' }, parishioner, 403)
  rejects(state, 'giving.simulatePayment', { ...payload, paymentKey: 'other', eventId: 'e002' }, parishioner, 403)
  rejects(state, 'giving.simulatePayment', { ...payload, paymentKey: 'other', personId: '', householdId: '' }, parishioner, 403)
  rejects(state, 'giving.simulatePayment', { ...payload, paymentKey: 'other' }, { ...parishioner, householdId: 'h010' }, 403)
  assert.equal(state.collections.financialEntries.length, 0, 'simulation must not auto-post')
})

test('recurring installments are explicit, exact, one success per period and cancellable only by owner', () => {
  let state = fixture()
  const created = act(state, 'giving.recurring', { personId: 'p009', amount: '30.50', fundId: 'f001', startDate: '2026-09-01', frequency: 'monthly' }, parishioner); state = created.state
  const id = created.result.record!.id
  state = act(state, 'giving.simulatePayment', { recurringGiftId: id, date: '2026-09-01', paymentKey: 'recurring-sept' }, parishioner).state
  assert.equal(state.collections.contributions[0].amountCents, 3050)
  assert.equal(state.collections.contributions[0].recurringGiftId, id)
  rejects(state, 'giving.simulatePayment', { recurringGiftId: id, date: '2026-09-20', paymentKey: 'recurring-sept-again' }, parishioner, 409)
  state = act(state, 'giving.simulatePayment', { recurringGiftId: id, date: '2026-10-01', paymentKey: 'recurring-oct' }, parishioner).state
  const other = { ...parishioner, actorId: 'other-person', personId: 'p010', householdId: 'h010' }
  rejects(state, 'giving.cancelRecurring', { id }, other, 403)
  state = act(state, 'giving.cancelRecurring', { id }, parishioner).state
  rejects(state, 'giving.simulatePayment', { recurringGiftId: id, date: '2026-11-01', paymentKey: 'recurring-nov' }, parishioner, 400)
  assert.equal(state.collections.contributions.length, 2)
})

test('pledges validate campaign ownership and compute received attribution from real gifts', () => {
  let state = fixture()
  const payload = { personId: 'p009', fundId: 'f002', campaignId: 'c001', amount: '1000.00', startDate: '2026-01-01', endDate: '2027-10-31' }
  const pledge = act(state, 'giving.pledge', payload, parishioner); state = pledge.state
  rejects(state, 'giving.pledge', payload, parishioner, 409)
  rejects(state, 'giving.pledge', { ...payload, personId: 'p010' }, parishioner, 403)
  rejects(state, 'giving.pledge', { ...payload, endDate: '2028-01-01' }, parishioner, 400)
  state = record(state, { fundId: 'f002', campaignId: 'c001', amount: '27.19' }).state
  const projection = stewardshipModule.project(state, parishioner)
  assert.equal(projection.pledges![0].fulfilledCents, 2719)
  assert.equal(projection.campaigns![0].receivedCents, 2719)
  assert.equal(projection.campaigns![0].pledgedCents, 100000)
})

test('requests require independent granted approval, and treasurers cannot self-authorize expenses', () => {
  let state = fixture()
  const created = act(state, 'finance.submitRequest', { type: 'reimbursement', amount: '88.29', fundId: 'f001', payee: 'Fictional member', purpose: 'Outreach supplies', date: '2026-10-01' }, treasurer); state = created.state
  const id = created.result.record!.id
  rejects(state, 'finance.reviewRequest', { id, decision: 'approved', reason: 'Approve' }, treasurer, 403)
  rejects(state, 'finance.reviewRequest', { id, decision: 'approved', reason: 'Approve' }, { ...admin, actorId: treasurer.actorId }, 403)
  rejects(state, 'finance.reviewRequest', { id, decision: 'approved', reason: 'Approve' }, { ...council, personId: treasurer.personId }, 403)
  rejects(state, 'finance.recordExpense', { requestId: id }, treasurer, 409)
  rejects(state, 'finance.reviewRequest', { id, decision: 'approved', reason: '' }, council, 400)
  state = act(state, 'finance.reviewRequest', { id, decision: 'approved', reason: 'Approved outreach expense' }, council).state
  rejects(state, 'finance.reviewRequest', { id, decision: 'rejected', reason: 'Again' }, priest, 409)
  rejects(state, 'finance.recordExpense', { requestId: id, amount: '90.00' }, treasurer, 400)
  rejects(state, 'finance.recordExpense', { requestId: id, fundId: 'f002' }, treasurer, 400)
  state = act(state, 'finance.recordExpense', { requestId: id, date: '2026-10-03' }, treasurer).state
  state = act(state, 'finance.recordExpense', { requestId: id, date: '2026-10-03' }, treasurer).state
  assert.equal(state.collections.financialEntries.length, 1); assert.equal(state.collections.financialEntries[0].amountCents, 8829)
  assert.equal(state.collections.financialRequests[0].status, 'paid')
  assert.equal(monthlyCouncilReport(state, council, '2026-10').expenseCents, 8829)
})

test('request types, rejected requests and private requester projections are enforced', () => {
  for (const type of ['reimbursement', 'invoice', 'purchase', 'expense']) {
    const result = act(fixture(), 'finance.submitRequest', { type, amount: '1.01', fundId: 'f001', payee: 'Test', purpose: 'Test' }, parishioner)
    assert.equal(result.result.record!.type, type)
  }
  rejects(fixture(), 'finance.submitRequest', { type: 'loan', amount: '1.01', fundId: 'f001', payee: 'Test', purpose: 'Test' }, parishioner, 400)
  let state = act(fixture(), 'finance.submitRequest', { type: 'invoice', amount: '1.01', fundId: 'f001', payee: 'Test', purpose: 'Test' }, parishioner).state
  state = act(state, 'finance.reviewRequest', { id: state.collections.financialRequests[0].id, decision: 'rejected', reason: 'Not approved' }, priest).state
  rejects(state, 'finance.recordExpense', { requestId: state.collections.financialRequests[0].id }, treasurer, 409)
  assert.equal(stewardshipModule.project(state, parishioner).financialRequests!.length, 1)
  assert.equal(stewardshipModule.project(state, { ...parishioner, actorId: 'other', personId: 'p010', householdId: 'h010' }).financialRequests!.length, 0)
})

test('expense reversal preserves immutable entry and eliminates monthly actual', () => {
  let state = act(fixture(), 'finance.submitRequest', { type: 'expense', amount: '2.99', fundId: 'f001', payee: 'Test', purpose: 'Test', date: '2026-10-01' }, parishioner).state
  const requestId = state.collections.financialRequests[0].id
  state = act(state, 'finance.reviewRequest', { id: requestId, decision: 'approved', reason: 'Approved' }, priest).state
  state = act(state, 'finance.recordExpense', { requestId, date: '2026-10-02' }, treasurer).state
  const entry = structuredClone(state.collections.financialEntries[0])
  rejects(state, 'finance.voidExpense', { id: entry.id, reason: '' }, treasurer, 400)
  state = act(state, 'finance.voidExpense', { id: entry.id, reason: 'Duplicate invoice', date: '2026-10-03' }, treasurer).state
  assert.deepEqual(state.collections.financialEntries[0], entry)
  assert.equal(monthlyCouncilReport(state, council, '2026-10').expenseCents, 0)
  rejects(state, 'finance.voidExpense', { id: entry.id, reason: 'Again' }, treasurer, 409)
  rejects(state, 'finance.recordExpense', { requestId }, treasurer, 409)
})

test('budget upsert uses exact cents; council reports are donor-free and match projected aggregates', () => {
  let { state, gift } = record(fixture(), { amount: '0.29' }); state = act(state, 'giving.post', { id: gift.id }, treasurer).state
  state = act(state, 'finance.saveBudget', { month: '2026-10', fundId: 'f001', category: 'income', amount: '0.30' }, treasurer).state
  state = act(state, 'finance.saveBudget', { month: '2026-10', fundId: 'f001', category: 'income', amount: '1.00' }, treasurer).state
  assert.equal(state.collections.budgets.length, 1)
  rejects(state, 'finance.saveBudget', { month: '2026-13', fundId: 'f001', category: 'expense', amount: '0.01' }, treasurer, 400)
  rejects(state, 'finance.saveBudget', { month: '2026-10', fundId: 'f001', category: 'expense', amount: '0.01' }, council, 403)
  const report = monthlyCouncilReport(state, council, '2026-10')
  assert.equal(report.incomeCents, 29); assert.equal(report.funds[0].incomeVarianceCents, -71)
  assert.ok(!JSON.stringify(report).includes('p009')); assert.ok(!report.csv.includes(gift.receiptNumber))
  const projected = projectState(state, [stewardshipModule], council)
  assert.deepEqual(monthlyCouncilReport(projected, council, '2026-10'), report)
  rejects(state, 'finance.councilReport', { month: '2026-10' }, parishioner, 403)
  assert.throws(() => monthlyCouncilReport(state, parishioner, '2026-10'), ChmsError)
})

test('whitelisted projections remove private fields, unauthorized records and all nonowned collections', () => {
  const state = fixture(true)
  for (const name of STEWARDSHIP_COLLECTIONS) for (const row of state.collections[name]) row.secret = 'SENSITIVE-DONOR-SECRET'
  const raw = JSON.stringify(state)
  const councilProjection = stewardshipModule.project(state, council)
  assert.deepEqual(Object.keys(councilProjection).sort(), [...STEWARDSHIP_COLLECTIONS].sort())
  assert.equal(councilProjection.contributions!.length, 0); assert.equal(councilProjection.pledges!.length, 0); assert.equal(councilProjection.recurringGifts!.length, 0); assert.equal(councilProjection.givingBatches!.length, 0)
  for (const entry of councilProjection.financialEntries!) { assert.equal(entry.kind, 'aggregate'); assert.ok(!('sourceContributionId' in entry)); assert.ok(!('sourcePersonId' in entry)); assert.ok(!('sourceUrl' in entry)) }
  assert.ok(!JSON.stringify(councilProjection).includes('SENSITIVE-DONOR-SECRET'))
  const member = stewardshipModule.project(state, parishioner)
  assert.ok(member.contributions!.every(row => row.householdId === 'h009'))
  assert.equal(member.financialEntries!.length, 0); assert.equal(member.budgets!.length, 0)
  assert.ok(member.contributions!.every(row => !('memo' in row) && !('recordedBy' in row)))
  const secretary = stewardshipModule.project(state, demoContext('secretary'))
  assert.equal(secretary.contributions!.length, 0); assert.equal(secretary.financialEntries!.length, 0)
  const spoof = stewardshipModule.project(state, { ...parishioner, householdId: 'h010' })
  assert.equal(spoof.contributions!.length, 0)
  assert.equal(JSON.stringify(state), raw, 'projection cannot mutate persisted records')
})

test('annual statements, acknowledgments and accounting exports are computed and scope-checked', () => {
  let state = record(fixture(), { memo: '=FORMULA()', amount: '10.29' }).state
  state = record(state, { personId: '', householdId: 'h009', amount: '50.00' }).state
  state = record(state, { personId: 'p010', householdId: 'h010', amount: '99.00' }).state
  state = record(state, { amount: '20.01', date: '2025-12-01' }).state
  const statement = annualStatement(state, parishioner, 'p009', 2026)
  assert.equal(statement.totalCents, 1029); assert.ok(statement.csv.includes('10.29')); assert.ok(!statement.csv.includes('50.00')); assert.ok(!statement.csv.includes('=FORMULA'))
  assert.throws(() => annualStatement(state, parishioner, 'p010', 2026), (error: unknown) => error instanceof ChmsError && error.status === 403)
  assert.throws(() => annualStatement(state, council, 'p009', 2026), (error: unknown) => error instanceof ChmsError && error.status === 403)
  assert.throws(() => annualStatement(state, parishioner, 'p009', '26'), ChmsError)
  const generated = act(state, 'giving.statement', { personId: 'p009', year: 2026 }, parishioner)
  assert.equal(generated.result.totalCents, 1029); assert.equal(generated.state.audit.at(-1)?.action, 'giving.statement')
  rejects(state, 'giving.receipt', { id: state.collections.contributions[2].id }, parishioner, 403)
  state = act(state, 'giving.post', { id: state.collections.contributions[0].id }, treasurer).state
  const csv = accountingCsv(state, treasurer)
  assert.ok(csv.includes(state.collections.contributions[0].id)); assert.ok(csv.includes('/stewardship?contribution='))
  assert.throws(() => accountingCsv(state, council), ChmsError)
  assert.throws(() => contributionLedgerProjection(state, council), ChmsError)
})

test('full contribution ledger bridge has original sources plus reversal links but never writes to operations', () => {
  let { state, gift } = record()
  state.collections.messages = [makeRow('existing-message', { content: 'Preserve unrelated source' })]
  const untouched = structuredClone(state.collections.messages)
  const snapshot = structuredClone(state.settings)
  state = act(state, 'giving.post', { id: gift.id }, treasurer).state
  state = act(state, 'giving.void', { ...receipt(state,gift.id), reason: 'Correct donor' }, treasurer).state
  const bridge = contributionLedgerProjection(state, treasurer)
  assert.equal(bridge.length, 2)
  assert.equal(bridge[0].sourcePersonId, 'p009'); assert.equal(bridge[0].sourceHouseholdId, 'h009'); assert.equal(bridge[0].sourceReceiptNumber, gift.receiptNumber)
  assert.equal(bridge[1].originalSourceContributionId, gift.id)
  assert.deepEqual(state.collections.messages, untouched); assert.deepEqual(state.settings, snapshot)
  assert.equal(emptyCollections().financialEntries.length, 0)
})

test('aggregate overflow fails safely instead of producing imprecise money', () => {
  const state = fixture()
  state.collections.financialEntries = [makeRow('fin1', { date: '2026-10-01', direction: 'income', fundId: 'f001', amountCents: Number.MAX_SAFE_INTEGER }), makeRow('fin2', { date: '2026-10-01', direction: 'income', fundId: 'f001', amountCents: 1 })]
  assert.throws(() => monthlyCouncilReport(state, council, '2026-10'), ChmsError)
  assert.throws(() => stewardshipModule.project(state, council), ChmsError)
})

test('combined household acknowledgment includes personal and household gifts once and enforces family ownership', () => {
  let state = record(fixture(), { amount: '10.29' }).state
  state = record(state, { personId: '', householdId: 'h009', amount: '50.00' }).state
  state = record(state, { personId: 'p129', householdId: 'h009', amount: '2.01' }).state
  const result = act(state, 'giving.householdStatement', { householdId: 'h009', year: 2026 }, parishioner)
  assert.equal(result.result.totalCents, 6230); assert.equal(result.result.totalGiftCount, 3)
  assert.equal(result.result.gifts.length, 2)
  assert.doesNotMatch(JSON.stringify(result.result), /p129/)
  assert.equal(householdStatement(state, treasurer, 'h009', 2026).gifts.length, 3)
  assert.equal(annualStatement(state, parishioner, 'p009', 2026).totalCents, 1029)
  rejects(state, 'giving.householdStatement', { householdId: 'h010', year: 2026 }, parishioner, 403)
  rejects(state, 'giving.householdStatement', { householdId: 'h009', year: 2026 }, council, 403)
})

test('restricted expenses cannot exceed posted designated fund balance', () => {
  let state = act(fixture(), 'finance.submitRequest', { type: 'expense', amount: '100.00', fundId: 'f002', payee: 'Demo building contractor', purpose: 'Building restoration', date: '2026-10-01' }, parishioner).state
  const id = state.collections.financialRequests[0].id
  state = act(state, 'finance.reviewRequest', { id, decision: 'approved', reason: 'Restoration use matches restriction' }, priest).state
  rejects(state, 'finance.recordExpense', { requestId: id, date: '2026-10-20' }, treasurer, 409)
  const given = record(state, { amount: '100.01', fundId: 'f002', campaignId: 'c001' }); state = given.state
  rejects(state, 'finance.recordExpense', { requestId: id, date: '2026-10-20' }, treasurer, 409)
  state = act(state, 'giving.post', { id: given.gift.id }, treasurer).state
  rejects(state, 'finance.recordExpense', { requestId: id, date: '2026-10-14' }, treasurer, 409)
  state = act(state, 'finance.recordExpense', { requestId: id, date: '2026-10-20' }, treasurer).state
  assert.equal(monthlyCouncilReport(state, council, '2026-10').funds.find(row => row.fundId === 'f002')!.managementBalanceCents, 1)
})

test('seeded recurring history, source entry and plan amounts/designations are coherent', () => {
  const state = fixture(true)
  const linked = state.collections.contributions.filter(row => row.recurringGiftId)
  assert.ok(linked.length > 0)
  for (const gift of linked) {
    const plan = state.collections.recurringGifts.find(row => row.id === gift.recurringGiftId)!
    assert.equal(gift.amountCents, plan.amountCents); assert.equal(gift.fundId, plan.fundId)
    assert.ok(plan.paymentHistory.some((payment: any) => payment.key === gift.sourcePaymentKey))
    const entry = state.collections.financialEntries.find(row => row.sourceContributionId === gift.id)!
    assert.equal(entry.sourceRecurringGiftId, plan.id); assert.equal(entry.amountCents, gift.amountCents)
    assert.ok(entry.sourceUrl.startsWith('/stewardship?'))
  }
})

test('a successful simulation key rejects changed memos and source uniqueness also rejects malformed ledger kinds', () => {
  const payload = { personId: 'p009', amount: '10.00', date: '2026-10-15', fundId: 'f001', paymentKey: 'fingerprinted-payment', memo: 'Original memo' }
  const simulated = act(fixture(), 'giving.simulatePayment', payload, parishioner)
  rejects(simulated.state, 'giving.simulatePayment', { ...payload, memo: 'Changed memo' }, parishioner, 409)
  const { state, gift } = record()
  state.collections.financialEntries.push(makeRow('bad-entry', { kind: 'expense', sourceContributionId: gift.id, amountCents: 100, date: gift.date, fundId: 'f001', direction: 'expense' }))
  rejects(state, 'giving.post', { id: gift.id }, treasurer, 409)
})

test('historical seed respects shared deceased dates while retaining pre-bereavement personal activity', () => {
  const seed = stewardshipModule.seed()
  for (let n = 43; n <= 240; n += 43) {
    const id = `p${String(n).padStart(3, '0')}`
    const personal = seed.contributions!.filter(row => row.personId === id)
    assert.ok(personal.length > 0)
    assert.ok(personal.every(row => row.date <= '2026-08-12'))
    const october = seed.contributions!.find(row => row.id === `gift-2026-10-${String(n).padStart(3, '0')}`)!
    assert.equal(october.personId, ''); assert.equal(october.donorType, 'household')
  }
})

test('Opening a dated service deposit carries the verified event through gifts, reconciliation and posting', () => {
  const state = fixture()
  const event = state.collections.events[0]
  Object.assign(event,{start:'2026-10-16T02:00:00Z',end:'2026-10-16T04:00:00Z',status:'published'})
  const payload = {name:'Evening service',date:'2026-10-15',eventId:event.id,method:'cash'}
  const batch = act(state,'giving.openBatch',payload,treasurer)
  const batchId = batch.result.record!.id
  assert.equal(batch.result.record!.eventId,event.id)
  assert.equal(projectState(batch.state,[stewardshipModule],treasurer).collections.givingBatches[0].eventId,event.id)
  assert.deepEqual(projectState(batch.state,[stewardshipModule],council).collections.givingBatches,[])
  rejects(state,'giving.openBatch',{...payload,date:'2026-10-16'},treasurer,400)
  rejects(state,'giving.openBatch',{...payload,eventId:'missing'},treasurer,404)
  rejects(state,'giving.openBatch',{...payload,eventId:'e002'},treasurer,403)
  const gift = {amount:'1.25',method:'cash',date:payload.date,fundId:'f001',batchId}
  rejects(batch.state,'giving.record',{...gift,eventId:'e002'},treasurer,409)
  const saved = act(batch.state,'giving.record',gift,treasurer)
  assert.equal(saved.result.record!.eventId,event.id)
  const counted = act(saved.state,'giving.reconcile',{batchId,expectedAmount:'1.25'},treasurer)
  const post = {id:saved.result.record!.id}
  assert.equal(act(counted.state,'giving.post',post,treasurer).result.record!.sourceEventId,event.id)
  const stale = structuredClone(counted.state)
  stale.collections.givingBatches[0].expectedAmountCents = 150
  rejects(stale,'giving.post',post,treasurer,409)
  counted.state.collections.contributions[0].eventId = ''
  rejects(counted.state,'giving.post',post,treasurer,409)
})

const privateServiceId = 'service-restricted-2026'
function privateServiceFixture() {
  const state = fixture()
  state.collections.events.push(makeRow(privateServiceId, {
    title: 'Restricted service title', status: 'published', visibility: 'private',
    start: '2026-10-15T14:00:00Z', end: '2026-10-15T15:00:00Z', invitedPersonIds: []
  }))
  return state
}
function noPrivateLinks(value: unknown) {
  assert.doesNotMatch(JSON.stringify(value), /service-restricted-2026|Restricted service title|sourcePaymentFingerprint/)
}

test('Manual gift links, corrections and plans require calendar access. Self-service stays public only', () => {
  const state = privateServiceFixture()
  const gift = onlineGift({ eventId: privateServiceId })
  const plan = { ...gift, startDate: gift.date, endDate: '2027-01-01' }
  const installment = { ...gift, paymentKey: 'private-simulation' }
  const batch = openBatch(state)
  rejects(batch.state, 'giving.record', { ...gift, method: 'cash', batchId: batch.batch.id }, treasurer, 403)
  rejects(state, 'giving.record', gift, treasurer, 403)
  const original = record(state)
  rejects(original.state, 'giving.correct', { ...gift, ...receipt(original.state,original.gift.id), reason: 'Incorrect fund' }, treasurer, 403)
  rejects(state, 'giving.recurring', plan, treasurer, 403)
  rejects(state, 'giving.pledge', { ...plan, campaignId: 'c001', fundId: 'f002' }, treasurer, 403)
  rejects(state, 'giving.simulatePayment', installment, treasurer, 403)
  const event = state.collections.events.at(-1)!
  event.invitedPersonIds = [treasurer.personId, parishioner.personId]
  assert.equal(act(state, 'giving.record', gift, treasurer).result.record!.eventId, event.id)
  event.public = true // A stale legacy flag must never override an explicit private visibility.
  rejects(state, 'giving.simulatePayment', installment, parishioner, 403)
  event.status = 'cancelled'
  rejects(state, 'giving.record', gift, treasurer, 403)
  rejects(state, 'giving.simulatePayment', { ...installment, eventId: event.id }, parishioner, 403)
  const legacy = act(state, 'giving.simulatePayment', { ...installment, eventId: 'e001' }, parishioner)
  assert.equal(legacy.result.record!.eventId, 'e001')
  assert.equal(stewardshipModule.project(legacy.state, parishioner).contributions![0].eventId, 'e001')
})

test('A private service deposit retains accounting links without disclosing them to a donor or uninvited treasurer', () => {
  const batch = act(privateServiceFixture(), 'giving.openBatch', {
    name: 'Thursday checks', date: '2026-10-15', method: 'check', eventId: privateServiceId
  }, admin)
  const batchId = batch.result.record!.id
  const gift = onlineGift({ method: 'check', batchId })
  assert.equal(stewardshipModule.project(batch.state,treasurer).givingBatches![0].canAdd,false)
  assert.equal(stewardshipModule.project(batch.state,admin).givingBatches![0].canAdd,true)
  rejects(batch.state, 'giving.record', gift, treasurer, 409)
  const saved = act(batch.state, 'giving.record', gift, admin)
  const id = saved.result.record!.id
  const counted = act(saved.state, 'giving.reconcile', { batchId, expectedAmount: gift.amount }, treasurer)
  const posted = act(counted.state, 'giving.post', { id }, treasurer)
  const { state } = posted
  const original = structuredClone(state.collections.financialEntries[0])
  assert.equal(original.sourceEventId, privateServiceId)
  assert.equal(original.sourceContributionId, id)
  assert.equal(original.sourceBatchId, batchId)
  assert.equal(posted.result.record!.amountCents, 12345)
  noPrivateLinks(counted.result)
  noPrivateLinks(posted.result)
  noPrivateLinks(act(state, 'giving.post', { id }, treasurer).result)
  for (const actor of [treasurer, parishioner]) {
    const projected = projectState(state, [stewardshipModule], actor)
    assert.equal(projected.collections.contributions[0].amountCents, 12345)
    noPrivateLinks(projected)
    noPrivateLinks(act(state, 'giving.receipt', { id }, actor).result)
    noPrivateLinks(annualStatement(state, actor, 'p009', 2026))
    noPrivateLinks(householdStatement(state, actor, 'h009', 2026))
    noPrivateLinks(act(state, 'giving.statement', { personId: 'p009', year: 2026 }, actor).result)
    noPrivateLinks(act(state, 'giving.householdStatement', { householdId: 'h009', year: 2026 }, actor).result)
  }
  const ledger = contributionLedgerProjection(state, treasurer)
  assert.equal(ledger[0].sourceReceiptNumber, saved.result.record!.receiptNumber)
  assert.equal(ledger[0].sourceBatchId, batchId)
  noPrivateLinks(ledger)
  noPrivateLinks(accountingCsv(state, treasurer))
  noPrivateLinks(monthlyCouncilReport(state, council, '2026-10'))
  assert.equal(contributionLedgerProjection(state, priest)[0].sourceEventId, privateServiceId)
  const authorized = stewardshipModule.project(state, admin)
  assert.equal(authorized.givingBatches![0].eventId, privateServiceId)
  assert.equal(authorized.contributions![0].eventId, privateServiceId)
  assert.equal(authorized.financialEntries![0].sourceEventId, privateServiceId)
  assert.deepEqual(state.collections.financialEntries[0], original)
})

test('Invitation changes affect every new view and cached statements never retain calendar IDs', () => {
  const initial = privateServiceFixture()
  initial.collections.events.at(-1)!.invitedPersonIds = [treasurer.personId, parishioner.personId]
  const gift = act(initial, 'giving.simulatePayment', onlineGift({ eventId: privateServiceId, paymentKey: 'office-simulation' }), treasurer)
  const id = gift.result.record!.id
  assert.ok(gift.state.collections.contributions[0].sourcePaymentFingerprint.includes(privateServiceId))
  assert.equal(stewardshipModule.project(gift.state, parishioner).contributions![0].eventId, privateServiceId)
  const personal = act(gift.state, 'giving.statement', { year: 2026 }, parishioner, 'personal-copy')
  const combined = act(personal.state, 'giving.householdStatement', { year: 2026 }, parishioner, 'family-copy')
  const state = combined.state
  state.collections.events.at(-1)!.invitedPersonIds = []
  noPrivateLinks(act(state, 'giving.statement', { year: 2026 }, parishioner, 'personal-copy').result)
  noPrivateLinks(act(state, 'giving.householdStatement', { year: 2026 }, parishioner, 'family-copy').result)
  noPrivateLinks(stewardshipModule.project(state, parishioner))
  noPrivateLinks(stewardshipModule.project(state, treasurer))
  noPrivateLinks(act(state, 'giving.void', { ...receipt(state,id), reason: 'Duplicate gift' }, treasurer).result)
  state.collections.events.at(-1)!.tenantId = 'other'
  noPrivateLinks(stewardshipModule.project(state, admin))
  state.collections.events.pop()
  noPrivateLinks(stewardshipModule.project(state, admin))
})


test('a stale correction or void cannot reverse a newly posted gift or silently follow a donor change', () => {
  const { state, gift } = record()
  const previous = { ...receipt(state,gift.id), reason:'Wrong envelope' }
  const posted = act(state,'giving.post',{ id:gift.id },treasurer).state
  rejects(posted,'giving.void',previous,treasurer,409)
  rejects(posted,'giving.correct',{ ...onlineGift({amount:'124.00'}), ...previous },treasurer,409)
  rejects(posted,'giving.void',{ id:gift.id, reason:'Without a review' },treasurer,409)
  const current = { ...receipt(posted,gift.id), reason:'Correct the donor' }
  posted.collections.contributions[0].personId = 'p011'
  rejects(posted,'giving.correct',{ ...onlineGift(), ...current },treasurer,409)
  assert.equal(posted.collections.financialEntries.length,1)
})

test('correction opens its matching deposit only when the entire review succeeds', () => {
  const { state, gift } = record()
  const request = {
    ...onlineGift({ method:'check', amount:'125.05' }), ...receipt(state,gift.id), reason:'Correct check amount',
    newBatchName:'Count corrections'
  }
  rejects(state,'giving.correct',{ ...request, batchId:'any' },treasurer,400)
  rejects(state,'giving.correct',{ ...request, newBatchName:' ' },treasurer,400)
  rejects(state,'giving.correct',{ ...request, method:'simulated_online' },treasurer,400)
  rejects(state,'giving.correct',{ ...request, amount:'0.001' },treasurer,400)
  rejects(state,'giving.correct',{ ...request, review:{...request.review,status:'posted'} },treasurer,409)
  const before = state.collections.givingBatches.length
  const corrected = act(state,'giving.correct',request,treasurer,'single-correction')
  const retry = act(corrected.state,'giving.correct',request,treasurer,'single-correction')
  assert.equal(retry.result.record!.id,corrected.result.record!.id)
  assert.equal(retry.state.collections.givingBatches.length,before+1)
  const batch = retry.state.collections.givingBatches.at(-1)!
  assert.equal(batch.id,retry.result.record!.batchId)
  assert.equal(batch.status,'open')
  assert.equal(batch.method,'check')
  assert.equal(batch.date,request.date)
  assert.equal(retry.result.record!.amountCents,12505)
  rejects(retry.state,'giving.post',{id:retry.result.record!.id},treasurer,409)
  const closed = act(retry.state,'giving.reconcile',{batchId:batch.id,expectedAmount:'125.05'},treasurer)
  const posted = act(closed.state,'giving.post',{id:retry.result.record!.id},treasurer)
  assert.equal(posted.result.record!.amountCents,12505)
})
