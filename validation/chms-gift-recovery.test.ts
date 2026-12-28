import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { confirmedGiftReceipt, finishGiftAttempt, personalGiving, rememberGiftAttempt, reviewGiftAttempt } from '../src/chms/member-giving/giving'

const member = demoContext('parishioner')
const draft = { amount: '17.6', fundId: 'f002', campaignId: 'c001', memorialName: 'Fictional Éva' }

test('unconfirmed gifts follow the same member session, amount and destination only', () => {
  const state = createState(CHMS_MODULES)
  const session = async () => {}
  const review = (edit: Partial<typeof draft> = {}) => reviewGiftAttempt(state, member, session, { ...draft, ...edit }, 'new')
  const original = reviewGiftAttempt(state, member, session, draft, 'first')
  assert.equal(review().retry, false, 'opening a review is not a confirmation')
  rememberGiftAttempt(session, original)
  const again = review({ amount: '017.60', memorialName: ' fictional eva ' })
  assert.ok(again.retry)
  assert.deepEqual(again.payload, original.payload)
  assert.equal(review({ campaignId: '' }).retry, false)
  assert.equal(review({ campaignId: '', fundId: 'f001' }).retry, false)
  assert.equal(review({ memorialName: 'Different' }).retry, false)
  assert.equal(reviewGiftAttempt(state, member, async () => {}, draft, 'new').retry, false)
  assert.equal(reviewGiftAttempt(state, { ...member, actorId: 'new' }, session, draft, 'new').retry, false)
  assert.throws(() => reviewGiftAttempt(state, demoContext('priest'), session, draft, 'new'))
  const other = review({ amount: '17.61' })
  rememberGiftAttempt(session, other)
  assert.equal(review().payload.paymentKey, 'first')
  finishGiftAttempt(session, original)
  assert.equal(review().retry, false)
  assert.ok(review({ amount: '17.61' }).retry)
  state.collections.funds.find(row => row.id === 'f002')!.status = 'inactive'
  assert.throws(() => review({ amount: '17.61' }), /accepts gifts/)
})

test('only the current personal projection can verify a receipt, including after a replay', () => {
  const start = createState(CHMS_MODULES)
  const session = async () => {}
  const gift = reviewGiftAttempt(start, member, session, draft, 'original')
  rememberGiftAttempt(session, gift)
  const { state, result } = applyCommand(start, CHMS_MODULES, member, 'giving.simulatePayment', gift.payload, 'original')
  const again = reviewGiftAttempt(state, member, session, draft, 'another')
  assert.ok(again.matching && again.retry)
  const replay = applyCommand(state, CHMS_MODULES, member, 'giving.simulatePayment', again.payload, again.payload.paymentKey)
  assert.equal(replay.state.revision, state.revision)
  const profile = personalGiving(replay.state, member)
  const record = result.record!
  assert.equal(confirmedGiftReceipt(profile, again, replay.result.record), record.receiptNumber)
  assert.equal(confirmedGiftReceipt(profile, again), undefined)
  for (const patch of [{ personId: 'p249' }, { amountCents: 1 }, { campaignId: '' }, { receiptNumber: 'stale' }]) {
    assert.equal(confirmedGiftReceipt(profile, again, { ...record, ...patch }), undefined)
  }
  const stale = personalGiving(start, member)
  assert.equal(confirmedGiftReceipt(stale, again, record), undefined)
  finishGiftAttempt(session, again)
  const second = reviewGiftAttempt(state, member, session, draft, 'separate')
  assert.ok(second.matching && !second.retry)
  rememberGiftAttempt(session, second)
  finishGiftAttempt(session, again)
  assert.equal(reviewGiftAttempt(state, member, session, draft, 'new').payload.paymentKey, 'separate')
  state.collections.contributions.find(row => row.id === record.id)!.status = 'void'
  assert.equal(confirmedGiftReceipt(personalGiving(state, member), again, record), undefined)
})
