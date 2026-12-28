import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, ChmsError, createState, DEMO_DATE, demoContext, makeRow, projectState, ROLE_IDS } from '../src/chms/core.ts'
import type { ChmsContext, ChmsState } from '../src/chms/core.ts'
import { calendarRows, CALENDAR_DISCLAIMER, exportCalendar, exportCouncil, exportRequests, orthodoxModule, orthodoxProjection, REQUEST_TYPES } from '../src/chms/modules/orthodox.ts'

// In-memory fixtures only: no original seed, IndexedDB or runtime .data file is touched.
function fixture(): ChmsState {
  const state = createState([orthodoxModule])
  for (let n = 1; n <= 30; n++) {
    const suffix = String(n).padStart(3, '0')
    state.collections.households.push(makeRow(`h${suffix}`, { name: `Fictional family ${n}`, status: 'active' }))
    state.collections.people.push(makeRow(`p${suffix}`, { firstName: 'Fictional', lastName: `Person ${n}`, householdId: `h${suffix}`, status: n === 17 ? 'catechumen' : 'active', birthDate: '1980-01-01' }))
  }
  state.collections.people.push(makeRow('p129', { firstName: 'Fictional', lastName: 'Household adult', householdId: 'h009', status: 'active', birthDate: '1985-01-01' }), makeRow('p249', { firstName: 'Fictional', lastName: 'Household child', householdId: 'h009', status: 'active', birthDate: '2015-01-01' }))
  for (const home of state.collections.households) home.memberIds = state.collections.people.filter(person => person.householdId === home.id).map(person => person.id)
  return state
}
let sequence = 0
function command(state: ChmsState, action: string, payload: Record<string, any>, role: ChmsContext['role'] = 'parishioner', commandId = `orthodox-test-${++sequence}`) { return applyCommand(state, [orthodoxModule], demoContext(role), action, payload, commandId) }
function rejects(fn: () => unknown, status: number) { assert.throws(fn, (error: unknown) => error instanceof ChmsError && error.status === status) }
const submit = { type: 'memorial', personId: 'p009', requestedDate: '2026-11-08', names: ['Fictional Anna', 'Fictional Peter'], notes: 'Fictional request' }
const link = { personId: 'p009', recordSystem: 'OM Records', externalId: 'FICTIONAL-TEST-REF', type: 'baptism', authorizationReason: 'Priest verified fictional profile access', visibleToFamily: true }
const councilInput = { personId: 'p022', position: 'member', termStart: '2026-01-01', termEnd: '2026-12-31', status: 'active', notes: 'Fictional term' }
function review(state: ChmsState, decision: string, role: ChmsContext['role'] = 'priest', extras: Record<string, any> = {}) { return command(state, 'orthodox.reviewRequest', { id: 'wr-demo-001', expectedHistoryLength: state.collections.worshipRequests[0].history.length, decision, notes: 'Fictional review reason', ...extras }, role) }

