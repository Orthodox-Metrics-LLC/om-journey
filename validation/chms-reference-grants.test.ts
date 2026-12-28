import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createChmsTestServer } from '../server/chms-api'
import { readRemembrance } from '../server/heritage'
import { browserProjection, readCertificateStart, readReference } from '../server/reference-access'
import { readRegisterPreview } from '../server/register-preview'
import { applyCommand, createState, demoContext, findRow, projectState, type ChmsState } from '../src/chms/core'
import { currentReviews, recordFamily } from '../src/chms/heritage/register'
import { RECIPIENT_CHANGED, orthodoxModule } from '../src/chms/modules/orthodox'
import { peopleModule } from '../src/chms/modules/people'
import { nextStep, recipientStatus } from '../src/chms/worship/review'

const owners = [peopleModule,orthodoxModule]
const member = demoContext('parishioner'), priest = demoContext('priest'), office = demoContext('secretary')
const selection = {id:'sr-demo-001',requestId:'wr-demo-007',personId:'p009'}
const fixture = () => createState(owners)
const home = (state:ChmsState) => findRow(state,'households','h009')
const link = (state:ChmsState) => findRow(state,'sacramentalReferences',selection.id)
const application = (state:ChmsState) => findRow(state,'worshipRequests',selection.requestId)
const view = (state:ChmsState, role=member) => projectState(state,owners,role)
const grant = {personId:'p009',recordSystem:'OM Records',type:'baptism',externalId:'FICTIONAL-TEST-REF',
  visibleToFamily:true,authorizationReason:'Fictional priest authorization.'}

test('absent and contradictory grant metadata, private collisions and withdrawn aliases fail closed before filtering', () => {
  for (const problem of ['different id','different type','duplicate','withdrawn alias','missing role','blank authority','blank reason']) {
    const state = fixture(), row = link(state)
    if (problem === 'different id') row.externalRecordId = 'FICTIONAL-OTHER'
    if (problem === 'different type') row.recordType = 'marriage'
    if (problem === 'missing role') delete row.authorizedRole
    if (problem === 'blank authority') row.authorizedBy = '   '
    if (problem === 'blank reason') row.authorizationReason = '\t'
    if (problem === 'duplicate' || problem === 'withdrawn alias') {
      const hidden = {...row,id:'another-home',personId:'p010',authorizedHouseholdId:'h010',visibleToFamily:false}
      if (problem === 'withdrawn alias') Object.assign(hidden,{status:'revoked',externalId:'FICTIONAL-DIFFERENT'})
      state.collections.sacramentalReferences.push(hidden)
    }
    const household = view(state), clergy = view(state,priest)
    assert.equal(household.collections.sacramentalReferences.length,0,problem)
    assert.throws(() => readReference(household,member,row.id),{status:404})
    assert.throws(() => readCertificateStart(household,member,row.id),{status:404})
    assert.throws(() => readReference(clergy,priest,row.id),{status:404})
    assert.throws(() => readRegisterPreview(clergy,priest,selection),{status:404})
    assert.doesNotMatch(JSON.stringify(browserProjection(clergy)),/FICTIONAL-OMR-|FICTIONAL-OTHER|FICTIONAL-DIFFERENT/)
    assert.ok(clergy.collections.sacramentalReferences.some(ref => ref.id === row.id),'preserve clergy history and withdrawal')
  }
})

test('only the subject can use a legacy household-unbound link, and only with a verified active roster', () => {
  const state = fixture()
  delete link(state).authorizedHouseholdId
  assert.equal(readReference(view(state),member,selection.id).type,'baptism')
  assert.equal(view(state,{...member,personId:'p249'}).collections.sacramentalReferences.length,0)
  delete home(state).memberIds
  assert.deepEqual(view(state).collections.sacramentalReferences,[])
  assert.deepEqual(view(state).collections.worshipRequests,[])
  assert.throws(() => readReference(view(state),member,selection.id),{status:404})
  assert.ok(application(view(state,office)))
  assert.equal(readReference(view(state,priest),priest,selection.id).type,'baptism')
  assert.throws(() => readRegisterPreview(view(state,priest),priest,selection),{status:404})
})

