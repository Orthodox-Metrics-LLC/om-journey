import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, ChmsError, createState, demoContext, makeRow, projectState } from '../src/chms/core.ts'
import { CHMS_MODULES as modules } from '../src/chms/registry.ts'
import { changeFirst, invitationFor, registrationCandidates, registrationSection, reviewParty } from '../src/chms/modules/registration.ts'

const member = demoContext('parishioner')
const office = demoContext('secretary')
const pair = {primary:'p009',others:['p249']}

test('only ordinary tabs of this event keep the same booking draft', () => {
  for (const section of ['', '/overview', '/guests', '/prepare', '/invite', '/register']) {
    assert.equal(registrationSection('/events/e014'+section,'e014'),true)
  }
  for (const path of [undefined, '/events', '/events/e014/arrival', '/events/e014/welcome', '/events/e014/check-in',
    '/events/e014/guests/extra','/events/e0140/register','/events/e015/register','/my-parish/events']) {
    assert.equal(registrationSection(path,'e014'),false)
  }
})

test('review and submission keep the same selected names even when the first attendee changes', () => {
  const state = createState(modules)
  const {people,households,registrations} = projectState(state,modules,member).collections
  const eligible = registrationCandidates(people,member,false)
  assert.deepEqual(eligible.map(p => p.id).sort(),['p009','p249'])
  assert.deepEqual(registrationCandidates(people,member,true),eligible)
  assert.deepEqual(changeFirst(pair,'p249'),{primary:'p249',others:['p009']})
  assert.deepEqual(changeFirst(pair,'p012'),{primary:'p012',others:[]})
  const {payload} = reviewParty('e014',changeFirst(pair,'p249'),eligible,households,registrations)
  assert.deepEqual(payload,{eventId:'e014',personId:'p249',participantIds:['p249','p009'],count:2,householdId:'h009'})
  const first = applyCommand(state,modules,member,'events.register',payload!,'retry-this-party')
  const retry = applyCommand(first.state,modules,member,'events.register',payload!,'retry-this-party')
  assert.equal(first.result.record?.id,retry.result.record?.id)
  assert.equal(retry.state.collections.registrations.length,state.collections.registrations.length+1)
  assert.equal(retry.state.collections.attendance.length,state.collections.attendance.length)
  assert.equal(reviewParty('e014',pair,eligible,households,retry.state.collections.registrations).payload,undefined)
})

test('an incomplete or stale party cannot become a booking for fewer people', () => {
  const state = createState(modules)
  const {people,households,registrations} = projectState(state,modules,office).collections
  const eligible = registrationCandidates(people,office,false)
  const family = registrationCandidates(people,office,true)
  assert.ok(eligible.length > family.length)
  assert.ok(family.every(p => p.householdId === office.householdId))
  for (const other of ['p009','p129','p001','missing']) {
    assert.equal(reviewParty('e014',{primary:'p009',others:[other]},eligible,households,registrations).payload,undefined)
  }
  assert.equal(reviewParty('e014',pair,eligible,[],registrations).payload,undefined)
  const prior = makeRow('earlier',{participantIds:['p249'],eventId:'e014',status:'waitlisted'})
  assert.equal(reviewParty('e014',pair,eligible,households,[prior]).payload,undefined)
  assert.equal(reviewParty('e014',pair,eligible,households,[{...prior,status:'cancelled'}]).payload?.count,2)
  const moved = eligible.map(row => row.id === 'p249' ? {...row,householdId:'h100'} : row)
  assert.equal(reviewParty('e014',pair,moved,households,registrations).payload,undefined)
})

test('the registration summary never grants an invitation to a private event', () => {
  const state = createState(modules)
  const {people,households,registrations} = projectState(state,modules,member).collections
  const {payload} = reviewParty('e015',pair,registrationCandidates(people,member,true),households,registrations)
  assert.equal(payload?.count,2)
  assert.throws(() => applyCommand(state,modules,member,'events.register',payload!,'private-event'),
    error => error instanceof ChmsError && error.status === 403)
})

test('a personal invitation offers one person and a household invitation includes eligible relatives', () => {
  const state = createState(modules)
  const source = state.collections.events.find(row => row.id === 'e015')!
  source.invitedPersonIds.push('p005')
  const {people,events,households,registrations} = projectState(state,modules,member).collections
  const single = events.find(row => row.id === 'e015')!
  const group = events.find(row => row.id === 'e012')!
  assert.deepEqual(single.bookingPartyIds,['p009'])
  assert.deepEqual(group.bookingPartyIds.sort(),['p009','p249'])
  assert.equal(single.invitedPersonIds,undefined)
  assert.equal(group.invitedHouseholdIds,undefined)
  const candidates = registrationCandidates(people,member,true,single)
  assert.equal(reviewParty(single.id,pair,candidates,households,registrations).payload,undefined)
  assert.deepEqual(registrationCandidates(people,member,true,{...single,bookingPartyIds:undefined}),[])
  assert.deepEqual(registrationCandidates(people,member,true,{...single,tenantId:'other'}),[])
  const family = registrationCandidates(people,member,true,group)
  assert.equal(reviewParty(group.id,pair,family,households,registrations).payload?.count,2)
  const booked = makeRow('mine',{eventId:single.id,personId:member.personId,status:'waitlisted'})
  assert.deepEqual(invitationFor(single,member,[booked]),{personal:true,available:false})
  assert.equal(invitationFor(single,member,[{...booked,status:'cancelled'}]).available,true)
  assert.equal(invitationFor(group,member,[{...booked,eventId:group.id}]).available,true)
  source.invitedPersonIds = []
  source.allowedRoles = [member.role]
  assert.deepEqual(projectState(state,modules,member).collections.events.find(row => row.id === single.id)?.bookingPartyIds,['p009'])
  state.collections.households.find(row => row.id === member.householdId)!.memberIds = ['p009']
  assert.deepEqual(projectState(state,modules,member).collections.events.find(row => row.id === group.id)?.bookingPartyIds,['p009'])
})
