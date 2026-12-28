import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, makeRow, projectState, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { portalSummary } from '../src/chms/modules/portal'
import { OFFICE_INQUIRY_ID } from '../src/chms/modules/workflows'
import { requestUpdates, unreadUpdates } from '../src/chms/member/updates'
import { bookingGroups } from '../src/chms/member/bookings'

const member = demoContext('parishioner')
const office = demoContext('secretary')
const actor = demoContext('administrator')
const payload = {formId:OFFICE_INQUIRY_ID,personId:member.personId,data:{question:'DEMO-PRIVATE-QUESTION'}}
function fixture() {
  let state = createState(CHMS_MODULES)
  const send = (action:string,data:Record<string,unknown>,context=office) => {
    const out = applyCommand(state,CHMS_MODULES,context,'workflows.'+action,data,'request-'+state.revision)
    state = out.state
    return out.result
  }
  return {send,get state(){return state}}
}
function updates(source:ChmsState,context=member) {
  const state = projectState(source,CHMS_MODULES,context)
  return requestUpdates(state,context,portalSummary(state,context))
}
const notices = (state:ChmsState,id:string,context=member) =>
  unreadUpdates(projectState(state,CHMS_MODULES,context).collections.workflowRuns.find(row => row.submissionId === id))

test('member updates are grouped per request, without exposing personal content or counting self notes, assignments or staff notes', () => {
  const f = fixture()
  const id = f.send('submit',payload,member).record!.id
  f.send('note',{id,notes:'My own note'},member)
  f.send('note',{id,notes:'DEMO-PRIVATE-INTERNAL',visibility:'staff'})
  f.send('assign',{id,assigneeRole:'secretary'})
  f.send('startReview',{id})
  assert.deepEqual(updates(f.state),[])
  f.send('note',{id,notes:'DEMO-PRIVATE-REPLY'})
  f.send('review',{id,expectedHistoryLength:6,decision:'answer',reason:'DEMO-PRIVATE-ANSWER'})
  const signals = updates(f.state)
  assert.deepEqual(signals.map(item=>item.id),[id])
  assert.ok(signals[0].officeReply)
  assert.doesNotMatch(JSON.stringify(signals),/DEMO-PRIVATE-|p009|h009|actorId|message|notes/)
  assert.equal(updates(f.state,office).length,0)
  assert.equal(updates(f.state,actor).length,0)
  const pending = notices(f.state,id)
  assert.deepEqual(pending.map(row => row.event),['note_added','completed'])
  assert.equal(JSON.stringify(f.state.collections.workflowRuns).includes('requesterUpdate'),false)
  f.send('acknowledge',{id,notificationId:pending[0].id},member)
  assert.equal(updates(f.state).length,1)
  f.send('acknowledge',{id,notificationId:pending[1].id},member)
  assert.equal(updates(f.state).length,0)
  assert.equal(notices(f.state,id).length,0)
})

test('a member who is also office staff receives only personal replies, and never an update for another household', () => {
  const f = fixture()
  const id = f.send('submit',{...payload,personId:office.personId},office).record!.id
  f.send('note',{id,notes:'Follow up with the office',visibility:'staff'},actor)
  f.send('note',{id,notes:'Another question'},office)
  assert.equal(updates(f.state,office).length,0)
  f.send('note',{id,notes:'Office reply'},actor)
  assert.equal(notices(f.state,id,office).length,1)
  assert.equal(updates(f.state,office).length,1)
  assert.equal(updates(f.state,member).length,0)
  assert.equal(updates(f.state,{...office,actorId:'different-principal'}).length,0)
  const run = f.state.collections.workflowRuns.find(row => row.submissionId === id)!
  run.history.shift()
  assert.equal(updates(f.state,office).length,0)
})

test('a family change or read acknowledgement removes an update and an intervening note stays unread', () => {
  const f = fixture()
  const id = f.send('submit',{formId:'form-sunday-school',personId:'p249',data:{
    ministryId:'m005',grade:'Elementary',schoolYear:'2026-27',emergencyContact:'DEMO-PRIVATE-CARE',consent:true,
  }},member).record!.id
  f.send('review',{id,expectedHistoryLength:1,decision:'approve',reason:'DEMO-PRIVATE-REVIEW'})
  const first = notices(f.state,id)[0]
  assert.equal(first.event,'review_approved')
  assert.doesNotMatch(JSON.stringify(updates(f.state)),/DEMO-PRIVATE|sunday-school|p249|family/i)
  f.send('note',{id,notes:'DEMO-PRIVATE-CHANGE'})
  f.send('acknowledge',{id,notificationId:first.id},member)
  assert.equal(updates(f.state).length,1)
  assert.deepEqual(notices(f.state,id).map(item=>item.event),['note_added'])
  f.state.collections.people.find(row => row.id === 'p249')!.householdId = 'h010'
  assert.deepEqual(updates(f.state),[])
})

test('My plans follows actual event time and retains each separately booked party', () => {
  const events = new Map([
    ['early',makeRow('early',{title:'Divine Liturgy',start:'2026-11-08T10:30:00-03:00'})],
    ['later',makeRow('later',{title:'Divine Liturgy',start:'2026-11-08T09:00:00-05:00'})],
  ])
  const bookings = ['later','unknown','early','later'].map((eventId,index) => makeRow('r'+index,{eventId}))
  const groups = bookingGroups(bookings,events)
  assert.deepEqual(groups.map(group => group.eventId),['early','later','unknown'])
  assert.deepEqual(groups[1].parties.map(item=>item.id),['r0','r3'])
  assert.deepEqual(bookings.map(row=>row.id),['r0','r1','r2','r3'])
})
