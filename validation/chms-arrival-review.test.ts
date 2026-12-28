import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, makeRow, type ChmsState } from '../src/chms/core'
import { peopleModule } from '../src/chms/modules/people'
import { ARRIVAL_REVIEW_MESSAGE, eventsModule, eventsProjection, eventTotals } from '../src/chms/modules/events'

const modules = [peopleModule,eventsModule]
const desk = demoContext('operations')
const office = demoContext('secretary')
const member = demoContext('parishioner')
const id = 'reg0033'
const eventId = 'e010'
const fixture = () => createState(modules)
const registration = (state:ChmsState) => state.collections.registrations.find(row => row.id === id)!
const event = (state:ChmsState) => state.collections.events.find(row => row.id === eventId)!
const check = (state:ChmsState,registrationId=id,context=desk,key='arrival') =>
  applyCommand(state,modules,context,'events.checkIn',{registrationId},key)
const move = (state:ChmsState,personId:string,householdId:string) =>
  applyCommand(state,modules,office,'people.savePerson',{id:personId,householdId,reason:'Fictional household change'},'move-'+personId+'-'+householdId).state
const privateView = (state:ChmsState, registrationId=id) => {
  for (const role of ['priest','administrator','secretary','operations'] as const) {
    const view = eventsProjection(state,demoContext(role))
    const row = view.registrations!.find(item => item.id === registrationId)!
    assert.equal(row.requiresParticipantReview,true)
    assert.equal(row.personId,undefined)
    assert.equal(row.participantIds,undefined)
    assert.equal(row.householdId,undefined)
    assert.equal(row.audienceRole,undefined)
    for (const mark of view.attendance!.filter(mark => mark.registrationId === registrationId)) {
      assert.equal(mark.personId,undefined)
      assert.equal(mark.householdId,undefined)
    }
  }
}
function blocked(state:ChmsState,registrationId=id) {
  const snapshot = JSON.stringify(state)
  assert.throws(() => check(state,registrationId),{status:409,message:ARRIVAL_REVIEW_MESSAGE})
  assert.equal(JSON.stringify(state),snapshot)
  assert.equal(eventTotals(state,eventId).checkedIn,0)
  privateView(state,registrationId)
}

test('a move by any attendee blocks the entire household arrival until both sides of the membership agree again', () => {
  for (const person of ['p121','p241']) {
    const original = fixture()
    // Use a primary attendee who isn't pinned to one of the demo roles.
    registration(original).personId = 'p121'
    registration(original).participantIds = ['p121','p001','p241']
    const changed = move(original,person,'h010')
    blocked(changed)
    assert.equal(eventTotals(changed,eventId).occupied,6)
    assert.equal(registration(changed).status,'confirmed')
    // Both the former and the new household are excluded from the booking.
    for (const [personId,householdId] of [['p121','h001'],[person,'h010'],['p010','h010']]) {
      const rows = eventsProjection(changed,{...member,personId,householdId}).registrations!
      assert.ok(!rows.some(row => row.id === id))
    }
    const restored = move(changed,person,'h001')
    const arrival = check(restored)
    assert.equal(eventTotals(arrival.state,eventId).checkedIn,3)
    assert.equal(arrival.result.record!.count,3)
    assert.equal(arrival.state.audit.filter(row => row.action === 'events.checkIn').length,1)
    assert.equal(check(arrival.state).state,arrival.state)
    assert.equal(check(arrival.state,id,desk,'second-desk-click').result.alreadyPresent,true)
  }
})

