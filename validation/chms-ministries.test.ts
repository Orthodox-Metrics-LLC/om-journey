import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { applyCommand, ChmsError, createState, demoContext, makeRow, projectState, ROLE_IDS } from '../src/chms/core.ts'
import type { ChmsContext, ChmsRow, ChmsState, DomainModule } from '../src/chms/core.ts'
import { assignmentDates, assignmentReview, ministriesCsv, ministriesModule, ministriesProjection, ministryEventDate } from '../src/chms/modules/ministries.ts'

// All test data is isolated. The service import loads shared dependencies, but its
// configured fixture modules never use or mutate production seed/runtime storage.
function fixture(): ChmsState {
  const state = createState([ministriesModule])
  state.collections.people = Array.from({ length: 70 }, (_, index) => makeRow(`p${String(index + 1).padStart(3, '0')}`, { firstName: 'Fictional', lastName: `Person ${index + 1}`, status: [19, 37, 38, 43, 57].includes(index + 1) ? 'inactive' : 'active' }))
  state.collections.events = Array.from({ length: 25 }, (_, index) => {
    const id = `e${String(index + 1).padStart(3, '0')}`, assignment = state.collections.assignments.find(row => row.eventId === id)!
    return makeRow(id, { title: index === 0 ? 'Divine Liturgy' : `Shared event ${index + 1}`, date: assignment.date, status: 'published', visibility: 'public' })
  })
  state.collections.events.push(makeRow('e900', { title: 'Today service', date: '2026-11-04', status: 'published', visibility: 'public' }), makeRow('e901', { title: 'Second service', date: '2026-11-15', status: 'published', visibility: 'public' }))
  return state
}
let sequence = 0
function command(state: ChmsState, action: string, payload: Record<string, any>, role: ChmsContext['role'] = 'administrator', commandId = `ministries-test-${++sequence}`) {
  const review = action === 'ministries.respond' || action === 'ministries.attendance'
    ? assignmentReview(assignment(state, payload.id ?? payload.assignmentId)) : {}
  return applyCommand(state, [ministriesModule], demoContext(role), action, { ...review, ...payload }, commandId)
}
function rejects(fn: () => unknown, status: number) { assert.throws(fn, (error: unknown) => error instanceof ChmsError && error.status === status) }
function assignment(state: ChmsState, id: string): ChmsRow { return state.collections.assignments.find(row => row.id === id)! }
function selfAssignment(state: ChmsState): ChmsRow { return state.collections.assignments.find(row => row.personId === 'p009' && row.eventId === 'e001')! }
const schedule = { ministryId: 'm001', personId: 'p002', eventId: 'e001', date: '2026-11-08', roleLabel: 'Choir response', recurrence: 'none', endDate: '' }

