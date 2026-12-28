import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createChmsService } from '../server/chms-api.ts'
import { applyCommand, ChmsError, createState, demoContext, projectState, type ChmsState } from '../src/chms/core.ts'
import { CHMS_MODULES } from '../src/chms/registry.ts'
import { assignmentReview, canRecruitForEvent, ministriesCsv, type MinistryOpening } from '../src/chms/modules/ministries.ts'
import { portalApplicationPayload } from '../src/chms/modules/portal.ts'

const modules = CHMS_MODULES.filter(module => ['people','ministries','events','portal'].includes(module.id))
const leader = demoContext('ministry_leader'), member = demoContext('parishioner')
const newcomer = demoContext('maintenance'), other = demoContext('operations'), office = demoContext()
const publicRole = { ministryId:'m001', eventId:'e016', roleLabel:'Alto', needed:1, description:'Arrive at 9:30 AM. Beginners welcome.' }
const fixture = () => createState(modules)
const run = (state:ChmsState, action:string, payload:Record<string,unknown>, actor = leader, commandId = 'role-' + state.revision) => {
  const review = action === 'respond' ? assignmentReview(state.collections.assignments.find(row => row.id === payload.id)!) : {}
  return applyCommand(state, modules, actor, 'ministries.' + action, {...review,...payload}, commandId)
}
const view = (state:ChmsState, actor = member) => projectState(state, modules, actor)
const group = (state:ChmsState) => state.collections.ministries.find(row => row.id === 'm001')!
const service = (state:ChmsState) => state.collections.events.find(row => row.id === publicRole.eventId)!
const openings = (state:ChmsState, actor = member): MinistryOpening[] => group(view(state, actor)).openings
const open = (state = fixture(), changes: Record<string,unknown> = {}) =>
  run(state, 'openRole', {...publicRole, ...changes})
const offer = (state:ChmsState, openingId:string, actor = newcomer) => run(state, 'apply', {
  ministryId:'m001', personId:actor.personId, openingId, availability:'My private offer for this Thursday.',
}, actor)
const approve = (state:ChmsState, id:string) => run(state,'reviewApplication',{id,decision:'approve'})
const decline = (state:ChmsState, id:string) => run(state,'reviewApplication',{id,decision:'decline'})
const close = (state:ChmsState, openingId:string) => run(state,'closeRole',{ministryId:'m001',openingId})
function rejects(act:()=>unknown, status?:number) {
  assert.throws(act,(error:unknown) => error instanceof ChmsError && (!status || error.status === status))
}

test('legacy groups project safely and the dated public listing never includes team notes, documents or identities', () => {
  const state = fixture()
  delete group(state).openings
  assert.deepEqual(openings(state), [])
  const saved = run(state, 'update', {id:'m001', announcement:'Team-only instructions',
    documentReferences:[{label:'Choir-only PDF', reference:'TEAM/Aria'}]}, leader, 'team-update')
  const posted = open(saved.state)
  const id = posted.result.openingId
  assert.equal(posted.result.record!.openings[0].id,id)
  Object.assign(group(posted.state).openings[0], { personId:'p055', extra:'Never project', announcement:'Hidden note' })
  const outsider = view(posted.state, newcomer)
  assert.deepEqual(group(outsider).openings, [{
    id,eventId:'e016',roleLabel:'Alto',needed:1,description:publicRole.description,status:'open',
    available:true,pending:0,confirmed:0,cover:0,remaining:1,
  }])
  assert.doesNotMatch(JSON.stringify(outsider), /Team-only|Choir-only|TEAM\/Aria|Never project|Hidden note/)
  assert.doesNotMatch(ministriesCsv(posted.state, newcomer), /Team-only|TEAM\/Aria|Never project/)
  for (const actor of [member,leader,office,demoContext('priest')]) {
    const team = group(view(posted.state, actor))
    assert.equal(team.announcement,'Team-only instructions')
    assert.equal(team.documentReferences[0].reference,'TEAM/Aria')
  }
  for (const change of ['roster','person']) {
    const stale = structuredClone(posted.state)
    const row = change === 'roster' ? stale.collections.volunteers.find(v => v.personId === member.personId) :
      stale.collections.people.find(p => p.id === member.personId)
    row!.status = 'inactive'
    assert.doesNotMatch(JSON.stringify(view(stale)),/Team-only|TEAM\/Aria/)
  }
})