test('invalid legacy party size, identity, membership or status cannot leave a partial arrival', () => {
  const original = fixture()
  const cases: ((sample:ChmsState) => void)[] = [
    state => { delete registration(state).participantIds },
    state => { registration(state).participantIds = null },
    state => { delete registration(state).participantIds[1] },
    state => { registration(state).participantIds = 'p001' },
    state => { registration(state).participantIds = ['p121','p001','p241'] },
    state => { registration(state).participantIds = ['p001','p121','p121'] },
    state => { registration(state).participantIds = ['p001','p121','missing-person'] },
    state => { registration(state).participantIds = ['p001','p121','p010'] },
    state => { registration(state).count = 1 },
    state => { registration(state).householdId = '' },
    state => { registration(state).householdId = 'missing-household' },
    state => { state.collections.households.find(row => row.id === 'h001')!.status = 'inactive' },
    state => { state.collections.households.find(row => row.id === 'h001')!.memberIds = ['p001','p121'] },
    state => { state.collections.people.find(row => row.id === 'p241')!.householdId = 'h010' },
    state => { state.collections.people.find(row => row.id === 'p241')!.tenantId = 'other' },
    state => { state.collections.people.find(row => row.id === 'p241')!.status = 'transferred' },
  ]
  for (const alter of cases) {
    const sample = structuredClone(original)
    alter(sample)
    blocked(sample)
  }
  // Older single-person bookings can safely fall back to the primary attendee.
  const individualBooking = applyCommand(original,modules,office,'events.register',{eventId,personId:'p011'},'individual')
  const moved = move(individualBooking.state,'p011','h010')
  const individual = moved.collections.registrations.find(row => row.eventId === eventId && row.personId === 'p011')!
  delete individual.participantIds
  assert.equal(check(moved,individual.id).result.record!.count,1)
  assert.throws(() => check(moved,individual.id,member),{status:403})
})

test('private invitations must still cover every attendee using the correct role holder or active ministry', () => {
  const initial = fixture()
  const current = event(initial)
  current.visibility = 'private'
  current.invitedPersonIds = ['p249']
  current.allowedRoles = ['parishioner']
  const booked = applyCommand(initial,modules,member,'events.register',{
    eventId,personId:'p249',participantIds:['p249','p009'],count:2,householdId:'h009',
  },'private-booking')
  const reference = booked.result.record!.id
  assert.equal(check(booked.state,reference).result.record!.count,2)
  const omittedPrimary = structuredClone(booked.state)
  event(omittedPrimary).invitedPersonIds = []
  blocked(omittedPrimary,reference)
  const revoked = structuredClone(booked.state)
  event(revoked).allowedRoles = 'parishioner'
  blocked(revoked,reference)
  event(revoked).allowedRoles = ['operations']
  blocked(revoked,reference)
  event(revoked).ministryIds = ['group']
  revoked.collections.ministries.push(makeRow('group',{status:'active'}))
  revoked.collections.volunteers.push(makeRow('participation',{personId:'p009',ministryId:'group',status:'active'}))
  assert.equal(check(revoked,reference).result.record!.count,2)
  revoked.collections.ministries[0].status = 'inactive'
  blocked(revoked,reference)
  event(revoked).invitedHouseholdIds = ['h009']
  assert.equal(check(revoked,reference).result.record!.count,2)
})

test('a later household change preserves the original attendance and authorized undo without permitting another check-in', () => {
  const arrival = check(fixture())
  const changed = move(arrival.state,'p241','h010')
  privateView(changed)
  assert.equal(eventTotals(changed,eventId).checkedIn,3)
  const undo = (actor=desk) => applyCommand(changed,modules,actor,'events.undoCheckIn',{attendanceId:arrival.result.record!.id},'undo')
  assert.throws(() => undo(office),{status:403})
  const undone = undo()
  assert.equal(undone.state.collections.attendance.find(row => row.id === arrival.result.record!.id)!.status,'reversed')
  assert.equal(eventTotals(undone.state,eventId).checkedIn,0)
  assert.throws(() => check(undone.state,id,desk,'new-arrival'),{status:409,message:ARRIVAL_REVIEW_MESSAGE})
  const valid = move(undone.state,'p241','h001')
  assert.notEqual(check(valid,id,desk,'corrected-arrival').result.record!.id,arrival.result.record!.id)
})
