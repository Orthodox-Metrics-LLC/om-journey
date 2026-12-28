import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, findRow, projectState, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { sundayCommemorations } from '../src/chms/home/commemorations'

const priest = demoContext('priest')
const day = '2026-11-08'
const id = 'wr-demo-001'
const modules = CHMS_MODULES.filter(mod => ['orthodox','people'].includes(mod.id))
const fresh = () => createState(modules)
const request = (state:ChmsState) => findRow(state,'worshipRequests',id)
function review(state:ChmsState,decision:string,date = '') {
  return applyCommand(state,modules,priest,'orthodox.reviewRequest',{
    id,decision,expectedHistoryLength:request(state).history.length,scheduleDate:date,notes:'Internal notes'
  },'review-'+state.revision).state
}
function scheduled() {
  return projectState(review(fresh(),'approve',day),modules,priest)
}

test('only priest-approved memorials on the selected date are eligible, including those without a grave',() => {
  const state = fresh()
  assert.equal(sundayCommemorations(state,priest,day).count,0)
  const approved = review(state,'approve')
  assert.equal(sundayCommemorations(approved,priest,day).count,0)
  const confirmed = review(approved,'schedule',day)
  const result = sundayCommemorations(projectState(confirmed,modules,priest),priest,day)
  assert.deepEqual(result,{groups:[['Fictional departed Anna','Fictional departed Peter']],count:2,withheld:[]})
  assert.equal(sundayCommemorations(confirmed,priest,'2026-11-15').count,0)
  for (const role of ['administrator','secretary','parishioner','council','ministry_leader'] as const) {
    assert.deepEqual(sundayCommemorations(confirmed,demoContext(role),day),{groups:[],count:0,withheld:[]})
  }
  assert.equal(sundayCommemorations(confirmed,{...priest,tenantId:'other'},day).count,0)
  for (const status of ['cancelled','rejected','completed','submitted']) {
    request(confirmed).status = status
    assert.equal(sundayCommemorations(confirmed,priest,day).count,0)
  }
})

test('each request keeps its own spelling and order, separately from the applicant and departed profile',() => {
  const state = scheduled()
  const row = request(state)
  row.departedPersonId = 'p129'
  row.names = ['Μαρία','Азари́я','مريم','Iuliana-Maria','O’Connor']
  state.collections.worshipRequests.push({...row,id:'another',names:['Μαρία','Ana']})
  const list = sundayCommemorations(state,priest,day)
  assert.deepEqual(list.groups,[row.names,['Μαρία','Ana']])
  assert.equal(list.count,7)
  assert.doesNotMatch(JSON.stringify(list),/Iris009|Irene|Peter|Internal|p129|p009|h009|wr-demo/)
  findRow(state,'people','p129').householdId = 'h001'
  assert.deepEqual(sundayCommemorations(state,priest,day),{groups:[],count:0,withheld:[id,'another']})
})

test('unsafe names, altered approvals and household changes withhold the entire group without echoing details',() => {
  const source = scheduled()
  const partial = {groups:[],count:0,withheld:[id]}
  for (const name of ['','   ','abc@example.invalid','www.example.invalid','(202) 555-0199','FICTIONAL-OMR-2',
    'https://example.invalid','X'.repeat(121),'Private\ncomment','\u202eAnna',42]) {
    const state = structuredClone(source)
    request(state).names = ['Private',name]
    assert.deepEqual(sundayCommemorations(state,priest,day),partial)
  }
  for (const what of ['approval','malformed','actor','role','home','applicant','flag','subject']) {
    const state = structuredClone(source)
    const row = request(state)
    if (what === 'approval') row.history.pop()
    if (what === 'malformed') row.history.push(null)
    if (what === 'actor') row.approvedBy = 'other'
    if (what === 'role') row.history.at(-1).role = 'administrator'
    if (what === 'home') findRow(state,'households','h009').memberIds = []
    if (what === 'applicant') findRow(state,'people','p009').status = 'transferred'
    if (what === 'flag') row.memorialReviewRequired = true
    if (what === 'subject') row.departedPersonId = 'p043'
    assert.deepEqual(sundayCommemorations(state,priest,day),partial,what)
  }
})