test('posting and closing require active leadership or parish authority, current receipts honor revocation', () => {
  const update = { id:'m001', announcement:'Restricted rehearsal instructions' }
  const saved = run(fixture(), 'update', update, leader, 'note')
  const posted = run(saved.state, 'openRole', publicRole, leader, 'opening')
  const id = posted.result.openingId
  const applied = offer(posted.state, id)
  const approvePayload = {id:applied.result.record!.id, decision:'approve'}
  const reviewed = run(applied.state,'reviewApplication',approvePayload,leader,'review')
  for (const actor of [newcomer, member, demoContext('secretary')]) {
    rejects(() => run(saved.state,'openRole',publicRole,actor),403)
    rejects(() => run(posted.state,'closeRole',{ministryId:'m001',openingId:id},actor),403)
    rejects(() => run(applied.state,'reviewApplication',approvePayload,actor),403)
  }
  rejects(() => open(saved.state,{ministryId:'m002'}),403)
  rejects(() => run(posted.state,'closeRole',{ministryId:'m002',openingId:id},office),404)
  for (const change of ['reassigned','inactive','roster','group']) {
    const stale = structuredClone(reviewed.state)
    if (change === 'reassigned') group(stale).leaderPersonId = 'p001'
    if (change === 'inactive') stale.collections.people.find(p => p.id === leader.personId)!.status = 'inactive'
    if (change === 'roster') stale.collections.volunteers.find(v => v.personId === leader.personId)!.status = 'inactive'
    if (change === 'group') group(stale).status = 'inactive'
    rejects(() => open(stale, {roleLabel:'Tenor'}),403)
    rejects(() => close(stale,id),403)
    rejects(() => run(stale, 'update',update,leader,'note'),403)
    rejects(() => run(stale, 'openRole',publicRole,leader,'opening'),403)
    rejects(() => run(stale, 'reviewApplication',approvePayload,leader,'review'),403)
    const projected = view(stale, leader)
    assert.equal(projected.collections.ministries.length,0)
    assert.equal(projected.collections.ministryApplications.length,0)
    assert.ok(!projected.audit.some(entry => entry.recordIds.includes(approvePayload.id)))
    assert.doesNotMatch(JSON.stringify(projected), /Restricted rehearsal|My private offer/)
  }
})

test('public text, total count, immutable role and duplicate checks reject unsafe or ambiguous postings', () => {
  const state = fixture()
  for (const needed of [0,25,1.5,'2',null,false]) rejects(() => open(state,{needed}),400)
  for (const roleLabel of [' ', 'a'.repeat(81),'Reader\nAltos','Singers\r','Greeter\u2028speaker',{},['Reader']]) {
    rejects(() => open(state,{roleLabel}),400)
  }
  for (const unsafe of ['email@example.invalid', 'https://example.invalid', 'www.example.org', 'example.org/rsvp',
    'tel:1234', 'Call (212) 555-0115', '+1 212 555 0115','555.0115','２０２５５５０１７３','/\u200b/guest.example']) {
    rejects(() => open(state,{description:unsafe}),400)
    rejects(() => open(state,{roleLabel:unsafe}),400)
  }
  for (const changes of [{description:'d'.repeat(501)}, {personId:'p001'}, {announcement:'Team'}, {status:'closed'}, {id:'mine'}]) {
    rejects(() => open(state,changes),400)
  }
  const posted = open(state,{needed:24, roleLabel:'  Alto   voice ', description:'Meet 9:30–11:00 on 2026-11-12.\nRoom 201.'})
  assert.equal(openings(posted.state)[0].roleLabel, 'Alto voice')
  rejects(() => open(posted.state,{roleLabel:'  ALTO voice  '}),409)
  rejects(() => run(posted.state,'update',{id:'m001',openings:[]}),400)
  const closed = close(posted.state,posted.result.openingId)
  rejects(() => close(closed.state,posted.result.openingId),409)
  const reopened = open(closed.state,{roleLabel:'Alto voice'})
  assert.notEqual(reopened.result.openingId,posted.result.openingId)
  assert.equal(openings(reopened.state).length,1)
  assert.equal(openings(reopened.state,leader).length,2)
})

