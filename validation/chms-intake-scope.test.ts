import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, findRow, projectState, type ChmsContext, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { portalFormPayload } from '../src/chms/modules/portal'

const modules = CHMS_MODULES.filter(module => ['people','ministries','workflows'].includes(module.id))
const initial = () => createState(modules)
const admin = demoContext('administrator')
const secretary = demoContext('secretary')
const member = demoContext('parishioner')
const view = (state:ChmsState,actor:ChmsContext) => projectState(state,modules,actor)
const submit = (state:ChmsState,actor:ChmsContext,payload:Record<string,unknown>) =>
  applyCommand(state,modules,actor,'workflows.submit',payload,'intake-scope')
function move(state:ChmsState,id:string,householdId:string) {
  return applyCommand(state,modules,admin,'people.savePerson',{id,householdId,reason:'Fictional move'},'move').state
}
const school = {ministryId:'m005',grade:'Elementary',schoolYear:'2026–2027',emergencyContact:'Fictional home contact',consent:true}

test('My Parish does not use an office role to follow the child or family answers into another home', () => {
  const state = initial()
  const payload = portalFormPayload(view(state,secretary),secretary,'form-sunday-school','p243',school)
  const moved = move(state,'p243','h009')
  assert.throws(() => submit(moved,secretary,payload), {status:409})
  assert.throws(() => submit(moved,secretary,{personId:'p243',formId:'form-sunday-school',data:school}), {status:409})
  assert.throws(() => portalFormPayload(view(moved,secretary),secretary,'form-sunday-school','p243',school),{status:403})
  assert.equal(moved.collections.submissions.length,state.collections.submissions.length)
  assert.equal(moved.collections.workflowRuns.length,state.collections.workflowRuns.length)
  const saved = submit(state,secretary,payload)
  assert.equal(saved.result.record!.householdId,'h003')
  assert.equal(submit(saved.state,secretary,payload).result.record!.id,saved.result.record!.id)
})

test('office intake binds the chosen family even when an operator can read both households', () => {
  const state = initial()
  const payload = {formId:'form-office-inquiry',personId:'p243',data:{question:'A question for the office.'},expectedHouseholdId:'h003'}
  const next = move(state,'p243','h009')
  assert.throws(() => submit(next,secretary,payload),{status:409})
  assert.throws(() => submit(next,member,{...payload,expectedHouseholdId:'h009'}),{status:403})
  const result = submit(next,secretary,{...payload,expectedHouseholdId:'h009'})
  assert.equal(result.result.record!.householdId,'h009')
  assert.equal(view(result.state,member).collections.submissions.some(row => row.id === result.result.record!.id),false)
  const home = findRow(state,'households','h003')
  home.memberIds = home.memberIds.filter((id:string) => id !== 'p243')
  assert.throws(() => submit(state,secretary,payload),{status:409})
})

test('office questions stay personal, and a moved family sponsor cannot follow the original form', () => {
  const state = initial()
  for (const actor of [member,admin]) {
    const question = portalFormPayload(view(state,actor),actor,'form-office-inquiry',actor.personId,{question:'Can I visit?'})
    const {record} = submit(state,actor,question).result
    assert.equal(record!.householdId,actor.householdId)
    assert.equal(record!.requesterPersonId,actor.personId)
    if (actor === member) assert.deepEqual(Object.keys(question).sort(), ['data','formId','personId'])
  }
  const data = {requestType:'Baptism',preferredDate:'2026-11-19',ecclesiasticalName:'Fictional',sponsorPersonId:'p122',notes:'Preparation'}
  const payload = portalFormPayload(view(state,admin),admin,'form-baptism-wedding',admin.personId,data)
  assert.equal(submit(state,admin,payload).result.record!.data.sponsorPersonId,'p122')
  assert.throws(() => submit(move(state,'p122','h009'),admin,payload), {status:409})
})
