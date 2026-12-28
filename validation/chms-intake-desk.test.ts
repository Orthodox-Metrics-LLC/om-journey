import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, makeRow, type ChmsRow } from '../src/chms/core'
import { blankFilters, defaultView, handoffFor, independentReview, nextAction, relatedRecords, requestQueue } from '../src/chms/intake/requests'

const admin = demoContext()
const secretary = demoContext('secretary')
const member = demoContext('parishioner')
const person = { personId: member.personId, householdId: member.householdId }
const request = (id: string, formType: string, data = {}, fields = {}) => makeRow(id, {
  ...person, formTitle:'Fictional parish request', formType, status:'approved', assigneeRole:'secretary',
  requesterPersonId: member.personId, data, ...fields,
})
const ids = (rows: ChmsRow[]) => rows.map(row => row.id)

test('role priority, unread requests and filters use visible records without changing their order', () => {
  const state = createState([])
  const { submissions, workflowRuns, people } = state.collections
  people.push(makeRow(member.personId, { firstName:'Eleni',lastName:'Sample' }))
  submissions.push(
    request('req1','visitor',{}, {status:'completed'}),
    request('req2','visitor',{}, {assigneeRole:'priest',status:'assigned'}),
    request('req3','new-member',{}, {status:'submitted'}),
    request('req4','visitor'),
  )
  workflowRuns.push(
    makeRow('run1',{ submissionId:'req1',notifications:[{read:true}] }),
    makeRow('run3',{ submissionId:'req3',notifications:[{read:false},{read:false}] }),
  )
  const all = requestQueue(state,secretary,blankFilters)
  assert.deepEqual(ids(all.results),['req3','req4','req2','req1'])
  assert.deepEqual(all.counts,{ all:4,mine:2,open:2,follow:1,unread:1,closed:1 })
  assert.equal(all.unread.get('req3'),2)
  const scoped = requestQueue(state,secretary,{...blankFilters,search:'ELENI',role:'secretary',type:'visitor',segment:'follow'})
  assert.deepEqual(ids(scoped.results),['req4'])
  assert.equal(scoped.counts.closed,1)
  assert.equal(scoped.counts.unread,0)
  const sorted = requestQueue(state,secretary,{...blankFilters,status:'assigned'},{...defaultView,sort:'id',descending:true})
  assert.deepEqual(ids(sorted.results),['req2'])
  const newest = requestQueue(state,secretary,blankFilters,{...defaultView,sort:'id',descending:true})
  assert.deepEqual(ids(newest.results),['req4','req3','req2','req1'])
  assert.deepEqual(ids(submissions),['req1','req2','req3','req4'])
})

test('sensitive self-review needs a different reviewer, and members always see a waiting step', () => {
  for (const type of ['reimbursement','stewardship','memorial','baptism-wedding']) {
    for (const field of ['personId','requesterPersonId']) {
      const row = request('req',type,{}, {status:'submitted',[field]:admin.personId})
      assert.equal(independentReview(admin,row),true)
      assert.equal(nextAction(admin,row),'Route for independent review')
      assert.equal(nextAction(member,row),'Await review')
    }
  }
  assert.equal(nextAction(admin,request('req','new-member')),'Review this household')
  assert.equal(nextAction(member,request('req','new-member')),'Await staff follow-up')
})

test('registration and application matches require the right group, party, household and permission', () => {
  const state = createState([])
  const event = request('r','event-registration',{eventId:'e007',attendees:3})
  const guest = makeRow('valid',{...person,eventId:'e007',count:3,status:'confirmed'})
  state.collections.registrations.push(guest,
    {...guest,id:'bad-count',count:1},{...guest,id:'bad-event',eventId:'e002'},
    {...guest,id:'wrong-owner',personId:'p012'},{...guest,id:'other-family',householdId:'h011'},
    {...guest,id:'other-parish',tenantId:'2'},{...guest,id:'closed',status:'cancelled'})
  assert.deepEqual(ids(relatedRecords(state,admin,event)),['valid'])
  assert.deepEqual(relatedRecords(state,member,event),[])
  assert.equal(handoffFor(event).href,'/events/e007/guests')
  const volunteer = request('req','volunteer',{ministryId:'m012'})
  state.collections.ministryApplications.push(makeRow('right',{...person,ministryId:'m012'}),makeRow('other',{...person,ministryId:'m011'}))
  assert.deepEqual(ids(relatedRecords(state,admin,volunteer)),['right'])
  assert.deepEqual(relatedRecords(state,secretary,volunteer),[])
  assert.equal(handoffFor(volunteer).href,'/ministries/m012/applications')
})

test('record pickers respect reimbursement amount, pledge owner, service type and facility dates', () => {
  const state = createState([])
  const {financialRequests,pledges,worshipRequests,reservations} = state.collections
  const fee = { ...person,amountCents:18001,type:'reimbursement' }
  financialRequests.push(makeRow('valid',fee),makeRow('wrong-amount',{...fee,amountCents:18000}),makeRow('other-type',{...fee,type:'invoice'}))
  const bill = request('r','reimbursement',{amount:18001})
  assert.deepEqual(ids(relatedRecords(state,admin,bill)),['valid'])
  assert.deepEqual(relatedRecords(state,secretary,bill),[])
  assert.equal(handoffFor({...bill,relatedRecordId:'valid'}).href,'/stewardship/finance?request=valid')
  pledges.push(makeRow('family',{householdId:person.householdId,amountCents:18001}),makeRow('other',{householdId:'h003',amountCents:18001}))
  assert.deepEqual(ids(relatedRecords(state,admin,request('r','stewardship',{amount:18001}))),['family'])
  worshipRequests.push(makeRow('mem',{...person,type:'memorial'}),makeRow('mar',{...person,type:'marriage_preparation'}))
  assert.deepEqual(ids(relatedRecords(state,admin,request('r','memorial'))),['mem'])
  assert.deepEqual(ids(relatedRecords(state,admin,request('r','baptism-wedding',{requestType:'Wedding'}))),['mar'])
  const room = {facilityId:'101',start:'2026-11-06T15:00:00Z',end:'2026-11-07T16:00:00Z'}
  reservations.push(makeRow('valid',room),makeRow('wrong-room',{...room,facilityId:'102'}),makeRow('wrong-date',{...room,start:room.end}))
  assert.deepEqual(ids(relatedRecords(state,admin,request('r','facility-rental',{facilityId:'101',startDate:'2026-11-06',endDate:'2026-11-07'}))),['valid'])
})
