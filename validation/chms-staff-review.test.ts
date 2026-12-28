import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, DEMO_DATE, demoContext, projectState, ROLE_IDS, type ChmsRole, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES as modules } from '../src/chms/registry'
import { nextStep } from '../src/chms/worship/review'

const id = 'wr-demo-001'
const office = ['triage','request_information']
const clergy = [...office,'approve','reject']
const projected = (state: ChmsState, role: ChmsRole) =>
  projectState(state,modules,demoContext(role)).collections.worshipRequests.find(row => row.id === id)!
const step = (state: ChmsState, role: ChmsRole) => nextStep(projected(state,role),role)!
function review(state: ChmsState, role: ChmsRole, decision: string, extra = {}) {
  return applyCommand(state,modules,demoContext(role),'orthodox.reviewRequest',
    {id,decision,notes:'Office note',...extra},'staff-review-'+decision).state
}

test('the office sees only administrative options and a priest sees the full decision menu', () => {
  const start = createState(modules)
  for (const role of ROLE_IDS) {
    if (role === 'priest') assert.deepEqual(step(start,role).decisions,clergy)
    else if (role === 'secretary' || role === 'administrator') assert.deepEqual(step(start,role).decisions,office)
    else assert.equal(nextStep(projected(start,'priest'),role),null)
  }
  const triaged = review(start,'secretary','triage')
  assert.equal(step(triaged,'administrator').title,'Awaiting priest review')
  assert.deepEqual(step(triaged,'secretary').decisions,office)
  assert.equal(step(triaged,'priest').title,'Ready for your decision')
  assert.deepEqual(step(triaged,'priest').decisions,clergy)
  const declined = review(triaged,'priest','reject',{notes:'Private clergy note'})
  assert.doesNotMatch(JSON.stringify(projected(declined,'secretary')),/Private clergy note/)
  for (const role of ['priest','administrator','secretary'] as const) {
    assert.equal(step(declined,role).action,'')
    assert.deepEqual(step(declined,role).decisions,[])
  }
})

test('family correspondence changes guidance without putting message content into the summary', () => {
  const asked = review(createState(modules),'administrator','request_information',{question:'Is this date correct?'})
  const questionId = projected(asked,'parishioner').correspondence.at(-1).id
  const replied = applyCommand(asked,modules,demoContext('parishioner'),'orthodox.replyRequest',
    {id,questionId,message:'The date is correct.'},'staff-reply').state
  for (const role of ['priest','administrator','secretary'] as const) {
    assert.equal(step(asked,role).title,'Waiting for the family')
    assert.equal(step(replied,role).title,'The family replied')
    assert.deepEqual(step(replied,role).decisions,role === 'priest' ? clergy : office)
    assert.doesNotMatch(JSON.stringify([step(asked,role),step(replied,role)]),/date is correct|this date correct|Office note/)
  }
  const subsequent = review(replied,'priest','triage')
  assert.equal(step(subsequent,'secretary').title,'Awaiting priest review')
})

test('approval without a date, scheduling and completion each have a distinct next step', () => {
  const start = createState(modules)
  const approved = review(start,'priest','approve',{notes:'Private authorization'})
  const later = review(start,'priest','approve',{scheduleDate:'2026-11-22'})
  const scheduled = review(approved,'priest','schedule',{scheduleDate:DEMO_DATE})
  const completed = review(scheduled,'priest','complete')
  assert.deepEqual(step(approved,'priest').decisions,['schedule'])
  assert.equal(step(approved,'administrator').title,'Awaiting a date')
  assert.deepEqual(step(scheduled,'priest').decisions,['complete'])
  assert.doesNotMatch(step(scheduled,'priest').reason,/still ahead/)
  assert.match(step(later,'priest').reason,/still ahead/)
  assert.equal(step(completed,'priest').action,'')
  for (const state of [approved,scheduled]) {
    const missing = {...projected(state,'priest'),approvedBy:undefined}
    assert.deepEqual(nextStep(missing,'priest')?.decisions,[])
  }
  for (const role of ['administrator','secretary'] as const) {
    for (const state of [approved,scheduled,completed]) {
      assert.equal(step(state,role).action,'')
      assert.deepEqual(step(state,role).decisions,[])
      assert.doesNotMatch(JSON.stringify(projected(state,role)),/Private authorization/)
    }
  }
})
