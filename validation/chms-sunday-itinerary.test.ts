import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, makeRow, projectState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { between, sundayItinerary } from '../src/chms/member/sunday'
import { bookingState } from '../src/chms/member/member-week'
import { portalSummary } from '../src/chms/modules/portal'

const member = demoContext('parishioner')
const modules = CHMS_MODULES.filter(item => ['people','events','ministries','workflows','orthodox'].includes(item.id))
const initial = createState(modules)
function fixture() {
  const state = projectState(structuredClone(initial),modules,member)
  const family = portalSummary(state,member)
  const worship = family.upcoming.find(row => row.id === 'e001')!
  const school = family.upcoming.find(row => row.id === 'e014')!
  function book(eventId:string,ids:string[],status='confirmed') {
    const row = makeRow('r'+family.registrations.length,{eventId,personId:ids[0],householdId:family.household.id,
      participantIds:ids,count:ids.length,status})
    family.registrations.push(row)
    return row
  }
  return { state,family,worship,school,book,plan:() => sundayItinerary(state,family) }
}

test('Sunday uses the parish day, real room names and the gaps between service times', () => {
  const {plan,family,worship,school} = fixture()
  const {stops} = plan()
  assert.deepEqual(stops.map(slot => [slot.id,slot.location]),[['e001','Church'],['e014','Parish Hall']])
  assert.equal(stops[0].duties[0].roleLabel,'Choir')
  assert.equal(stops[0].present.size,0)
  assert.equal(stops[1].gap,60)
  assert.equal(between(60),'1 hr between events')
  assert.equal(between(90),'1 hr 30 min between events')
  assert.equal(between(0),'Back to back')
  family.upcoming.push(
    {...worship,id:'ends-at-midnight',start:'2026-11-08T03:00:00Z',end:'2026-11-08T05:00:00Z'},
    {...school,id:'late',start:'2026-11-09T02:00:00Z',end:'2026-11-09T07:00:00Z'},
    {...school,id:'overnight',start:'2026-11-08T02:00:00Z',end:'2026-11-08T08:00:00Z'},
    {...school,id:'unknown',facilityId:'unknown',start:'2026-11-08T16:00:00Z',end:'2026-11-08T17:00:00Z'},
    {...school,id:'invalid',end:'bad'}, {...worship,id:'other',tenantId:'2'},
    {...school,id:'draft',status:'draft'},
  )
  const all = plan().stops
  assert.deepEqual(all.map(row => row.id),['overnight','e001','unknown','e014','late'])
  assert.equal(all[2].location,'Room to confirm')
  assert.equal(all[3].gap,0)
  assert.equal(all.at(-1)!.last,'2026-11-09')
})

test('different family members can attend simultaneous activities without a conflict', () => {
  const {family,worship,school,plan,book} = fixture()
  school.start = '2026-11-08T15:30:00Z'
  book(worship.id,['p009'])
  book(school.id,['p249'])
  const wait = book(school.id,['p009'],'waitlisted')
  assert.ok(plan().stops.every(row => !row.conflicts.size))
  assert.deepEqual(plan().stops[1].groups.map(row => row.status),['confirmed','waitlisted'])
  wait.status = 'confirmed'
  assert.deepEqual(plan().stops.map(row => [...row.conflicts]),[['p009'],['p009']])
  wait.status = 'cancelled'
  family.assignments[0].status = 'accepted'
  assert.ok(plan().stops.every(row => !row.conflicts.size))
  book(school.id,['p009'],'checked_in')
  const shiftOnly = family.registrations.find(item => item.eventId === worship.id)!
  shiftOnly.status = 'cancelled'
  assert.deepEqual(plan().stops.map(row => [...row.conflicts]),[['p009'],['p009']])
  // Requesting cover does not release an accepted commitment. A pending
  // invitation awaiting a substitute decision never became a commitment.
  family.assignments[0].status = 'substitute_requested'
  family.assignments[0].priorStatus = 'accepted'
  assert.deepEqual(plan().stops.map(row => [...row.conflicts]),[['p009'],['p009']])
  family.assignments[0].priorStatus = 'pending'
  assert.ok(plan().stops.every(row => !row.conflicts.size))
  family.assignments[0].status = 'substituted'
  assert.ok(plan().stops.every(row => !row.conflicts.size))
})

test('a long service spanning shorter listings does not show a false break', () => {
  const {plan,family,worship,school} = fixture()
  worship.end = '2026-11-08T16:45:00Z'
  family.upcoming.push({...school,id:'short',start:'2026-11-08T15:00:00Z',end:'2026-11-08T15:45:00Z'})
  const list = plan().stops
  assert.equal(list[1].gap,undefined)
  assert.equal(list[2].gap,15)
})

test('a masked, changed or cancelled party cannot be represented as confirmed or named', () => {
  const {family,book,plan} = fixture()
  const booking = book('e014',['p009','p249'])
  assert.equal(bookingState([booking]),'confirmed')
  assert.equal(plan().stops[1].groups[0].names[0],'You')
  booking.requiresParticipantReview = true
  booking.familyReview = true
  assert.equal(bookingState([booking]),'review')
  assert.deepEqual(plan().stops[1].groups,[{status:'review',names:[]}])
  booking.status = 'cancelled'
  assert.equal(bookingState([booking]),undefined)
  assert.equal(plan().stops[1].groups.length,0)
  book('e014',['p009','p249'])
  family.household.memberIds = family.household.memberIds.filter((id:string) => id !== 'p249')
  assert.equal(plan().stops[1].groups.length,0)
  family.household.status = 'inactive'
  assert.equal(plan().stops.length,0)
})

test('show private appointments by date alone, omit unrelated invitations and clarify series duties', () => {
  const {family,plan,worship,book} = fixture()
  const other = {...worship,id:'invitation',title:'A private gathering',visibility:'private'}
  family.upcoming.push(other)
  const service = {...family.requests[0],id:'family-service',personId:family.person.id,householdId:family.household.id,
    type:'blessing',status:'scheduled',scheduleDate:'2026-11-08',notes:'Never place these notes in a day plan'}
  family.requests.push(service,{...service,status:'submitted',id:'pending'})
  assert.equal(plan().stops.some(row => row.id === other.id),false)
  book(other.id,['p009'])
  assert.ok(plan().stops.some(row => row.id === other.id && !row.shared))
  assert.deepEqual(plan().services,[{id:'family-service',type:'blessing',scheduleDate:'2026-11-08'}])
  family.assignments[0].eventId = 'earlier-series-date'
  const item = plan().unscheduled[0]
  assert.equal(item.duty.roleLabel,'Choir')
  assert.ok(!('start' in item) && !('location' in item))
  assert.deepEqual(plan().stops.find(row => row.id === worship.id)!.duties,[])
  assert.ok(!JSON.stringify(plan()).includes('Never place'))
})
