import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createChmsTestServer } from '../server/chms-api'
import { readRemembrance } from '../server/heritage'
import { createMemorialReview } from '../server/memorial-review'
import { applyCommand, createState, demoContext, findRow, projectState, ROLE_IDS, type ChmsState } from '../src/chms/core'
import { scheduledVisits } from '../src/chms/heritage/scheduled-visits'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { peopleModule } from '../src/chms/modules/people'
import { nextStep } from '../src/chms/worship/review'

const modules = [peopleModule,orthodoxModule]
const office = demoContext('secretary'), priest = demoContext('priest'), family = demoContext('parishioner')
const id = 'wr-demo-001', day = '2026-11-08', remove = 'orthodox.disconnectMemorial'
const selection = {id,departedPersonId:'p129',expectedDate:day,expectedHistoryLength:1}
const view = (state:ChmsState, actor=priest) => projectState(state,modules,actor)
const row = (state:ChmsState) => findRow(state,'worshipRequests',id)
const linked = () => applyCommand(createState(modules),modules,office,'orthodox.connectMemorial',selection,'connect').state
const review = createMemorialReview()
const reason = 'family_correction'
function input(state:ChmsState) {
  return {id,reason,expectedRevision:state.revision,expectedHistoryLength:row(state).history.length,
    reviewKey:review.inspect(view(state),priest,id).review.reviewKey!}
}

test('only a priest can detach an open link, with a fresh review and bounded reason', () => {
  const original = linked()
  const payload = input(original)
  for (const role of ROLE_IDS.filter(value => value !== 'priest')) {
    assert.throws(() => applyCommand(original,modules,demoContext(role),remove,payload,'wrong-role'),{status:403})
  }
  for (const problem of [{reason:''},{reason:'Irene, St. George, Plot 9'},{departedPersonId:'p129'},{householdId:'h010'}])
    assert.throws(() => applyCommand(original,modules,priest,remove,{...payload,...problem},'invalid'),{status:400})
  for (const stale of [{expectedHistoryLength:0},{expectedRevision:0},{reviewKey:''}])
    assert.throws(() => applyCommand(original,modules,priest,remove,{...payload,...stale},'stale'),{status:409})
  for (const status of ['cancelled','completed','rejected','unknown']) {
    const state = structuredClone(original)
    row(state).status = status
    assert.throws(() => review.inspect(view(state),priest,id),{status:409})
    assert.throws(() => applyCommand(state,modules,priest,remove,payload,'closed'),{status:409})
    assert.equal(row(state).departedPersonId,selection.departedPersonId)
  }
  for (const status of ['submitted','information_requested','triaged','approved','scheduled']) {
    const state = structuredClone(original)
    Object.assign(row(state),{status,scheduleDate:status === 'scheduled' ? day : '',approvedBy:priest.actorId})
    const command = input(state)
    const removed = applyCommand(state,modules,priest,remove,command,'remove').state
    const {departedPersonId,history,...before} = row(state)
    const {history:updated,...after} = row(removed)
    assert.deepEqual(after,before)
    assert.deepEqual(updated.slice(0,-1),history)
    assert.equal(updated.at(-1).decision,'disconnect_memorial')
    assert.equal(updated.at(-1).role,'priest')
    assert.match(updated.at(-1).notes,/family corrected/)
    assert.deepEqual(state.collections.sacramentalReferences,removed.collections.sacramentalReferences)
    assert.deepEqual(state.collections.households,removed.collections.households)
    assert.deepEqual(state.collections.people,removed.collections.people)
    for (const actor of [office,demoContext('administrator'),family])
      assert.doesNotMatch(JSON.stringify(row(view(removed,actor))),/p129|family corrected|reviewKey|St. George|Irene Iris009/)
    assert.deepEqual(row(view(removed,family)).history.slice(-2).map((entry:{decision:string}) => entry.decision),
      ['preparation_reviewed','preparation_reviewed'])
    assert.doesNotMatch(JSON.stringify(removed.audit.at(-1)),/p129|family corrected|reviewKey|St. George|Irene Iris009/)
    assert.throws(() => applyCommand(removed,modules,priest,remove,command,'second'),{status:409})
    const replay = applyCommand(removed,modules,office,'orthodox.connectMemorial',selection,'connect')
    assert.equal(replay.result.record?.departedPersonId,undefined)
    assert.equal(replay.state,removed)
    assert.equal(departedPersonId,'p129')
  }
})

test('a broken roster hides the old identity and keeps a clear office path without affecting a valid grave', () => {
  const state = linked()
  findRow(state,'people','p129').householdId = 'h010'
  for (const actor of [priest,office,demoContext('administrator')]) {
    const projected = view(state,actor), request = row(projected)
    assert.equal(request.memorialReviewRequired,true)
    assert.doesNotMatch(JSON.stringify(request),/departedPersonId|p129|Irene Iris009|St. George/)
    assert.equal(nextStep(request,actor.role)?.decisions.includes('approve'),false)
    assert.throws(() => review.read(projected,actor,id,'p129'),{status:409})
    const inspected = review.inspect(projected,actor,id)
    assert.equal(inspected.review.connection,'check_household')
    assert.equal(!!inspected.review.reviewKey,actor === priest)
    assert.deepEqual(inspected.entries,[])
    assert.doesNotMatch(JSON.stringify(inspected),/p129|Irene|St. George|plot|register|plan|departedPersonId/)
    const places = readRemembrance(projected,actor)
    assert.equal(places.entries.find(entry => entry.personId === 'p129')?.grave?.section,'St. George')
    Object.assign(request,{status:'scheduled',scheduleDate:day})
    const {stops,unresolved} = scheduledVisits(projected,actor,day,places.entries)
    assert.equal(stops.length,0)
    assert.equal(unresolved[0].reason,'Check the linked household')
  }
  assert.doesNotMatch(JSON.stringify(row(view(state,family))),/memorialReviewRequired|departedPersonId|p129/)
  const removed = applyCommand(state,modules,priest,remove,input(state),'resolve').state
  assert.equal(row(view(removed)).memorialReviewRequired,undefined)
  assert.ok(nextStep(row(view(removed)),priest.role)?.decisions.includes('approve'))
})