test('seed is exactly 12 Orthodox ministries and 60 stable person-linked volunteer records', () => {
  const state = fixture()
  assert.equal(state.collections.ministries.length, 12); assert.equal(state.collections.volunteers.length, 60)
  assert.deepEqual(state.collections.ministries.map(row => row.id), Array.from({ length: 12 }, (_, index) => `m${String(index + 1).padStart(3, '0')}`))
  assert.deepEqual(state.collections.volunteers.map(row => row.personId), Array.from({ length: 60 }, (_, index) => `p${String(index + 1).padStart(3, '0')}`))
  assert.equal(state.collections.ministries[0].leaderPersonId, 'p006')
  for (const ministry of state.collections.ministries) { const roster = state.collections.volunteers.filter(row => row.ministryId === ministry.id); assert.equal(roster.length, 5); assert.ok(roster.some(row => row.personId === ministry.leaderPersonId && row.status === 'active')) }
  assert.deepEqual(state.collections.ministries.map(row => row.name), ['Choir', 'Altar servers', 'Readers', 'Chanters', 'Sunday school', 'Youth', 'Hospitality', 'Charitable outreach', 'Festival committee', 'Prosphora', 'Council support', 'Grounds'])
  for (const row of state.collections.assignments) { assert.ok(state.collections.events.some(event => event.id === row.eventId)); assert.ok(state.collections.volunteers.some(volunteer => volunteer.id === row.volunteerId && volunteer.personId === row.personId && volunteer.ministryId === row.ministryId)) }
  assert.equal(new Set(state.collections.assignments.map(row => row.eventId)).size, 25)
  assert.equal(state.collections.assignments.filter(row => row.eventId === 'e001').length, 5)
  assert.equal(selfAssignment(state).ministryId, 'm001')
  state.collections.ministries[0].name = 'Changed'; assert.equal(fixture().collections.ministries[0].name, 'Choir')
})
test('seed/projection return only the four owned collections and no foreign records', () => {
  const state = fixture()
  assert.deepEqual(Object.keys(ministriesModule.seed()).sort(), [...ministriesModule.collections].sort())
  state.collections.ministries.push({ ...makeRow('foreign', { name: 'Other parish', status: 'active' }), tenantId: '2' })
  state.collections.volunteers.push({ ...makeRow('foreign-v', { ministryId: 'm001', personId: 'p009', status: 'active' }), tenantId: '2' })
  for (const role of ROLE_IDS) {
    const result = ministriesProjection(state, demoContext(role))
    assert.deepEqual(Object.keys(result).sort(), [...ministriesModule.collections].sort())
    assert.ok(Object.values(result).flat().every(row => row.tenantId === '1'))
  }
})
test('parishioner receives only own volunteer, assignment and application records, with private fields removed', () => {
  const state = fixture(), own = selfAssignment(state)
  Object.assign(own, { staffNotes: 'secret', respondedBy: 'private actor', priorStatus: 'private', arbitrary: { secret: true } })
  Object.assign(state.collections.volunteers.find(row => row.personId === 'p009')!, { staffNotes: 'secret', emergencyPhone: 'secret' })
  state.collections.ministryApplications.push(makeRow('ma-own', { ministryId: 'm002', personId: 'p009', availability: 'Sunday', status: 'pending', submittedBy: 'private actor' }), makeRow('ma-other', { ministryId: 'm001', personId: 'p011', availability: 'private', status: 'pending' }))
  state.collections.ministries[0].staffNotes = 'secret'
  state.collections.ministries[0].documentReferences = [{ label: 'Guide', reference: 'DOC-001', privateToken: 'secret' }]
  const result = projectState(state, [ministriesModule], demoContext('parishioner'))
  assert.equal(result.collections.ministries.length, 12)
  assert.deepEqual(result.collections.ministries[0].documentReferences, [{ label: 'Guide', reference: 'DOC-001' }])
  for (const name of ['volunteers', 'assignments', 'ministryApplications'] as const) assert.ok(result.collections[name].every(row => row.personId === 'p009'))
  assert.ok(result.collections.ministryApplications.some(row => row.id === 'ma-own')); assert.ok(!result.collections.ministryApplications.some(row => row.id === 'ma-other'))
  for (const row of Object.values(result.collections).flat()) for (const key of ['staffNotes', 'respondedBy', 'submittedBy', 'emergencyPhone', 'arbitrary', 'priorStatus']) assert.ok(!(key in row), key)
  result.collections.volunteers[0].availability = 'modified'; assert.notEqual(state.collections.volunteers.find(row => row.personId === 'p009')!.availability, 'modified')
})
test('ministry leader projection is restricted to m001 and verifies actual leader identity', () => {
  const state = fixture(), context = demoContext('ministry_leader'), result = ministriesProjection(state, context)
  assert.deepEqual(result.ministries!.map(row => row.id), ['m001'])
  for (const name of ['volunteers', 'assignments', 'ministryApplications'] as const) assert.ok(result[name]!.every(row => row.ministryId === 'm001'))
  assert.equal(ministriesProjection(state, { ...context, ministryId: 'm002' }).ministries!.length, 0)
  assert.equal(ministriesProjection(state, { ...context, personId: 'p007' }).ministries!.length, 0)
})
test('nonmanager roles receive only their own private records; clergy and administrator have parish scope', () => {
  const state = fixture()
  for (const role of ['secretary', 'treasurer', 'council', 'operations', 'maintenance', 'parishioner'] as const) {
    const context = demoContext(role), projected = ministriesProjection(state, context)
    assert.ok(projected.volunteers!.every(row => row.personId === context.personId)); assert.ok(projected.assignments!.every(row => row.personId === context.personId))
  }
  for (const role of ['priest', 'administrator'] as const) assert.equal(ministriesProjection(state, demoContext(role)).volunteers!.length, 60)
})
test('create persists a real ministry and leader roster, emits audit, and replays idempotently', () => {
  const state = fixture(), payload = { name: 'New fellowship', leaderPersonId: 'p061', description: 'Fictional formation team' }
  const created = command(state, 'ministries.create', payload, 'administrator', 'create-idempotent')
  assert.equal(created.state.collections.ministries.length, 13); assert.equal(created.state.collections.volunteers.length, 61)
  assert.ok(created.state.collections.volunteers.some(row => row.ministryId === created.result.record!.id && row.personId === 'p061'))
  assert.equal(created.state.audit.at(-1)!.action, 'ministries.create'); assert.equal(state.collections.ministries.length, 12)
  const replay = command(created.state, 'ministries.create', payload, 'administrator', 'create-idempotent')
  assert.equal(replay.state.revision, created.state.revision); assert.equal(replay.state.collections.ministries.length, 13)
  rejects(() => command(created.state, 'ministries.create', { ...payload, name: 'Different' }, 'administrator', 'create-idempotent'), 409)
})
test('creation rejects wrong roles, duplicate names, bad references, inactive people and payload injection', () => {
  const state = fixture(), payload = { name: 'Test team', leaderPersonId: 'p061', description: 'Purpose' }
  for (const role of ['ministry_leader', 'parishioner', 'secretary', 'operations'] as const) rejects(() => command(state, 'ministries.create', payload, role), 403)
  rejects(() => command(state, 'ministries.create', { ...payload, name: ' choir ' }), 409)
  rejects(() => command(state, 'ministries.create', { ...payload, leaderPersonId: 'p404' }), 404)
  rejects(() => command(state, 'ministries.create', { ...payload, leaderPersonId: 'p019' }), 409)
  rejects(() => command(state, 'ministries.create', { ...payload, name: '' }), 400)
  rejects(() => command(state, 'ministries.create', { ...payload, tenantId: '2' }), 400)
})
test('every command independently validates tenant and capability even without applyCommand', () => {
  const state = fixture()
  for (const definition of Object.values(ministriesModule.commands)) rejects(() => definition.run(state, { ...demoContext(), tenantId: '2' }, {}), 403)
  for (const [action, definition] of Object.entries(ministriesModule.commands)) if (definition.capability === 'ministries.manage') rejects(() => definition.run(state, demoContext('parishioner'), {}), 403)
  rejects(() => ministriesProjection(state, { ...demoContext(), tenantId: '2' }), 403)
})
test('self application is linked, duplicate-protected and ministry review creates a roster record', () => {
  const state = fixture(), applied = command(state, 'ministries.apply', { ministryId: 'm002', personId: 'p009', availability: 'Every other Sunday' }, 'parishioner')
  const id = applied.result.record!.id
  assert.equal(applied.result.record!.status, 'pending'); assert.ok(!('submittedBy' in applied.result.record!))
  rejects(() => command(applied.state, 'ministries.apply', { ministryId: 'm002', personId: 'p009', availability: 'Sunday' }, 'parishioner'), 409)
  rejects(() => command(applied.state, 'ministries.reviewApplication', { id, decision: 'approve' }, 'parishioner'), 403)
  rejects(() => command(applied.state, 'ministries.reviewApplication', { id, decision: 'approve' }, 'ministry_leader'), 403)
  const reviewed = command(applied.state, 'ministries.reviewApplication', { id, decision: 'approve' })
  assert.equal(reviewed.result.record!.status, 'approved')
  assert.ok(reviewed.state.collections.volunteers.some(row => row.ministryId === 'm002' && row.personId === 'p009' && row.availability === 'Every other Sunday'))
  rejects(() => command(reviewed.state, 'ministries.reviewApplication', { id, decision: 'decline' }), 409)
})
test('leader reviews only own ministry applications; decline does not add a volunteer', () => {
  const state = fixture(), applied = command(state, 'ministries.apply', { ministryId: 'm001', personId: 'p061', availability: 'Sunday' })
  const declined = command(applied.state, 'ministries.reviewApplication', { id: applied.result.record!.id, decision: 'decline' }, 'ministry_leader')
  assert.equal(declined.result.record!.status, 'declined'); assert.equal(declined.state.collections.volunteers.length, 60)
  rejects(() => command(applied.state, 'ministries.reviewApplication', { id: applied.result.record!.id, decision: 'maybe' }, 'ministry_leader'), 400)
})
test('application and availability self-service never permit another person or household delegation', () => {
  const state = fixture(), other = state.collections.volunteers.find(row => row.personId === 'p010')!, own = state.collections.volunteers.find(row => row.personId === 'p009')!
  rejects(() => command(state, 'ministries.apply', { ministryId: 'm002', personId: 'p010', availability: 'Sunday' }, 'parishioner'), 403)
  rejects(() => command(state, 'ministries.availability', { id: other.id, availability: 'Sunday' }, 'parishioner'), 403)
  const changed = command(state, 'ministries.availability', { id: own.id, availability: 'Saturday rehearsal only' }, 'parishioner')
  assert.equal(changed.result.record!.availability, 'Saturday rehearsal only')
  rejects(() => command(state, 'ministries.availability', { id: other.id, availability: 'Sunday' }, 'ministry_leader'), 403)
})
test('recurrence expands real weekly, biweekly and month-end dates with strict bounds', () => {
  assert.deepEqual(assignmentDates('2026-11-08', 'weekly', '2026-11-22'), ['2026-11-08', '2026-11-15', '2026-11-22'])
  assert.deepEqual(assignmentDates('2026-11-08', 'biweekly', '2026-12-07'), ['2026-11-08', '2026-11-22', '2026-12-06'])
  assert.deepEqual(assignmentDates('2027-01-31', 'monthly', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  assert.deepEqual(assignmentDates('2026-11-08', 'none', ''), ['2026-11-08'])
  for (const values of [['2026-02-30', 'none', ''], ['2026-11-08', 'daily', '2026-11-09'], ['2026-11-08', 'weekly', ''], ['2026-11-08', 'weekly', '2026-10-01'], ['2026-11-08', 'weekly', '2028-01-01'], ['2026-11-08', 'none', '2026-11-09']]) rejects(() => assignmentDates(...values as [string, string, string]), 400)
})
test('schedule creates a linked recurring series and rejects dates/people/events/roles outside scope', () => {
  const state = fixture(), scheduled = command(state, 'ministries.assign', { ...schedule, recurrence: 'weekly', endDate: '2026-11-22' }, 'ministry_leader')
  assert.equal(scheduled.result.ids!.length, 3)
  const records = scheduled.state.collections.assignments.filter(row => scheduled.result.ids!.includes(row.id))
  assert.ok(records.every(row => row.seriesId === records[0].id && row.eventId === 'e001' && row.volunteerId === 'v002'))
  rejects(() => command(state, 'ministries.assign', schedule, 'parishioner'), 403)
  rejects(() => command(state, 'ministries.assign', { ...schedule, ministryId: 'm002', personId: 'p004' }, 'ministry_leader'), 403)
  rejects(() => command(state, 'ministries.assign', { ...schedule, personId: 'p061' }), 409)
  rejects(() => command(state, 'ministries.assign', { ...schedule, eventId: 'missing' }), 404)
  rejects(() => command(state, 'ministries.assign', { ...schedule, date: '2026-11-09' }), 400)
  rejects(() => command(state, 'ministries.assign', { ...schedule, roleLabel: '' }), 400)
  rejects(() => command(state, 'ministries.assign', { ...schedule, eventId: 'e900', date: '2026-11-03' }), 400)
  state.collections.events[0].status = 'cancelled'; rejects(() => command(state, 'ministries.assign', schedule), 409)
})
test('series conflict validation is atomic and same-day cross-event conflicts are rejected', () => {
  const state = fixture(), busy = command(state, 'ministries.assign', { ...schedule, eventId: 'e901', date: '2026-11-15' })
  const before = structuredClone(busy.state)
  rejects(() => command(busy.state, 'ministries.assign', { ...schedule, recurrence: 'weekly', endDate: '2026-11-22' }), 409)
  assert.deepEqual(busy.state, before)
  const created = command(state, 'ministries.assign', schedule)
  rejects(() => command(created.state, 'ministries.assign', schedule), 409)
})
test('private cross-ministry events and forged leader context cannot be used for scheduling', () => {
  const state = fixture(); Object.assign(state.collections.events[0], { visibility: 'private', ministryId: 'm002' })
  rejects(() => command(state, 'ministries.assign', schedule, 'ministry_leader'), 403)
  rejects(() => applyCommand(state, [ministriesModule], { ...demoContext('ministry_leader'), ministryId: 'm002' }, 'ministries.assign', { ...schedule, ministryId: 'm002', personId: 'p004' }, 'forged-scope'), 403)
})
test('assignee accepts/declines only own assignment and cannot perform leader substitute approval', () => {
  const state = fixture(), own = selfAssignment(state), other = state.collections.assignments.find(row => row.personId !== 'p009')!
  rejects(() => command(state, 'ministries.respond', { id: other.id, response: 'accept' }, 'parishioner'), 403)
  const accepted = command(state, 'ministries.respond', { id: own.id, response: 'accept' }, 'parishioner')
  assert.equal(accepted.result.record!.status, 'accepted')
  const declined = command(accepted.state, 'ministries.respond', { id: own.id, response: 'decline' }, 'parishioner')
  assert.equal(declined.result.record!.status, 'declined')
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'approve_substitute', substitutePersonId: 'p002' }, 'parishioner'), 403)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'accept', substitutePersonId: 'p002' }, 'parishioner'), 400)
})
test('substitute request is leader-approved, creates a pending replacement and retains original history', () => {
  const state = fixture(), own = selfAssignment(state)
  const requested = command(state, 'ministries.respond', { id: own.id, response: 'substitute', substitutePersonId: 'p002' }, 'parishioner')
  assert.equal(requested.result.record!.status, 'substitute_requested')
  const approved = command(requested.state, 'ministries.respond', { id: own.id, response: 'approve_substitute' }, 'ministry_leader')
  const original = assignment(approved.state, own.id), replacement = assignment(approved.state, original.replacementAssignmentId)
  assert.equal(original.status, 'substituted'); assert.equal(replacement.status, 'pending'); assert.equal(replacement.personId, 'p002'); assert.equal(replacement.replacesAssignmentId, own.id)
  const projected = ministriesProjection(approved.state, demoContext('parishioner'))
  assert.ok(projected.assignments!.some(row => row.id === own.id)); assert.ok(!projected.assignments!.some(row => row.id === replacement.id))
  rejects(() => command(approved.state, 'ministries.respond', { id: own.id, response: 'accept' }, 'parishioner'), 409)
})
test('substitute validation rejects self, wrong roster and date conflicts; denial restores prior acceptance', () => {
  const state = fixture(), own = selfAssignment(state)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'substitute', substitutePersonId: 'p009' }, 'parishioner'), 400)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'substitute', substitutePersonId: 'p004' }, 'parishioner'), 409)
  const busy = command(state, 'ministries.assign', schedule)
  rejects(() => command(busy.state, 'ministries.respond', { id: own.id, response: 'substitute', substitutePersonId: 'p002' }, 'parishioner'), 409)
  const accepted = command(state, 'ministries.respond', { id: own.id, response: 'accept' }, 'parishioner')
  const requested = command(accepted.state, 'ministries.respond', { id: own.id, response: 'substitute' }, 'parishioner')
  const rejected = command(requested.state, 'ministries.respond', { id: own.id, response: 'reject_substitute' }, 'ministry_leader')
  assert.equal(rejected.result.record!.status, 'accepted')
})
test('attendance requires manager, accepted status, real boolean and nonfuture date and becomes final', () => {
  const state = fixture(), scheduled = command(state, 'ministries.assign', { ...schedule, eventId: 'e900', date: '2026-11-04' }, 'ministry_leader'), id = scheduled.result.record!.id
  rejects(() => command(scheduled.state, 'ministries.attendance', { assignmentId: id, present: true }, 'ministry_leader'), 409)
  const accepted = command(scheduled.state, 'ministries.respond', { id, response: 'accept' }, 'ministry_leader')
  rejects(() => command(accepted.state, 'ministries.attendance', { assignmentId: id, present: true }, 'parishioner'), 403)
  rejects(() => command(accepted.state, 'ministries.attendance', { assignmentId: id, present: 'true' }, 'ministry_leader'), 400)
  const attended = command(accepted.state, 'ministries.attendance', { assignmentId: id, present: true }, 'ministry_leader')
  assert.equal(attended.result.record!.present, true); assert.equal(attended.result.record!.status, 'completed')
  rejects(() => command(attended.state, 'ministries.attendance', { assignmentId: id, present: false }, 'ministry_leader'), 409)
  rejects(() => command(attended.state, 'ministries.respond', { id, response: 'decline' }, 'ministry_leader'), 409)
  const future = command(state, 'ministries.respond', { id: selfAssignment(state).id, response: 'accept' }, 'parishioner')
  rejects(() => command(future.state, 'ministries.attendance', { assignmentId: selfAssignment(state).id, present: true }), 400)
})
test('leader cannot record other ministry attendance or cancel its assignments', () => {
  const state = fixture(), other = state.collections.assignments.find(row => row.ministryId === 'm002')!
  rejects(() => command(state, 'ministries.attendance', { assignmentId: other.id, present: true }, 'ministry_leader'), 403)
  rejects(() => command(state, 'ministries.respond', { id: other.id, response: 'cancel' }, 'ministry_leader'), 403)
  const own = selfAssignment(state), cancelled = command(state, 'ministries.respond', { id: own.id, response: 'cancel' }, 'ministry_leader')
  assert.equal(cancelled.result.record!.status, 'cancelled')
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'cancel' }, 'parishioner'), 403)
})
test('ministry details/documents/leader changes are validated and leader cannot grant new scope', () => {
  const state = fixture(), updated = command(state, 'ministries.update', { id: 'm001', description: 'New purpose', announcement: 'Rehearsal at 9', documentReferences: [{ label: 'Choir guide', reference: 'OM-DOC-CHOIR-001' }] }, 'ministry_leader')
  assert.equal(updated.result.record!.announcement, 'Rehearsal at 9'); assert.equal(updated.result.record!.documentReferences[0].reference, 'OM-DOC-CHOIR-001')
  rejects(() => command(state, 'ministries.update', { id: 'm002', announcement: 'Not mine' }, 'ministry_leader'), 403)
  rejects(() => command(state, 'ministries.update', { id: 'm001', leaderPersonId: 'p002' }, 'ministry_leader'), 403)
  rejects(() => command(state, 'ministries.update', { id: 'm001', documentReferences: [{ label: 'Unsafe', reference: 'javascript:alert(1)' }] }), 400)
  rejects(() => command(state, 'ministries.update', { id: 'm001', documentReferences: [{ label: 'Remote', reference: 'https://example.invalid/doc' }] }), 400)
  rejects(() => command(state, 'ministries.update', { id: 'm001', staffNotes: 'injected' }), 400)
  const changedLeader = command(state, 'ministries.update', { id: 'm001', leaderPersonId: 'p061' })
  assert.ok(changedLeader.state.collections.volunteers.some(row => row.personId === 'p061' && row.ministryId === 'm001'))
  assert.equal(ministriesProjection(changedLeader.state, demoContext('ministry_leader')).ministries!.length, 0)
})
test('roster status preserves leader and outstanding assignments and rejects inactive reactivation', () => {
  const state = fixture()
  rejects(() => command(state, 'ministries.roster', { id: 'v006', status: 'inactive' }, 'ministry_leader'), 409)
  rejects(() => command(state, 'ministries.roster', { id: 'v009', status: 'inactive' }, 'ministry_leader'), 409)
  const changed = command(state, 'ministries.roster', { id: 'v003', status: 'inactive' }, 'ministry_leader')
  assert.equal(changed.result.record!.status, 'inactive')
  rejects(() => command(changed.state, 'ministries.assign', { ...schedule, personId: 'p003' }, 'ministry_leader'), 409)
  rejects(() => command(state, 'ministries.roster', { id: 'v019', status: 'active' }), 409)
})
test('CSV is computed from the authorized projection and neutralizes formula injection', () => {
  const state = fixture(); state.collections.volunteers.find(row => row.personId === 'p009')!.availability = '=HYPERLINK("unsafe")'
  const ownCsv = ministriesCsv(state, demoContext('parishioner'))
  assert.ok(ownCsv.includes('p009')); assert.ok(!ownCsv.includes('p002')); assert.ok(ownCsv.includes("'=HYPERLINK"))
  const leaderCsv = ministriesCsv(state, demoContext('ministry_leader')); assert.ok(leaderCsv.includes('m001')); assert.ok(!leaderCsv.includes('m002'))
  const managerCsv = ministriesCsv(state, demoContext()); assert.ok(managerCsv.includes('m012'))
  assert.equal(ministriesCsv(state, demoContext('ministry_leader'), 'm002').split('\r\n').filter(Boolean).length, 1)
})

