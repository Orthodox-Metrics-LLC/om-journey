import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, DEMO_DATE, makeRow } from '../src/chms/core'
import { personalStatement } from '../src/chms/modules/portal'
import { stewardshipModule } from '../src/chms/modules/stewardship'
import { availableCampaigns, filterGifts, noFilters, personalGiving, personalHistoryCsv, reviewGift } from '../src/chms/member-giving/giving'

const member = demoContext('parishioner')
const draft = { amount: '.10', fundId: 'f001', campaignId: '', memorialName: '' }

function fixture() {
  const state = createState([])
  const c = state.collections
  c.people = [makeRow('p009', { firstName: 'Taylor', lastName: 'Example', householdId: 'h009', status: 'active' }),
    makeRow('p129', { firstName: 'Avery', lastName: 'Example', householdId: 'h009', status: 'active' })]
  c.households = [makeRow('h009', { name: 'Example family', memberIds: ['p009', 'p129'] })]
  c.funds = [makeRow('f001', { name: 'General', status: 'active' }),
    makeRow('f002', { name: 'Restoration', status: 'active' }),
    makeRow('f003', { name: 'Memorial', status: 'active' })]
  c.campaigns = [makeRow('a', { name: 'Restore', fundId: 'f002', status: 'active', startDate: DEMO_DATE, endDate: DEMO_DATE }),
    makeRow('b', { name: 'Past', fundId: 'f002', status: 'active', startDate: '2025-01-01', endDate: '2025-12-31' })]
  const gift = (id: string, amountCents: number, extras: Record<string, unknown> = {}) =>
    makeRow(id, { amountCents, date: '2026-10-01', method: 'check', householdId: 'h009', personId: 'p009', fundId: 'f001',
      receiptNumber: 'R-' + id, status: 'posted', memo: 'Private office note', ...extras })
  c.contributions = [
    gift('posted', 10), gift('recorded', 20, { date: '2026-10-04', status: 'recorded', fundId: 'f003', memorialName: 'Éva' }),
    gift('void', 93, { status: 'void' }), gift('prior', 45, { date: '2025-12-30', campaignId: 'a', fundId: 'f002' }),
    gift('private-family', 1000, { personId: '' }), gift('private-adult', 2000, { personId: 'p129' }),
    gift('private-other', 3000, { personId: 'p010', householdId: 'h010' }),
  ]
  return state
}

test('personal giving reconciles posted, recorded and void gifts with the owner statement and full history', () => {
  const state = fixture()
  state.collections.contributions.push({ ...makeRow('private-tenant', { personId: member.personId }), tenantId: '2' })
  const view = personalGiving(state, member)
  assert.deepEqual([view.posted, view.recorded, view.acknowledged], [10, 20, 30])
  assert.equal(view.acknowledged, personalStatement(state, member, '2026').totalCents)
  assert.deepEqual(view.years, ['2026', '2025'])
  assert.equal(view.history.length, 4)
  assert.doesNotMatch(JSON.stringify(view.history), /private-|Private office note/)
  const csv = personalHistoryCsv(state, member)
  assert.match(csv, /"prior".*"0.45"/)
  assert.match(csv, /"void".*"0.93"/)
  assert.doesNotMatch(csv, /private-|Private office note|Éva/)
  const { history } = view
  assert.deepEqual(filterGifts(history, { ...noFilters, year: '2025', fundId: 'f002', query: 'Restore' }).map(g => g.id), ['prior'])
  assert.deepEqual(filterGifts(history, { ...noFilters, query: 'eva 0.20', status: 'recorded' }).map(g => g.id), ['recorded'])
  assert.equal(filterGifts(history, { ...noFilters, status: 'void', year: '2025' }).length, 0)
})

test('staff still see only their own personal gifts and unauthorized roles fail closed', () => {
  const state = fixture()
  const priest = demoContext('priest')
  state.collections.people.push(makeRow(priest.personId, { householdId: priest.householdId, status: 'active' }))
  state.collections.households.push(makeRow(priest.householdId, { memberIds: [priest.personId] }))
  const view = personalGiving(state, priest)
  assert.equal(view.canSimulate, false)
  assert.equal(view.history.length, 0)
  assert.equal(view.posted, 0)
  assert.throws(() => reviewGift(state, priest, draft, 'no-payment'))
  assert.throws(() => personalHistoryCsv(state, demoContext('council')))
  assert.throws(() => personalGiving(state, { ...member, tenantId: '2' }))
  state.collections.households[0].memberIds = ['p129']
  assert.throws(() => personalGiving(state, member))
  assert.throws(() => reviewGift(state, member, draft, 'stale'))
})

test('review is read-only, enforces active funds, campaign dates, dedication, simulation and exact cents', () => {
  const state = fixture()
  const check = (patch: Partial<typeof draft>) => reviewGift(state, member, { ...draft, ...patch }, 'review')
  const before = structuredClone(state)
  assert.equal(check({}).amountCents, 10)
  assert.deepEqual(availableCampaigns(state, member, 'f002').map(c => c.id), ['a'])
  assert.equal(check({ fundId: 'f002', campaignId: 'a' }).campaignName, 'Restore')
  for (const amount of ['0', '-1', '1.005', '1e2', '90071992547409.91']) assert.throws(() => check({ amount }))
  assert.throws(() => check({ fundId: 'f003', memorialName: ' ' }), /dedication/)
  assert.throws(() => check({ campaignId: 'a' }), /campaign/)
  assert.throws(() => check({ fundId: 'f002', campaignId: 'b' }), /campaign/)
  assert.deepEqual(state, before)
  state.collections.funds[0].status = 'inactive'
  assert.throws(() => check({}), /fund/)
  state.settings.demo = false
  assert.equal(personalGiving(state, member).canSimulate, false)
  assert.throws(() => check({ fundId: 'f002' }), /unavailable/)
})

test('a lost confirmation replays safely, and a fresh matching gift requires separate review', () => {
  const original = fixture()
  const modules = [stewardshipModule]
  const { payload } = reviewGift(original, member, draft, 'simulation-1')
  const send = (state: typeof original) => applyCommand(state, modules, member, 'giving.simulatePayment', payload, payload.paymentKey)
  const first = send(original)
  const retry = send(first.state)
  assert.equal(retry.result.record?.id, first.result.record?.id)
  assert.equal(retry.state.revision, first.state.revision)
  const state = retry.state
  Object.assign(state.collections, stewardshipModule.project(state, member))
  const profile = personalGiving(state, member)
  assert.equal(profile.history.length, 5)
  assert.deepEqual([profile.posted, profile.recorded, profile.acknowledged], [10, 30, 40])
  assert.ok(reviewGift(state, member, { ...draft, amount: '0.10' }, 'new').matching)
  assert.ok(!reviewGift(state, member, { ...draft, memorialName: 'Different' }, 'other').matching)
  assert.equal(state.collections.financialEntries.length, 0)
})
