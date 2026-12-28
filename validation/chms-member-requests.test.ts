import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChmsService } from '../server/chms-api'
import { applyCommand, createState, demoContext, projectState, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { OFFICE_INQUIRY_ID, workflowExport } from '../src/chms/modules/workflows'
import { portalFormPayload, portalSummary } from '../src/chms/modules/portal'
import { dateForForm, dateForService, scheduledServices } from '../src/chms/member/request-history'
import { personalScheduleFile, upcomingCalendarFile, visibleCalendarFile } from '../src/chms/calendar-export/calendar'

const member = demoContext('parishioner')
const office = demoContext('secretary')
const question = 'Where can our family meet after Divine Liturgy?'
const payload = {formId:OFFICE_INQUIRY_ID, personId:member.personId, data:{question}}
const view = (state:ChmsState, context = member) => projectState(state, CHMS_MODULES, context)

function legacyStore() {
  const state = createState(CHMS_MODULES)
  state.collections.forms = state.collections.forms.filter(form => form.id !== OFFICE_INQUIRY_ID)
  return state
}

test('existing demo stores project the new contact form read-only, then persist exactly once without replacing local work', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'om-member-office-'))
  const storagePath = join(directory,'existing.json')
  try {
    const existing = applyCommand(legacyStore(), CHMS_MODULES, office, 'workflows.note',
      {id:'sub0001', notes:'Legacy office note',visibility:'staff'}, 'legacy-note').state
    existing.collections.forms[0].title = 'Customized parish registration'
    const bytes = JSON.stringify(existing)
    await writeFile(storagePath,bytes)
    const service = createChmsService({storagePath})
    const projected = await service.snapshot(member)
    const form = projected.collections.forms.find(row => row.id === OFFICE_INQUIRY_ID)!
    assert.equal(form.type,'office-inquiry')
    assert.equal(form.fields.length,1)
    assert.equal(form.fields[0].required,true)
    assert.deepEqual(portalFormPayload(projected,member,form.id,member.personId,{question}),payload)
    await assert.rejects(service.execute(member,'workflows.submit',{...payload,data:{question:'   '}},'empty-question'))
    assert.equal(await readFile(storagePath,'utf8'),bytes)
    const first = await service.execute(member,'workflows.submit',payload,'parish-question')
    const id = first.result.record!.id
    const restarted = createChmsService({storagePath})
    const again = await restarted.execute(member,'workflows.submit',payload,'parish-question')
    assert.equal(again.result.record!.id,id)
    const stored:ChmsState = JSON.parse(await readFile(storagePath,'utf8'))
    assert.equal(stored.revision,existing.revision + 1)
    assert.equal(stored.collections.forms.filter(row => row.id === form.id).length,1)
    assert.deepEqual(stored.collections.forms.slice(0,-1),existing.collections.forms)
    assert.deepEqual(stored.collections.submissions.slice(0,-1),existing.collections.submissions)
    assert.deepEqual(stored.collections.workflowRuns.slice(0,-1),existing.collections.workflowRuns)
    assert.deepEqual(stored.receipts['legacy-note'],existing.receipts['legacy-note'])
    assert.deepEqual(stored.audit.slice(0,-1),existing.audit)
    assert.equal(stored.schemaVersion,existing.schemaVersion)
  } finally { await rm(directory,{recursive:true,force:true}) }
})

test('office archive and custom version survive legacy adoption, and the contact question remains required', () => {
  const start = legacyStore()
  const status = {id:OFFICE_INQUIRY_ID,status:'archived'}
  const archived = applyCommand(start,CHMS_MODULES,office,'workflows.setFormStatus',status,'archive-contact').state
  assert.ok(!view(archived).collections.forms.some(row => row.id === OFFICE_INQUIRY_ID))
  assert.throws(() => applyCommand(archived,CHMS_MODULES,member,'workflows.submit',payload,'archived-question'))
  const values = {id:OFFICE_INQUIRY_ID,title:'Ask the parish secretary',type:'office-inquiry',
    description:'Ask an office question.',isPublic:true,assigneeRole:'secretary'}
  const field = {key:'question',type:'textarea',label:'How may we help?',required:true}
  const change = (fields:unknown[]) => applyCommand(start,CHMS_MODULES,office,'workflows.saveForm',{...values,fields},'edit-office')
  assert.throws(() => change([{...field,required:false}]))
  assert.throws(() => change([{...field,key:'other'}]))
  const edited = change([field,{key:'topic',type:'text',label:'Topic',required:false}]).state
  const found = view(edited).collections.forms.filter(row => row.id === OFFICE_INQUIRY_ID)
  assert.equal(found.length,1)
  assert.equal(found[0].version,2)
  assert.equal(found[0].title,values.title)
  assert.equal(found[0].fields.length,2)
})

