import assert from 'node:assert/strict'
import test from 'node:test'
import { CHMS_MODULES as modules } from '../src/chms/registry.ts'
import {
  applyCommand, can, ChmsError, createState, demoContext, projectState, ROLE_IDS,
  type ChmsContext, type ChmsRow, type ChmsState,
} from '../src/chms/core.ts'
import { assignmentReview, ministriesCsv, ministriesProjection } from '../src/chms/modules/ministries.ts'
import { personalScheduleFile } from '../src/chms/calendar-export/calendar.ts'
import { currentDuties } from '../src/chms/member/member-week.ts'
import { portalSummary } from '../src/chms/modules/portal.ts'
import { coverage, ministryDesk } from '../src/chms/ministries/desk.ts'
import { awaitingReplacement, personalCoverUpdate, sameDuty } from '../src/chms/ministries/service.ts'

const leader = demoContext('ministry_leader')
const member = demoContext('parishioner')
const replacementMember = { ...member, personId:'p001', householdId:'h001', actorId:'fictional-substitute' }
const view = (state: ChmsState, context = member) => projectState(state, modules, context)
const respond = (state: ChmsState, context: ChmsContext, response: string, id = 'as001', nominee = '') =>
  applyCommand(state, modules, context, 'ministries.respond', {
    id, response, ...assignmentReview(own(state,id)), ...(nominee ? { substitutePersonId: nominee } : {}),
  }, 'respond-' + state.revision)
const own = (state: ChmsState, id = 'as001') => state.collections.assignments.find(row => row.id === id)!
const privateLinks = ['substitutePersonId','replacementAssignmentId','replacesAssignmentId']
function safe(row: ChmsRow) {
  assert.ok(row)
  for (const key of privateLinks) assert.ok(!Object.hasOwn(row,key), key + ' should be private')
}
function scenario() {
  const initial = createState(modules)
  initial.collections.people.find(row => row.id === 'p001')!.directoryVisible = false
  // A replacement in an existing series inherits the original volunteer's first ID.
  own(initial).seriesId = 'as001'
  const accepted = respond(initial,member,'accept')
  const requested = respond(accepted.state,member,'substitute','as001','p001')
  const approved = respond(requested.state,leader,'approve_substitute')
  const original = own(approved.state), replacement = own(approved.state,original.replacementAssignmentId)
  return {accepted,requested,approved,original,replacement}
}

test('substitute nominations, responses and linked series stay inside current ministry management', () => {
  const {requested,approved,original,replacement} = scenario()
  safe(requested.result.record!)
  safe(own(view(requested.state)))
  const mine = view(approved.state)
  assert.ok(!mine.collections.people.some(row => row.id === 'p001'))
  assert.ok(!mine.collections.assignments.some(row => row.id === replacement.id))
  safe(own(mine))
  safe(portalSummary(approved.state,member).assignments.find(row => row.id === original.id)!)
  safe(ministryDesk(approved.state,member).duties.find(item => item.row.id === original.id)!.row)
  for (const role of ROLE_IDS) {
    const context = {...demoContext(role), personId: member.personId, householdId: member.householdId}
    if (can(context,'ministries.manage')) continue
    const data = ministriesProjection(approved.state,context)
    safe(data.assignments!.find(row => row.id === original.id)!)
    assert.doesNotMatch(JSON.stringify(data.assignments),new RegExp('p001|' + replacement.id))
    assert.doesNotMatch(ministriesCsv(approved.state,context),new RegExp('p001|' + replacement.id))
  }
  const substitute = own(view(approved.state,replacementMember),replacement.id)
  safe(substitute)
  assert.ok(!substitute.seriesId)
  const answered = respond(approved.state,replacementMember,'accept',replacement.id)
  safe(answered.result.record!)
  assert.doesNotMatch(JSON.stringify(answered.result),/p009|as001/)
  const manager = view(answered.state,leader)
  assert.equal(own(manager).substitutePersonId,'p001')
  assert.equal(own(manager,replacement.id).status,'accepted')
  assert.ok(sameDuty(own(manager),own(manager,replacement.id)))
  assert.ok(!sameDuty(own(manager),{...own(manager,replacement.id),date:'2026-12-01'}))
  assert.ok(ministriesCsv(manager,leader).includes(replacement.id))
})

