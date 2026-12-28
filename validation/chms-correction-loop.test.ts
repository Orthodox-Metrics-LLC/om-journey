import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, projectState, type ChmsState } from '../src/chms/core'
import { peopleModule } from '../src/chms/modules/people'
import { portalSummary } from '../src/chms/modules/portal'
import { profileVersion } from '../src/chms/modules/correction-scope'

const modules = [peopleModule]
const member = demoContext('parishioner')
const reviewer = demoContext('secretary')
const admin = demoContext('administrator')
const initial = createState(modules)
const request = {personId:'p249',changes:{baptismalName:'Anna'},reason:'Private requester detail',scope:'family',expectedProfileVersion:0}
const submit = (state:ChmsState) => applyCommand(state,modules,member,'people.requestCorrection',request,'request')
const opened = submit(initial)
const id = opened.result.record!.id
const decision = {id,decision:'approve',reason:'Private reply'}
const approve = (state:ChmsState) => applyCommand(state,modules,reviewer,'people.reviewCorrection',decision,'approve')
const read = (state:ChmsState) => applyCommand(state,modules,member,'people.readCorrection',{id},'read')
const person = (state:ChmsState) => state.collections.people.find(row => row.id === 'p249')!
const personal = (state:ChmsState) => projectState(state,modules,member)
const desk = (state:ChmsState) => projectState(state,modules,reviewer).collections.corrections
const save = (state:ChmsState,fields:Record<string,unknown>) =>
  applyCommand(state,modules,admin,'people.savePerson',{id:'p249',...fields},'save-'+state.revision).state

test('a decision belongs to its original requester only and read status is durable per correction',() => {
  assert.equal(desk(opened.state)[0].reviewer,true)
  const approved = approve(opened.state)
  const own = personal(approved.state)
  assert.equal(person(own).baptismalName,'Anna')
  const [entry] = portalSummary(own,member).corrections
  assert.equal(entry.responseUnread,true)
  assert.equal(entry.reviewReason,decision.reason)
  assert.equal(entry.before,undefined)
  assert.equal(entry.householdId,undefined)
  for (const other of [demoContext('treasurer'),demoContext('maintenance'),
    {...member,actorId:'test:child',personId:'p249'}, {...member,personId:'p249'}]) {
    const view = projectState(approved.state,modules,other)
    assert.equal(view.collections.corrections.length,0)
    assert.doesNotMatch(JSON.stringify(view),/Private requester detail|Private reply/)
    assert.throws(() => applyCommand(approved.state,modules,other,'people.readCorrection',{id},'other'),{status:403})
  }
  const next = read(approved.state)
  assert.equal(personal(next.state).collections.corrections[0].responseUnread,false)
  assert.equal(read(next.state).state.revision,next.state.revision)
  assert.equal(approve(next.state).result.record?.responseUnread,false)
  assert.equal(submit(next.state).result.record?.status,'approved')
  assert.throws(() => applyCommand(next.state,modules,admin,'people.reviewCorrection',decision,'other'),{status:409})
})

test('moves end projected access, response and audit access, including after returning to the same home',() => {
  const finished = read(approve(opened.state).state)
  const moved = save(finished.state,{householdId:'h010'})
  for (const state of [moved, save(moved,{householdId:'h009'})]) {
    const projection = personal(state)
    assert.equal(projection.collections.corrections.length,0)
    assert.ok(!projection.audit.some(row => row.recordIds.includes(id)))
    assert.doesNotMatch(JSON.stringify(desk(state)),/Private requester detail|Private reply|p249|p009|h009/)
    for (const replay of [submit,approve,read]) assert.throws(() => replay(state),{status:403})
  }
  const pending = save(opened.state,{householdId:'h010'})
  assert.equal(desk(pending)[0].restricted,true)
  assert.throws(() => approve(pending),{status:409})
  const closed = applyCommand(pending,modules,reviewer,'people.reviewCorrection',{id,decision:'reject',closeRestricted:true},'close')
  assert.equal(person(closed.state).baptismalName,person(initial).baptismalName)
  assert.equal(closed.result.record?.status,'rejected')
  assert.doesNotMatch(JSON.stringify(closed.result),/Private requester detail|Private reply|p249/)
})

