import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, ChmsError, createState, demoContext, makeRow, projectState, ROLE_IDS } from '../src/chms/core.ts'
import type { ChmsContext, ChmsState } from '../src/chms/core.ts'
import { exportPeople, parsePeopleCsv, peopleModule, peopleProjection, validatePhoto } from '../src/chms/modules/people.ts'

function fixture() { return createState([peopleModule]) }
let sequence = 0
function command(state: ChmsState, action: string, payload: Record<string, any>, role: ChmsContext['role'] = 'administrator', commandId = `people-test-${++sequence}`) { return applyCommand(state, [peopleModule], demoContext(role), action, payload, commandId) }
function rejects(fn: () => unknown, status: number) { assert.throws(fn, (error: unknown) => error instanceof ChmsError && error.status === status) }
function person(state: ChmsState, id: string) { return state.collections.people.find(row => row.id === id)! }

// Fixtures are in-memory only. No runtime persistence or original seed is read or written.
test('seed has exactly 300 people, 120 households and precise demo family joins', () => {
  const state = fixture()
  assert.equal(state.collections.people.length, 300); assert.equal(state.collections.households.length, 120)
  for (let n = 1; n <= 300; n++) {
    const id = `p${String(n).padStart(3, '0')}`, family = n <= 120 ? n : n <= 240 ? n - 120 : n - 240
    const householdId = `h${String(family).padStart(3, '0')}`
    assert.equal(person(state, id).householdId, householdId)
    assert.ok(state.collections.households.find(row => row.id === householdId)!.memberIds.includes(id))
  }
  for (const role of ROLE_IDS) { const context = demoContext(role); assert.equal(person(state, context.personId).householdId, context.householdId) }
  assert.equal(state.collections.memberships.length, 300)
  assert.ok(state.collections.relationships.some(row => row.kind === 'godparent'))
  assert.ok(state.collections.relationships.some(row => row.kind === 'guardian'))
  assert.ok(state.collections.relationships.some(row => row.kind === 'sponsor'))
  assert.ok(state.collections.relationships.some(row => row.kind === 'extended_family'))
  assert.ok(state.collections.people.every(row => !('accountId' in row)))
})
test('module seeds and projects only its six owned collections', () => {
  const state = fixture(); state.collections.contributions.push(makeRow('gift1', { personId: 'p050', amountCents: 12500 }))
  assert.deepEqual(Object.keys(peopleModule.seed()).sort(), [...peopleModule.collections].sort())
  for (const role of ROLE_IDS) assert.deepEqual(Object.keys(peopleProjection(state, demoContext(role))).sort(), [...peopleModule.collections].sort())
})
test('staff receives full profile; directory gets strict opted-in summary and own family', () => {
  const state = fixture(), target = person(state, 'p011')
  Object.assign(target, { directoryVisible: true, directoryContactVisible: false, staffNotes: 'PRIVATE', address: 'PRIVATE ADDRESS', customFields: { privateFlag: 'PRIVATE' }, baptismalName: 'PRIVATE BAPTISM' })
  person(state, 'p012').directoryVisible = false
  const staff = peopleProjection(state, demoContext('secretary')).people!
  assert.equal(staff.find(row => row.id === 'p011')!.staffNotes, 'PRIVATE')
  const projected = projectState(state, [peopleModule], demoContext('parishioner'))
  const summary = projected.collections.people.find(row => row.id === 'p011')!
  assert.ok(summary); assert.equal(summary.projection, 'directory')
  for (const key of ['staffNotes', 'address', 'customFields', 'baptismalName', 'birthDate', 'householdId', 'history', 'tags', 'email', 'phone']) assert.ok(!(key in summary), `${key} must be absent`)
  assert.ok(!projected.collections.people.some(row => row.id === 'p012'))
  assert.equal(projected.collections.households.length, 1)
  assert.equal(projected.collections.households[0].id, 'h009')
  assert.deepEqual(projected.collections.people.filter(row => row.projection === 'family').map(row => row.id).sort(), ['p009', 'p129', 'p249'])
  assert.ok(projected.collections.people.filter(row => row.projection === 'family').every(row => !('staffNotes' in row) && !('history' in row)))
  assert.ok(projected.collections.relationships.every(row => ['p009', 'p129', 'p249'].includes(row.fromPersonId) && ['p009', 'p129', 'p249'].includes(row.toPersonId)))
  summary.firstName = 'CHANGED'; assert.notEqual(target.firstName, 'CHANGED')
})
test('directory contact opt-in is separate and minors remain private outside their family', () => {
  const state = fixture(); Object.assign(person(state, 'p011'), { directoryVisible: true, directoryContactVisible: true }); Object.assign(person(state, 'p241'), { directoryVisible: true, directoryContactVisible: true })
  const view = peopleProjection(state, demoContext('parishioner')).people!
  assert.equal(view.find(row => row.id === 'p011')!.email, person(state, 'p011').email)
  assert.ok(!view.some(row => row.id === 'p241'))
})
test('treasurer receives donor contact summaries without private profile fields', () => {
  const state = fixture(); Object.assign(person(state, 'p050'), { directoryVisible: false, staffNotes: 'secret', customFields: { secret: 'hidden' } })
  state.collections.contributions.push(makeRow('gift1', { personId: 'p050', amountCents: 10000 }))
  const result = peopleProjection(state, demoContext('treasurer'))
  const donor = result.people!.find(row => row.id === 'p050')!
  assert.equal(donor.projection, 'donor_contact'); assert.equal(donor.email, person(state, 'p050').email)
  assert.ok(!('staffNotes' in donor)); assert.ok(!('birthDate' in donor)); assert.ok(!('status' in donor)); assert.ok(!('customFields' in donor))
  assert.equal(result.households!.length, 120)
  assert.equal(result.households!.filter(row => row.id === 'h004' && 'memberIds' in row).length, 1)
  for (const household of result.households!.filter(row => row.id !== 'h004')) {
    assert.equal(household.projection, 'donor_household')
    for (const field of ['memberIds', 'address', 'anchorPersonId', 'status', 'registrationDate']) assert.ok(!(field in household))
  }
})
test('maintenance sees only own family and no opt-in general directory', () => {
  const result = peopleProjection(fixture(), demoContext('maintenance'))
  assert.deepEqual(result.people!.map(row => row.id).sort(), ['p008', 'p128', 'p248'])
})
test('new family commits stable linked person and household without an account; replay is idempotent', () => {
  const input = { householdName: 'Test Family', firstName: 'Fictional', lastName: 'Newfamily', email: 'new@example.invalid', phone: '202-555-0100', ecclesiasticalName: 'Anna', status: 'visitor' }
  const source = fixture(), first = command(source, 'people.createFamily', input, 'secretary', 'family-registration')
  assert.equal(first.state.collections.people.length, 301); assert.equal(first.state.collections.households.length, 121)
  const p = first.result.record!, h = first.state.collections.households.find(row => row.id === p.householdId)!
  assert.deepEqual(h.memberIds, [p.id]); assert.equal(h.anchorPersonId, p.id)
  assert.equal(p.directoryVisible, false); assert.equal(p.emailConsent, false)
  assert.equal(first.state.collections.memberships.at(-1)!.personId, p.id)
  assert.equal(first.state.audit.at(-1)!.action, 'people.createFamily')
  const replay = command(first.state, 'people.createFamily', input, 'secretary', 'family-registration')
  assert.equal(replay.state.revision, first.state.revision); assert.equal(replay.state.collections.people.length, 301)
  assert.equal(source.collections.people.length, 300)
})
test('family registration atomically creates optional spouse and child', () => {
  const next = command(fixture(), 'people.createFamily', { householdName: 'Atomic family', firstName: 'Parent', lastName: 'Test', birthDate: '1980-01-01', members: [{ firstName: 'Spouse', lastName: 'Test', birthDate: '1985-01-01', kind: 'spouse' }, { firstName: 'Child', lastName: 'Test', birthDate: '2015-01-01', kind: 'child' }] }).state
  assert.equal(next.collections.people.length, 303); assert.equal(next.collections.households.at(-1)!.memberIds.length, 3)
  const original = fixture()
  rejects(() => command(original, 'people.createFamily', { householdName: 'Rejected', firstName: 'Parent', lastName: 'Test', birthDate: '1980-01-01', members: [{ firstName: 'Child', lastName: 'Test', birthDate: '2020-01-01', kind: 'spouse' }] }), 400)
  assert.equal(original.collections.people.length, 300); assert.equal(original.collections.households.length, 120)
})
test('direct command handlers recheck role and tenant without relying on applyCommand or navigation', () => {
  const state = fixture()
  rejects(() => peopleModule.commands['people.savePerson'].run(state, demoContext('parishioner'), { id: 'p009', firstName: 'Denied' }), 403)
  rejects(() => peopleModule.commands['people.merge'].run(state, demoContext('secretary'), { sourceId: 'p011', targetId: 'p012', reason: 'Denied' }), 403)
  rejects(() => peopleModule.commands['people.import'].run(state, demoContext('council'), { rows: [] }), 403)
  rejects(() => peopleModule.commands['people.preferences'].run(state, { ...demoContext('parishioner'), tenantId: 'other' }, { personId: 'p009', directoryVisible: true, emailConsent: false, smsConsent: false }), 403)
  rejects(() => peopleProjection(state, { ...demoContext('administrator'), tenantId: 'other' }), 403)
})
test('preferences recheck authoritative own family and reject foreign, spoofed and malformed writes', () => {
  const state = fixture()
  assert.equal(person(state,'p129').status,'deceased')
  rejects(() => command(state,'people.preferences',{personId:'p129',directoryVisible:true,emailConsent:true,smsConsent:true},'parishioner'),409)
  const changed = command(state, 'people.preferences', { personId: 'p249', expectedPreferenceVersion: 0, directoryVisible: true, emailConsent: false, smsConsent: true }, 'parishioner').state
  assert.equal(person(changed, 'p249').smsConsent, true)
  rejects(() => command(state, 'people.preferences', { personId: 'p010', directoryVisible: true, emailConsent: true, smsConsent: true }, 'parishioner'), 403)
  rejects(() => peopleModule.commands['people.preferences'].run(state, { ...demoContext('parishioner'), householdId: 'h010' }, { personId: 'p010', directoryVisible: true, emailConsent: true, smsConsent: true }), 403)
  rejects(() => command(state, 'people.preferences', { personId: 'p009', directoryVisible: 'true', emailConsent: false, smsConsent: false }, 'parishioner'), 400)
  state.collections.people.push({ ...makeRow('foreign-person', { householdId: 'h009' }), tenantId: 'other' })
  rejects(() => peopleModule.commands['people.preferences'].run(state, demoContext('parishioner'), { personId: 'foreign-person', directoryVisible: true, emailConsent: true, smsConsent: true }), 404)
})
test('staff profile validation protects identity, dates, contact, custom fields and terminal status', () => {
  const state = fixture()
  rejects(() => command(state, 'people.savePerson', { id: 'p011', tenantId: 'other' }), 400)
  rejects(() => command(state, 'people.savePerson', { id: 'p011', birthDate: '2026-02-30' }), 400)
  rejects(() => command(state, 'people.savePerson', { id: 'p011', birthDate: '2027-01-01' }), 400)
  rejects(() => command(state, 'people.savePerson', { id: 'p011', email: 'not-email' }), 400)
  rejects(() => command(state, 'people.savePerson', { id: 'p011', householdId: 'no-household' }), 404)
  rejects(() => command(state, 'people.savePerson', { id: 'p011', customFields: { constructor: 'bad' } }), 400)
  rejects(() => command(state, 'people.savePerson', { id: 'p011', status: 'deceased' }), 400)
  const deceased = command(state, 'people.savePerson', { id: 'p011', status: 'deceased', deceasedDate: '2026-10-01', reason: 'Fictional death notice' }).state
  assert.equal(deceased.collections.memberships.at(-1)!.status, 'deceased')
  rejects(() => command(deceased, 'people.savePerson', { id: 'p011', status: 'active' }), 400)
})
test('household move maintains member sets and transfer updates record history', () => {
  const state = fixture()
  const moved = command(state, 'people.savePerson', { id: 'p011', householdId: 'h012', tags: 'Demo, Family', customFields: { language: 'English', visits: 3 } }).state
  assert.ok(!moved.collections.households.find(row => row.id === 'h011')!.memberIds.includes('p011'))
  assert.ok(moved.collections.households.find(row => row.id === 'h012')!.memberIds.includes('p011'))
  rejects(() => command(moved, 'people.savePerson', { id: 'p011', status: 'transferred' }), 400)
  const transferred = command(moved, 'people.savePerson', { id: 'p011', status: 'transferred', transferParish: 'Fictional Holy Wisdom', reason: 'Fictional move' }).state
  assert.equal(transferred.collections.transfers.at(-1)!.personId, 'p011')
  assert.equal(transferred.collections.transfers.at(-1)!.direction, 'out')
  const returned = command(transferred, 'people.savePerson', { id: 'p011', status: 'active' }).state
  assert.equal(returned.collections.transfers.at(-1)!.direction, 'return')
})
test('relationship command enforces person references, scope, uniqueness, direction and spouse status', () => {
  const state = fixture()
  rejects(() => command(state, 'people.addRelationship', { fromPersonId: 'p009', toPersonId: 'p010', kind: 'extended_family' }, 'parishioner'), 403)
  rejects(() => command(state, 'people.addRelationship', { fromPersonId: 'p009', toPersonId: 'missing', kind: 'child' }), 404)
  rejects(() => command(state, 'people.addRelationship', { fromPersonId: 'p009', toPersonId: 'p009', kind: 'child' }), 400)
  rejects(() => command(state, 'people.addRelationship', { fromPersonId: 'p129', toPersonId: 'p009', kind: 'spouse' }), 409)
  rejects(() => command(state, 'people.addRelationship', { fromPersonId: 'p249', toPersonId: 'p009', kind: 'child' }), 400)
  rejects(() => command(state, 'people.addRelationship', { fromPersonId: 'p009', toPersonId: 'p249', kind: 'unsupported' }), 400)
  const next = command(state, 'people.addRelationship', { fromPersonId: 'p249', toPersonId: 'p009', kind: 'godchild' }, 'parishioner').state
  assert.equal(next.collections.relationships.at(-1)!.kind, 'godparent'); assert.equal(next.collections.relationships.at(-1)!.fromPersonId, 'p009')
})
test('safe uploaded photo accepts raster data URL and rejects SVG, remote and mismatched data', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII='
  assert.equal(validatePhoto(png), png); assert.equal(validatePhoto(''), '')
  rejects(() => validatePhoto('https://example.invalid/photo.png'), 400)
  rejects(() => validatePhoto('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), 400)
  rejects(() => validatePhoto('data:image/png;base64,aGVsbG8='), 400)
  const next = command(fixture(), 'people.savePerson', { id: 'p011', photoDataUrl: png }).state
  assert.equal(person(next, 'p011').photoDataUrl, png)
})
test('CSV parser handles BOM, quotes, commas and newlines; exports neutralize formulas', () => {
  const parsed = parsePeopleCsv('\uFEFFFirst,Last,Note\r\n"Anna","Fictional, Jr","one\ntwo"\r\n"Bela","Quote ""Family""","safe"\r\n')
  assert.equal(parsed[0].Last, 'Fictional, Jr'); assert.equal(parsed[0].Note, 'one\ntwo'); assert.equal(parsed[1].Last, 'Quote "Family"')
  rejects(() => parsePeopleCsv('a,a\n1,2'), 400); rejects(() => parsePeopleCsv('a,b\n"unclosed,2'), 400)
  const csv = exportPeople([makeRow('test', { firstName: '=1+1', lastName: '+cmd', email: '@formula', tags: ['A', 'B'] })])
  assert.ok(csv.includes("'=1+1")); assert.ok(csv.includes("'+cmd")); assert.ok(csv.includes("'@formula")); assert.ok(csv.includes('A; B'))
})
test('CSV mapping, duplicate review, atomic refusal and clean import are persistent commands', () => {
  const state = fixture(), input = [{ Given: 'New', Family: 'FictionalTest', Contact: 'newperson@example.invalid', Home: 'Test Import Family' }], mapping = { firstName: 'Given', lastName: 'Family', email: 'Contact', householdName: 'Home' }
  const preview = command(state, 'people.import', { rows: input, mapping, reviewOnly: true })
  assert.equal(preview.state.collections.people.length, 300); assert.equal(preview.result.validCount, 1)
  const committed = command(preview.state, 'people.import', { rows: input, mapping, reviewOnly: false })
  assert.equal(committed.state.collections.people.length, 301); assert.equal(committed.state.collections.households.length, 121)
  const duplicates = command(committed.state, 'people.import', { rows: input, mapping, reviewOnly: true })
  assert.equal(duplicates.result.duplicateCount, 1)
  rejects(() => command(committed.state, 'people.import', { rows: input, mapping }), 409)
  rejects(() => command(state, 'people.import', { rows: [{ firstName: 'Valid', lastName: 'FreshName' }, { firstName: '', lastName: 'Invalid' }] }), 409)
  assert.equal(state.collections.people.length, 300)
  const intra = command(state, 'people.import', { rows: [{ firstName: 'Batch', lastName: 'Duplicate' }, { firstName: 'Batch', lastName: 'Duplicate' }], reviewOnly: true })
  assert.equal(intra.result.duplicateCount, 1); assert.deepEqual(intra.result.review[1].candidateIds, ['import-row-1'])
})
test('approved merge rewrites shared graph references, removes self relationships and retains target consent', () => {
  const state = fixture()
  person(state, 'p011').directoryVisible = false; person(state, 'p012').directoryVisible = true
  const sourceSpouse = state.collections.relationships.find(row => row.kind === 'spouse' && [row.fromPersonId, row.toPersonId].includes('p012'))!
  sourceSpouse.status = 'inactive'
  state.collections.contributions.push(makeRow('gift1', { personId: 'p012', householdId: 'h012', amountCents: 10000, note: 'p012 is written in a note' }))
  state.collections.volunteers.push(makeRow('v1', { personId: 'p012' }))
  state.collections.assignments.push(makeRow('a1', { personId: 'p012', volunteerId: 'v1' }))
  state.collections.registrations.push(makeRow('reg1', { personId: 'p012', personIds: ['p012', 'p132'] }))
  state.collections.messages.push(makeRow('msg1', { recipientPersonIds: ['p012'], delivery: { personId: 'p012' } }))
  state.collections.sacramentalReferences.push(makeRow('ref1', { personId: 'p012', externalRecordId: 'p012' }))
  state.collections.relationships.push(makeRow('self-after-merge', { fromPersonId: 'p011', toPersonId: 'p012', kind: 'extended_family' }))
  const next = command(state, 'people.merge', { sourceId: 'p012', targetId: 'p011', reason: 'Reviewed fictional duplicate registrations' }).state
  assert.equal(next.collections.people.length, 299); assert.ok(!next.collections.people.some(row => row.id === 'p012'))
  assert.equal(next.collections.contributions[0].personId, 'p011'); assert.equal(next.collections.volunteers[0].personId, 'p011'); assert.equal(next.collections.assignments[0].personId, 'p011')
  assert.deepEqual(next.collections.registrations[0].personIds, ['p011', 'p132']); assert.deepEqual(next.collections.messages[0].recipientPersonIds, ['p011'])
  assert.equal(next.collections.messages[0].delivery.personId, 'p011'); assert.equal(next.collections.sacramentalReferences[0].personId, 'p011')
  assert.equal(next.collections.sacramentalReferences[0].externalRecordId, 'p012'); assert.equal(next.collections.contributions[0].note, 'p012 is written in a note')
  assert.equal(person(next, 'p011').directoryVisible, false)
  assert.ok(next.collections.relationships.every(row => row.fromPersonId !== row.toPersonId && row.fromPersonId !== 'p012' && row.toPersonId !== 'p012'))
  assert.ok(!next.collections.households.find(row => row.id === 'h012')!.memberIds.includes('p011'))
  assert.ok(next.collections.households.find(row => row.id === 'h011')!.memberIds.includes('p011'))
  assert.equal(next.collections.households.find(row => row.id === 'h012')!.anchorPersonId, 'p132')
  rejects(() => command(state, 'people.merge', { sourceId: 'p012', targetId: 'p011', reason: 'Not authorized' }, 'secretary'), 403)
  rejects(() => command(state, 'people.merge', { sourceId: 'p012', targetId: 'p011', reason: '' }), 400)
})
test('merge rejects conflicting spouses and removal or household relocation of core demo identities', () => {
  const state = fixture()
  rejects(() => command(state, 'people.merge', { sourceId: 'p012', targetId: 'p011', reason: 'Invalid marriage graph' }), 409)
  rejects(() => command(state, 'people.merge', { sourceId: 'p001', targetId: 'p011', reason: 'Would remove demo priest identity' }), 400)
  rejects(() => command(state, 'people.savePerson', { id: 'p009', householdId: 'h011' }), 400)
  const spouse = state.collections.relationships.find(row => row.kind === 'spouse' && row.fromPersonId === 'p012')!
  const ended = command(state, 'people.endRelationship', { id: spouse.id, reason: 'Reconciled duplicate household record' }).state
  assert.equal(ended.collections.relationships.find(row => row.id === spouse.id)!.status, 'inactive')
  assert.equal(command(ended, 'people.merge', { sourceId: 'p012', targetId: 'p011', reason: 'After family review' }).state.collections.people.length, 299)
  rejects(() => command(ended, 'people.endRelationship', { id: spouse.id, reason: 'Repeat' }), 409)
})
test('own-family correction remains pending until a different staff reviewer approves; replay protection', () => {
  const state = fixture(), oldEmail = person(state, 'p129').email
  const requested = command(state, 'people.requestCorrection', { personId: 'p129', changes: { email: 'corrected@example.invalid' }, reason: 'Typo in family contact' }, 'parishioner')
  assert.equal(person(requested.state, 'p129').email, oldEmail)
  const correctionId = requested.result.record!.id
  const own = peopleProjection(requested.state, demoContext('parishioner')).corrections!
  assert.equal(own.length, 1); assert.ok(!('before' in own[0])); assert.ok(!('householdId' in own[0]))
  const approved = command(requested.state, 'people.reviewCorrection', { id: correctionId, decision: 'approve', reason: 'Confirmed family request' }, 'secretary')
  assert.equal(person(approved.state, 'p129').email, 'corrected@example.invalid'); assert.equal(approved.state.collections.corrections.at(-1)!.status, 'approved')
  rejects(() => command(approved.state, 'people.reviewCorrection', { id: correctionId, decision: 'reject', reason: 'Second review' }), 409)
  rejects(() => command(requested.state, 'people.reviewCorrection', { id: correctionId, decision: 'approve', reason: 'Unauthorized' }, 'parishioner'), 403)
})
test('correction refuses other-family and private fields; self-review and stale approval rejected', () => {
  const state = fixture()
  rejects(() => command(state, 'people.requestCorrection', { personId: 'p011', changes: { email: 'x@example.invalid' }, reason: 'Not family' }, 'parishioner'), 403)
  rejects(() => command(state, 'people.requestCorrection', { personId: 'p009', changes: { status: 'active' }, reason: 'Not permitted field' }, 'parishioner'), 400)
  rejects(() => command(state, 'people.requestCorrection', { personId: 'p009', changes: {}, reason: 'No changes' }, 'parishioner'), 400)
  const requested = command(state, 'people.requestCorrection', { personId: 'p011', changes: { firstName: 'Requested' }, reason: 'Staff request' }, 'secretary')
  const id = requested.result.record!.id
  rejects(() => command(requested.state, 'people.reviewCorrection', { id, decision: 'approve', reason: 'Self review' }, 'secretary'), 403)
  const changed = command(requested.state, 'people.savePerson', { id: 'p011', firstName: 'Other change' }).state
  rejects(() => command(changed, 'people.reviewCorrection', { id, decision: 'approve', reason: 'Stale review' }), 409)
  const rejected = command(changed, 'people.reviewCorrection', { id, decision: 'reject', reason: 'Stale; ask family to resubmit' }).state
  assert.equal(person(rejected, 'p011').firstName, 'Other change'); assert.equal(rejected.collections.corrections.at(-1)!.status, 'rejected')
})

test('UI column mapping permits explicit Not mapped values without falling back to matching source fields', () => {
  const input = [{ firstName: 'Mapping', lastName: 'FictionalBrowser', phone: 'must-not-import', email: 'mapping@example.invalid' }]
  const mapping = { firstName: 'firstName', lastName: 'lastName', email: 'email', phone: '', birthDate: '', householdName: '', status: '' }
  const reviewed = command(fixture(), 'people.import', { rows: input, mapping, reviewOnly: true })
  assert.equal(reviewed.result.review[0].status, 'ready')
  const committed = command(reviewed.state, 'people.import', { rows: input, mapping })
  assert.equal(committed.state.collections.people.at(-1)!.phone, '')
  assert.equal(committed.state.collections.people.at(-1)!.status, 'active')
  rejects(() => command(fixture(), 'people.import', { rows: input, mapping: { unsupported: '' }, reviewOnly: true }), 400)
  const missing = command(fixture(), 'people.import', { rows: input, mapping: { firstName: '' }, reviewOnly: true })
  assert.equal(missing.result.review[0].status, 'invalid')
})
test('approved merge never rewrites arbitrary user-defined custom-field values that resemble identity keys', () => {
  const state = fixture()
  state.collections.relationships.find(row => row.kind === 'spouse' && row.fromPersonId === 'p012')!.status = 'inactive'
  person(state, 'p011').customFields = { favoritePersonId: 'p012', memberIds: 'p012' }
  const merged = command(state, 'people.merge', { sourceId: 'p012', targetId: 'p011', reason: 'Explicit identity reconciliation' }).state
  assert.deepEqual(person(merged, 'p011').customFields, { favoritePersonId: 'p012', memberIds: 'p012' })
})

test('treasurer can select a first-time private adult donor and household but not their child or profile history', () => {
  const registered = command(fixture(), 'people.createFamily', { householdName: 'First gift fictional household', firstName: 'First', lastName: 'Donor', birthDate: '1980-01-01', email: 'newgiver@example.invalid', staffNotes: 'PRIVATE', customFields: { private: 'PRIVATE' }, members: [{ firstName: 'Private', lastName: 'Child', birthDate: '2016-01-01', kind: 'child' }] })
  const parent = registered.result.record!, childId = registered.result.ids!.at(-1)!
  assert.equal(parent.directoryVisible, false)
  const treasury = projectState(registered.state, [peopleModule], demoContext('treasurer'))
  const donor = treasury.collections.people.find(row => row.id === parent.id)!
  assert.equal(donor.projection, 'donor_contact'); assert.equal(donor.email, 'newgiver@example.invalid')
  for (const field of ['staffNotes', 'customFields', 'birthDate', 'status', 'history', 'photoDataUrl']) assert.ok(!(field in donor))
  assert.ok(!treasury.collections.people.some(row => row.id === childId))
  assert.equal(treasury.collections.households.find(row => row.id === parent.householdId)!.projection, 'donor_household')
  assert.ok(!treasury.collections.memberships.some(row => row.personId === parent.id))
  const member = projectState(registered.state, [peopleModule], demoContext('parishioner'))
  assert.ok(!member.collections.people.some(row => row.id === parent.id || row.id === childId))
  assert.ok(!member.collections.households.some(row => row.id === parent.householdId))
})

test('recording a death retires current messaging and directory consent without removing historical facts', () => {
  const state = fixture()
  const listed = {directoryVisible:true,directoryContactVisible:true,emailConsent:true,smsConsent:true}
  Object.assign(person(state,'p011'),listed)
  const original = person(state,'p011').email
  const next = command(state,'people.savePerson',{id:'p011',status:'deceased',deceasedDate:'2026-08-01',reason:'Fictional notice'}).state
  for (const key of Object.keys(listed)) assert.equal(person(next,'p011')[key],false)
  assert.equal(person(next,'p011').email,original)
  const edit = command(next,'people.savePerson',{id:'p011',ecclesiasticalName:'Maria',...listed,reason:'Fictional correction'}).state
  for (const key of Object.keys(listed)) assert.equal(person(edit,'p011')[key],false)
  assert.equal(person(edit,'p011').ecclesiasticalName,'Maria')
  rejects(() => command(edit,'people.preferences',{personId:'p011',...listed},'administrator'),409)
})