test('a historical receipt and activity cannot bypass a role, leader, or event visibility change', () => {
  const {requested,approved,replacement} = scenario()
  const source:ChmsState = JSON.parse(JSON.stringify(approved.state))
  const requestKey = 'respond-' + (requested.state.revision - 1)
  const old = source.receipts[requestKey]
  old.result = { ...old.result, record:own(source), ids:['as001',replacement.id], message:'Legacy nominee p001', extra:'p001' }
  const event = source.audit.find(row => row.actorId === member.actorId && row.at && row.id === 'audit-' + requested.state.revision)!
  event.summary = old.result.message
  event.recordIds = ['as001',replacement.id]
  const replay = applyCommand(source,modules,member,old.action,JSON.parse(old.fingerprint),requestKey)
  assert.equal(replay.state,source)
  safe(replay.result.record!)
  assert.deepEqual(replay.result.ids,['as001'])
  assert.doesNotMatch(JSON.stringify([replay.result,view(source).audit]),new RegExp('p001|' + replacement.id))
  assert.equal(event.summary,'Legacy nominee p001')
  const managerKey = 'respond-' + requested.state.revision
  const again = (context:ChmsContext) => applyCommand(source,modules,context,'ministries.respond',{id:'as001',response:'approve_substitute',...assignmentReview(own(requested.state))},managerKey)
  assert.deepEqual(again(leader).result.ids,['as001',replacement.id])
  assert.equal(again(leader).result.record!.substitutePersonId,'p001')
  const former = { ...member, actorId:leader.actorId }
  assert.doesNotMatch(JSON.stringify([again(former).result,view(source,former).audit]),new RegExp('p001|' + replacement.id))
  source.collections.ministries.find(row => row.id === 'm001')!.leaderPersonId = 'p001'
  const forbidden = (error:unknown) => error instanceof ChmsError && error.status === 403
  assert.throws(() => again(leader), forbidden)
  assert.ok(!view(source,leader).audit.some(row => row.recordIds.includes(replacement.id)))
  const liturgy = source.collections.events.find(row => row.id === 'e001')!
  liturgy.visibility = 'private'
  assert.throws(() => applyCommand(source,modules,member,old.action,JSON.parse(old.fingerprint),requestKey),forbidden)
  assert.ok(!view(source).audit.some(row => row.recordIds.includes('as001')))
})

test('cover requests remain visible until a decision with no tentative dates in the personal calendar', () => {
  const {accepted,requested,approved,replacement} = scenario()
  const schedule = (state:ChmsState) => personalScheduleFile(view(state),member)?.content ?? ''
  const update = (state:ChmsState) => {
    const mine = view(state)
    const duties = currentDuties(portalSummary(mine,member),mine.collections.events,mine.settings.timezone,true)
    const duty = duties.find(({row}) => row.id === 'as001')
    assert.equal(duty?.event.title,'Divine Liturgy')
    assert.equal(duty?.row.date,'2026-11-08')
    return personalCoverUpdate(duty!.row)
  }
  assert.match(schedule(accepted.state),/SUMMARY:Divine Liturgy/)
  assert.equal(update(accepted.state),null)
  assert.doesNotMatch(schedule(requested.state),/SUMMARY:Divine Liturgy/)
  assert.match(update(requested.state)!.detail,/still scheduled/)
  const kept = respond(requested.state,leader,'reject_substitute')
  assert.equal(update(kept.state)?.title,'Original assignment kept')
  assert.match(schedule(kept.state),/SUMMARY:Divine Liturgy/)
  const pending = respond(createState(modules),member,'substitute')
  assert.match(update(pending.state)!.detail,/invitation is still open/)
  const pendingKept = respond(pending.state,leader,'reject_substitute')
  assert.match(update(pendingKept.state)!.detail,/invitation is still open/)
  assert.doesNotMatch(schedule(pendingKept.state),/SUMMARY:Divine Liturgy/)
  assert.doesNotMatch(schedule(approved.state),/SUMMARY:Divine Liturgy/)
  assert.equal(update(approved.state)?.title,'Duty reassigned')
  const desk = (state: ChmsState) => coverage(ministryDesk(view(state,leader),leader).duties,'week')
  assert.equal(desk(requested.state).gaps,1)
  assert.equal(desk(approved.state).confirmed,0)
  assert.equal(desk(approved.state).active.filter(({row}) => awaitingReplacement(row)).length,1)
  const answer = respond(approved.state,replacementMember,'accept',replacement.id)
  assert.equal(desk(answer.state).confirmed,1)
  assert.equal(desk(answer.state).active.filter(({row}) => awaitingReplacement(row)).length,0)
  assert.deepEqual(update(answer.state),update(approved.state))
  const decline = respond(approved.state,replacementMember,'decline',replacement.id)
  assert.equal(desk(decline.state).gaps,1)
  assert.deepEqual(update(decline.state),update(approved.state))
})