test('reference notification retries recheck the grant and absent IDs look like unavailable links', () => {
  const saved = applyCommand(fixture(),owners,priest,'orthodox.linkReference',grant,'new')
  const ref = saved.result.record!
  const payload = {collection:'sacramentalReferences',id:ref.id,notificationId:ref.notifications[0].id}
  const marked = applyCommand(saved.state,owners,member,'orthodox.readNotification',payload,'mark')
  assert.equal(applyCommand(marked.state,owners,member,'orthodox.readNotification',payload,'mark').state,marked.state)
  const withdrawn = applyCommand(marked.state,owners,priest,'orthodox.revokeReference',{id:ref.id,reason:'Withdraw the demo grant.'},'withdraw')
  for (const [id,key] of [[ref.id,'mark'],[ref.id,'new-mark'],['missing','absent-mark']]) {
    assert.throws(() => applyCommand(withdrawn.state,owners,member,'orthodox.readNotification',{...payload,id},key),
      {status:403,message:'This notification is outside your permitted scope.'})
  }
  const retained = findRow(withdrawn.state,'sacramentalReferences',ref.id)
  retained.externalId = 'FICTIONAL-CHANGED'
  assert.throws(() => applyCommand(withdrawn.state,owners,priest,'orthodox.linkReference',grant,'reuse'),{status:409})
})

test('the optional funeral crosswalk cannot turn a retained or contradictory identifier into a fresh candidate', () => {
  const state = fixture()
  const active = applyCommand(state,owners,priest,'orthodox.linkReference',{...grant,personId:'p043',type:'burial',
    visibleToFamily:false,externalId:'FICTIONAL-OMR-FUNERAL-24'},'burial')
  for (const change of [{externalId:'FICTIONAL-OTHER'},{externalRecordId:'FICTIONAL-OTHER'},{recordType:'marriage'},
    {requestId:selection.requestId},{visibleToFamily:true},{recordSystem:undefined}]) {
    const source = structuredClone(active.state)
    Object.assign(source.collections.sacramentalReferences.at(-1)!,change)
    const match = readRemembrance(view(source,priest),priest).entries.find(row => row.personId === 'p043')!
    assert.deepEqual(match.register,{status:'unavailable'})
    assert.equal(match.grave?.section,'St. George')
  }
})

test('an ineligible applicant loses family questions, approval, scheduling and new record reviews together', () => {
  const reviewed = applyCommand(fixture(),owners,priest,'orthodox.reviewReference',
    {...selection,expectedRevision:1,outcome:'follow_up'},'review').state
  for (const problem of ['inactive','transferred','removed','missing roster','malformed roster','inactive home']) {
    const state = structuredClone(reviewed), person = findRow(state,'people','p009'), request = application(state)
    if (problem === 'inactive home') home(state).status = 'inactive'
    if (problem === 'missing roster') delete home(state).memberIds
    if (problem === 'malformed roster') home(state).memberIds = 'p009'
    if (problem === 'removed') home(state).memberIds = ['p249']
    if (problem === 'inactive' || problem === 'transferred') person.status = problem
    assert.deepEqual(recordFamily(state,request),[],problem)
    assert.deepEqual(currentReviews(state,priest,link(state)),[])
    assert.throws(() => readRegisterPreview(view(state,priest),priest,selection),{status:404})
    assert.throws(() => applyCommand(state,owners,priest,'orthodox.linkReference',
      {...grant,requestId:request.id,visibleToFamily:false},'link'),{status:409})
    assert.throws(() => applyCommand(state,owners,priest,'orthodox.reviewReference',
      {...selection,expectedRevision:state.revision,outcome:'reviewed'},'again'),{status:404})
    const projected = view(state,office), recipient = recipientStatus(projected,application(projected))
    assert.deepEqual(nextStep(request,office.role,recipient)?.decisions,['triage'])
    assert.deepEqual(nextStep(request,priest.role,recipient)?.decisions,['triage','reject'])
    const common = {id:request.id,expectedHistoryLength:request.history.length,notes:'Office review'}
    const decide = (decision:string,extra={},actor=priest) =>
      applyCommand(state,owners,actor,'orthodox.reviewRequest',{...common,decision,...extra},decision)
    assert.throws(() => decide('request_information',{question:'Please confirm.'},office),{status:409,message:RECIPIENT_CHANGED})
    assert.throws(() => decide('approve'),{status:409,message:RECIPIENT_CHANGED})
    assert.equal(decide('triage',{},office).result.record!.status,'triaged')
    assert.equal(decide('reject').result.record!.status,'rejected')
    Object.assign(request,{status:'approved',approvedBy:priest.actorId})
    assert.deepEqual(nextStep(request,priest.role,recipient)?.decisions,[])
    assert.throws(() => decide('schedule',{scheduleDate:'2026-12-01'}),{status:409,message:RECIPIENT_CHANGED})
    Object.assign(request,{status:'scheduled',scheduleDate:'2026-11-01'})
    assert.deepEqual(nextStep(request,priest.role,recipient)?.decisions,['complete'])
    assert.equal(decide('complete').result.record!.status,'completed')
  }
})

