import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { INTAKE_CHANGED } from '../src/chms/modules/workflows'

const office = demoContext('secretary')
const operations = demoContext('operations')
const member = demoContext('parishioner')
const run = (state: ChmsState, action: string, payload: Record<string,unknown>, context = office, key = action) =>
  applyCommand(state,CHMS_MODULES,context,action,payload,key)

// The two relatives in h010 share a name. The first eligible relative in
// roster order is deliberately NOT the person selected by the office.
function fixture(count = 2) {
  const draft = run(createState(CHMS_MODULES),'workflows.submit',{
    formId:'form-event-registration', personId:'p010', expectedHouseholdId:'h010',
    data:{ eventId:'e014',attendees:count,consent:true },
  })
  const id = draft.result.record!.id
  const { state } = run(draft.state,'workflows.review',{id,decision:'approve',reason:'Check the named party.',expectedHistoryLength:1})
  const payload = {eventId:'e014',personId:'p010',householdId:count === 1 ? '' : 'h010',count,
    participantIds:count === 1 ? ['p010'] : ['p010','p250'],intakeId:id,expectedHistoryLength:2}
  return {state, id, payload, pending:draft.state}
}

test('approved intake names the exact group and stays open until linked separately', () => {
  const {state,id,payload} = fixture()
  const saved = run(state,'events.register',payload)
  const booking = saved.result.record!
  assert.deepEqual(booking.participantIds,['p010','p250'])
  assert.equal(saved.state.collections.submissions.find(row => row.id === id)?.status,'approved')
  assert.equal(run(saved.state,'events.register',payload).state.collections.registrations.length,state.collections.registrations.length + 1)
  const finish = {id,relatedRecordId:booking.id,notes:'Named attendees confirmed.',expectedHistoryLength:2}
  const completed = run(saved.state,'workflows.complete',finish)
  assert.equal(completed.state.collections.submissions.find(row => row.id === id)?.relatedRecordId,booking.id)
  const moved = run(saved.state,'people.savePerson',{id:'p250',householdId:'h011',reason:'Household move'})
  assert.throws(() => run(moved.state,'workflows.complete',finish),/current household/)
  assert.throws(() => run(completed.state,'events.register',payload,office,'another-attempt'),/approved event request/)
})

test('a count, a different party, stale review, or a missing permission cannot act on the intake', () => {
  const {state,id,payload,pending} = fixture()
  const register = (edits:Record<string,unknown>) => run(state,'events.register',{...payload,...edits})
  assert.throws(() => run(pending,'events.register',payload),/approved event request/)
  assert.throws(() => register({participantIds:undefined}),/named attendees/)
  assert.throws(() => register({count:1,participantIds:['p010']}),/named attendees/)
  assert.throws(() => register({eventId:'e013'}),/named attendees/)
  assert.throws(() => register({personId:'p130',participantIds:['p130','p250']}),/named attendees/)
  assert.throws(() => register({participantIds:['p010','p249']}),/eligible members/)
  assert.throws(() => register({participantIds:['p010','p010']}),/duplicate/)
  assert.throws(() => register({expectedHistoryLength:undefined}),/current request history/)
  assert.throws(() => run(state,'events.register',payload,member),{status:403})
  assert.throws(() => run(state,'events.register',payload,operations),{status:403})
  const updated = run(state,'workflows.note',{id,visibility:'staff',notes:'Please recheck the requested party.'},demoContext('priest'))
  assert.throws(() => run(updated.state,'events.register',payload),{status:409,message:INTAKE_CHANGED})
  const moved = run(state,'people.savePerson',{id:'p250',householdId:'h011',reason:'Household move'})
  assert.throws(() => run(moved.state,'events.register',payload),/eligible members/)
  const withBooking = run(state,'events.register',{eventId:'e014',personId:'p250'},office,'separate-booking')
  assert.throws(() => run(withBooking.state,'events.register',payload),/already has/)
})

test('single attendee remains available without a household picker, and the legacy event API remains independent', () => {
  const {state,payload} = fixture(1)
  assert.deepEqual(run(state,'events.register',payload,operations).result.record!.participantIds,['p010'])
  const moved = run(state,'people.savePerson',{id:'p010',householdId:'h011',reason:'Household move'})
  assert.throws(() => run(moved.state,'events.register',payload),/family record changed/)
  const existing = run(state,'events.register',{eventId:'e014',personId:'p010',householdId:'h010',count:3})
  assert.equal(existing.result.record!.count,3)
})

test('a named intake follows the event waitlist and checks every invitation', () => {
  const {state,payload} = fixture()
  const event = state.collections.events.find(row => row.id === payload.eventId)!
  event.capacity = 7 // Seeded registrations take six seats, leaving one for a party of two.
  const saved = run(state,'events.register',payload)
  assert.equal(saved.result.record!.status,'waitlisted')
  assert.deepEqual(saved.result.record!.participantIds,['p010','p250'])
  event.visibility = 'private'
  event.invitedPersonIds = ['p010']
  assert.throws(() => run(state,'events.register',payload),/Every family attendee/)
})
