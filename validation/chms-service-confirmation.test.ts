import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { portalRequestPayload } from '../src/chms/modules/portal'
import { checkOnReturn, checkedOnReturn, finishService, interruptedService, matchesService, serviceAttempt } from '../src/chms/member/service-confirmation'

const member = demoContext('parishioner')
const request = { type: 'memorial', names: 'Fictional Rowan', requestedDate: '2026-11-22', notes: 'Fictional family note' }

test('only an interrupted submission carries a key across member pages, with no retained draft in the token', () => {
  const state = createState(CHMS_MODULES)
  const session = async () => {}
  const payload = portalRequestPayload(state, member, request)
  const first = serviceAttempt(session, member, payload, 'original')
  const again = () => serviceAttempt(session, member, payload, 'different')
  assert.equal(again().retry, false)
  assert.deepEqual(Object.keys(first).sort(), ['digest', 'key', 'retry'])
  assert.match(first.digest, /^[0-9a-f]{64}$/)
  assert.equal(checkOnReturn(session), false)
  interruptedService(session, first)
  assert.ok(checkOnReturn(session))
  assert.deepEqual(again(), { ...first, retry: true })
  for (const edit of [{ personId: 'p249' }, { notes: 'Another intention' }, { names: 'A different person' },
    { type: 'house_blessing', names: '' }, { requestedDate: '2026-11-29' }]) {
    const changed = portalRequestPayload(state, member, { ...request, ...edit })
    assert.equal(serviceAttempt(session, member, changed, 'other').retry, false)
  }
  for (const change of [{ householdId: 'another' }, { tenantId: 'another' }, { actorId: 'another' },
    { personId: 'p249' }, { role: 'priest' as const }]) {
    assert.equal(serviceAttempt(session, { ...member, ...change }, payload, 'other').retry, false)
  }
  assert.equal(serviceAttempt(async () => {}, member, payload, 'another-session').retry, false)
  checkedOnReturn(session)
  assert.equal(checkOnReturn(session), false)
  assert.ok(again().retry, 'reading a list is not a receipt')
  finishService(session, first)
  assert.equal(again().retry, false)
})

test('confirmation replays only the reviewed service and still allows an intentional separate request', () => {
  const start = createState(CHMS_MODULES)
  const session = async () => {}
  const payload = portalRequestPayload(start, member, request)
  const first = serviceAttempt(session, member, payload, 'one')
  interruptedService(session, first)
  const { state, result } = applyCommand(start, CHMS_MODULES, member, 'orthodox.submitRequest', payload, first.key)
  const record = result.record!
  assert.ok(matchesService(record, member, payload))
  for (const change of [{ tenantId: 'elsewhere' }, { householdId: 'changed' }, { personId: 'p249' },
    { type: 'certificate' }, { requestedDate: '2026-12-12' }, { names: ['Different'] }, { notes: '' }]) {
    assert.equal(matchesService({ ...record, ...change }, member, payload), false)
  }
  const again = serviceAttempt(session, member, payload, 'ignored')
  const replay = applyCommand(state, CHMS_MODULES, member, 'orthodox.submitRequest', payload, again.key)
  assert.equal(replay.state.revision, state.revision)
  assert.equal(replay.result.record?.id, record.id)
  finishService(session, again)
  const next = serviceAttempt(session, member, payload, 'two')
  interruptedService(session, next)
  finishService(session, first)
  assert.equal(serviceAttempt(session, member, payload, 'unrelated').key, 'two')
  const separate = applyCommand(state, CHMS_MODULES, member, 'orthodox.submitRequest', payload, next.key)
  assert.notEqual(separate.result.record?.id, record.id)
})