test('module seeds and projects exactly its three owned collections with fictional references', () => {
  const state = fixture()
  assert.deepEqual(Object.keys(orthodoxModule.seed()).sort(), [...orthodoxModule.collections].sort())
  for (const role of ROLE_IDS) assert.deepEqual(Object.keys(orthodoxProjection(state, demoContext(role))).sort(), [...orthodoxModule.collections].sort())
  assert.deepEqual(state.collections.worshipRequests.map(row => row.type).sort(), [...REQUEST_TYPES].sort())
  assert.ok(state.collections.sacramentalReferences.every(row => row.externalId.startsWith('FICTIONAL-')))
  assert.ok(state.collections.sacramentalReferences.every(row => row.recordSystem === 'OM Records' && row.authorizedRole === 'priest'))
})
test('memorial submission creates stable request, history, notifications and audit; command replay is idempotent', () => {
  const source = fixture(), first = command(source, 'orthodox.submitRequest', submit, 'parishioner', 'memorial-idempotent')
  const record = first.result.record!
  assert.equal(record.status, 'submitted'); assert.equal(record.householdId, 'h009'); assert.deepEqual(record.names, submit.names)
  const persisted = first.state.collections.worshipRequests.find(row => row.id === record.id)!
  assert.equal(persisted.history.length, 1); assert.equal(persisted.notifications.length, 2)
  assert.equal(persisted.notifications[0].channel, 'local_in_app'); assert.equal(first.state.audit.at(-1)!.action, 'orthodox.submitRequest')
  assert.equal(source.collections.worshipRequests.length, 7)
  const replay = command(first.state, 'orthodox.submitRequest', submit, 'parishioner', 'memorial-idempotent')
  assert.equal(replay.state.revision, first.state.revision); assert.equal(replay.state.collections.worshipRequests.length, 8)
  rejects(() => command(first.state, 'orthodox.submitRequest', { ...submit, notes: 'Different' }, 'parishioner', 'memorial-idempotent'), 409)
})
test('all seven request types are functional and names accept delimited text', () => {
  let state = fixture()
  for (const type of REQUEST_TYPES) state = command(state, 'orthodox.submitRequest', { ...submit, type, names: 'Anna; Peter\nAnna' }).state
  assert.equal(state.collections.worshipRequests.length, 14)
  assert.deepEqual(state.collections.worshipRequests.at(-1)!.names, ['Anna', 'Peter'])
})
test('request validation rejects empty memorial, malformed dates, past date, unknown fields and unsupported type', () => {
  const state = fixture()
  for (const payload of [{ ...submit, names: [] }, { ...submit, names: [3] }, { ...submit, requestedDate: '2026-02-30' }, { ...submit, requestedDate: '2026-11-03' }, { ...submit, type: 'confession_registry' }, { ...submit, tenantId: 'other' }, { ...submit, status: 'approved' }, { ...submit, names: Array.from({ length: 51 }, () => 'Name') }]) rejects(() => command(state, 'orthodox.submitRequest', payload), 400)
  assert.equal(state.collections.worshipRequests.length, 7)
})
test('parishioner can request for household adult or child, never unrelated or spoofed household', () => {
  const state = fixture()
  assert.equal(command(state, 'orthodox.submitRequest', { ...submit, personId: 'p129', type: 'house_blessing' }).result.record!.personId, 'p129')
  assert.equal(command(state, 'orthodox.submitRequest', { ...submit, personId: 'p249', type: 'baptism_preparation' }).result.record!.personId, 'p249')
  rejects(() => command(state, 'orthodox.submitRequest', { ...submit, personId: 'p010' }), 403)
  rejects(() => orthodoxModule.commands['orthodox.submitRequest'].run(state, { ...demoContext('parishioner'), householdId: 'h010' }, { ...submit, personId: 'p010' }), 403)
  rejects(() => command(state, 'orthodox.submitRequest', { ...submit, personId: 'missing' }), 404)
  state.collections.people.find(row => row.id === 'p009')!.status = 'deceased'
  rejects(() => command(state, 'orthodox.submitRequest', submit), 400)
})
test('direct command handlers recheck tenant and explicit clergy role, including administrator wildcard', () => {
  const state = fixture()
  for (const role of ROLE_IDS.filter(role => role !== 'priest')) {
    rejects(() => orthodoxModule.commands['orthodox.linkReference'].run(state, demoContext(role), link), 403)
    rejects(() => orthodoxModule.commands['orthodox.revokeReference'].run(state, demoContext(role), { id: 'sr-demo-001', reason: 'Denied' }), 403)
    for (const decision of ['approve', 'reject', 'schedule', 'complete']) rejects(() => orthodoxModule.commands['orthodox.reviewRequest'].run(state, demoContext(role), { id: 'wr-demo-001', decision, notes: 'Denied', scheduleDate: '2026-11-08' }), 403)
  }
  for (const action of ['orthodox.submitRequest', 'orthodox.reviewRequest', 'orthodox.linkReference', 'orthodox.saveSettings', 'orthodox.saveCouncilMember', 'orthodox.readNotification']) rejects(() => orthodoxModule.commands[action].run(state, { ...demoContext('priest'), tenantId: 'other' }, {}), 403)
  rejects(() => orthodoxProjection(state, { ...demoContext('administrator'), tenantId: 'other' }), 403)
})
test('secretary and administrator administer queue but cannot set dates or approve', () => {
  for (const role of ['secretary', 'administrator'] as const) {
    let state = review(fixture(), 'triage', role).state
    assert.equal(state.collections.worshipRequests[0].status, 'triaged')
    rejects(() => review(state, 'request_information', role), 400)
    state = review(state, 'request_information', role, {question:'Please confirm the spelling of the names.'}).state
    assert.equal(state.collections.worshipRequests[0].status, 'information_requested')
    assert.ok(state.collections.worshipRequests[0].notifications.some((notice: any) => notice.recipient === 'priest'))
    rejects(() => review(state, 'approve', role), 403)
    rejects(() => review(state, 'triage', role, { scheduleDate: '2026-11-08' }), 400)
  }
})
test('priest processes memorial approval, confirmed schedule and completion, retaining history', () => {
  let state = review(fixture(), 'triage', 'secretary').state
  state = review(state, 'approve').state
  assert.equal(state.collections.worshipRequests[0].status, 'approved'); assert.equal(state.collections.worshipRequests[0].approvedBy, 'demo-chms:priest')
  state = review(state, 'schedule', 'priest', { scheduleDate: '2026-11-08' }).state
  assert.equal(state.collections.worshipRequests[0].scheduleDate, '2026-11-08')
  rejects(() => review(state, 'complete'), 409)
  rejects(() => review(state, 'complete', 'priest', {earlyCloseDate:'2026-11-22'}), 409)
  assert.equal(state.collections.worshipRequests[0].status, 'scheduled')
  state = review(state, 'complete', 'priest', {earlyCloseDate:'2026-11-08'}).state
  assert.match(state.collections.worshipRequests[0].notifications.at(-1).message,/closed this request before 2026-11-08/)
  assert.equal(state.collections.worshipRequests[0].status, 'completed'); assert.equal(state.collections.worshipRequests[0].history.length, 5)
  assert.ok(state.collections.worshipRequests[0].notifications.filter((notice: any) => notice.recipient === 'family').length >= 4)
  rejects(() => review(state, 'approve'), 409)
})
test('priest approval may confirm a date atomically and state transitions reject invalid operations', () => {
  const source = fixture()
  rejects(() => review(source, 'schedule', 'priest', { scheduleDate: '2026-11-08' }), 409)
  rejects(() => review(source, 'complete'), 409)
  rejects(() => review(source, 'approve', 'priest', { notes: '' }), 400)
  rejects(() => review(source, 'approve', 'priest', { scheduleDate: '2026-02-30' }), 400)
  rejects(() => review(source, 'approve', 'priest', { scheduleDate: '2026-11-03' }), 400)
  const next = review(source, 'approve', 'priest', { scheduleDate: '2026-11-08' }).state
  assert.equal(next.collections.worshipRequests[0].status, 'scheduled')
  rejects(() => review(next, 'triage', 'secretary'), 409)
  rejects(() => review(next, 'reject'), 409)
  assert.equal(source.collections.worshipRequests[0].status, 'submitted')
})
test('closed rejected or cancelled requests cannot be reprocessed', () => {
  const rejected = review(fixture(), 'reject').state
  assert.equal(rejected.collections.worshipRequests[0].status, 'rejected')
  rejects(() => review(rejected, 'approve'), 409)
  const cancelled = command(fixture(), 'orthodox.cancelRequest', { id: 'wr-demo-001', expectedHistoryLength: 1, notes: 'Household withdrew' }).state
  assert.equal(cancelled.collections.worshipRequests[0].status, 'cancelled')
  rejects(() => command(cancelled, 'orthodox.cancelRequest', { id: 'wr-demo-001', expectedHistoryLength: 2, notes: 'Repeat' }), 409)
  rejects(() => command(fixture(), 'orthodox.cancelRequest', { id: 'wr-demo-004', notes: 'Unrelated' }), 403)
  rejects(() => command(fixture(), 'orthodox.cancelRequest', { id: 'wr-demo-001', notes: 'Staff cannot withdraw another family' }, 'secretary'), 403)
})
test('changed applicant household and cross-tenant references are rejected by command layer', () => {
  const state = fixture(); state.collections.people.find(row => row.id === 'p009')!.householdId = 'h010'
  rejects(() => review(state, 'approve'), 409)
  state.collections.people.push({ ...makeRow('foreign-person', { householdId: 'h009', status: 'active' }), tenantId: 'other' })
  rejects(() => orthodoxModule.commands['orthodox.submitRequest'].run(state, demoContext('priest'), { ...submit, personId: 'foreign-person' }), 404)
  rejects(() => orthodoxModule.commands['orthodox.linkReference'].run(state, demoContext('priest'), { ...link, personId: 'foreign-person' }), 404)
})
test('own-family projection excludes foreign requests, private references, clergy notes and unknown injected fields', () => {
  const state = review(fixture(), 'approve', 'priest', { notes: 'PRIVATE CLERGY NOTE' }).state
  Object.assign(state.collections.worshipRequests[0], { pastoralDetails: 'PRIVATE PASTORAL', arbitrarySecret: 'PRIVATE OTHER' })
  state.collections.sacramentalReferences[0].registryDate = 'PRIVATE REGISTRY DATE'
  state.collections.worshipRequests.push({ ...makeRow('foreign-request', { personId: 'p009', status: 'submitted' }), tenantId: 'other' })
  const view = projectState(state, [orthodoxModule], demoContext('parishioner'))
  assert.deepEqual(view.collections.worshipRequests.map(row => row.id).sort(), ['wr-demo-001', 'wr-demo-002', 'wr-demo-007'])
  assert.deepEqual(view.collections.sacramentalReferences.map(row => row.id), ['sr-demo-001'])
  const json = JSON.stringify(view.collections)
  for (const forbidden of ['PRIVATE', 'authorizationReason', 'authorizedBy', 'requestedBy', 'pastoralDetails', 'arbitrarySecret', 'readBy', 'registryDate']) assert.ok(!json.includes(forbidden), forbidden)
  assert.ok(view.collections.worshipRequests[0].history.some((entry: any) => entry.to === 'approved'))
  const priestView = orthodoxProjection(state, demoContext('priest'))
  assert.equal(priestView.worshipRequests![0].history.at(-1).notes, 'PRIVATE CLERGY NOTE')
  assert.ok(!JSON.stringify(priestView).includes('PRIVATE REGISTRY DATE'))
  view.collections.worshipRequests[0].names.push('Changed'); assert.ok(!state.collections.worshipRequests[0].names.includes('Changed'))
})
test('secretary and ordinary administrator get administrative queue, never restricted sacramental data', () => {
  const state = review(fixture(), 'approve', 'priest', { notes: 'PRIVATE CLERGY' }).state
  for (const role of ['secretary', 'administrator'] as const) {
    const view = orthodoxProjection(state, demoContext(role))
    assert.equal(view.worshipRequests!.length, 7); assert.equal(view.sacramentalReferences!.length, 0)
    assert.ok(!JSON.stringify(view).includes('PRIVATE CLERGY'))
  }
  for (const role of ['council', 'operations', 'maintenance', 'treasurer', 'ministry_leader'] as const) assert.equal(orthodoxProjection(state, demoContext(role)).worshipRequests!.length, 0)
})
test('spoofed household does not broaden projection or expose family references', () => {
  const view = orthodoxProjection(fixture(), { ...demoContext('parishioner'), householdId: 'h010' })
  assert.ok(view.worshipRequests!.every(row => row.personId === 'p009'))
  assert.ok(view.sacramentalReferences!.every(row => row.personId === 'p009'))
  assert.ok(!view.worshipRequests!.some(row => row.personId === 'p010' || row.personId === 'p129'))
})
test('authorized reference links to profile without copying registry fields, and family sharing is explicit', () => {
  const state = fixture()
  state.collections.households.find(row => row.id === 'h009')!.memberIds = ['p009','p129','p249']
  const linked = command(state, 'orthodox.linkReference', link, 'priest')
  const record = linked.result.record!
  assert.equal(record.authorizedRole, 'priest'); assert.equal(record.personId, 'p009'); assert.equal(record.externalId, link.externalId)
  assert.equal(record.externalRecordId, record.externalId); assert.equal(record.recordType, record.type)
  assert.equal(record.history[0].decision, 'authorize_reference'); assert.equal(record.notifications[0].recipient, 'family')
  const family = orthodoxProjection(linked.state, demoContext('parishioner')).sacramentalReferences!
  assert.ok(family.some(row => row.id === record.id)); assert.ok(family.every(row => !('authorizationReason' in row)))
  const privateLink = command(linked.state, 'orthodox.linkReference', { ...link, externalId: 'FICTIONAL-NO-FAMILY', visibleToFamily: false }, 'priest')
  assert.ok(!orthodoxProjection(privateLink.state, demoContext('parishioner')).sacramentalReferences!.some(row => row.id === privateLink.result.record!.id))
  assert.ok(privateLink.state.collections.people.every(row => !('sacramentalDate' in row)))
})
test('reference command rejects unsupported system, registry payloads, URL identifiers, duplicates and missing authorization', () => {
  const state = fixture()
  state.collections.households.find(row => row.id === 'h009')!.memberIds = ['p009','p129','p249']
  state.collections.households.find(row => row.id === 'h010')!.memberIds = ['p010']
  for (const input of [{ ...link, recordSystem: 'Invented system' }, { ...link, externalId: 'https://records.example.invalid/1' }, { ...link, type: 'confession' }, { ...link, authorizationReason: '' }, { ...link, visibleToFamily: 'true' }, { ...link, sacramentalDate: '2020-01-01' }, { ...link, place: 'Church' }, { ...link, celebrant: 'Priest' }, { ...link, registryPage: 5 }]) rejects(() => command(state, 'orthodox.linkReference', input, 'priest'), 400)
  const linked = command(state, 'orthodox.linkReference', link, 'priest').state
  rejects(() => command(linked, 'orthodox.linkReference', link, 'priest'), 409)
  rejects(() => command(linked, 'orthodox.linkReference', { ...link, personId: 'p010' }, 'priest'), 409)
})
test('priest revocation hides the reference from household while retaining audit/history', () => {
  const state = command(fixture(), 'orthodox.revokeReference', { id: 'sr-demo-001', reason: 'Fictional authorization withdrawn' }, 'priest').state
  assert.equal(state.collections.sacramentalReferences[0].status, 'revoked'); assert.equal(state.collections.sacramentalReferences[0].visibleToFamily, false)
  assert.equal(orthodoxProjection(state, demoContext('parishioner')).sacramentalReferences!.length, 0)
  assert.equal(orthodoxProjection(state, demoContext('priest')).sacramentalReferences!.length, 3)
  rejects(() => command(state, 'orthodox.revokeReference', { id: 'sr-demo-001', reason: 'Repeat' }, 'priest'), 409)
})
test('calendar settings persist only for priest or administrator and fixture exports are explicitly non-authoritative', () => {
  for (const role of ['priest', 'administrator'] as const) {
    const state = command(fixture(), 'orthodox.saveSettings', { calendar: 'old', jurisdiction: 'Fictional configured jurisdiction' }, role).state
    assert.equal(state.settings.calendar, 'old'); assert.equal(state.settings.jurisdiction, 'Fictional configured jurisdiction')
  }
  for (const role of ROLE_IDS.filter(role => !['priest', 'administrator'].includes(role))) rejects(() => command(fixture(), 'orthodox.saveSettings', { calendar: 'old', jurisdiction: 'Denied' }, role), 403)
  rejects(() => command(fixture(), 'orthodox.saveSettings', { calendar: 'invented', jurisdiction: 'Test' }, 'priest'), 400)
  rejects(() => command(fixture(), 'orthodox.saveSettings', { calendar: 'new', jurisdiction: '' }, 'priest'), 400)
  assert.ok(exportCalendar('old').includes(CALENDAR_DISCLAIMER)); assert.ok(exportCalendar('old').includes('2027-01-07'))
  assert.ok(calendarRows('new').every(row => row.sample === true)); assert.notEqual(calendarRows('old')[0].start, calendarRows('new')[0].start)
})
test('council administration creates and updates terms with history, without granting roles', () => {
  const first = command(fixture(), 'orthodox.saveCouncilMember', councilInput, 'secretary'), record = first.result.record!
  assert.equal(record.personId, 'p022'); assert.equal(record.history.length, 1)
  const next = command(first.state, 'orthodox.saveCouncilMember', { ...councilInput, id: record.id, status: 'inactive', notes: 'Historical term retained' }, 'administrator').state
  assert.equal(next.collections.councilMembers.at(-1)!.history.length, 2)
  assert.ok(!('role' in next.collections.people.find(row => row.id === 'p022')!))
  assert.equal(orthodoxProjection(next, demoContext('parishioner')).councilMembers!.length, 2)
  assert.ok(orthodoxProjection(next, demoContext('parishioner')).councilMembers!.every(row => !('notes' in row) && !('history' in row)))
})
test('council rejects conflicting positions/person terms, children, invalid dates, reassignment and unauthorized role', () => {
  const source = fixture()
  rejects(() => command(source, 'orthodox.saveCouncilMember', councilInput), 403)
  for (const input of [{ ...councilInput, personId: 'p249' }, { ...councilInput, termEnd: '2025-01-01' }, { ...councilInput, termStart: '2026-02-30' }, { ...councilInput, position: 'bishop' }, { ...councilInput, status: 'elected' }, { ...councilInput, role: 'administrator' }]) rejects(() => command(source, 'orthodox.saveCouncilMember', input, 'secretary'), 400)
  rejects(() => command(source, 'orthodox.saveCouncilMember', { ...councilInput, position: 'chair' }, 'secretary'), 409)
  rejects(() => command(source, 'orthodox.saveCouncilMember', { ...councilInput, personId: 'p005' }, 'secretary'), 409)
  rejects(() => command(source, 'orthodox.saveCouncilMember', { ...councilInput, id: 'cm-demo-001' }, 'secretary'), 400)
  const next = command(source, 'orthodox.saveCouncilMember', councilInput, 'secretary').state
  rejects(() => command(next, 'orthodox.saveCouncilMember', councilInput, 'secretary'), 409)
})
test('notifications persist per-actor read state without widening scope or sending', () => {
  const state = command(fixture(), 'orthodox.submitRequest', submit).state, record = state.collections.worshipRequests.at(-1)!
  const noticeId = record.notifications[0].id
  const read = command(state, 'orthodox.readNotification', { collection: 'worshipRequests', id: record.id, notificationId: noticeId }).state
  const view = orthodoxProjection(read, demoContext('parishioner')).worshipRequests!.find(row => row.id === record.id)!
  assert.equal(view.notifications[0].read, true); assert.ok(!('readBy' in view.notifications[0]))
  rejects(() => command(state, 'orthodox.readNotification', { collection: 'worshipRequests', id: record.id, notificationId: record.notifications[1].id }), 404)
  rejects(() => command(state, 'orthodox.readNotification', { collection: 'sacramentalReferences', id: 'sr-demo-002', notificationId: 'fake' }), 403)
  rejects(() => command(state, 'orthodox.readNotification', { collection: 'notifications', id: record.id, notificationId: noticeId }), 400)
})
test('CSV exports are derived from permitted input, formula-safe and do not expose review or registry fields', () => {
  const state = fixture(), view = orthodoxProjection(state, demoContext('parishioner'))
  view.worshipRequests![0].names = ['=DANGEROUS()', 'Fictional "Anna"']
  const csv = exportRequests(view.worshipRequests!)
  assert.ok(csv.includes("'=DANGEROUS()")); assert.ok(csv.includes('Fictional ""Anna""'))
  assert.ok(csv.includes('wr-demo-001')); assert.ok(!csv.includes('wr-demo-004')); assert.ok(!csv.includes('authorizationReason')); assert.ok(!csv.includes('notes'))
  assert.ok(exportCouncil(view.councilMembers!).includes('cm-demo-001')); assert.ok(!exportCouncil(view.councilMembers!).includes('cm-demo-003'))
  assert.equal(exportRequests([]).split('\r\n').filter(Boolean).length, 1)
  assert.equal(DEMO_DATE, '2026-11-04')
})