test('published shared-event start timestamps use parish-local dates, not UTC-day guesses', () => {
  const state = fixture(), event = state.collections.events[0]
  delete event.date; event.start = '2026-11-09T01:00:00Z'; event.end = '2026-11-09T03:00:00Z'; event.status = 'published'
  assert.equal(ministryEventDate(event, state.settings.timezone), '2026-11-08')
  assert.equal(ministryEventDate(event, 'UTC'), '2026-11-09')
  assert.equal(command(state, 'ministries.assign', schedule, 'ministry_leader').result.ids!.length, 1)
  rejects(() => command(state, 'ministries.assign', { ...schedule, date: '2026-11-09' }, 'ministry_leader'), 400)
})
test('private ministryIds invitations work; cancelled events prohibit acceptance and substitution', () => {
  const state = fixture(), event = state.collections.events[0], own = selfAssignment(state)
  event.visibility = 'private'; event.ministryIds = ['m001']
  assert.equal(command(state, 'ministries.assign', schedule, 'ministry_leader').result.ids!.length, 1)
  event.status = 'cancelled'
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'accept' }, 'parishioner'), 403)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'substitute' }, 'parishioner'), 403)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'decline' }, 'parishioner'), 403)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'accept' }), 409)
  rejects(() => command(state, 'ministries.respond', { id: own.id, response: 'substitute' }), 409)
  assert.equal(command(state, 'ministries.respond', { id: own.id, response: 'decline' }).result.record!.status, 'declined')
})
test('seed includes accepted historical/today assignments so attendance is immediately functional', () => {
  const state = fixture(), row = state.collections.assignments.find(item => item.date === '2026-11-04')!
  assert.equal(row.status, 'accepted')
  assert.equal(command(state, 'ministries.attendance', { assignmentId: row.id, present: false }).result.record!.present, false)
  const historical = state.collections.assignments.find(item => item.date < '2026-11-04')!
  rejects(() => command(state, 'ministries.respond', { id: historical.id, response: 'substitute' }), 409)
})

