import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChmsService } from '../server/chms-api'
import { REQUEST_CHANGED } from '../src/chms/modules/orthodox'
import { applyCommand, ChmsError, createState, DEMO_DATE, demoContext, projectState, ROLE_IDS, type ChmsRole, type ChmsState } from '../src/chms/core'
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
    {id,expectedHistoryLength:projected(state,role).history.length,decision,notes:'Office note',...extra},'staff-review-'+decision).state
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

const rejected = (code:number, message?:string) => (error:unknown) =>
  error instanceof ChmsError && error.status === code && (!message || error.message === message)

test('review and withdrawal require the sequence each authorized reader saw, never the whole parish revision', () => {
  const start = createState(modules)
  const current = projected(start,'priest').history.length
  const payload = {id,decision:'approve',notes:'A reason',scheduleDate:'2026-11-13'}
  const cancel = {id,notes:'A reason'}
  const act = (state:ChmsState,role:ChmsRole,action:string,fields:object) =>
    applyCommand(state,modules,demoContext(role),'orthodox.'+action,fields,'attempt')
  for (const bad of [undefined, null, String(current), -1, 1.1, false, Number.MAX_SAFE_INTEGER+1]) {
    const invalid = bad === undefined ? {} : {expectedHistoryLength:bad}
    assert.throws(() => act(start,'priest','reviewRequest',{...payload,...invalid}),rejected(400))
    assert.throws(() => act(start,'parishioner','cancelRequest',{...cancel,...invalid}),rejected(400))
  }
  // A stale history number must never disclose a record to another household
  // or let the office make a priest's decision.
  assert.throws(() => act(start,'parishioner','cancelRequest',{...cancel,id:'wr-demo-004',expectedHistoryLength:88}),rejected(403))
  assert.throws(() => act(start,'administrator','reviewRequest',{...payload,expectedHistoryLength:88}),rejected(403))
  const other = act(start,'secretary','reviewRequest',{
    id:'wr-demo-007',expectedHistoryLength:1,decision:'triage',notes:'A separate certificate.',
  }).state
  const decision = applyCommand(other,modules,demoContext('priest'),'orthodox.reviewRequest',
    {...payload,expectedHistoryLength:current},'unchanged-request')
  assert.equal(decision.result.record?.status,'scheduled')
  assert.equal(decision.state.revision,start.revision+2)
  const legacy = structuredClone(start)
  delete legacy.collections.worshipRequests.find(row => row.id === id)!.history
  const initial = projected(legacy,'priest').history.length
  assert.equal(initial,0)
  const saved = act(legacy,'priest','reviewRequest',{...payload,expectedHistoryLength:initial})
  assert.equal(saved.result.record?.history.length,1)
})

test('two reviewers, a family reply and an old withdrawal never overwrite more recent work', async () => {
  const dir = await mkdtemp(join(tmpdir(),'staff-review-'))
  const storagePath = join(dir,'state.json')
  try {
    const service = createChmsService({storagePath})
    const priest = demoContext('priest'), staff = demoContext('secretary'), member = demoContext('parishioner')
    const before = (await service.snapshot(priest)).collections.worshipRequests.find(row => row.id === id)!
    const expectedHistoryLength = before.history.length
    const approval = {id,decision:'approve',scheduleDate:'2026-11-13',notes:'Private authorization.',expectedHistoryLength}
    const start = {id,decision:'triage',notes:'Verify the spelling.',expectedHistoryLength}
    const first = await service.execute(staff,'orthodox.reviewRequest',start,'started-review')
    const ask = {id,decision:'request_information',notes:'Separate office note.',question:'How should we spell the name?',expectedHistoryLength}
    await assert.rejects(service.execute(staff,'orthodox.reviewRequest',ask,'old-question'),rejected(409,REQUEST_CHANGED))
    const pending = {...ask,expectedHistoryLength:first.result.record!.history.length}
    const asked = await service.execute(staff,'orthodox.reviewRequest',pending,'saved-question')
    const questionId = asked.result.record!.correspondence.at(-1).id
    const length = asked.result.record!.history.length
    const snapshot = await readFile(storagePath,'utf8')
    const withdrawal = {id,notes:'Earlier withdrawal.',expectedHistoryLength}
    await assert.rejects(service.execute(member,'orthodox.cancelRequest',withdrawal,'old-cancel'),rejected(409,REQUEST_CHANGED))
    await assert.rejects(service.execute(priest,'orthodox.reviewRequest',approval,'old-scheduling'),rejected(409,REQUEST_CHANGED))
    assert.equal(await readFile(storagePath,'utf8'),snapshot,'conflict writes no event, receipt or notice')
    const answer = await service.execute(member,'orthodox.replyRequest',{id,questionId,message:'Please use Anna.'},'answered')
    // A reply puts a request back into submitted. A status-only guard would
    // silently schedule it from a tab opened before the question was asked.
    assert.equal(answer.result.record?.status,before.status)
    assert.equal(answer.result.record?.updatedAt,before.updatedAt)
    await assert.rejects(service.execute(priest,'orthodox.reviewRequest',approval,'same-status'),rejected(409,REQUEST_CHANGED))
    await assert.rejects(service.execute(priest,'orthodox.cancelRequest',{...withdrawal,expectedHistoryLength:length},'withdraw-waiting'),rejected(409,REQUEST_CHANGED))
    const replay = await createChmsService({storagePath}).execute(staff,'orthodox.reviewRequest',pending,'saved-question')
    assert.equal(replay.state.revision,answer.state.revision)
    assert.equal(replay.result.record?.status,'submitted')
    assert.equal(replay.result.record?.correspondence.length,2)
    const reviewed = {...approval,expectedHistoryLength:answer.result.record!.history.length}
    const saved = await service.execute(priest,'orthodox.reviewRequest',reviewed,'confirmed')
    assert.equal(saved.result.record?.status,'scheduled')
    const cancelled = {id,expectedHistoryLength:saved.result.record!.history.length,notes:'Family change of plan.'}
    const close = await service.execute(member,'orthodox.cancelRequest',cancelled,'withdrawn')
    const again = await service.execute(member,'orthodox.cancelRequest',cancelled,'withdrawn')
    assert.equal(again.state.revision,close.state.revision)
    assert.equal(again.result.record?.status,'cancelled')
    assert.doesNotMatch(JSON.stringify(again.result.record),/Private authorization|Separate office note/)
  } finally { await rm(dir,{recursive:true,force:true}) }
})