test('only future published public events allow postings, even for staff or a specifically invited leader', () => {
  for (const changes of [
    {visibility:'private',invitedPersonIds:[leader.personId]}, {visibility:'private'}, {visibility:'unlisted'},
    {isPublic:false}, {status:'draft'}, {status:'cancelled'}, {status:'scheduled'}, {start:'2026-11-04T15:00:00Z'},
    {start:'2026-11-04T14:00:00Z'}, {end:'2026-11-01T12:00:00Z'}, {start:'not-a-date'}, {tenantId:'elsewhere'},
  ]) {
    const state = fixture()
    Object.assign(service(state),changes)
    for (const actor of [leader,office]) rejects(() => run(state,'openRole',publicRole,actor))
  }
  const state = fixture()
  service(state).start = '2026-11-04T15:01:00Z'
  assert.equal(canRecruitForEvent(service(state)),true)
  assert.equal(openings(open(state).state)[0].available,true)
})

test('pending, confirmed and cover counts reserve one place through substitutions and ignore later recurring dates', () => {
  const live = {eventId:'e001', roleLabel:' CHOIR '}
  rejects(() => open(fixture(),live),409)
  const posted = open(fixture(), {...live, needed:3})
  const count = (state:ChmsState) => {
    const {pending,confirmed,cover,remaining} = openings(state)[0]
    return [pending,confirmed,cover,remaining]
  }
  assert.deepEqual(count(posted.state),[1,0,0,2])
  const more = run(posted.state,'assign',{ministryId:'m001',personId:'p001',eventId:'e001',date:'2026-11-08',
    roleLabel:'Choir',recurrence:'weekly',endDate:'2026-11-29'})
  assert.deepEqual(count(more.state),[2,0,0,1])
  const accepted = run(more.state,'respond',{id:'as001',response:'accept'},member)
  assert.deepEqual(count(accepted.state),[1,1,0,1])
  const cover = run(accepted.state,'respond',{id:'as001',response:'substitute'},member)
  assert.deepEqual(count(cover.state),[1,0,1,1])
  const replacement = run(cover.state,'respond',{id:'as001',response:'approve_substitute',substitutePersonId:'p003'})
  assert.deepEqual(count(replacement.state),[2,0,0,1])
  const declined = run(replacement.state,'respond',{id:replacement.result.record!.replacementAssignmentId,response:'decline'})
  assert.deepEqual(count(declined.state),[1,0,0,2])
  const cancelled = run(declined.state,'respond',{id:more.result.record!.id,response:'cancel'})
  assert.deepEqual(count(cancelled.state),[0,0,0,3])
})