test('real local service persists ministry commands through a restart using isolated temporary storage', async () => {
  const { createChmsService } = await import('../server/chms-api.ts')
  const directory = await mkdtemp(path.join(tmpdir(), 'omj-ministries-test-'))
  try {
    const storagePath = path.join(directory, 'fixture.json'), source = fixture()
    const dependencies: DomainModule = { id: 'isolated-ministries-fixture', collections: ['people', 'events'], seed: () => ({ people: structuredClone(source.collections.people), events: structuredClone(source.collections.events) }), commands: {}, project: () => ({ people: [], events: [] }) }
    const modules = [dependencies, ministriesModule], service = createChmsService({ storagePath, modules })
    const payload = { name: 'Restart test ministry', leaderPersonId: 'p061', description: 'Isolated service fixture' }
    const created = await service.execute(demoContext(), 'ministries.create', payload, 'persistent-ministry-command')
    const id = created.result.record!.id, disk = JSON.parse(await readFile(storagePath, 'utf8')) as ChmsState
    assert.ok(disk.collections.ministries.some(row => row.id === id)); assert.ok(disk.collections.volunteers.some(row => row.ministryId === id && row.personId === 'p061'))
    const restarted = createChmsService({ storagePath, modules }), snapshot = await restarted.snapshot(demoContext())
    assert.ok(snapshot.collections.ministries.some(row => row.id === id))
    const replay = await restarted.execute(demoContext(), 'ministries.create', payload, 'persistent-ministry-command')
    assert.equal(replay.state.revision, snapshot.revision); assert.equal(replay.state.collections.ministries.length, 13)
    const own = await restarted.snapshot(demoContext('parishioner'))
    assert.ok(own.collections.volunteers.every(row => row.personId === 'p009'))
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('a declined duty can be covered once by a roster manager, with a fresh confirmation and the old duty retained', () => {
  const state = fixture(), own = selfAssignment(state)
  const cover = { id: own.id, response: 'cover_decline', substitutePersonId: 'p002' }
  rejects(() => command(state, 'ministries.respond', cover, 'ministry_leader'), 409)
  const declined = command(state, 'ministries.respond', { id: own.id, response: 'decline' }, 'parishioner')
  rejects(() => command(declined.state, 'ministries.respond', cover, 'parishioner'), 403)
  rejects(() => command(declined.state, 'ministries.respond', { ...cover, substitutePersonId: 'p004' }, 'ministry_leader'), 409)
  const next = command(declined.state, 'ministries.respond', cover, 'ministry_leader')
  const original = assignment(next.state, own.id)
  const replacement = assignment(next.state, original.replacementAssignmentId)
  assert.equal(original.status, 'substituted')
  assert.equal(original.response, 'cover_decline')
  assert.equal(replacement.personId, 'p002')
  assert.equal(replacement.status, 'pending')
  assert.equal(replacement.replacesAssignmentId, original.id)
  rejects(() => command(next.state, 'ministries.respond', cover, 'ministry_leader'), 409)
})

test('a private event must invite a volunteer before a manager can assign them or approve cover', () => {
  const state = fixture(), own = selfAssignment(state)
  Object.assign(state.collections.events[0], { visibility: 'private', invitedPersonIds: ['p009'] })
  rejects(() => command(state, 'ministries.assign', schedule), 409)
  for (const [response, action] of [['decline', 'cover_decline'], ['substitute', 'approve_substitute']]) {
    const request = command(state, 'ministries.respond', {id: own.id, response}, 'parishioner')
    const cover = {id: own.id, response: action, substitutePersonId: 'p002'}
    rejects(() => command(request.state, 'ministries.respond', cover), 409)
    request.state.collections.events[0].invitedPersonIds.push('p002')
    assert.equal(command(request.state, 'ministries.respond', cover).result.record!.status, 'substituted')
  }
})