test('only authorized office staff see and answer inquiries, with private notes removed and no outside messages', () => {
  let state = createState(CHMS_MODULES)
  const execute = (action:string, body:Record<string,unknown>, key:string, context=office) => {
    const result = applyCommand(state,CHMS_MODULES,context,action,body,key)
    state = result.state
    return result.result
  }
  const before = structuredClone(state.collections.messages)
  const id = execute('workflows.submit',payload,'new-question',member).record!.id
  const answer = {id, decision:'answer', reason:'Join us for coffee hour in the hall.', expectedHistoryLength:1}
  assert.throws(() => execute('workflows.review',{...answer,id:'sub0001'},'wrong-request'))
  assert.throws(() => execute('workflows.review',{...answer,reason:' '},'empty-reply'))
  assert.throws(() => execute('workflows.review',answer,'self-reply',member))
  assert.throws(() => execute('workflows.assign',{id,assigneeRole:'operations'},'unauthorized-assignment'))
  for (const role of ['treasurer','operations','council','maintenance','ministry_leader'] as const) {
    const context = demoContext(role)
    assert.doesNotMatch(JSON.stringify(view(state,context)), /Where can our family meet/)
    assert.throws(() => execute('workflows.review',answer,'deny-'+role,context))
  }
  execute('workflows.note',{id,notes:'Staff-only note',visibility:'staff'},'private-note')
  answer.expectedHistoryLength = 2
  execute('workflows.review',answer,'answer')
  const revision = state.revision
  execute('workflows.review',answer,'answer')
  assert.equal(state.revision,revision)
  assert.throws(() => execute('workflows.review',answer,'duplicate-answer'))
  const projected = view(state)
  const row = portalSummary(projected,member).submissions.find(row => row.id === id)!
  assert.equal(row.status,'completed')
  assert.equal(row.reviewReason,answer.reason)
  const run = projected.collections.workflowRuns.find(run => run.submissionId === id)!
  assert.equal(run.history.filter((event:{notes:string}) => event.notes === answer.reason).length,1)
  assert.equal(run.notifications.filter((entry:{message:string}) => entry.message === answer.reason).length,1)
  assert.doesNotMatch(JSON.stringify(projected) + workflowExport(projected.collections),/Staff-only note/)
  assert.deepEqual(state.collections.messages,before)
})

test('My plans uses future household schedules only, and every .ics file is unchanged when private services are removed', () => {
  const initial = applyCommand(createState(CHMS_MODULES),CHMS_MODULES,member,'events.register',
    {eventId:'e001',personId:'p249',householdId:'h009',participantIds:['p249','p009'],count:2},'family-event').state
  const state = view(initial)
  const summary = portalSummary(state,member)
  const scheduled = summary.requests.find(row => row.id === 'wr-demo-002')!
  const memorial = summary.requests.find(row => row.id === 'wr-demo-001')!
  assert.equal(dateForService(memorial),'Requested for Nov 8, 2026')
  assert.equal(dateForForm(summary.submissions.find(row => row.id === 'sub0002')!),'Requested for Nov 14, 2026')
  assert.equal(dateForService(scheduled),'Scheduled for Nov 12, 2026')
  for (const status of ['completed','cancelled']) {
    assert.equal(dateForService({...scheduled,status}),'Previously scheduled · Nov 12, 2026')
  }
  summary.requests.push(
    ...['completed','approved','submitted','cancelled','rejected'].map(status => ({...scheduled,id:status,status})),
    ...['','2026-02-30','2026-11-03','not a date'].map(scheduleDate => ({...scheduled,id:scheduleDate,scheduleDate})),
    {...scheduled,id:'foreign-household',householdId:'h999'},
    {...scheduled,id:'other-tenant',tenantId:'unavailable'},
    {...scheduled,id:'wrong-person',personId:'p123'},
    {...scheduled,id:'today',scheduleDate:'2026-11-04'},
  )
  assert.deepEqual(scheduledServices(summary),[
    {id:'today',type:'house_blessing',scheduleDate:'2026-11-04'},
    {id:scheduled.id,type:'house_blessing',scheduleDate:'2026-11-12'},
  ])
  const files = (source:ChmsState) => [personalScheduleFile(source,member),upcomingCalendarFile(source,member),visibleCalendarFile(source,member)]
  const before = files(state)
  assert.ok(before.every(Boolean))
  state.collections.worshipRequests = []
  assert.deepEqual(files(state),before)
})