test('a newcomer offers privately, joins only on approval and still needs to answer the invitation', () => {
  const posted = open()
  const payload = portalApplicationPayload(posted.state,newcomer,{
    personId:member.personId,ministryId:'m001',openingId:posted.result.openingId,availability:'Only this Thursday.',
  })
  assert.equal(payload.personId,newcomer.personId)
  assert.equal(payload.openingId,posted.result.openingId)
  const offered = run(posted.state,'apply',payload,newcomer,'my-offer')
  const id = offered.result.record!.id
  const roster = (state:ChmsState) => state.collections.volunteers.filter(v => v.ministryId === 'm001' && v.personId === newcomer.personId)
  assert.equal(roster(offered.state).length,0)
  assert.equal(openings(offered.state)[0].remaining,1)
  assert.equal(view(offered.state,member).collections.ministryApplications.length,0)
  assert.doesNotMatch(JSON.stringify(view(offered.state,other)),/Only this Thursday/)
  assert.doesNotMatch(ministriesCsv(offered.state,other),/Only this Thursday/)
  assert.equal(view(offered.state,leader).collections.ministryApplications[0].openingId,payload.openingId)
  rejects(() => run(offered.state,'apply',payload,newcomer),409)
  rejects(() => run(offered.state,'apply',payload,member),403)
  rejects(() => run(offered.state,'apply',payload,other,'my-offer'),409)
  rejects(() => run(offered.state,'apply',{...payload,openingId:''},newcomer),400)
  rejects(() => run(offered.state,'apply',{...payload,openingId:[]},newcomer),400)
  rejects(() => run(offered.state,'apply',{...payload,personId:other.personId, ministryId:'m002'},other),404)
  rejects(() => run(offered.state,'apply',{...payload,roleLabel:'Forged'},newcomer),400)
  const reviewed = approve(offered.state,id)
  const assignmentId = reviewed.result.record!.assignmentId
  assert.ok(assignmentId)
  assert.equal(roster(reviewed.state).length,1)
  assert.equal(roster(reviewed.state)[0].availability,'')
  assert.equal(reviewed.result.record!.serviceNote,payload.availability)
  assert.equal(reviewed.result.record!.availability,undefined)
  assert.doesNotMatch(JSON.stringify(view(reviewed.state,leader).collections.volunteers),/Only this Thursday/)
  const csv = ministriesCsv(reviewed.state,leader).split('\r\n')
  assert.match(csv[0],/"Service note"$/)
  assert.match(csv.find(line => line.includes('Only this Thursday'))!,/^"Application".*,"","","Only this Thursday\."$/)
  const mine = view(reviewed.state,newcomer)
  assert.equal(mine.collections.ministryApplications[0].assignmentId,assignmentId)
  const duty = mine.collections.assignments.find(row => row.id === assignmentId)!
  assert.deepEqual([duty.status,duty.date,duty.eventId,duty.roleLabel,duty.recurrence],['pending','2026-11-12','e016','Alto','none'])
  assert.equal(reviewed.state.revision,offered.state.revision+1)
  assert.equal(reviewed.state.collections.messages.length,0)
  assert.equal(openings(reviewed.state,newcomer)[0].remaining,0)
  assert.deepEqual(openings(reviewed.state,member),[])
  assert.deepEqual(openings(reviewed.state,other),[])
  rejects(() => approve(reviewed.state,id),409)
  rejects(() => offer(reviewed.state,posted.result.openingId,other),409)
  const confirmed = run(reviewed.state,'respond',{id:assignmentId,response:'accept'},newcomer)
  assert.equal(openings(confirmed.state,leader)[0].confirmed,1)
  const stale = structuredClone(confirmed.state)
  Object.assign(service(stale),{visibility:'private',invitedPersonIds:[],ministryIds:[]})
  assert.equal(openings(stale,newcomer).length,0)
  assert.equal(view(stale,newcomer).collections.ministryApplications[0].assignmentId,undefined)
  assert.ok(!view(stale,leader).audit.some(entry => entry.recordIds.includes(assignmentId)))
  const replay = run(stale,'apply',payload,newcomer,'my-offer')
  assert.equal(replay.result.record!.assignmentId,undefined)
})

test('current members can offer without replacing general availability or silently accepting dates', () => {
  const posted = open()
  const offered = offer(posted.state,posted.result.openingId,member)
  const application = offered.result.record!
  const existing = offered.state.collections.volunteers.find(row => row.personId === member.personId)!
  const approved = approve(offered.state,application.id)
  const roster = approved.state.collections.volunteers.filter(row => row.personId === member.personId)
  assert.deepEqual(roster,[existing])
  const assignment = approved.state.collections.assignments.find(row => row.id === approved.result.record!.assignmentId)!
  assert.equal(assignment.status,'pending')
  assert.equal(assignment.volunteerId,existing.id)
  const declined = run(approved.state,'respond',{id:assignment.id,response:'decline'},member)
  assert.equal(openings(declined.state)[0].remaining,1)
  rejects(() => offer(declined.state,posted.result.openingId,member),409)
  const unavailable = structuredClone(offered.state)
  unavailable.collections.volunteers.find(v => v.id === existing.id)!.status = 'inactive'
  rejects(() => approve(unavailable,application.id),409)
  const busyRole = open(fixture(),{eventId:'e001'})
  rejects(() => offer(busyRole.state,busyRole.result.openingId,member),409)
})

