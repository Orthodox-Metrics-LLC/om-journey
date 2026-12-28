import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { applyCommand, ChmsError, createState, demoContext, makeRow, ROLE_IDS } from '../src/chms/core'
import type { ChmsContext, ChmsState, DomainModule } from '../src/chms/core'
import { workflowsModule, WORKFLOW_TYPES, validateWorkflowFields, workflowAnswer, workflowExport } from '../src/chms/modules/workflows'

const support: DomainModule = {
  id: 'isolated-workflow-references', collections: ['people', 'households', 'ministries', 'events', 'funds', 'campaigns', 'registrations', 'reservations', 'ministryApplications', 'financialRequests', 'worshipRequests', 'pledges'], commands: {},
  seed: () => ({
    people: [...ROLE_IDS.map((_, index) => makeRow(`p${String(index + 1).padStart(3, '0')}`, { firstName: 'Fictional', lastName: `Person ${index + 1}`, householdId: `h${String(index + 1).padStart(3, '0')}`, status: 'active', birthDate: '1980-01-01' })), makeRow('p010', { firstName: 'Other', householdId: 'h010', status: 'active' }), makeRow('p129', { firstName: 'Family adult', householdId: 'h009', status: 'active' }), makeRow('p249', { firstName: 'Family child', householdId: 'h009', status: 'active', birthDate: '2015-01-01' })],
    households: Array.from({ length: 10 }, (_, index) => makeRow(`h${String(index + 1).padStart(3, '0')}`, { name: `Fictional family ${index + 1}`, status: 'active' })),
    ministries: [makeRow('m001', { name: 'Choir', status: 'active', leaderPersonId: 'p006' }), makeRow('m005', { name: 'Sunday school', status: 'active', leaderPersonId: 'p010' }), makeRow('m999', { name: 'Retired ministry', status: 'inactive' })],
    events: [makeRow('e001', { title: 'Future public event', visibility: 'public', status: 'published', start: '2026-11-14T16:00:00Z', end: '2026-11-14T18:00:00Z' }), makeRow('e-private', { title: 'Private event', visibility: 'private', status: 'published', end: '2026-11-14T18:00:00Z' }), makeRow('e-draft', { title: 'Public draft', visibility: 'public', status: 'draft', end: '2026-11-14T18:00:00Z' }), makeRow('e-past', { title: 'Ended public event', visibility: 'public', status: 'published', end: '2026-10-14T18:00:00Z' })],
    funds: [makeRow('f001', { name: 'General parish fund', status: 'active' })], campaigns: [makeRow('c001', { name: 'Building campaign', fundId: 'f001', status: 'active' })],
    registrations: [makeRow('reg-own', { personId: 'p009', eventId: 'e001', householdId: 'h009', count: 3, status: 'confirmed' }), makeRow('reg-other', { personId: 'p010', householdId: 'h010', eventId: 'e001', status: 'confirmed' })],
    reservations: [makeRow('res-own', { facilityId: '101', eventId: 'e001', start: '2026-11-14T16:00:00Z', end: '2026-11-14T18:00:00Z', status: 'active' })],
    ministryApplications: [makeRow('ma-own', { personId: 'p009', ministryId: 'm001', status: 'pending' })],
    financialRequests: [makeRow('fin-own', { type: 'reimbursement', personId: 'p009', amountCents: 18750, status: 'submitted' }), makeRow('fin-wrong', { type: 'invoice', personId: 'p009', amountCents: 100, status: 'submitted' }), makeRow('fin-other', { type: 'reimbursement', personId: 'p010', amountCents: 18750, status: 'submitted' })],
    worshipRequests: [makeRow('wr-own', { type: 'memorial', personId: 'p009', householdId: 'h009', status: 'submitted' }), makeRow('wr-wrong', { type: 'certificate', personId: 'p009', status: 'submitted' })],
    pledges: [makeRow('pledge-own', { personId: 'p009', householdId: 'h009', amountCents: 18750, status: 'active' })],
  }),
  project: (state, context) => Object.fromEntries(support.collections.map(name => [name, state.collections[name].filter(row => row.tenantId === context.tenantId)])),
}
const modules = [support, workflowsModule]
const member = demoContext('parishioner'), administrator = demoContext('administrator'), secretary = demoContext('secretary'), priest = demoContext('priest'), treasurer = demoContext('treasurer'), leader = demoContext('ministry_leader'), maintenance = demoContext('maintenance')
const answers: Record<typeof WORKFLOW_TYPES[number], Record<string, any>> = {
  'office-inquiry': { question: 'Is there a coffee hour after Divine Liturgy?' },
  'new-member': { firstName: 'Fictional', lastName: 'Family', email: 'family@example.invalid', address: 'A fictional address', birthDate: '1980-01-01', consent: true, notes: 'Contact me' },
  visitor: { firstName: 'Fictional', lastName: 'Visitor', email: 'visitor@example.invalid', visitDate: '2026-11-08', interest: 'Visiting' },
  stewardship: { amount: '187.50', frequency: 'Annual', fundId: 'f001', startDate: '2026-11-04' },
  volunteer: { ministryId: 'm001', availability: 'Sunday mornings', consent: true },
  'baptism-wedding': { requestType: 'Baptism', preferredDate: '2026-11-14', ecclesiasticalName: 'Peter', sponsorPersonId: 'p129', notes: 'Please review preparation' },
  memorial: { deceasedName: 'Fictional departed', memorialDate: '2026-11-14', observance: 'Annual' },
  'sunday-school': { ministryId: 'm005', grade: 'Elementary', schoolYear: '2026–2027', emergencyContact: 'Fictional family contact', consent: true },
  'facility-rental': { facilityId: '101', startDate: '2026-11-14', endDate: '2026-11-14', attendees: '30', purpose: 'Family gathering', consent: true },
  maintenance: { facilityId: '101', assetId: '201', urgency: 'Routine', issue: 'Fictional equipment inspection' },
  reimbursement: { amount: '187.50', expenseDate: '2026-11-02', category: 'Supplies', purpose: 'Fictional supplies', receiptReference: 'DOC-FICTIONAL-1' },
  'event-registration': { eventId: 'e001', attendees: '3', consent: true },
}
function fixture() {
  let state = createState(modules), sequence = 0
  state.settings.operationsCatalog = { facilities: [{ id: '101', tenant_id: '1', name: 'Parish church', status: 'active' }, { id: '102', tenant_id: '1', name: 'Parish hall', status: 'active' }], assets: [{ id: '201', tenant_id: '1', name: 'Church equipment', status: 'active', facility_id: '101' }, { id: '202', tenant_id: '1', name: 'Hall equipment', status: 'active', facility_id: '102' }], vendors: [] }
  return { get state() { return state }, set state(next: ChmsState) { state = next }, execute(action: string, payload: Record<string, any>, context: ChmsContext = administrator, id = `workflow-test-${++sequence}`) { const result = applyCommand(state, modules, context, action, payload, id); state = result.state; return result.result }, submit(type: typeof WORKFLOW_TYPES[number], data = answers[type], personId = 'p009', context = member) { return this.execute('workflows.submit', { formId: `form-${type}`, personId, data }, context).record! } }
}
function denied(run: () => any, status?: number) { assert.throws(run, error => error instanceof ChmsError && (status === undefined || error.status === status)) }

