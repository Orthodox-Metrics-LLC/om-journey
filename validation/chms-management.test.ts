import { giftReview } from '../src/chms/stewardship/deposit'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ChmsError, createState, demoContext, makeRow, moneyCents, usd } from '../src/chms/core'
import { exactSum, managementRows } from '../src/chms/management-report'
import { financialTotals } from '../src/domain/selectors'
import type { DomainRecords } from '../src/domain/types'
const records = JSON.parse(readFileSync(new URL('../data/seed.json', import.meta.url), 'utf8')) as DomainRecords

test('Connected finance view reads original October without altering its historical baseline', () => {
  const state = createState([])
  const before = JSON.stringify(records)
  const rows = managementRows(records, state, demoContext(), '2026-10')
  assert.equal(rows.length, 18)
  assert.equal(exactSum(rows.filter(row => row.direction === 'income').map(row => row.amountCents)), 3241000)
  assert.equal(exactSum(rows.filter(row => row.direction === 'expense').map(row => row.amountCents)), 1873500)
  assert.equal(JSON.stringify(records), before)
})
test('Contribution projection is separate from original postings and suppresses a configured legacy mirror', () => {
  const state = createState([])
  state.collections.financialEntries.push(makeRow('ledger-new', { status: 'posted', date: '2026-10-20', direction: 'income', amountCents: 29, sourceContributionId: 'gift-new', description: 'Fictional contribution' }))
  let rows = managementRows(records, state, demoContext(), '2026-10')
  assert.equal(rows.length, 19)
  assert.equal(rows.find(row => row.id === 'chms:ledger-new')?.amountCents, 29)
  const existing = records.oj_transactions.find(row => row.status === 'posted' && row.transaction_date.startsWith('2026-10'))!
  state.collections.financialEntries[0].legacyTransactionId = existing.id
  rows = managementRows(records, state, demoContext(), '2026-10')
  assert.equal(rows.length, 18)
  assert.equal(financialTotals(records.oj_transactions, { tenantId: '1', period: '2026-10' }).incomeCents, 3241000)
})
test('Read integration rejects parishioner financial administration and excludes void and foreign rows', () => {
  const state = createState([])
  assert.throws(() => managementRows(records, state, demoContext('parishioner'), '2026-10'), /not available/)
  state.collections.financialEntries.push(makeRow('void-gift', { date: '2026-10-20', status: 'void', amountCents: 100, direction: 'income' }), { ...makeRow('other-tenant', { date: '2026-10-20', status: 'posted', amountCents: 100, direction: 'income' }), tenantId: '2' })
  assert.equal(managementRows(records, state, demoContext('council'), '2026-10').length, 18)
})
test('New finance helpers preserve maximum-safe cents and detect aggregate overflow', () => {
  assert.equal(moneyCents('90071992547409.91'), Number.MAX_SAFE_INTEGER)
  assert.equal(usd(Number.MAX_SAFE_INTEGER), '$90,071,992,547,409.91')
  assert.equal(exactSum([10, 20]), 30)
  assert.throws(() => exactSum([Number.MAX_SAFE_INTEGER, 1]))
  assert.throws(() => moneyCents('0.001'))
})

