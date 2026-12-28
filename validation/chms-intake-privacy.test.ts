import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createChmsService } from '../server/chms-api'
import { ROLE_IDS, applyCommand, createState, demoContext, projectState, type ChmsState, type ChmsContext } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { workflowExport, workflowsModule } from '../src/chms/modules/workflows'
import { accountingCsv, monthlyCouncilReport } from '../src/chms/modules/stewardship'
import { ministriesCsv } from '../src/chms/modules/ministries'
import { eventsCsv, publicWebsiteExport } from '../src/chms/modules/events'
import { exportPeople } from '../src/chms/modules/people'
import { portalSummary } from '../src/chms/modules/portal'
import { parishTasks } from '../src/chms/home/day'

const member = demoContext('parishioner')
const office = demoContext('secretary')
const operations = demoContext('operations')
const school = {formId:'form-sunday-school',personId:'p249',data:{
  ministryId:'m005',grade:'Elementary',schoolYear:'2026-2027',
  emergencyContact:'DEMO-PRIVATE-CONTACT',allergies:'DEMO-PRIVATE-ACCESS',consent:true,
}}
const publicNote = 'DEMO-PRIVATE-REVIEW'
const privateNote = 'DEMO-PRIVATE-STAFF'
const view = (state:ChmsState, context:ChmsContext) => projectState(state,CHMS_MODULES,context)
const run = (state:ChmsState, context:ChmsContext, action:string, payload:Record<string,unknown>, key=action) =>
  applyCommand(state,CHMS_MODULES,context,'workflows.'+action,payload,key)
const clean = (data:unknown) => assert.ok(!JSON.stringify(data).includes('DEMO-PRIVATE-'), 'Private intake text escaped the request')
const denied = (action:()=>unknown) => assert.throws(action, {status:403})

function fixture() {
  const first = run(createState(CHMS_MODULES),member,'submit',school)
  const id = first.result.record!.id
  const withNote = run(first.state,office,'note',{id,notes:privateNote,visibility:'staff'},'staff')
  const {state} = run(withNote.state,office,'note',{id,notes:publicNote,visibility:'requester'},'public')
  return {state,id}
}

test('a persisted standard Sunday school request is private without migrating or overwriting the parish store', async () => {
  const {state,id} = fixture()
  const form = state.collections.forms.find(row => row.id === school.formId)!
  const record = state.collections.submissions.find(row => row.id === id)!
  const workflow = state.collections.workflowRuns.find(row => row.submissionId === id)!
  form.sensitivity = 'standard'
  form.assigneeRole = record.assigneeRole = workflow.assigneeRole = 'operations'
  // Older workflows copied the body into the notification. Exercise stale
  // assignments, audit summaries and saved receipts, not just the new seed.
  for (const notice of workflow.notifications) notice.message = publicNote
  for (const entry of state.audit) if (entry.recordIds.includes(id)) entry.summary = publicNote
  state.audit.find(entry => entry.action === 'workflows.note')!.actorId = operations.actorId
  state.receipts.submit.result.record!.data.emergencyContact = 'DEMO-PRIVATE-OLD-CONTACT'
  const directory = await mkdtemp(join(tmpdir(),'om-intake-privacy-'))
  try {
    const storagePath = join(directory,'existing.json')
    const bytes = JSON.stringify(state)
    await writeFile(storagePath,bytes)
    const service = createChmsService({storagePath})
    for (const role of ROLE_IDS) {
      const context = demoContext(role)
      const projected = await service.snapshot(context)
      const allowed = ['administrator','secretary','priest','parishioner'].includes(role)
      const request = projected.collections.submissions.find(row => row.id === id)
      const events = projected.collections.workflowRuns.find(row => row.submissionId === id)
      assert.equal(Boolean(request),allowed,role)
      assert.equal(Boolean(events),allowed,role)
      assert.equal(projected.collections.forms.find(row => row.id === form.id)?.sensitivity,'school')
      assert.equal(projected.collections.forms.find(row => row.id === form.id)?.assigneeRole,'secretary')
      assert.deepEqual(projected.receipts,{})
      clean(projected.audit)
      clean(projected.collections.notifications)
      clean(parishTasks(projected,context))
      clean(workflowExport(projected.collections))
      if (allowed) {
        assert.deepEqual(request!.data,school.data)
        clean(events!.notifications)
        assert.match(JSON.stringify(events!.history),/DEMO-PRIVATE-REVIEW/)
        const csv = workflowExport({submissions:[request!]})
        assert.match(csv,/Private details withheld/)
        assert.doesNotMatch(csv,/p249|p009/)
        if (role === 'parishioner') {
          assert.doesNotMatch(JSON.stringify(projected),/DEMO-PRIVATE-STAFF/)
          assert.ok(portalSummary(projected,context).submissions.some(row => row.id === id))
        } else assert.match(JSON.stringify(events!.history),/DEMO-PRIVATE-STAFF/)
      } else {
        clean(projected)
        clean(workflowsModule.project(state,context))
        assert.ok(!projected.audit.some(row => row.recordIds.includes(id)))
        assert.ok(!workflowExport(projected.collections).includes(id))
      }
    }
    clean(monthlyCouncilReport(state,demoContext('council'),'2026-10'))
    clean(accountingCsv(state,demoContext('treasurer')))
    clean(ministriesCsv(state,demoContext('administrator'),school.data.ministryId))
    clean(eventsCsv(state.collections.events))
    clean(publicWebsiteExport(state.collections.events))
    clean(exportPeople(state.collections.people))
    const replay = await service.execute(member,'workflows.submit',school,'submit')
    assert.equal(replay.result.record?.data.emergencyContact,school.data.emergencyContact)
    assert.equal(await readFile(storagePath,'utf8'),bytes)
    for (const [action,data] of Object.entries({
      assign:{assigneeRole:'secretary'},review:{decision:'approve',reason:'Review'},startReview:{},
      complete:{notes:'Review'},note:{notes:'Review'},acknowledge:{notificationId:workflow.notifications[0].id},
      cancel:{reason:'Review'},
    })) denied(() => run(state,operations,action,{id,...data}))
    denied(() => run(state,operations,'setFormStatus',{id:form.id,status:'archived'}))
    assert.throws(() => run(state,office,'assign',{id,assigneeRole:'operations'}))
    const routed = run(state,member,'submit',school,'new-request')
    assert.equal(routed.result.record!.assigneeRole,'secretary')
    const reassigned = run(state,office,'assign',{id,assigneeRole:'secretary'})
    assert.equal(reassigned.state.collections.submissions.find(row => row.id === id)!.assigneeRole,'secretary')
  } finally { await rm(directory,{recursive:true,force:true}) }
})