test('seeds the eleven parish forms and a dedicated office question and owns only forms, submissions and workflowRuns', () => {
  const seeded = workflowsModule.seed()
  assert.deepEqual(Object.keys(seeded).sort(), ['forms', 'submissions', 'workflowRuns'])
  assert.deepEqual(seeded.forms!.map(row => row.type), [...WORKFLOW_TYPES])
  assert.equal(seeded.forms!.length, 12)
  assert.ok(seeded.forms!.every(row => row.fields.length >= (row.type === 'office-inquiry' ? 1 : 4) && row.status === 'published' && row.version === 1))
  assert.equal(seeded.submissions!.length, seeded.workflowRuns!.length)
})
test('all built-in forms submit typed answers, stable person references and persistent workflow histories', () => {
  const f = fixture(), before = f.state.collections.submissions.length
  for (const type of WORKFLOW_TYPES) { const record = f.submit(type); assert.equal(record.requesterPersonId, member.personId); assert.equal(record.personId, member.personId); assert.equal(record.status, 'submitted'); const run = f.state.collections.workflowRuns.find(row => row.id === record.workflowRunId)!; assert.equal(run.submissionId, record.id); assert.equal(run.history[0].event, 'submitted'); assert.ok(run.notifications.some((entry: any) => entry.recipientPersonId === 'p009')); if (['stewardship', 'reimbursement'].includes(type)) assert.equal(record.data.amount, 18750) }
  assert.equal(f.state.collections.submissions.length, before + WORKFLOW_TYPES.length)
  assert.equal(f.state.audit.length, WORKFLOW_TYPES.length)
})
test('requester cannot be supplied by a client and another family cannot be impersonated', () => {
  const f = fixture(), before = JSON.stringify(f.state)
  denied(() => f.execute('workflows.submit', { formId: 'form-visitor', personId: 'p010', data: answers.visitor }, member), 403)
  for (const key of ['requesterPersonId', 'requesterId', 'actorId', 'role', 'tenantId', 'status']) denied(() => f.execute('workflows.submit', { formId: 'form-visitor', personId: 'p009', data: answers.visitor, [key]: 'administrator' }, member), 400)
  denied(() => f.execute('workflows.submit', { formId: 'form-visitor', personId: 'p009', data: answers.visitor }, { ...member, householdId: 'h010' }), 403)
  denied(() => f.execute('workflows.submit', { formId: 'form-visitor', personId: 'p009', data: answers.visitor }, { ...member, tenantId: '2' }), 403)
  assert.equal(JSON.stringify(f.state), before)
})
test('family target is permitted, but spouse cannot browse or alter requests from another requester', () => {
  const f = fixture(), record = f.submit('sunday-school', answers['sunday-school'], 'p249'), spouse = { ...member, actorId: 'family-adult-principal', personId: 'p129' }
  assert.equal(record.householdId, 'h009')
  assert.ok(workflowsModule.project(f.state, member).submissions!.some(row => row.id === record.id))
  assert.ok(!workflowsModule.project(f.state, spouse).submissions!.some(row => row.id === record.id))
  denied(() => f.execute('workflows.note', { id: record.id, notes: 'Not mine' }, spouse), 403)
  denied(() => f.execute('workflows.cancel', { id: record.id, reason: 'Not mine' }, spouse), 403)
})
test('server validation rejects missing fields, malformed dates/money/enums/consent and unknown answer keys', () => {
  const f = fixture()
  const bad: [typeof WORKFLOW_TYPES[number], Record<string, any>][] = [
    ['visitor', { ...answers.visitor, email: 'invalid-email' }], ['visitor', { ...answers.visitor, firstName: '' }], ['visitor', { ...answers.visitor, visitDate: '2026-02-30' }], ['visitor', { ...answers.visitor, interest: 'Invented' }], ['reimbursement', { ...answers.reimbursement, amount: '1.001' }], ['reimbursement', { ...answers.reimbursement, amount: '-2' }], ['reimbursement', { ...answers.reimbursement, amount: '0' }], ['reimbursement', { ...answers.reimbursement, amount: '9007199254740992.00' }], ['reimbursement', { ...answers.reimbursement, expenseDate: '2026-11-05' }], ['volunteer', { ...answers.volunteer, consent: false }], ['event-registration', { ...answers['event-registration'], attendees: '1.5' }], ['visitor', { ...answers.visitor, requesterPersonId: 'p010' }], ['visitor', { ...answers.visitor, firstName: { bypass: true } }], ['facility-rental', { ...answers['facility-rental'], endDate: '2026-11-13' }], ['sunday-school', { ...answers['sunday-school'], ministryId: 'm001' }],
  ]
  for (const [type, data] of bad) denied(() => f.submit(type, data), 400)
})
test('reference controls reject unavailable, foreign, draft, ended and private records at command layer', () => {
  const f = fixture()
  denied(() => f.submit('volunteer', { ...answers.volunteer, ministryId: 'missing' }), 404)
  denied(() => f.submit('volunteer', { ...answers.volunteer, ministryId: 'm999' }), 403)
  for (const eventId of ['e-private', 'e-draft', 'e-past']) denied(() => f.submit('event-registration', { ...answers['event-registration'], eventId }))
  f.state.collections.events.push({ ...makeRow('foreign-event', { status: 'published', visibility: 'public' }), tenantId: '2' })
  denied(() => f.submit('event-registration', { ...answers['event-registration'], eventId: 'foreign-event' }), 404)
  denied(() => f.submit('baptism-wedding', { ...answers['baptism-wedding'], sponsorPersonId: 'p010' }), 403)
})
test('maintenance/facility references use tenant-scoped catalog and validate asset placement', () => {
  const f = fixture()
  denied(() => f.submit('maintenance', { ...answers.maintenance, assetId: '202' }), 400)
  denied(() => f.submit('maintenance', { ...answers.maintenance, facilityId: 'missing' }), 404)
  delete f.state.settings.operationsCatalog
  denied(() => f.submit('maintenance'), 404)
})
test('staff assignment, review and completion persist ordered history and prevent invalid transitions', () => {
  const f = fixture(), record = f.submit('visitor')
  denied(() => f.execute('workflows.assign', { id: record.id, assigneeRole: 'secretary' }, member), 403)
  denied(() => f.execute('workflows.complete', { expectedHistoryLength: 1, id: record.id, notes: 'Not reviewed', relatedRecordId: '' }, secretary), 409)
  f.execute('workflows.assign', { id: record.id, assigneeRole: 'secretary' }, administrator)
  f.execute('workflows.startReview', { id: record.id }, secretary)
  f.execute('workflows.note', { id: record.id, notes: 'Internal review information', visibility: 'staff' }, secretary)
  f.execute('workflows.review', { expectedHistoryLength: 4, id: record.id, decision: 'approve', reason: 'Registration information reviewed' }, secretary)
  f.execute('workflows.complete', { expectedHistoryLength: 5, id: record.id, notes: 'Reconciled current person profile', relatedRecordId: 'p009' }, secretary)
  const row = f.state.collections.submissions.find(row => row.id === record.id)!, run = f.state.collections.workflowRuns.find(candidate => candidate.id === row.workflowRunId)!
  assert.equal(row.status, 'completed'); assert.equal(row.relatedRecordId, 'p009'); assert.equal(run.status, 'completed'); assert.deepEqual(run.history.map((entry: any) => entry.sequence), [1, 2, 3, 4, 5, 6])
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 6, id: row.id, decision: 'reject', reason: 'Too late' }, secretary), 409)
  denied(() => f.execute('workflows.note', { id: row.id, notes: 'Too late' }, member), 409)
})
test('assigned ministry leader sees and processes only the assigned ministry; cannot reassign', () => {
  const f = fixture(), own = f.submit('volunteer'), other = f.submit('volunteer', { ...answers.volunteer, ministryId: 'm005' })
  f.execute('workflows.assign', { id: own.id, assigneeRole: 'ministry_leader' })
  f.execute('workflows.assign', { id: other.id, assigneeRole: 'ministry_leader' })
  const projected = workflowsModule.project(f.state, leader)
  assert.ok(projected.submissions!.some(row => row.id === own.id)); assert.ok(!projected.submissions!.some(row => row.id === other.id))
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 2, id: other.id, decision: 'approve', reason: 'Out of scope' }, leader), 403)
  denied(() => f.execute('workflows.assign', { id: own.id, assigneeRole: 'secretary' }, leader), 403)
  f.execute('workflows.review', { expectedHistoryLength: 2, id: own.id, decision: 'approve', reason: 'Availability reviewed' }, leader)
})
test('maintenance role can process a maintenance request only after explicit assignment', () => {
  const f = fixture(), record = f.submit('maintenance')
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 1, id: record.id, decision: 'approve', reason: 'Not assigned' }, maintenance), 403)
  f.execute('workflows.assign', { id: record.id, assigneeRole: 'maintenance' })
  f.execute('workflows.review', { expectedHistoryLength: 2, id: record.id, decision: 'approve', reason: 'Issue inspected' }, maintenance)
  f.execute('workflows.complete', { expectedHistoryLength: 3, id: record.id, notes: 'Tracked in original maintenance task TASK-FICTIONAL', relatedRecordId: '' }, maintenance)
  assert.equal(f.state.collections.submissions.find(row => row.id === record.id)!.status, 'completed')
})
test('finance and clergy details are not exposed to unauthorized staff or other families', () => {
  const f = fixture(), own = f.submit('memorial')
  const other = f.execute('workflows.submit', { formId:'form-memorial', personId:'p001', expectedHouseholdId:'h001', data:answers.memorial }, administrator).record!
  const memberProjection = workflowsModule.project(f.state, member), secretaryProjection = workflowsModule.project(f.state, secretary), treasurerProjection = workflowsModule.project(f.state, treasurer)
  assert.ok(memberProjection.submissions!.some(row => row.id === own.id)); assert.ok(!memberProjection.submissions!.some(row => row.id === other.id))
  assert.ok(secretaryProjection.submissions!.every(row => !['memorial', 'reimbursement', 'stewardship', 'baptism-wedding'].includes(row.formType)))
  assert.ok(treasurerProjection.submissions!.some(row => row.formType === 'reimbursement')); assert.ok(!treasurerProjection.submissions!.some(row => row.formType === 'memorial'))
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 1, id: own.id, decision: 'approve', reason: 'Not clergy' }, secretary), 403)
  denied(() => f.execute('workflows.assign', { id: own.id, assigneeRole: 'secretary' }, priest), 400)
})
test('sensitive intake approval never mutates finance, clergy records or official references', () => {
  const f = fixture(), record = f.submit('reimbursement'), priorFinance = structuredClone(f.state.collections.financialRequests), priorWorship = structuredClone(f.state.collections.worshipRequests)
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 1, id: record.id, decision: 'approve', reason: 'By requester' }, member), 403)
  f.execute('workflows.review', { expectedHistoryLength: 1, id: record.id, decision: 'approve', reason: 'Evidence checked; finance approval still required' }, treasurer)
  assert.deepEqual(f.state.collections.financialRequests, priorFinance); assert.deepEqual(f.state.collections.worshipRequests, priorWorship); assert.deepEqual(f.state.collections.financialEntries, []); assert.deepEqual(f.state.collections.sacramentalReferences, [])
  const self = f.submit('reimbursement', answers.reimbursement, treasurer.personId, treasurer)
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 1, id: self.id, decision: 'approve', reason: 'Self approval' }, treasurer), 403)
  f.execute('workflows.review', { expectedHistoryLength: 1, id: self.id, decision: 'approve', reason: 'Independent intake check' }, priest)
})
test('completion rejects mismatched person, domain type and amount; requires domain linking capability', () => {
  const f = fixture(), record = f.submit('reimbursement')
  f.execute('workflows.review', { expectedHistoryLength: 1, id: record.id, decision: 'approve', reason: 'Evidence checked' }, treasurer)
  denied(() => f.execute('workflows.complete', { expectedHistoryLength: 2, id: record.id, notes: 'Wrong person', relatedRecordId: 'fin-other' }, treasurer), 400)
  denied(() => f.execute('workflows.complete', { expectedHistoryLength: 2, id: record.id, notes: 'Wrong type', relatedRecordId: 'fin-wrong' }, treasurer), 400)
  denied(() => f.execute('workflows.complete', { expectedHistoryLength: 2, id: record.id, notes: 'Clergy can review intake but lacks finance.manage', relatedRecordId: 'fin-own' }, priest), 403)
  f.execute('workflows.complete', { expectedHistoryLength: 2, id: record.id, notes: 'Financial request created; domain approval is separate', relatedRecordId: 'fin-own' }, treasurer)
  assert.equal(f.state.collections.financialRequests.find(row => row.id === 'fin-own')!.status, 'submitted')
})
test('private notes, internal identities and unsupported persisted fields are removed from member projections', () => {
  const f = fixture(), record = f.submit('visitor')
  f.execute('workflows.note', { id: record.id, notes: 'PRIVATE STAFF MARKER', visibility: 'staff' }, secretary)
  f.state.collections.submissions.find(row => row.id === record.id)!.staffSecret = 'PRIVATE RECORD MARKER'
  f.state.collections.submissions.find(row => row.id === record.id)!.data.undeclaredSecret = 'PRIVATE DATA MARKER'
  const projected = workflowsModule.project(f.state, member), encoded = JSON.stringify(projected)
  assert.ok(!encoded.includes('PRIVATE STAFF MARKER')); assert.ok(!encoded.includes('PRIVATE RECORD MARKER')); assert.ok(!encoded.includes('PRIVATE DATA MARKER')); assert.ok(!encoded.includes('requesterActorId')); assert.ok(!encoded.includes('readByActorIds'))
  assert.deepEqual(Object.keys(projected).sort(), ['forms', 'submissions', 'workflowRuns'])
  const current = projected.submissions!.find(row => row.id === record.id)!
  assert.ok(!Object.hasOwn(current, 'staffSecret'))
  const serializedBefore = JSON.stringify(f.state); current.data.firstName = 'Projected mutation'; assert.equal(JSON.stringify(f.state), serializedBefore)
})
test('workflow run projection rejects mismatched requester linkage instead of leaking history', () => {
  const f = fixture(), record = f.submit('visitor'), run = f.state.collections.workflowRuns.find(row => row.id === record.workflowRunId)!
  run.requesterPersonId = 'p010'; run.history.push({ sequence: 2, at: '2026-11-04T15:00:00Z', event: 'note_added', notes: 'FOREIGN HISTORY MARKER', visibility: 'requester' })
  assert.ok(!JSON.stringify(workflowsModule.project(f.state, member)).includes('FOREIGN HISTORY MARKER'))
})
test('notification read action is recipient-scoped, persistent and does not expose staff recipients', () => {
  const f = fixture(), record = f.submit('visitor'), run = f.state.collections.workflowRuns.find(row => row.id === record.workflowRunId)!
  const own = run.notifications.find((entry: any) => entry.recipientPersonId === 'p009'), staff = run.notifications.find((entry: any) => entry.recipientRole === 'secretary')
  denied(() => f.execute('workflows.acknowledge', { id: record.id, notificationId: staff.id }, member), 404)
  f.execute('workflows.acknowledge', { id: record.id, notificationId: own.id }, member)
  const projectedRun = workflowsModule.project(f.state, member).workflowRuns!.find(row => row.id === run.id)!
  assert.equal(projectedRun.notifications.find((entry: any) => entry.id === own.id).read, true)
  assert.ok(!projectedRun.notifications.some((entry: any) => entry.id === staff.id))
})
test('rejection and requester withdrawal are final, reasoned transitions', () => {
  const f = fixture(), rejected = f.submit('visitor'), withdrawn = f.submit('visitor')
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 1, id: rejected.id, decision: 'reject', reason: '' }, secretary), 400)
  f.execute('workflows.review', { expectedHistoryLength: 1, id: rejected.id, decision: 'reject', reason: 'Missing registration evidence' }, secretary)
  f.execute('workflows.cancel', { id: withdrawn.id, reason: 'No longer needed' }, member)
  denied(() => f.execute('workflows.assign', { id: rejected.id, assigneeRole: 'secretary' }), 409)
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 2, id: withdrawn.id, decision: 'approve', reason: 'Too late' }, secretary), 409)
})
test('schema builder validates safe keys, reference types and strict bounds', () => {
  for (const key of ['requesterPersonId', 'status', '__proto__', 'constructor', 'personId']) denied(() => validateWorkflowFields([{ key, label: 'Illegal', type: 'text', required: true }]), 400)
  denied(() => validateWorkflowFields([{ key: 'safe', label: 'Unsafe reference', type: 'reference', collection: 'financialRequests', required: true }]), 400)
  denied(() => validateWorkflowFields([{ key: 'safe', label: 'Unsafe type', type: 'script', required: true }]), 400)
  denied(() => validateWorkflowFields([{ key: 'count', label: 'Count', type: 'integer', required: true, min: 10, max: 1 }]), 400)
  denied(() => validateWorkflowFields([{ key: 'choice', label: 'Choice', type: 'select', required: true, options: ['Same', 'Same'] }]), 400)
})
test('visual-builder commands create drafts, publish, version and archive without rewriting old submissions', () => {
  const f = fixture(), fields = [{ key: 'details', label: 'Request details', type: 'textarea', required: true }, { key: 'budget', label: 'Expected cost', type: 'money', required: false, min: 1 }]
  denied(() => f.execute('workflows.saveForm', { type: 'visitor', title: 'Unauthorized', description: 'Not staff', fields, isPublic: true, assigneeRole: 'secretary' }, member), 403)
  const form = f.execute('workflows.saveForm', { type: 'visitor', title: 'Reusable custom intake', description: 'A tested schema', fields, isPublic: true, assigneeRole: 'secretary' }, secretary).record!
  denied(() => f.execute('workflows.submit', { formId: form.id, personId: 'p009', data: { details: 'Before publication' } }, member), 403)
  f.execute('workflows.setFormStatus', { id: form.id, status: 'published' }, secretary)
  const record = f.execute('workflows.submit', { formId: form.id, personId: 'p009', data: { details: 'Original answers', budget: '10.10' } }, member).record!
  f.execute('workflows.saveForm', { id: form.id, type: 'visitor', title: 'Version two', description: 'Updated schema', fields: [{ key: 'different', label: 'New question', type: 'text', required: true }], isPublic: true, assigneeRole: 'secretary' }, secretary)
  const preserved = f.state.collections.submissions.find(row => row.id === record.id)!
  assert.equal(preserved.formVersion, 1); assert.equal(preserved.data.budget, 1010); assert.equal(preserved.schemaSnapshot[0].key, 'details')
  f.execute('workflows.setFormStatus', { id: form.id, status: 'archived' }, secretary)
  denied(() => f.execute('workflows.submit', { formId: form.id, personId: 'p009', data: { different: 'Archived' } }, member), 403)
  assert.ok(workflowsModule.project(f.state, member).submissions!.some(row => row.id === record.id)); assert.ok(!workflowsModule.project(f.state, member).forms!.some(row => row.id === form.id))
})
test('private custom forms do not appear or accept member requests', () => {
  const f = fixture(), form = f.execute('workflows.saveForm', { type: 'visitor', title: 'Private intake', description: 'Staff only', fields: [{ key: 'details', label: 'Details', type: 'text', required: true }], isPublic: false, assigneeRole: 'secretary' }, secretary).record!
  f.execute('workflows.setFormStatus', { id: form.id, status: 'published' }, secretary)
  assert.ok(!workflowsModule.project(f.state, member).forms!.some(row => row.id === form.id))
  denied(() => f.execute('workflows.submit', { formId: form.id, personId: 'p009', data: { details: 'Denied' } }, member), 403)
})
test('idempotent submission retries do not duplicate records, runs, audit or notifications', () => {
  const f = fixture(), payload = { formId: 'form-visitor', personId: 'p009', data: answers.visitor }
  const first = f.execute('workflows.submit', payload, member, 'retry-command'), revision = f.state.revision, second = f.execute('workflows.submit', payload, member, 'retry-command')
  assert.equal(first.record!.id, second.record!.id); assert.equal(f.state.revision, revision)
  denied(() => f.execute('workflows.submit', { ...payload, data: { ...answers.visitor, firstName: 'Different' } }, member, 'retry-command'), 409)
})
test('queue export is computed from projected records and uses exact decimals and CSV injection protection', () => {
  const f = fixture(), record = f.submit('reimbursement'), projected = workflowsModule.project(f.state, member)
  assert.equal(workflowAnswer(record.schemaSnapshot.find((field: any) => field.key === 'amount'), record.data.amount), '$187.50')
  const csv = workflowExport(projected); assert.match(csv, /187\.50/); assert.ok(csv.includes(record.id)); assert.ok(!csv.includes('requesterActorId'))
  projected.submissions![0].formTitle = '=HYPERLINK("malicious")'; assert.ok(workflowExport(projected).includes("'=HYPERLINK"))
})
test('isolated API service commits workflows to disk and survives restart without runtime or IndexedDB writes', async () => {
  const { createChmsService } = await import('../server/chms-api')
  const directory = await mkdtemp(path.join(tmpdir(), 'omj-workflows-'))
  try {
    const storagePath = path.join(directory, 'isolated-workflows.json'), service = createChmsService({ storagePath, modules })
    const first = await service.execute(member, 'workflows.submit', { formId: 'form-visitor', personId: 'p009', data: answers.visitor }, 'persisted-workflow')
    assert.ok(first.result.record)
    await service.execute(secretary, 'workflows.review', { expectedHistoryLength: 1, id: first.result.record!.id, decision: 'approve', reason: 'Persistence check' }, 'persisted-review')
    const restarted = createChmsService({ storagePath, modules }), loaded = await restarted.snapshot(member), row = loaded.collections.submissions.find(row => row.id === first.result.record!.id)!
    assert.equal(row.status, 'approved'); assert.equal(row.reviewReason, 'Persistence check')
    const disk = JSON.parse(await readFile(storagePath, 'utf8')); assert.ok(disk.receipts['persisted-workflow']); assert.equal(disk.collections.workflowRuns.find((run: any) => run.submissionId === row.id).history.length, 2)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('full workflow staff retain reassignment authority even when the request is assigned to their own role', () => {
  const f = fixture(), record = f.submit('volunteer')
  f.execute('workflows.assign', { id: record.id, assigneeRole: 'priest' }, administrator)
  f.execute('workflows.assign', { id: record.id, assigneeRole: 'secretary' }, priest)
  assert.equal(f.state.collections.submissions.find(row => row.id === record.id)!.assigneeRole, 'secretary')
})
test('ministry leadership is checked against the authoritative ministry record, not just context labels', () => {
  const f = fixture(), record = f.submit('volunteer')
  f.execute('workflows.assign', { id: record.id, assigneeRole: 'ministry_leader' })
  f.state.collections.ministries.find(row => row.id === 'm001')!.leaderPersonId = 'p010'
  denied(() => f.execute('workflows.review', { expectedHistoryLength: 2, id: record.id, decision: 'approve', reason: 'Former leader' }, leader), 403)
  assert.deepEqual(workflowsModule.project(f.state, leader), { forms: [], submissions: [], workflowRuns: [] })
})
test('workflow commands preserve all collections owned by other modules', () => {
  const f = fixture(), before = Object.fromEntries(Object.entries(f.state.collections).filter(([key]) => !['forms', 'submissions', 'workflowRuns'].includes(key)))
  const preserved = structuredClone(before), record = f.submit('visitor')
  f.execute('workflows.assign', { id: record.id, assigneeRole: 'secretary' })
  f.execute('workflows.review', { expectedHistoryLength: 2, id: record.id, decision: 'approve', reason: 'Intake review' }, secretary)
  f.execute('workflows.complete', { expectedHistoryLength: 3, id: record.id, notes: 'Existing profile reconciled', relatedRecordId: 'p009' }, secretary)
  const after = Object.fromEntries(Object.entries(f.state.collections).filter(([key]) => !['forms', 'submissions', 'workflowRuns'].includes(key)))
  assert.deepEqual(after, preserved)
})

test('staff decisions require the linked history reviewed and reject a late family correction without consuming the retry', () => {
  const f = fixture(), record = f.submit('office-inquiry')
  const answer = { id: record.id, decision: 'answer', reason: 'This earlier reply should never be saved.' }
  denied(() => f.execute('workflows.review', answer, secretary), 400)
  for (const value of [null, '1', -1, 1.5, false, Number.MAX_SAFE_INTEGER + 1]) {
    denied(() => f.execute('workflows.review', { ...answer, expectedHistoryLength: value }, secretary), 400)
  }
  f.execute('workflows.note', { id: record.id, notes: 'Correction from the family' }, member)
  const before = structuredClone(f.state)
  const stale = { ...answer, expectedHistoryLength: 1 }
  denied(() => f.execute('workflows.review', stale, member), 403)
  denied(() => f.execute('workflows.review', stale, secretary, 'old-answer'), 409)
  assert.deepEqual(f.state, before)
  const revised = { ...answer, reason: 'Thank you for the correction.', expectedHistoryLength: 2 }
  f.execute('workflows.review', revised, secretary, 'revised-answer')
  const saved = f.state
  f.execute('workflows.review', revised, secretary, 'revised-answer')
  assert.equal(f.state.revision, saved.revision)
  assert.equal(f.state.collections.workflowRuns.find(row => row.id === record.workflowRunId)!.history.length, 3)
  assert.equal(f.state.collections.submissions.find(row => row.id === record.id)!.reviewReason, revised.reason)
})

test('other requests and read receipts do not invalidate a review, but a new staff note blocks completion', () => {
  const f = fixture(), { id, workflowRunId } = f.submit('office-inquiry')
  const run = f.state.collections.workflowRuns.find(row => row.id === workflowRunId)!
  f.submit('visitor')
  const note = run.notifications.find((row: any) => row.recipientRole === 'secretary')
  f.execute('workflows.acknowledge', { id, notificationId: note.id }, secretary)
  f.execute('workflows.review', { id, expectedHistoryLength: 1, decision: 'approve', reason: 'Checking with the priest.' }, secretary)
  const finish = { id, notes: 'Thanks for your patience.' }
  denied(() => f.execute('workflows.complete', finish, secretary), 400)
  f.execute('workflows.note', { id, notes: 'Private staff information', visibility: 'staff' }, priest)
  denied(() => f.execute('workflows.complete', { ...finish, expectedHistoryLength: 2 }, secretary), 409)
  assert.equal(f.state.collections.submissions.find(row => row.id === id)!.status, 'approved')
  const projected = workflowsModule.project(f.state, member)
  assert.doesNotMatch(JSON.stringify(projected), /Private staff information/)
  f.execute('workflows.complete', { ...finish, expectedHistoryLength: 3 }, secretary)
  assert.equal(f.state.collections.submissions.find(row => row.id === id)!.status, 'completed')
})