test('closing a listing preserves offers and permits decline but never moves applicants to its replacement', () => {
  const posted = open()
  const offered = offer(posted.state,posted.result.openingId)
  const closed = close(offered.state,posted.result.openingId)
  const reopened = open(closed.state)
  assert.equal(openings(closed.state,newcomer)[0].status,'closed')
  assert.equal(openings(closed.state,newcomer)[0].available,false)
  assert.equal(openings(closed.state,other).length,0)
  rejects(() => approve(reopened.state,offered.result.record!.id),409)
  rejects(() => offer(reopened.state,posted.result.openingId,other),409)
  const declined = decline(reopened.state,offered.result.record!.id)
  assert.equal(declined.result.record!.status,'declined')
  assert.equal(declined.state.collections.volunteers.length,posted.state.collections.volunteers.length)
  const next = offer(declined.state,reopened.result.openingId)
  assert.equal(next.result.record!.openingId,reopened.result.openingId)
})

test('approval checks availability, visibility, scheduled time and conflicts again without partial enrollment', () => {
  const posted = open()
  const offered = offer(posted.state,posted.result.openingId)
  const id = offered.result.record!.id
  const occupied = run(offered.state,'assign',{ministryId:'m001',personId:'p001',eventId:'e016',date:'2026-11-12',roleLabel:'Alto'})
  const clash = run(offered.state,'assign',{ministryId:'m002',personId:newcomer.personId,eventId:'e016',date:'2026-11-12',roleLabel:'Reader'},office)
  for (const changed of [clash.state,occupied.state]) {
    const before = structuredClone(changed)
    rejects(() => approve(changed,id),409)
    assert.deepEqual(changed,before)
    assert.equal(decline(changed,id).result.record!.status,'declined')
  }
  for (const changes of [
    {status:'cancelled'},{status:'draft'},{start:'2026-11-03T18:00:00Z'}, {start:'2026-11-12T22:00:00Z'},
    {visibility:'private',invitedPersonIds:[newcomer.personId,leader.personId]}, {visibility:'private'},
  ]) {
    const stale = structuredClone(offered.state)
    Object.assign(service(stale),changes)
    rejects(() => approve(stale,id))
    rejects(() => offer(stale,posted.result.openingId,other))
    assert.equal(openings(stale,other).length,0)
    assert.ok(!openings(stale,newcomer)[0]?.available)
    assert.equal(decline(stale,id).result.record!.status,'declined')
  }
  const ineligible = structuredClone(offered.state)
  ineligible.collections.people.find(row => row.id === newcomer.personId)!.status = 'inactive'
  rejects(() => approve(ineligible,id),409)
  assert.equal(decline(ineligible,id).result.record!.status,'declined')
})

test('separate dated offers and a general application do not overwrite one another', () => {
  const first = open(), second = open(first.state,{eventId:'e001'})
  const early = offer(second.state,first.result.openingId)
  const later = offer(early.state,second.result.openingId)
  const general = {ministryId:'m001',personId:newcomer.personId,availability:'Most Sundays.'}
  const joined = run(later.state,'apply',general,newcomer)
  rejects(() => run(joined.state,'apply',general,newcomer),409)
  const enrolled = approve(joined.state,joined.result.record!.id)
  assert.equal(enrolled.result.record!.assignmentId,undefined)
  const one = approve(enrolled.state,early.result.record!.id)
  const two = approve(one.state,later.result.record!.id)
  assert.notEqual(one.result.record!.assignmentId,two.result.record!.assignmentId)
  const roster = two.state.collections.volunteers.filter(v => v.personId === newcomer.personId && v.ministryId === 'm001')
  assert.equal(roster.length,1)
  assert.equal(roster[0].availability,'Most Sundays.')
})