test('a second, hidden source claim suppresses all member reads without identifying the conflict', async () => {
  const state = fixture()
  const collision = {...link(state),id:'retained-private',personId:'p010',visibleToFamily:false,authorizedHouseholdId:'h010'}
  state.collections.sacramentalReferences.push(collision)
  const temp = await mkdtemp(join(tmpdir(),'om-record-collision-')), storagePath = join(temp,'parish.json')
  const {server} = createChmsTestServer({storagePath,modules:owners})
  try {
    await writeFile(storagePath,JSON.stringify(state))
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    const base = 'http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api/chms/'
    const headers = {'x-om-demo-role':member.role}
    const memberView = await (await fetch(base+'state',{headers})).text()
    assert.doesNotMatch(memberView,/sr-demo-001|retained-private|FICTIONAL-OMR-/)
    for (const path of ['reference','reference/certificate']) {
      const results = []
      for (const id of ['absent','retained-private','sr-demo-001']) {
        const res = await fetch(base+path,{headers:{...headers,'x-om-reference':id}})
        assert.equal(res.status,404)
        results.push(await res.text())
      }
      assert.equal(new Set(results).size,1)
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(temp,{recursive:true,force:true})
  }
})

test('a household change removes private request receipts and activity without rewriting staff history', () => {
  const submit = {type:'certificate',personId:'p249',requestedDate:'2026-12-04',notes:'Fictional family note'}
  const sent = applyCommand(fixture(),owners,member,'orthodox.submitRequest',submit,'sent')
  const id = sent.result.record!.id
  const notice = {collection:'worshipRequests',id,notificationId:sent.result.record!.notifications[0].id}
  const marked = applyCommand(sent.state,owners,member,'orthodox.readNotification',notice,'read')
  const asked = applyCommand(marked.state,owners,office,'orthodox.reviewRequest',{
    id,decision:'request_information',expectedHistoryLength:1,notes:'Private office note',question:'Which date?'
  },'ask')
  const reply = {id,questionId:asked.result.record!.correspondence[0].id,message:'December 4, please.'}
  const answered = applyCommand(asked.state,owners,member,'orthodox.replyRequest',reply,'answered')
  const cancel = {id,notes:'Withdrawing this sample',expectedHistoryLength:3}
  const {state} = applyCommand(answered.state,owners,member,'orthodox.cancelRequest',cancel,'withdrawn')
  const actions = [
    ['submitRequest',submit,'sent'],['replyRequest',reply,'answered'],['cancelRequest',cancel,'withdrawn']
  ] as const
  for (const [action,payload,key] of actions) {
    const replay = applyCommand(state,owners,member,'orthodox.'+action,payload,key)
    assert.equal(replay.state,state)
    assert.equal(replay.result.record!.status,'cancelled')
    assert.doesNotMatch(JSON.stringify(replay.result),/Private office note/)
  }
  const entries = (source: ChmsState) => source.audit.filter(row => row.recordIds.includes(id))
  assert.equal(entries(view(state)).length,4)
  for (const change of ['actor inactive','applicant inactive','removed','moved','missing roster']) {
    const adjusted = structuredClone(state), applicant = findRow(adjusted,'people',submit.personId)
    if (change === 'actor inactive') findRow(adjusted,'people',member.personId).status = 'inactive'
    if (change === 'applicant inactive') applicant.status = 'inactive'
    if (change === 'removed') home(adjusted).memberIds = [member.personId]
    if (change === 'moved') applicant.householdId = 'h010'
    if (change === 'missing roster') delete home(adjusted).memberIds
    const household = view(adjusted)
    assert.equal(entries(household).length,0,change)
    assert.equal(household.collections.worshipRequests.some(row => row.id === id),false)
    for (const [action,payload,key] of [...actions,['readNotification',notice,'read'] as const])
      assert.throws(() => applyCommand(adjusted,owners,member,'orthodox.'+action,payload,key),{status:403})
    for (const key of [id,'absent']) {
      const denied = {status:403,message:'This request is unavailable to your household.'}
      assert.throws(() => applyCommand(adjusted,owners,member,'orthodox.replyRequest',{...reply,id:key},'fresh'),denied)
      assert.throws(() => applyCommand(adjusted,owners,member,'orthodox.cancelRequest',{...cancel,id:key},'fresh'),denied)
    }
    assert.deepEqual(entries(adjusted),entries(state))
    assert.deepEqual(entries(view(adjusted,priest)),entries(state))
    assert.deepEqual(entries(view(adjusted,demoContext('administrator'))),entries(state))
    assert.equal(entries(view(adjusted,office)).length,1)
    assert.equal(findRow(view(adjusted,office),'worshipRequests',id).correspondence.at(-1).message,reply.message)
  }
})