test('missing priest authorization never broadens family reference visibility, and nested registry fields are stripped', () => {
  const state = fixture()
  state.collections.sacramentalReferences[0].authorizedRole = 'administrator'
  state.collections.sacramentalReferences[0].history = [{ at: '2026-11-04T15:00:00Z', decision: 'authorize_reference', sacramentalPlace: 'FORBIDDEN REGISTRY PLACE', notes: 'Authorized administrative note' }]
  assert.equal(orthodoxProjection(state, demoContext('parishioner')).sacramentalReferences!.length, 0)
  assert.ok(!JSON.stringify(orthodoxProjection(state, demoContext('priest'))).includes('FORBIDDEN REGISTRY PLACE'))
  const noWorship = orthodoxProjection(state, demoContext('treasurer'))
  assert.deepEqual(noWorship, { worshipRequests: [], sacramentalReferences: [], councilMembers: [] })
})
test('approval and scheduling recheck current applicant status after submission', () => {
  const state = fixture()
  state.collections.people.find(row => row.id === 'p009')!.status = 'transferred'
  rejects(() => review(state, 'approve'), 409)
  const approved = review(fixture(), 'approve').state
  approved.collections.people.find(row => row.id === 'p009')!.status = 'deceased'
  rejects(() => review(approved, 'schedule', 'priest', { scheduleDate: '2026-11-08' }), 409)
})
test('active council eligibility requires a known valid adult birth date', () => {
  const state = fixture(), person = state.collections.people.find(row => row.id === 'p022')!
  person.birthDate = ''
  rejects(() => command(state, 'orthodox.saveCouncilMember', councilInput, 'secretary'), 400)
  person.birthDate = '1980-02-30'
  rejects(() => command(state, 'orthodox.saveCouncilMember', councilInput, 'secretary'), 400)
})

