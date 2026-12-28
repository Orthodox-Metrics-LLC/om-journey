import assert from 'node:assert/strict'
import test from 'node:test'
import { readRemembrance } from '../server/heritage'
import { browserProjection } from '../server/reference-access'
import { applyCommand, ChmsError, createState, demoContext, projectState, type ChmsState } from '../src/chms/core'
import { peopleModule } from '../src/chms/modules/people'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { memorialApplicants } from '../src/chms/heritage/remembrance'
import { memorialSubject, scheduledVisits } from '../src/chms/heritage/scheduled-visits'
import { hasClergyBurialLink, referenceSubjectHints } from '../src/chms/heritage/reference-identity'

const modules = [peopleModule, orthodoxModule]
const priest = demoContext('priest'), secretary = demoContext('secretary')
const fixture = () => createState(modules)
const person = (state:ChmsState, id:string) => state.collections.people.find(row => row.id === id)!
const view = (state:ChmsState, context = priest) => browserProjection(projectState(state,modules,context))
const command = (state:ChmsState, action:string, payload:Record<string,unknown>, context = secretary) =>
  applyCommand(state,modules,context,'orthodox.'+action,payload,'heritage-identity-'+state.revision)
const memorial = {type:'memorial', personId:'p009', expectedHouseholdId:'h009', departedPersonId:'p129', names:['Irene'], requestedDate:'2026-11-08'}

test('clergy choices distinguish same-name adults and children using permitted household hints only', () => {
  const state = view(fixture())
  const hints = referenceSubjectHints(state,priest)
  assert.equal(hints.get('p163'),'Born 1981')
  assert.equal(hints.get('p283'),'Child of Nicholas · Born 2015')
  assert.ok(!hints.has('p043'))
  assert.doesNotMatch(JSON.stringify([...hints]), /@|555-|1981-08-10|2015-\d\d-\d\d/)
  for (const role of ['administrator','secretary','parishioner'] as const) {
    assert.equal(referenceSubjectHints(state,demoContext(role)).size,0)
  }
  assert.equal(referenceSubjectHints(state,{...priest,tenantId:'different'}).size,0)
  state.collections.relationships = []
  person(state,'p163').birthDate = person(state,'p283').birthDate
  const ambiguous = referenceSubjectHints(state,priest)
  assert.match(ambiguous.get('p283')!,/p283$/)
  assert.match(ambiguous.get('p163')!,/p163$/)
  person(state,'p283').projection = 'directory'
  assert.ok(!referenceSubjectHints(state,priest).has('p163'))
})

test('a private burial link is not a verified funeral match or a cemetery location', () => {
  const before = fixture()
  const posted = command(before,'linkReference',{personId:'p215',type:'burial',visibleToFamily:false,
    recordSystem:'OM Records',externalId:'FICTIONAL-STAFF-215',authorizationReason:'Reviewed the fictional source.'},priest)
  const linked = view(posted.state)
  assert.ok(hasClergyBurialLink(linked,priest,person(linked,'p215')))
  assert.doesNotMatch(JSON.stringify(linked.collections.sacramentalReferences),/FICTIONAL-STAFF-215/)
  const entry = readRemembrance(view(posted.state),priest).entries.find(row => row.personId === 'p215')!
  assert.equal(entry.grave,null)
  assert.deepEqual(entry.register,{status:'unavailable'})
  assert.ok(!hasClergyBurialLink(linked,priest,person(linked,'p043')))
  for (const context of [secretary,demoContext(),demoContext('parishioner')]) {
    assert.ok(!hasClergyBurialLink(linked,context,person(linked,'p215')))
    assert.ok(!view(posted.state,context).collections.sacramentalReferences.some(row => row.id === posted.result.record!.id))
  }
  const revoked = command(posted.state,'revokeReference',{id:posted.result.record!.id,reason:'Recheck identity.'},priest)
  assert.ok(!hasClergyBurialLink(view(revoked.state),priest,person(revoked.state,'p215')))
})

test('inactive applicants and incomplete rosters cannot receive memorials or create a cemetery handoff', () => {
  const state = fixture()
  const candidates = (id:string) => memorialApplicants(state,person(state,id)).map(row => row.id)
  assert.deepEqual(candidates('p215'),[])
  assert.deepEqual(candidates('p129'),['p009'])
  assert.deepEqual(candidates('p172'),['p052']) // current visitor
  for (const extra of [{}, {departedPersonId:'p215'}]) {
    assert.throws(() => command(state,'submitRequest',{type:'memorial',personId:'p095',expectedHouseholdId:'h095',names:['Nadia'],requestedDate:'2026-11-08',...extra}), /active household/)
  }
  const home = state.collections.households.find(row => row.id === 'h009')!
  for (const roster of [['p129'],['p009'],[],null,'p009']) {
    home.memberIds = roster
    assert.deepEqual(candidates('p129'),[])
    assert.throws(() => command(state,'submitRequest',memorial),ChmsError)
  }
  home.memberIds = ['p129','p009']
  home.status = 'inactive'
  assert.deepEqual(candidates('p129'),[])
  assert.throws(() => command(state,'submitRequest',memorial),ChmsError)
})

test('losing eligibility prevents a stale decision, family question, new connection or visit stop without deleting history', () => {
  const change = (state:ChmsState) => { person(state,'p009').status = 'inactive' }
  const submit = command(fixture(),'submitRequest',memorial)
  const row = submit.result.record!
  const decision = {id:row.id,expectedHistoryLength:row.history.length,notes:'Office review'}
  const approve = {...decision,decision:'approve',scheduleDate:memorial.requestedDate}
  const scheduled = command(submit.state,'reviewRequest',approve,priest)
  change(submit.state)
  assert.throws(() => command(submit.state,'reviewRequest',approve,priest),/no longer receive/)
  assert.throws(() => command(submit.state,'reviewRequest',{...decision,decision:'request_information',question:'Confirm this date?'}),/no longer receive/)
  const pending = submit.state.collections.worshipRequests.find(value => value.id === row.id)!
  assert.equal(pending.status,'submitted')
  assert.equal(pending.history.length,decision.expectedHistoryLength)
  change(scheduled.state)
  assert.equal(memorialSubject(scheduled.state,secretary)(scheduled.result.record!),undefined)
  const visits = scheduledVisits(scheduled.state,secretary,memorial.requestedDate,readRemembrance(view(scheduled.state,secretary),secretary).entries)
  assert.equal(visits.stops.length,0)
  assert.ok(visits.unresolved.some(item => item.request.id === row.id))
  const {departedPersonId,expectedHouseholdId,...unlinked} = memorial
  assert.equal(expectedHouseholdId,demoContext('parishioner').householdId)
  const received = command(fixture(),'submitRequest',unlinked,demoContext('parishioner'))
  change(received.state)
  assert.throws(() => command(received.state,'connectMemorial',{id:received.result.record!.id,departedPersonId,expectedDate:memorial.requestedDate,expectedHistoryLength:received.result.record!.history.length}),/current adult/)
})