test('only the original requester with current family access can reopen the submission or replay its receipt', () => {
  const {state,id} = fixture()
  const spouse = {...member,actorId:'other-family-member',personId:'p129'}
  clean(view(state,spouse))
  denied(() => run(state,spouse,'note',{id,notes:'Not my request'}))
  state.receipts.submit.result.record!.data.emergencyContact = 'DEMO-PRIVATE-OLD-CONTACT'
  const replay = run(state,member,'submit',school)
  assert.equal(replay.state,state)
  assert.equal(replay.result.record!.data.emergencyContact,school.data.emergencyContact)
  denied(() => run(state,{...spouse,actorId:member.actorId},'submit',school))
  state.collections.people.find(row => row.id === school.personId)!.householdId = 'h010'
  clean(view(state,member))
  assert.ok(!view(state,member).audit.some(row => row.recordIds.includes(id)))
  denied(() => run(state,member,'submit',school))
  denied(() => run(state,member,'note',{id,notes:'No longer available'}))
  assert.ok(view(state,office).collections.submissions.some(row => row.id === id))
})

test('the current assigned Sunday school leader loses access on reassignment, role change, inactivity or closure', () => {
  const {state,id} = fixture()
  const leader = {...demoContext('ministry_leader'),ministryId:school.data.ministryId}
  state.collections.ministries.find(row => row.id === leader.ministryId)!.leaderPersonId = leader.personId
  clean(view(state,leader))
  const assigned = run(state,office,'assign',{id,assigneeRole:'ministry_leader'})
  clean(view(assigned.state,demoContext('ministry_leader')))
  const projected = view(assigned.state,leader)
  assert.deepEqual(projected.collections.submissions.find(row => row.id === id)!.data,school.data)
  clean(workflowExport(projected.collections))
  denied(() => run(assigned.state,leader,'assign',{id,assigneeRole:'secretary'},'leader-assign'))
  const payload = {id,notes:'DEMO-PRIVATE-LEADER',visibility:'staff'}
  const active = run(assigned.state,leader,'note',payload,'leader-note').state
  const reassigned = run(active,office,'assign',{id,assigneeRole:'secretary'},'reassign').state
  const closed = run(active,office,'review',{id,expectedHistoryLength:active.collections.workflowRuns.find(row => row.submissionId===id)!.history.length,decision:'reject',reason:publicNote}).state
  const changed = structuredClone(active), inactive = structuredClone(active)
  changed.collections.ministries.find(row => row.id === leader.ministryId)!.leaderPersonId = 'p012'
  inactive.collections.ministries.find(row => row.id === leader.ministryId)!.status = 'inactive'
  const moved = structuredClone(active), stale = structuredClone(active)
  moved.collections.people.find(row => row.id === school.personId)!.householdId = 'h010'
  stale.collections.workflowRuns.find(row => row.submissionId === id)!.assigneeRole = 'secretary'
  for (const next of [reassigned,closed,changed,inactive,moved,stale]) {
    clean(view(next,leader))
    assert.ok(!view(next,leader).audit.some(row => row.recordIds.includes(id)))
    denied(() => run(next,leader,'note',payload,'leader-note'))
    denied(() => run(next,leader,'note',payload,'new-note'))
  }
})

test('event access needs stay out of general reviewers’ screens, audit, notifications and all exports', () => {
  const payload = {formId:'form-event-registration',personId:member.personId,data:{
    eventId:'e001',attendees:1,accessibility:'DEMO-PRIVATE-ACCESS',consent:true,
  }}
  const first = run(createState(CHMS_MODULES),member,'submit',payload)
  const id = first.result.record!.id
  const {state} = run(first.state,office,'review',{id,expectedHistoryLength:1,decision:'approve',reason:publicNote})
  clean(state.collections.workflowRuns.find(row => row.submissionId === id)!.notifications)
  clean(workflowExport(state.collections))
  for (const role of ROLE_IDS) {
    const projected = view(state,demoContext(role))
    const request = projected.collections.submissions.find(row => row.id === id)
    const events = projected.collections.workflowRuns.find(row => row.submissionId === id)
    clean(workflowExport(projected.collections))
    clean(projected.audit)
    if (events) clean(events.notifications)
    if (['administrator','secretary','priest','parishioner'].includes(role)) {
      assert.deepEqual(request!.data,payload.data)
      assert.equal(request!.reviewReason,publicNote)
    } else {
      clean(projected)
      if (['treasurer','council','operations'].includes(role)) {
        assert.deepEqual(request!.data,{eventId:'e001',attendees:1,consent:true})
        assert.equal(request!.reviewReason,undefined)
        assert.doesNotMatch(JSON.stringify(request!.schemaSnapshot),/accessibility/)
        assert.match(workflowExport({submissions:[request!]}),/Private details withheld/)
      }
    }
  }
})