test('a family sees the question without triage notes and its answer returns to the office queue', () => {
  const state = fixture(), role = 'secretary'
  const message = 'Please confirm the spelling for the memorial list.'
  const asked = review(state,'request_information',role,{question:message,notes:'Internal scheduling note'}).state
  const personal = (s:ChmsState) => orthodoxProjection(s, demoContext('parishioner')).worshipRequests!.find(r => r.id === 'wr-demo-001')
  const memberRequest = personal(asked)!
  assert.equal(memberRequest.canReply,true)
  assert.equal(memberRequest.correspondence[0].message,message)
  assert.ok(!JSON.stringify(memberRequest).includes('Internal scheduling note'))
  const payload = {id:memberRequest.id, questionId:memberRequest.correspondence[0].id, message:'The names are correct.'}
  rejects(() => command(asked,'orthodox.replyRequest',payload,'administrator'),403)
  rejects(() => command(asked,'orthodox.replyRequest',{...payload,message:' '}),400)
  rejects(() => command(asked,'orthodox.replyRequest',{...payload,message:'a'.repeat(1501)}),400)
  rejects(() => command(asked,'orthodox.replyRequest',{...payload,notes:'Private'}),400)
  const answered = command(asked,'orthodox.replyRequest',payload,'parishioner','retry-family')
  assert.equal(personal(answered.state)!.status,'submitted')
  assert.equal(personal(answered.state)!.canReply,false)
  assert.equal(orthodoxProjection(answered.state,demoContext(role)).worshipRequests![0].correspondence[1].message,payload.message)
  assert.equal(command(answered.state,'orthodox.replyRequest',payload,'parishioner','retry-family').state.revision,answered.state.revision)
  rejects(() => command(answered.state,'orthodox.replyRequest',payload),409)
  const second = review(answered.state,'request_information',role,{question:'Can the family attend next week?'}).state
  rejects(() => command(second,'orthodox.replyRequest',payload),409)
  assert.doesNotMatch(exportRequests(asked.collections.worshipRequests),/Internal scheduling|confirm the spelling/)
  for (const change of ['move','inactive','removed','departed']) {
    const changed = structuredClone(asked)
    const actor = changed.collections.people.find(r => r.id === 'p009')!
    const family = changed.collections.households.find(r => r.id === 'h009')!
    if (change === 'move') actor.householdId = 'h008'
    if (change === 'inactive') family.status = 'inactive'
    if (change === 'removed') family.memberIds = ['p129']
    if (change === 'departed') actor.status = 'deceased'
    assert.equal(personal(changed),undefined)
    rejects(() => command(changed,'orthodox.replyRequest',payload),403)
  }
})