test('reviewing the dated offer first leaves room for regular availability and protects a later edit', () => {
  const posted = open()
  const one = offer(posted.state,posted.result.openingId)
  const pending = run(one.state,'apply',{ministryId:'m001',personId:newcomer.personId,availability:'Most Sundays.'},newcomer)
  const legacy = pending.state.collections.ministryApplications.find(row => row.openingId)!
  legacy.availability = legacy.serviceNote
  delete legacy.serviceNote
  const first = approve(pending.state,legacy.id)
  const application = view(first.state,newcomer).collections.ministryApplications.find(row => row.openingId)!
  assert.equal(application.serviceNote,'My private offer for this Thursday.')
  assert.equal(application.availability,undefined)
  const roster = (state:ChmsState) => state.collections.volunteers.filter(v => v.ministryId === 'm001' && v.personId === newcomer.personId)
  assert.equal(roster(first.state)[0].availability,'')
  const regular = approve(first.state,pending.result.record!.id)
  assert.equal(roster(regular.state).length,1)
  assert.equal(roster(regular.state)[0].availability,'Most Sundays.')
  assert.equal(regular.state.collections.assignments.length,first.state.collections.assignments.length)
  const edited = run(first.state,'availability',{id:roster(first.state)[0].id,availability:'Tuesdays.'},newcomer)
  rejects(() => approve(edited.state,pending.result.record!.id),409)
  const closed = decline(edited.state,pending.result.record!.id)
  assert.equal(roster(closed.state)[0].availability,'Tuesdays.')
})

test('serialized API approvals for the last position persist one invitation, including after restart and retry', async () => {
  const directory = await mkdtemp(path.join(tmpdir(),'chms-openings-'))
  const options = {storagePath:path.join(directory,'fictional.json'), modules}
  try {
    const api = createChmsService(options)
    const posted = await api.execute(leader,'ministries.openRole',publicRole,'post')
    const openingId = posted.result.openingId
    const applicants = await Promise.all([newcomer,other].map((actor,index) => api.execute(actor,'ministries.apply',{
      ministryId:'m001',personId:actor.personId,openingId,availability:'Thursday after work.',
    },'offer-'+index)))
    const decisions = applicants.map(({result}) => ({id:result.record!.id,decision:'approve'}))
    const results = await Promise.allSettled(decisions.map((payload,index) =>
      api.execute(leader,'ministries.reviewApplication',payload,'review-'+index)))
    const winner = results.findIndex(r => r.status === 'fulfilled'), loser = results.findIndex(r => r.status === 'rejected')
    assert.ok(winner >= 0 && loser >= 0)
    const rejected = results[loser] as PromiseRejectedResult
    assert.equal(rejected.reason.status,409)
    const saved = (results[winner] as PromiseFulfilledResult<Awaited<ReturnType<typeof api.execute>>>).value
    const resumed = createChmsService(options)
    const replay = await resumed.execute(leader,'ministries.reviewApplication',decisions[winner],'review-'+winner)
    assert.ok(saved.result.record!.assignmentId)
    assert.equal(replay.result.record!.assignmentId,saved.result.record!.assignmentId)
    assert.equal(replay.state.revision,saved.state.revision)
    assert.equal(replay.state.collections.assignments.filter(r => r.eventId === 'e016' && r.roleLabel === 'Alto').length,1)
    assert.equal(replay.state.collections.volunteers.filter(r => r.ministryId === 'm001').length,6)
    const unresolved = replay.state.collections.ministryApplications.find(r => r.id === decisions[loser].id)!
    assert.equal(unresolved.status,'pending')
    const resolved = await resumed.execute(leader,'ministries.reviewApplication',{id:unresolved.id,decision:'decline'},'resolve')
    assert.equal(resolved.result.record!.status,'declined')
  } finally {
    await rm(directory,{recursive:true,force:true})
  }
})

test('an edited end time blocks a stale post, offer and approval without changing the volunteer roster', () => {
  const state = fixture()
  const times = {expectedStart:service(state).start,expectedEnd:service(state).end}
  const posted = open(state,times)
  const offered = offer(posted.state,posted.result.openingId)
  const edited = offered.state
  service(edited).end = new Date(Date.parse(times.expectedEnd) + 3600000).toISOString()
  assert.equal(openings(edited).length,0)
  rejects(() => open(edited,{...times,roleLabel:'Reader'}),409)
  rejects(() => offer(edited,posted.result.openingId,other),409)
  rejects(() => approve(edited,offered.result.record!.id),409)
  assert.equal(edited.collections.volunteers.length,state.collections.volunteers.length)
  assert.equal(edited.collections.assignments.length,state.collections.assignments.length)
})
