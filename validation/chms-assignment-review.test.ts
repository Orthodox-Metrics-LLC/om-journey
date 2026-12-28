import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, findRow, projectState, type ChmsContext, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { assignmentReview } from '../src/chms/modules/ministries'

const modules = CHMS_MODULES.filter(module => ['people','events','ministries'].includes(module.id))
const fresh = () => createState(modules)
const leader = demoContext('ministry_leader'), member = demoContext('parishioner')
const read = (state:ChmsState, actor = leader, id = 'as001') =>
  assignmentReview(findRow(projectState(state, modules, actor), 'assignments', id))
const respond = (state:ChmsState, actor:ChmsContext, response:string, review = read(state,actor), nominee = '') =>
  applyCommand(state, modules, actor, 'ministries.respond', {
    id:'as001', response, ...review, ...(nominee && { substitutePersonId:nominee }),
  }, 'response-' + state.revision)
const stale = { status:409, message:/This assignment changed\..*Your change was not saved/ }

test('a simultaneous decline wins over an older confirmation, cancellation and nomination', () => {
  const initial = fresh(), old = read(initial)
  assert.deepEqual(old, { expectedPersonId:'p009', expectedStatus:'pending', expectedResponseVersion:0 })
  const declined = respond(initial,member,'decline').state
  const before = JSON.stringify(declined)
  for (const action of ['accept','cancel','substitute']) {
    assert.throws(() => respond(declined,leader,action,old), { status:409, message:/invitation was declined/ })
  }
  assert.equal(JSON.stringify(declined),before)
  const accepted = respond(declined,member,'accept')
  assert.equal(accepted.result.record!.status,'accepted')
  assert.equal(read(accepted.state).expectedResponseVersion,2)
  // A retry of the original transaction returns the current permitted projection.
  const retry = applyCommand(accepted.state, modules, member, 'ministries.respond',
    { id:'as001', response:'decline', ...old }, 'response-' + initial.revision)
  assert.equal(retry.state,accepted.state)
  assert.equal(retry.result.record!.status,'accepted')
})

test('an earlier request cannot approve or reject a later swap, including a return to the same status', () => {
  const accepted = respond(fresh(),member,'accept').state
  const first = respond(accepted,member,'substitute').state
  const retained = respond(first,leader,'reject_substitute').state
  assert.throws(() => respond(retained,member,'decline',read(accepted,member)),stale)
  const second = respond(retained,member,'substitute').state
  for (const action of ['approve_substitute','reject_substitute']) {
    assert.throws(() => respond(second,leader,action,read(first),'p001'),stale)
  }
  const saved = respond(second,leader,'approve_substitute',read(second),'p001')
  const replacement = saved.result.record!.replacementAssignmentId
  assert.equal(read(saved.state,leader,replacement).expectedResponseVersion,0)
  assert.equal(saved.state.collections.assignments.length,first.collections.assignments.length+1)
  assert.throws(() => respond(saved.state,member,'decline',read(accepted,member)), (error:Error) => {
    assert.match(error.message,/duty was reassigned/)
    assert.doesNotMatch(error.message,new RegExp('p001|' + replacement))
    return true
  })
})

test('cover for a prior decline cannot be applied to a new decline', () => {
  const first = respond(fresh(),member,'decline').state
  const accepted = respond(first,leader,'accept').state
  const second = respond(accepted,member,'decline').state
  assert.throws(() => respond(second,leader,'cover_decline',read(first),'p001'), stale)
  assert.equal(respond(second,leader,'cover_decline',read(second),'p001').result.record!.status,'substituted')
})

test('the response check requires the reviewed volunteer, status and version and tolerates unrelated parish activity', () => {
  const state = fresh(), original = read(state,member)
  const invalid = [{}, { expectedResponseVersion:0 }, { ...original, expectedPersonId:'p001' },
    { ...original, expectedStatus:'declined' }, { ...original, expectedResponseVersion:'0' }]
  for (const payload of invalid) {
    assert.throws(() => applyCommand(state,modules,leader,'ministries.respond',
      { id:'as001', response:'accept', ...payload }, 'invalid'), stale)
  }
  const other = applyCommand(state,modules,member,'ministries.availability',
    { id:'v009', availability:'First Sunday each month' },'other').state
  assert.equal(respond(other,member,'accept',original).result.record!.status,'accepted')
  const moved = structuredClone(other)
  findRow(moved,'assignments','as001').personId = 'p001'
  assert.throws(() => respond(moved,leader,'accept',original),stale)
  assert.throws(() => respond(moved,member,'accept',original),{status:403})
})

test('attendance is bound to the reviewed acceptance and current event access', () => {
  const state = fresh()
  const row = state.collections.assignments.find(item => item.ministryId === 'm001' && item.status === 'accepted')!
  const id = row.id
  const prior = read(state,leader,id)
  const answer = (state:ChmsState, response:string) => applyCommand(state,modules,leader,'ministries.respond',
    {id, response, ...read(state,leader,id)},response).state
  const changed = answer(answer(state,'decline'),'accept')
  const current = read(changed,leader,id)
  const attendance = (review:typeof current) => applyCommand(changed,modules,leader,'ministries.attendance',
    { assignmentId:id, present:true, ...review },'attendance')
  assert.throws(() => attendance(prior),stale)
  const recorded = attendance(current)
  assert.equal(read(recorded.state,leader,id).expectedResponseVersion,3)
  const event = findRow(changed,'events',row.eventId)
  Object.assign(event, {visibility:'private', invitedPersonIds:[], invitedHouseholdIds:[], allowedRoles:[], ministryIds:[]})
  assert.ok(!projectState(changed,modules,leader).collections.assignments.some(item => item.id === id))
  assert.throws(() => attendance(current),{status:403})
  assert.throws(() => attendance(prior),{status:403})
})