test('the same review key cannot follow a different actor, parish revision, placement or server lifetime', () => {
  const state = view(linked())
  const marker = {personId:279,status:'interred',sectionCode:'A',rowNo:'4',plotNumber:'18',grave:'B',deathDate:'2026-08-12'}
  const source = {tenantId:state.tenantId,links:[{journeyId:'p129',cemeteryId:279}],placements:[marker],funerals:[]}
  const check = createMemorialReview(source)
  const inspect = () => check.inspect(state,priest,id).review
  const payload = {...input(linked()),reviewKey:inspect().reviewKey}
  assert.equal(inspect().connection,'linked')
  assert.doesNotThrow(() => check.checkRemoval(state,priest,payload))
  assert.throws(() => check.checkRemoval(state,office,payload),{status:403})
  assert.throws(() => check.checkRemoval(state,{...priest,actorId:'different'},payload),{status:409})
  assert.throws(() => createMemorialReview(source).checkRemoval(state,priest,payload),{status:409})
  marker.plotNumber = '19'
  assert.throws(() => check.checkRemoval(state,priest,payload),{status:409})
  marker.deathDate = '2026-08-11'
  assert.equal(inspect().connection,'check_placement')
  marker.status = 'withdrawn'
  assert.equal(inspect().connection,'no_placement')
  assert.equal(row(state).departedPersonId,'p129')
  const unplaced = {...payload,reviewKey:inspect().reviewKey}
  state.revision++
  assert.throws(() => check.checkRemoval(state,priest,{...unplaced,expectedRevision:state.revision}),{status:409})
})

test('request-only API revalidates under the write lock and a lost response cannot detach a replacement', async () => {
  const tmp = await mkdtemp(join(tmpdir(),'journey-memorial-correction-'))
  const {server,service} = createChmsTestServer({storagePath:join(tmp,'test.json'),modules})
  try {
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const base = 'http://127.0.0.1:'+address.port+'/api/chms/'
    const get = (role:string,person=false) => fetch(base+'remembrance',{headers:{'X-OM-Demo-Role':role,
      'X-OM-Request':id,...(person ? {'X-OM-Person':'p129'} : {})}})
    const connect = async (length:number) => service.execute(office,'orthodox.connectMemorial',{...selection,
      reviewKey:(await (await get('secretary',true)).json()).review.reviewKey,expectedHistoryLength:length},'attach-'+length)
    await connect(1)
    for (const role of ROLE_IDS) {
      const catalog = await (await fetch(base+'actions',{headers:{'X-OM-Demo-Role':role}})).json()
      assert.equal(catalog.actions.some((item:{action:string}) => item.action === remove),role === 'priest')
      const read = await get(role)
      if (!['priest','secretary','administrator'].includes(role)) { assert.equal(read.status,403);continue }
      assert.equal(read.headers.get('cache-control'),'no-store')
      const inspection = await read.json()
      assert.equal(inspection.review.connection,'linked')
      assert.equal(!!inspection.review.reviewKey,role === 'priest')
      assert.doesNotMatch(JSON.stringify(inspection),/p129|Irene|George|grave|plan|register/)
    }
    const payload = async () => {
      const preview = await (await get('priest')).json()
      return {id,reason,expectedRevision:preview.revision,expectedHistoryLength:2,reviewKey:preview.review.reviewKey}
    }
    const first = await payload()
    await assert.rejects(service.execute(demoContext('administrator'),remove,first,'admin'),{status:403})
    await assert.rejects(service.execute(priest,remove,{...first,reviewKey:'x'.repeat(43)},'forged'),{status:409})
    const moved = service.execute(office,'people.savePerson',{id:'p129',householdId:'h010'},'move')
    await assert.rejects(service.execute(priest,remove,first,'old'),{status:409})
    await moved
    const fresh = await payload()
    const saved = await service.execute(priest,remove,fresh,'remove')
    assert.equal(row(saved.state).departedPersonId,undefined)
    assert.equal((await get('priest')).status,409)
    await service.execute(office,'people.savePerson',{id:'p129',householdId:'h009'},'return')
    const replacement = await connect(3)
    const replay = await service.execute(priest,remove,fresh,'remove')
    assert.equal(replay.state.revision,replacement.state.revision)
    assert.match(replay.result.message,/connection is now on file/)
    assert.equal(row(replay.state).departedPersonId,'p129')
    assert.equal(row(replay.state).history.length,4)
    await assert.rejects(service.execute(priest,remove,fresh,'again'),{status:409})
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(tmp,{recursive:true,force:true})
  }
})