test('Read bridge includes actual signed contribution reversals without reposting or changing original operations', async () => {
  const { CHMS_MODULES } = await import('../src/chms/registry')
  const { applyCommand } = await import('../src/chms/core')
  const state = createState(CHMS_MODULES), originalBytes = JSON.stringify(records)
  const before = managementRows(records, state, demoContext(), '2026-10')
  const gift = applyCommand(state, CHMS_MODULES, demoContext('parishioner'), 'giving.simulatePayment', { personId: 'p009', amount: '1.25', fundId: 'f001', date: '2026-10-21', paymentKey: 'management-reversal-fixture' }, 'management-gift')
  assert.ok(!gift.state.collections.financialEntries.some(row => row.sourceContributionId === gift.result.record!.id))
  const postedGift = applyCommand(gift.state, CHMS_MODULES, demoContext('treasurer'), 'giving.post', { id: gift.result.record!.id }, 'management-explicit-post')
  const posted = structuredClone(postedGift.state.collections.financialEntries.find(row => row.sourceContributionId === gift.result.record!.id)!)
  assert.ok(posted)
  const reversed = applyCommand(postedGift.state, CHMS_MODULES, demoContext('treasurer'), 'giving.void', { review: giftReview(postedGift.state.collections.contributions.find(row => row.id === gift.result.record!.id)!), id: gift.result.record!.id, reason: 'Fictional signed-reversal regression', date: '2026-10-22' }, 'management-void')
  const reversal = reversed.state.collections.financialEntries.find(row => row.reversesEntryId === posted.id)!
  const after = managementRows(records, reversed.state, demoContext(), '2026-10')
  assert.deepEqual(after.filter(row => [posted.id, reversal.id].includes(row.sourceRecordId)).map(row => row.amountCents), [125, -125])
  assert.equal(exactSum(after.filter(row => row.direction === 'income').map(row => row.amountCents)), exactSum(before.filter(row => row.direction === 'income').map(row => row.amountCents)))
  assert.deepEqual(reversed.state.collections.financialEntries.find(row => row.id === posted.id), posted)
  assert.equal(JSON.stringify(records), originalBytes)
  assert.throws(() => managementRows(records, reversed.state, { ...demoContext(), tenantId: 'foreign' }, '2026-10'), /scope/)
})
test('Current synchronized operations names and lifecycle govern event bookings instead of stale seed fallback', async () => {
  const { CHMS_MODULES } = await import('../src/chms/registry')
  const { applyCommand } = await import('../src/chms/core')
  const { currentOperationsCatalog } = await import('../src/chms/modules/events')
  const { operationsBridgeModule } = await import('../src/chms/operations-bridge')
  const payload = { facilities: [{ id: '888', tenant_id: '1', name: 'Current fictional hall', status: 'active', privateNotes: 'OMIT' }], assets: [{ id: '999', tenant_id: '1', name: 'Current fictional equipment', facility_id: '888', status: 'active', acquisition_value: 'OMIT' }], vendors: [{ id: '777', tenant_id: '1', name: 'Current fictional vendor', status: 'active', email: 'OMIT' }] }
  let state = createState(CHMS_MODULES)
  assert.throws(() => operationsBridgeModule.commands['operations.syncCatalog'].run(state, demoContext('parishioner'), payload), (error: unknown) => error instanceof ChmsError && error.status === 403)
  state = applyCommand(state, CHMS_MODULES, demoContext(), 'operations.syncCatalog', payload, 'current-catalog').state
  assert.equal(currentOperationsCatalog(state).assets[0].facilityId, '888')
  assert.ok(!JSON.stringify(state.settings.operationsCatalog).includes('OMIT'))
  const event = { title: 'Current catalog event', start: '2026-11-28T15:00:00Z', end: '2026-11-28T16:00:00Z', facilityId: '888', assetIds: ['999'], vendorId: '777', capacity: 10, visibility: 'public', type: 'community' }
  const created = applyCommand(state, CHMS_MODULES, demoContext(), 'events.create', event, 'current-booking')
  assert.ok(created.state.collections.reservations.some(row => row.eventId === created.result.record!.id && row.assetId === '999'))
  assert.throws(() => applyCommand(state, CHMS_MODULES, demoContext(), 'events.create', { ...event, facilityId: '102' }, 'no-stale-fallback'), /unavailable/)
  const inactive = structuredClone(payload); inactive.assets[0].status = 'retired'
  const updated = applyCommand(state, CHMS_MODULES, demoContext(), 'operations.syncCatalog', inactive, 'retire-equipment')
  assert.throws(() => applyCommand(updated.state, CHMS_MODULES, demoContext(), 'events.create', event, 'inactive-booking'), /Inactive/)
})