test('legacy requests require an unambiguous actor, active roster in both directions and the original household',() => {
  const legacy = structuredClone(opened.state)
  const old = legacy.collections.corrections[0]
  for (const key of ['requesterPersonId','requesterHouseholdId','requesterRole','origin','profileVersion']) delete old[key]
  assert.equal(personal(legacy).collections.corrections.length,1)
  assert.equal(approve(legacy).result.record?.status,'approved')
  const changes = [
    (s:ChmsState) => { delete s.collections.corrections[0].householdId },
    (s:ChmsState) => { s.collections.corrections[0].requestedBy = 'unknown' },
    (s:ChmsState) => { s.collections.corrections[0].requesterPersonId = 'p010' },
    (s:ChmsState) => { s.collections.corrections[0].requesterActorId = 'mismatch' },
    (s:ChmsState) => { person(s).householdId = 'h010' },
    (s:ChmsState) => { person(s).status = 'transferred' },
    (s:ChmsState) => { s.collections.people.find(p => p.id === 'p009')!.status = 'inactive' },
    (s:ChmsState) => { s.collections.households.find(h => h.id === 'h009')!.status = 'inactive' },
    ...['p009','p249'].map(id => (s:ChmsState) => {
      const home = s.collections.households.find(h => h.id === 'h009')!
      home.memberIds = home.memberIds.filter((key:string) => key !== id)
    }),
  ]
  for (const change of changes) for (const source of [legacy,opened.state]) {
    const invalid = structuredClone(source)
    change(invalid)
    assert.equal(personal(invalid).collections.corrections.length,0)
    assert.throws(() => approve(invalid),{status:409})
    assert.throws(() => submit(invalid),{status:403})
    assert.equal(desk(invalid)[0].restricted,true)
  }
})

test('the office can submit for another profile, but self-review and a personal request outside the household are refused',() => {
  const input = {personId:'p011',changes:{address:'Office demo address'},reason:'Updated'}
  const run = applyCommand(initial,modules,reviewer,'people.requestCorrection',input,'office-request')
  assert.equal(desk(run.state)[0].reviewer,false)
  assert.throws(() => applyCommand(initial,modules,reviewer,'people.requestCorrection',{...input,scope:'family'},'family'),{status:403})
  assert.throws(() => approve(run.state),{status:403})
  const other = {...admin,actorId:'second-account',personId:reviewer.personId,householdId:reviewer.householdId}
  assert.throws(() => applyCommand(run.state,modules,other,'people.reviewCorrection',decision,'self'),{status:403})
  const reviewed = applyCommand(run.state,modules,admin,'people.reviewCorrection',decision,'staff')
  assert.equal(desk(reviewed.state)[0].responseUnread,false)
  assert.equal(portalSummary(projectState(reviewed.state,modules,reviewer),reviewer).corrections.length,0)
})

test('profile checkpoints keep simultaneous corrections separate and block a changed or restored value',() => {
  const address = save(opened.state,{address:'Updated independently'})
  assert.equal(profileVersion(person(address)),1)
  assert.throws(() => applyCommand(address,modules,member,'people.requestCorrection',request,'stale'),{status:409})
  assert.throws(() => applyCommand(address,modules,reviewer,'people.reviewCorrection',{...decision,expectedProfileVersion:0},'old'),{status:409})
  assert.equal(person(approve(address).state).address,'Updated independently')
  const edited = save(opened.state,{baptismalName:'Christine'})
  for (const stale of [edited,save(edited,{baptismalName:person(initial).baptismalName})]) {
    assert.equal(desk(stale)[0].stale,true)
    assert.throws(() => approve(stale),{status:409})
    const refused = applyCommand(stale,modules,reviewer,'people.reviewCorrection',{...decision,decision:'reject'},'reject')
    assert.equal(personal(refused.state).collections.corrections[0].responseUnread,true)
    assert.equal(person(refused.state).baptismalName,person(stale).baptismalName)
  }
})

test('a mismatched correction created before a move never becomes visible when the subject moves in',() => {
  const state = structuredClone(initial)
  state.collections.corrections.push({...opened.state.collections.corrections[0], personId:'p011'})
  assert.equal(personal(state).collections.corrections.length,0)
  const joined = save(state,{id:'p011',householdId:member.householdId})
  assert.equal(personal(joined).collections.corrections.length,0)
  assert.equal(desk(joined)[0].restricted,true)
  assert.throws(() => approve(joined),{status:409})
})