test('a new household authorization rejects inactive, contradictory or transferred membership', () => {
  for (const problem of ['inactive','missing','malformed','transferred','unknown','stale']) {
    const state = fixture()
    const family = state.collections.households.find(row => row.id === 'h009')!
    family.memberIds = ['p009']
    if (problem === 'unknown') delete family.memberIds
    if (problem === 'inactive') family.status = 'inactive'
    if (problem === 'missing') family.memberIds = ['p129']
    if (problem === 'malformed') family.memberIds = 'p009'
    if (problem === 'transferred') state.collections.people.find(row => row.id === 'p009')!.status = 'transferred'
    const payload = problem === 'stale' ? {...link,householdId:'h010'} : link
    rejects(() => command(state,'orthodox.linkReference',payload,'priest'),409)
    assert.equal(state.collections.sacramentalReferences.some(row => row.externalId === link.externalId),false)
  }
})

test('staff household review cannot silently follow an applicant to a different family', () => {
  const state = fixture()
  const payload = {...submit, expectedHouseholdId:'h009'}
  rejects(() => command(state,'orthodox.submitRequest',submit,'secretary'),409)
  const source = command(state,'orthodox.submitRequest',payload,'secretary')
  assert.equal(source.result.record?.householdId,'h009')
  rejects(() => command(state,'orthodox.submitRequest',payload,'parishioner'),403)
  const person = state.collections.people.find(row => row.id === 'p009')!
  person.householdId = 'h010'
  rejects(() => command(state,'orthodox.submitRequest',payload,'secretary'),409)
  person.householdId = 'h009'
  state.collections.households.find(row => row.id === 'h009')!.memberIds = ['p129']
  rejects(() => command(state,'orthodox.submitRequest',{...payload,type:'certificate'},'administrator'),409)
})
