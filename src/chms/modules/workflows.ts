import { noticesByAuthor } from './notice-authorship'
import { currentRosterMember, requestMember } from './member-scope'
import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_DATE, DEMO_NOW, decimal, findRow, makeRow, moneyCents, reference, requireCapability, ROLE_IDS, rows, safeCsv, text, updateRow, usd } from '../core'
import { careField, privateIntake, privateUpdate, schoolRequest } from '../intake/privacy'
import type { ChmsContext, ChmsRole, ChmsRow, ChmsState, CollectionName, Collections, DomainModule } from '../core'

export const WORKFLOW_TYPES = ['new-member', 'visitor', 'stewardship', 'volunteer', 'baptism-wedding', 'memorial', 'sunday-school', 'facility-rental', 'maintenance', 'reimbursement', 'event-registration', 'office-inquiry'] as const
export const OFFICE_INQUIRY_ID = 'form-office-inquiry'
export const INTAKE_FAMILY_CHANGED = 'The family record changed. No request was submitted. Check the applicant and any family choices before trying again.'
export type WorkflowType = typeof WORKFLOW_TYPES[number]
export type WorkflowFieldType = 'text' | 'textarea' | 'email' | 'date' | 'select' | 'integer' | 'money' | 'reference' | 'facility' | 'asset' | 'boolean'
export interface WorkflowField { key: string; label: string; type: WorkflowFieldType; required: boolean; help?: string; options?: string[]; collection?: CollectionName; maxLength?: number; min?: number; max?: number }
export interface WorkflowHandoff { label: string; href: string; capability: string; collection?: CollectionName; authority: string }
export const WORKFLOW_HANDOFFS: Record<WorkflowType, WorkflowHandoff> = {
  'office-inquiry': { label: 'Return to request queue', href: '/forms', capability: 'forms.manage', authority: 'Use completion notes to share your final reply with the requester.' },
  'new-member': { label: 'Review this household', href: '/people/welcome', capability: 'people.manage', collection: 'people', authority: 'People staff must register or reconcile the family; this form never creates an authentication account.' },
  visitor: { label: 'Open visitor directory intake', href: '/people', capability: 'people.manage', collection: 'people', authority: 'People staff must create or reconcile the visitor profile.' },
  stewardship: { label: 'Open stewardship services', href: '/stewardship', capability: 'giving.manage', collection: 'pledges', authority: 'Giving staff must record a pledge or contribution explicitly; form review does not post money.' },
  volunteer: { label: 'Open ministry applications', href: '/ministries', capability: 'ministries.manage', collection: 'ministryApplications', authority: 'Ministry staff must review the application and create volunteer assignments in Ministries.' },
  'baptism-wedding': { label: 'Open clergy preparation requests', href: '/orthodox', capability: 'worship.clergy', collection: 'worshipRequests', authority: 'Only clergy may decide preparation and authorize OM Records references; this is intake, not sacramental approval.' },
  memorial: { label: 'Open memorial requests', href: '/orthodox', capability: 'worship.clergy', collection: 'worshipRequests', authority: 'Clergy must separately authorize the memorial request.' },
  'sunday-school': { label: 'Open Sunday school ministry', href: '/ministries', capability: 'ministries.manage', collection: 'ministryApplications', authority: 'Ministry staff must register the child in the appropriate ministry after consent review.' },
  'facility-rental': { label: 'Open calendar and reservations', href: '/events', capability: 'events.manage', collection: 'reservations', authority: 'Events staff must separately validate capacity, conflicts and reservation terms.' },
  maintenance: { label: 'Open maintenance tasks', href: '/maintenance', capability: 'operations.assigned', authority: 'Closing this parish request leaves maintenance tasks unchanged.' },
  reimbursement: { label: 'Open financial requests', href: '/stewardship', capability: 'finance.manage', collection: 'financialRequests', authority: 'Finance staff must create the reimbursement request and obtain domain approval before any ledger posting.' },
  'event-registration': { label: 'Open event registration', href: '/events', capability: 'events.manage', collection: 'registrations', authority: 'Events staff must separately validate capacity, waitlists, family scope and simulated payment.' },
}
const kinds: WorkflowFieldType[] = ['text', 'textarea', 'email', 'date', 'select', 'integer', 'money', 'reference', 'facility', 'asset', 'boolean']
const referenceCollections: CollectionName[] = ['people', 'ministries', 'events', 'funds', 'campaigns']
const forbidden = ['__proto__', 'constructor', 'prototype', 'tenantId', 'actorId', 'requesterId', 'requesterPersonId', 'requesterActorId', 'personId', 'householdId', 'status', 'assigneeRole', 'workflowRunId', 'relatedRecordId']
const statuses = ['submitted', 'assigned', 'in_review', 'approved', 'rejected', 'completed', 'cancelled']
const finalStatuses = ['rejected', 'completed', 'cancelled']
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function plain(value: unknown, label: string): Record<string, any> { if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${label} must be a plain object.`); return value as Record<string, any> }
function keys(payload: Record<string, any>, allowed: string[]) { plain(payload, 'Action'); for (const key of Object.keys(payload)) if (!allowed.includes(key)) fail(`Unsupported action field: ${key}.`) }
function scope(state: ChmsState, context: ChmsContext, capability = 'portal.self') { if (context.tenantId !== state.tenantId) fail('Parish scope does not match.', 403); requireCapability(context, capability); const actor = findRow(state, 'people', context.personId, context); if (!context.actorId || actor.householdId !== context.householdId) fail('Your family identity does not match the parish record.', 403); if (context.role === 'ministry_leader') { const ministry = reference(state, 'ministries', context.ministryId, context)!; if (ministry.leaderPersonId !== context.personId || ministry.status !== 'active') fail('Your ministry leadership identity does not match the parish record.', 403) } }
function family(state: ChmsState, context: ChmsContext, person: ChmsRow) {
  const actor = findRow(state, 'people', context.personId, context)
  assertOwn(context, person.id, person.householdId)
  const home = reference(state, 'households', person.householdId, context)!
  if (actor.householdId !== context.householdId || !can(context, 'people.manage') &&
      (!requestMember(actor, home) || !requestMember(person, home))) fail('Your family identity does not match the parish record.', 403)
  return home
}
function sensitivity(type: WorkflowType): 'standard' | 'finance' | 'clergy' | 'school' { return type === 'sunday-school' ? 'school' : ['stewardship', 'reimbursement'].includes(type) ? 'finance' : ['baptism-wedding', 'memorial'].includes(type) ? 'clergy' : 'standard' }
function typeOf(form: ChmsRow): WorkflowType { if (!WORKFLOW_TYPES.includes(form.type)) fail('This form has an unsupported workflow type.'); return form.type }
export function workflowStaffAccess(context: ChmsContext, type: WorkflowType): boolean { if (type === 'new-member' || type === 'office-inquiry' || type === 'sunday-school') return can(context, 'forms.read') && can(context, 'people.manage'); const kind = sensitivity(type); return can(context, 'forms.read') && (kind === 'standard' || kind === 'finance' && can(context, 'finance.read') || kind === 'clergy' && can(context, 'worship.clergy')) }
export function workflowAssigneeRoles(type: WorkflowType): ChmsRole[] { if (type === 'sunday-school') return ['administrator','secretary','priest','ministry_leader']; if (type === 'new-member' || type === 'office-inquiry') return ['administrator', 'secretary', 'priest']; const kind = sensitivity(type); if (kind === 'clergy') return ['administrator', 'priest']; if (kind === 'finance') return ['administrator', 'priest', 'treasurer']; return ['administrator', 'secretary', 'operations', 'priest', ...(type === 'volunteer' ? ['ministry_leader' as const] : []), ...(type === 'maintenance' ? ['maintenance' as const] : [])] }
// A school leader receives a specific assigned request, never a whole-school queue.
// The service verifies the current ministry and leader before reads or commands.
function assignmentAccess(context: ChmsContext, record: ChmsRow) {
  if (record.assigneeRole !== context.role) return false
  if (context.role === 'maintenance') return record.formType === 'maintenance' && can(context, 'operations.assigned')
  if (context.role !== 'ministry_leader' || !can(context, 'ministries.manage') || !context.ministryId ||
    record.data?.ministryId !== context.ministryId) return false
  return record.formType === 'volunteer' || record.formType === 'sunday-school' &&
    statuses.includes(record.status) && !finalStatuses.includes(record.status)
}
function currentSchoolAssignment(state: ChmsState, context: ChmsContext, record: ChmsRow) {
  if (!assignmentAccess(context, record)) return false
  // A stale role on a submission is insufficient after a household change
  // or when the linked workflow was closed or reassigned independently.
  const current = rows(state, 'workflowRuns', context).some(run =>
    run.id === record.workflowRunId && run.submissionId === record.id && run.formId === record.formId &&
    run.status === record.status && run.assigneeRole === context.role && run.personId === record.personId &&
    run.householdId === record.householdId && run.requesterPersonId === record.requesterPersonId)
  const home = rows(state, 'households', context).find(group => group.id === record.householdId)
  return current && requestMember(rows(state, 'people', context).find(person => person.id === record.personId), home) &&
    rows(state, 'ministries', context).some(row => row.id === context.ministryId && row.status === 'active' &&
      row.leaderPersonId === context.personId && /sunday school/i.test(row.name))
}
function defaultAssignee(form: ChmsRow) {
  // Older school templates could route new requests to the operations team.
  return form.type === 'sunday-school' && !workflowAssigneeRoles(form.type).includes(form.assigneeRole) ? 'secretary' : form.assigneeRole
}
export function workflowCanManage(context: ChmsContext, record: ChmsRow): boolean { if (sensitivity(record.formType) === 'finance') return workflowStaffAccess(context, record.formType) && (can(context, 'finance.manage') || can(context, 'finance.approve')); if (sensitivity(record.formType) === 'clergy') return workflowStaffAccess(context, record.formType) && can(context, 'worship.clergy'); return workflowStaffAccess(context, record.formType) && can(context, 'forms.manage') || assignmentAccess(context, record) }
function canAssign(context: ChmsContext, record: ChmsRow) { return workflowCanManage(context, record) && !assignmentAccess(context, record) }
function submission(state: ChmsState, context: ChmsContext, id: unknown): ChmsRow {
  const record = reference(state, 'submissions', id, context)!
  if (!WORKFLOW_TYPES.includes(record.formType) || !statuses.includes(record.status)) fail('Submission schema or status is invalid.')
  const form = reference(state, 'forms', record.formId, context)!
  if (typeOf(form) !== record.formType) fail('Submission and form types do not match.')
  if (schoolRequest(record) && !workflowStaffAccess(context,'sunday-school')) {
    const permitted = assignmentAccess(context,record) ? currentSchoolAssignment(state,context,record) : ownProjection(state,context,record)
    if (!permitted) fail('This request is unavailable for your role.', 403)
  }
  const person = reference(state, 'people', record.personId, context)!
  if (person.householdId !== record.householdId) fail('The family record changed; staff must reconcile this submission.', 409)
  return record
}
function requireManager(context: ChmsContext, record: ChmsRow) { if (!workflowCanManage(context, record)) fail('This submission is outside your workflow role and assignment.', 403) }
function requireRequester(state: ChmsState, context: ChmsContext, record: ChmsRow) {
  if (record.requesterPersonId !== context.personId || record.requesterActorId !== context.actorId ||
      !workflowStaffAccess(context, record.formType) && !ownProjection(state, context, record)) {
    fail('Only the original requester may perform this action.', 403)
  }
}
function runOf(state: ChmsState, context: ChmsContext, record: ChmsRow): ChmsRow { const run = reference(state, 'workflowRuns', record.workflowRunId, context)!; if (run.submissionId !== record.id || run.requesterPersonId !== record.requesterPersonId || run.formId !== record.formId) fail('Workflow linkage is invalid.'); return run }
// Only staff decisions use this precondition. Their linked, role-projected run
// includes every history entry, even when the text itself is withheld. Read
// receipts, edits on other requests and the fixed demo clock cannot change it.
export const INTAKE_CHANGED = 'This request has changed. Review the latest activity before continuing.'
function requireCurrentReview(state: ChmsState, context: ChmsContext, record: ChmsRow, expected: unknown) {
  if (!Number.isSafeInteger(expected) || Number(expected) < 0) fail('Check the current request history before continuing.')
  const run = runOf(state, context, record)
  if (run.personId !== record.personId || run.householdId !== record.householdId ||
    !Array.isArray(run.history) || run.history.length !== expected) fail(INTAKE_CHANGED, 409)
}

// Only the office shortcut crosses from an approved form into Events. Check
// this handoff in the same transaction that books the named attendees.
export function requireEventIntake(state: ChmsState, context: ChmsContext, payload: Record<string, unknown>) {
  requireCapability(context, 'events.manage')
  scope(state, context, 'forms.manage')
  const record = submission(state, context, payload.intakeId)
  requireManager(context, record)
  if (record.formType !== 'event-registration' || record.status !== 'approved') fail('Review the approved event request before registering.', 409)
  requireCurrentReview(state, context, record, payload.expectedHistoryLength)
  if (record.data.attendees > 1 && !can(context,'people.read') && record.householdId !== context.householdId) {
    fail('Ask the parish office to verify the household roster.',403)
  }
  if (record.data.eventId !== payload.eventId || record.personId !== payload.personId ||
      record.data.attendees !== payload.count || !Array.isArray(payload.participantIds) ||
      (record.data.attendees > 1 && record.householdId !== payload.householdId)) {
    fail('Select the named attendees for the requested event and party size.')
  }
  const person = reference(state, 'people', record.personId, context)
  const home = reference(state, 'households', record.householdId, context)
  if (!requestMember(person, home)) fail('Review the current household before registering.', 409)
}
function history(state: ChmsState, context: ChmsContext, record: ChmsRow, event: string, from: string, notes: string, visibility: 'requester' | 'staff' = 'requester') {
  const run = runOf(state, context, record)
  const entry = { sequence: (run.history ?? []).length + 1, at: DEMO_NOW, event, from, to: record.status, actorId: context.actorId, actorRole: context.role, notes, visibility }
  run.history = [...(run.history ?? []), entry]
  run.status = record.status
  run.assigneeRole = record.assigneeRole
  run.updatedAt = DEMO_NOW
  record.updatedAt = DEMO_NOW
  if (visibility === 'requester') notify(run, entry, privateIntake(record) ? privateUpdate : notes || `Request ${record.status.replaceAll('_', ' ')}.`, { recipientPersonId: record.requesterPersonId })
  if (record.assigneeRole) notify(run, entry, `Request ${record.id}: ${event.replaceAll('_', ' ')}.`, { recipientRole: record.assigneeRole })
  return run
}
function notify(run: ChmsRow, entry: { event: string; actorId: string }, message: string, recipient: Record<string, string>) {
  const list = run.notifications ?? []
  run.notifications = [...list, { id: `${run.id}-n${list.length + 1}`, at: DEMO_NOW, event: entry.event, authorActorId: entry.actorId, message, ...recipient, readByActorIds: [] }]
}
function transition(state: ChmsState, context: ChmsContext, record: ChmsRow, next: string, event: string, notes: string) { const from = record.status; updateRow(state, 'submissions', record.id, { status: next }, context); return history(state, context, record, event, from, notes) }

export function validateWorkflowFields(value: unknown): WorkflowField[] {
  if (!Array.isArray(value) || !value.length || value.length > 30) fail('Define between 1 and 30 form fields.')
  const used = new Set<string>()
  return value.map(source => {
    const field = plain(source, 'Form field'); keys(field, ['key', 'label', 'type', 'required', 'help', 'options', 'collection', 'maxLength', 'min', 'max'])
    const key = text(field.key, 'Field key', true, 50)
    if (!/^[a-z][A-Za-z0-9_]*$/.test(key) || forbidden.includes(key) || used.has(key)) fail('Field keys must be safe, unique identifiers, not identity or status fields.'); used.add(key)
    if (!kinds.includes(field.type)) fail('Choose a supported field type.')
    if (typeof field.required !== 'boolean') fail('A field must explicitly declare whether it is required.')
    const result: WorkflowField = { key, label: text(field.label, 'Field label', true, 100), type: field.type, required: field.required, help: text(field.help, 'Field help', false, 300) }
    if (field.type === 'select') { if (!Array.isArray(field.options) || field.options.length < 1 || field.options.length > 30) fail('Select fields need between 1 and 30 choices.'); result.options = [...new Set(field.options.map((option: unknown) => text(option, 'Choice', true, 100)))]; if (result.options.length !== field.options.length) fail('Choices must be unique.') }
    else if (field.options !== undefined) fail('Only select fields accept choices.')
    if (field.type === 'reference') { if (!referenceCollections.includes(field.collection)) fail('Choose a supported reference collection.'); result.collection = field.collection }
    else if (field.collection !== undefined) fail('Only reference fields declare a collection.')
    if (field.maxLength !== undefined) { if (!Number.isSafeInteger(field.maxLength) || field.maxLength < 1 || field.maxLength > 4000 || !['text', 'textarea', 'email'].includes(field.type)) fail('Text length must be between 1 and 4000.'); result.maxLength = field.maxLength }
    for (const limit of ['min', 'max'] as const) if (field[limit] !== undefined) { if (!['integer', 'money'].includes(field.type) || !Number.isSafeInteger(field[limit]) || field[limit] < 0 || field[limit] > 100000000) fail('Numeric bounds must be nonnegative safe integers; money bounds are cents.'); result[limit] = field[limit] }
    if (result.min !== undefined && result.max !== undefined && result.min > result.max) fail('Minimum must not exceed maximum.')
    return result
  })
}
function catalogReference(state: ChmsState, context: ChmsContext, kind: 'facilities' | 'assets', id: string) { const record = (state.settings.operationsCatalog?.[kind] ?? []).find((row: any) => row.id === id && row.tenant_id === context.tenantId); if (!record) fail('Synchronize the existing operations catalog before selecting this facility or asset.', 404); if (['inactive', 'retired', 'disposed'].includes(record.status)) fail('This operational record is not active.'); return record }
function dataReference(state: ChmsState, context: ChmsContext, field: WorkflowField, value: string) { const row = reference(state, field.collection!, value, context)!; if (field.collection === 'people') family(state, context, row); if (field.collection === 'events') { if (row.visibility !== 'public' && row.isPublic !== true && !can(context, 'events.manage')) fail('This event is not available to your role.', 403); if (row.status !== 'published' || row.end && row.end <= DEMO_NOW) fail('Choose an open published event.'); if (row.registrationOpen === false) fail('Registration is closed for this event.') } if (field.collection === 'ministries') { if (row.status !== 'active' || row.isPublic === false && !can(context, 'ministries.manage') || row.visibility === 'private' && !can(context, 'ministries.manage')) fail('This ministry is not available for applications.', 403); if (context.role === 'ministry_leader' && !can(context, 'forms.manage') && (row.id !== context.ministryId || row.leaderPersonId !== context.personId)) fail('Choose your assigned ministry.', 403) } if (['funds', 'campaigns'].includes(field.collection!)) { if (row.status !== 'active' || row.isPublic === false && !can(context, 'giving.manage') || row.visibility === 'private' && !can(context, 'giving.manage')) fail('This stewardship record is unavailable.', 403) } return row }
function validateData(state: ChmsState, context: ChmsContext, form: ChmsRow, value: unknown, home: ChmsRow): Record<string, any> {
  const data = plain(value, 'Form answers'), fields = validateWorkflowFields(form.fields); keys(data, fields.map(field => field.key)); const result: Record<string, any> = {}
  for (const field of fields) {
    const input = data[field.key]
    if (field.type === 'boolean') { if (input === undefined || input === '') { if (field.required) fail(`${field.label} is required.`); continue } if (![true, false, 'true', 'false'].includes(input)) fail(`${field.label} must be yes or no.`); result[field.key] = input === true || input === 'true'; if (field.required && !result[field.key]) fail(`${field.label} must be accepted.`); continue }
    if (input === undefined || input === null || input === '') { if (field.required) fail(`${field.label} is required.`); continue }
    if (!['string', 'number'].includes(typeof input) || typeof input === 'number' && !Number.isFinite(input)) fail(`${field.label} must be a simple value.`)
    const v = text(input, field.label, field.required, field.maxLength ?? 2000)
    if (!v) { if (field.required) fail(`${field.label} is required.`); continue }
    if (field.type === 'date') result[field.key] = businessDate(v, field.label)
    else if (field.type === 'money') { const cents = moneyCents(v); if (field.min !== undefined && cents < field.min || field.max !== undefined && cents > field.max) fail(`${field.label} is outside the supported amount range.`); result[field.key] = cents }
    else if (field.type === 'integer') { if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v))) fail(`${field.label} must be a whole nonnegative number.`); const n = Number(v); if (field.min !== undefined && n < field.min || field.max !== undefined && n > field.max) fail(`${field.label} is outside the allowed range.`); result[field.key] = n }
    else if (field.type === 'select') { if (!field.options?.includes(v)) fail(`Choose a valid ${field.label.toLowerCase()}.`); result[field.key] = v }
    else if (field.type === 'email') { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(`${field.label} must be a valid email address.`); result[field.key] = v }
    else if (field.type === 'reference') {
      const row = dataReference(state, context, field, v)
      if (field.collection === 'people' && form.type === 'baptism-wedding' && field.key === 'sponsorPersonId' &&
          !requestMember(row, home)) fail(INTAKE_FAMILY_CHANGED,409)
      result[field.key] = v
    }
    else if (field.type === 'facility' || field.type === 'asset') { catalogReference(state, context, field.type === 'facility' ? 'facilities' : 'assets', v); result[field.key] = v }
    else result[field.key] = v
  }
  if (result.endDate && result.startDate && result.endDate < result.startDate) fail('End date must be on or after start date.')
  if (result.birthDate && result.birthDate > DEMO_DATE) fail('Birth date cannot be after the demo business date.')
  if (result.expenseDate && result.expenseDate > DEMO_DATE) fail('Expense date cannot be after the demo business date.')
  if (result.assetId && result.facilityId) { const asset = catalogReference(state, context, 'assets', result.assetId); if (asset.facility_id !== result.facilityId) fail('The asset does not belong to the selected facility.') }
  if (form.type === 'sunday-school' && result.ministryId) { const ministry = reference(state, 'ministries', result.ministryId, context)!; if (!/sunday school/i.test(ministry.name)) fail('Choose the Sunday school ministry for this registration.') }
  return result
}
const f = (key: string, label: string, type: WorkflowFieldType = 'text', required = true, extra: Partial<WorkflowField> = {}): WorkflowField => ({ key, label, type, required, ...extra })
const builtins: { type: WorkflowType; title: string; description: string; fields: WorkflowField[]; assigneeRole: ChmsRole }[] = [
  { type: 'new-member', title: 'New member / family registration', description: 'Submit family information for staff registration or reconciliation.', assigneeRole: 'secretary', fields: [f('firstName', 'First name'), f('lastName', 'Last name'), f('email', 'Contact email', 'email'), f('address', 'Household address', 'textarea'), f('birthDate', 'Birth date', 'date', false), f('consent', 'I consent to staff contacting me about this request', 'boolean'), f('notes', 'Family information', 'textarea', false)] },
  { type: 'visitor', title: 'Visitor welcome', description: 'Let the parish know about your visit and interest.', assigneeRole: 'secretary', fields: [f('firstName', 'First name'), f('lastName', 'Last name'), f('email', 'Contact email', 'email'), f('visitDate', 'Visit date', 'date'), f('interest', 'Interest', 'select', true, { options: ['Visiting', 'Learning about Orthodoxy', 'Membership'] }), f('notes', 'How may we help?', 'textarea', false)] },
  { type: 'stewardship', title: 'Stewardship commitment', description: 'Request follow-up for a giving commitment. No payment is taken.', assigneeRole: 'treasurer', fields: [f('amount', 'Commitment amount (USD)', 'money', true, { min: 1 }), f('frequency', 'Frequency', 'select', true, { options: ['One time', 'Monthly', 'Annual'] }), f('fundId', 'Fund', 'reference', false, { collection: 'funds' }), f('startDate', 'Commitment start', 'date'), f('notes', 'Stewardship note', 'textarea', false)] },
  { type: 'volunteer', title: 'Volunteer interest', description: 'Request a ministry application and review availability.', assigneeRole: 'secretary', fields: [f('ministryId', 'Ministry', 'reference', true, { collection: 'ministries' }), f('availability', 'Availability', 'textarea'), f('experience', 'Experience or training', 'textarea', false), f('consent', 'I agree to staff contacting me about volunteering', 'boolean')] },
  { type: 'baptism-wedding', title: 'Baptism / wedding preparation', description: 'Private clergy intake only. Sacramental decisions remain with clergy.', assigneeRole: 'priest', fields: [f('requestType', 'Preparation', 'select', true, { options: ['Baptism', 'Wedding'] }), f('preferredDate', 'Preferred date', 'date'), f('ecclesiasticalName', 'Ecclesiastical name'), f('sponsorPersonId', 'Sponsor in your family (optional)', 'reference', false, { collection: 'people' }), f('notes', 'Preparation information', 'textarea')] },
  { type: 'memorial', title: 'Memorial request', description: 'Private request for clergy review and liturgical scheduling.', assigneeRole: 'priest', fields: [f('deceasedName', 'Name of the departed'), f('memorialDate', 'Requested date', 'date'), f('observance', 'Observance', 'select', true, { options: ['Forty days', 'Annual', 'Other'] }), f('notes', 'Memorial information', 'textarea', false)] },
  { type: 'sunday-school', title: 'Sunday school registration', description: 'Register interest for a child in your household with parental consent.', assigneeRole: 'secretary', fields: [f('ministryId', 'Sunday school ministry', 'reference', true, { collection: 'ministries' }), f('grade', 'Class level', 'select', true, { options: ['Preschool', 'Elementary', 'Middle school', 'High school'] }), f('schoolYear', 'School year', 'text', true, { maxLength: 20 }), f('emergencyContact', 'Emergency contact'), f('allergies', 'Allergies or access needs', 'textarea', false), f('consent', 'I am the parent / guardian and consent to registration', 'boolean')] },
  { type: 'facility-rental', title: 'Facility rental request', description: 'Request use of an existing parish facility; staff must check conflicts.', assigneeRole: 'operations', fields: [f('facilityId', 'Existing parish facility', 'facility'), f('startDate', 'Start date', 'date'), f('endDate', 'End date', 'date'), f('attendees', 'Expected attendance', 'integer', true, { min: 1, max: 10000 }), f('purpose', 'Purpose / requested hours', 'textarea'), f('consent', 'I agree to staff reviewing parish rental terms', 'boolean')] },
  { type: 'maintenance', title: 'Maintenance request', description: 'Tell the parish what needs attention, where it is and how soon help is needed.', assigneeRole: 'operations', fields: [f('facilityId', 'Existing parish facility', 'facility'), f('assetId', 'Existing equipment (optional)', 'asset', false), f('urgency', 'Urgency', 'select', true, { options: ['Routine', 'Soon', 'Urgent'] }), f('issue', 'Issue and location', 'textarea')] },
  { type: 'reimbursement', title: 'Reimbursement request', description: 'Submit expense evidence for finance intake. No approval or payment is posted.', assigneeRole: 'treasurer', fields: [f('amount', 'Requested amount (USD)', 'money', true, { min: 1 }), f('expenseDate', 'Expense date', 'date'), f('category', 'Expense category', 'select', true, { options: ['Supplies', 'Travel', 'Hospitality', 'Other'] }), f('purpose', 'Business purpose', 'textarea'), f('receiptReference', 'Receipt / evidence reference', 'text', true, { help: 'Provide the existing document reference; file uploads are not part of this intake.' })] },
  { type: 'event-registration', title: 'Event registration request', description: 'Request individual or family registration; events services enforce capacity.', assigneeRole: 'secretary', fields: [f('eventId', 'Parish event', 'reference', true, { collection: 'events' }), f('attendees', 'People attending', 'integer', true, { min: 1, max: 20 }), f('accessibility', 'Access needs', 'textarea', false), f('consent', 'I consent to registration follow-up', 'boolean')] },
  { type: 'office-inquiry', title: 'Parish office question', description: 'Ask the parish office a question. You can read the reply in My Parish.', assigneeRole: 'secretary',
    fields: [f('question', 'Your question', 'textarea', true, { maxLength: 1500, help: 'Use fictional details only. Leave out confidential pastoral, medical and financial information.' })] },
]
function builtinForm(definition: typeof builtins[number]) {
  return makeRow(`form-${definition.type}`, { ...definition, status: 'published', isPublic: true, version: 1, sensitivity: sensitivity(definition.type), fields: validateWorkflowFields(definition.fields) })
}
// Existing demo stores predate this form. Project it without changing the saved
// state, then persist it atomically with its first successful edit or submission.
// An archived, unpublished or customized version always takes precedence.
function missingOfficeForm(state: ChmsState) {
  if (!state.settings.demo || state.collections.forms.some(row => row.id === OFFICE_INQUIRY_ID)) return
  const form = builtinForm(builtins.find(item => item.type === 'office-inquiry')!)
  if (form.tenantId === state.tenantId) return form
}
function writableForm(state: ChmsState, context: ChmsContext, id: unknown) {
  if (id === OFFICE_INQUIRY_ID) {
    const missing = missingOfficeForm(state)
    if (missing) state.collections.forms.push(missing)
  }
  return reference(state, 'forms', id, context)!
}
function seed(): Partial<Collections> {
  const forms = builtins.map(builtinForm)
  const submissions: ChmsRow[] = [], workflowRuns: ChmsRow[] = []
  const examples: { type: WorkflowType; data: Record<string, any> }[] = [
    { type: 'new-member', data: { firstName: 'Peter', lastName: 'Iris009', email: 'fictional.person9@example.invalid', address: '109 Fictional Parish Lane, Demo City', consent: true, notes: 'Please review our family registration.' } },
    { type: 'memorial', data: { deceasedName: 'Fictional departed parishioner', memorialDate: '2026-11-14', observance: 'Annual', notes: 'Please contact me to confirm the service.' } },
    { type: 'reimbursement', data: { amount: 18750, expenseDate: '2026-11-02', category: 'Supplies', purpose: 'Fictional parish supplies', receiptReference: 'Fictional receipt reference; not an uploaded file' } },
  ]
  examples.forEach((example, index) => { const form = forms.find(row => row.type === example.type)!; const id = `sub${String(index + 1).padStart(4, '0')}`, runId = `run${String(index + 1).padStart(4, '0')}`; submissions.push(makeRow(id, { formId: form.id, formVersion: 1, formTitle: form.title, formType: form.type, personId: 'p009', householdId: 'h009', requesterPersonId: 'p009', requesterActorId: 'demo-chms:parishioner', status: 'submitted', assigneeRole: form.assigneeRole, data: example.data, schemaSnapshot: form.fields, workflowRunId: runId, reviewDecision: '', reviewReason: '', relatedRecordId: '', relatedCollection: '', completedAt: '' })); const run = makeRow(runId, { submissionId: id, formId: form.id, personId: 'p009', householdId: 'h009', requesterPersonId: 'p009', requesterActorId: 'demo-chms:parishioner', status: 'submitted', assigneeRole: form.assigneeRole, history: [{ sequence: 1, at: DEMO_NOW, event: 'submitted', from: '', to: 'submitted', actorId: 'demo-chms:parishioner', actorRole: 'parishioner', notes: 'Fictional demonstration request submitted.', visibility: 'requester' }], notifications: [] }); notify(run, run.history[0], 'Your request was submitted for staff review.', { recipientPersonId: 'p009' }); notify(run, run.history[0], `New ${form.title} request.`, { recipientRole: form.assigneeRole }); workflowRuns.push(run) })
  return { forms, submissions, workflowRuns }
}
const identity = (row: ChmsRow) => ({ id: row.id, tenantId: row.tenantId, createdAt: row.createdAt, updatedAt: row.updatedAt })
function pick(row: ChmsRow, fields: string[]) { return { ...identity(row), ...Object.fromEntries(fields.filter(key => Object.hasOwn(row, key)).map(key => [key, structuredClone(row[key])])) } as ChmsRow }
function projectedFields(value: unknown): WorkflowField[] {
  if (!Array.isArray(value)) return []
  try { return validateWorkflowFields(value.map(field => Object.fromEntries(['key', 'label', 'type', 'required', 'help', 'options', 'collection', 'maxLength', 'min', 'max'].filter(key => Object.hasOwn(field, key)).map(key => [key, structuredClone(field[key])])))) } catch { return [] }
}
function projectSubmission(row: ChmsRow, staff: boolean): ChmsRow {
  const result = pick(row, ['formId', 'formVersion', 'formTitle', 'formType', 'personId', 'householdId', 'requesterPersonId', 'status', 'assigneeRole', 'workflowRunId', 'reviewDecision', 'reviewReason', 'relatedRecordId', 'relatedCollection', 'completedAt'])
  result.schemaSnapshot = projectedFields(row.schemaSnapshot)
  result.data = Object.fromEntries(result.schemaSnapshot.filter((field: WorkflowField) => Object.hasOwn(row.data ?? {}, field.key) && ['string', 'number', 'boolean'].includes(typeof row.data[field.key])).map((field: WorkflowField) => [field.key, row.data[field.key]]))
  if (staff) result.requesterActorId = row.requesterActorId
  return result
}
function ownProjection(state: ChmsState, context: ChmsContext, row: ChmsRow) {
  if (row.requesterPersonId !== context.personId || row.requesterActorId !== context.actorId || row.householdId !== context.householdId) return false
  const home = rows(state, 'households', context).find(group => group.id === context.householdId)
  const people = rows(state, 'people', context)
  return requestMember(people.find(person => person.id === context.personId), home) &&
    requestMember(people.find(person => person.id === row.personId), home)
}
// Each requester-visible history entry generates one personal notice. Match
// in creation order (the demo clock can give multiple entries the same time).
// Only expose a signal, never a staff identity or the text in a role notice.
function requesterUpdates(run: ChmsRow, context: ChmsContext) {
  const updates = new Set<ChmsRow>()
  if (run.requesterActorId !== context.actorId || run.requesterPersonId !== context.personId) return updates
  const timeline = (run.history ?? []).filter((item:ChmsRow) => item.visibility === 'requester')
  const notices = (run.notifications ?? []).filter((item:ChmsRow) =>
    !item.recipientRole && item.recipientPersonId === context.personId)
  if (timeline.length !== notices.length) return updates
  notices.forEach((notice:ChmsRow, index:number) => {
    const entry = timeline[index]
    if (entry.at === notice.at && entry.event === notice.event && entry.actorId && entry.actorId !== context.actorId &&
      ['note_added','review_approved','review_rejected','completed'].includes(entry.event)) updates.add(notice)
  })
  return updates
}

function project(state: ChmsState, context: ChmsContext): Partial<Collections> {
  const actor = rows(state, 'people', context).find(row => row.id === context.personId)
  if (context.tenantId !== state.tenantId || !can(context, 'portal.self') || !actor || actor.householdId !== context.householdId) return { forms: [], submissions: [], workflowRuns: [] }
  if (context.role === 'ministry_leader' && !rows(state, 'ministries', context).some(row => row.id === context.ministryId && row.leaderPersonId === context.personId && row.status === 'active')) return { forms: [], submissions: [], workflowRuns: [] }
  const definitions = rows(state, 'forms', context)
  const missing = missingOfficeForm(state)
  if (missing) definitions.push(missing)
  const forms = definitions.filter(row => WORKFLOW_TYPES.includes(row.type) &&
    (row.status === 'published' && row.isPublic === true || workflowStaffAccess(context, row.type) && can(context, 'forms.manage')))
    .map(row => ({ ...pick(row, ['type', 'title', 'description', 'status', 'isPublic', 'version']),
      sensitivity:sensitivity(row.type), assigneeRole:defaultAssignee(row), fields:projectedFields(row.fields) }))
  const formTypes = new Map(definitions.map(row => [row.id, row.type]))
  const staffIds = new Set<string>()
  const submissions = rows(state, 'submissions', context).flatMap(row => {
    if (!WORKFLOW_TYPES.includes(row.formType)) return []
    const school = schoolRequest(row) || formTypes.get(row.formId) === 'sunday-school'
    if (school && (row.formType !== 'sunday-school' || formTypes.get(row.formId) !== row.formType)) return []
    const assigned = school ? currentSchoolAssignment(state, context, row) : assignmentAccess(context, row)
    const staff = workflowStaffAccess(context, row.formType) || assigned
    const requester = ownProjection(state, context, row)
    if (!staff && !requester) return []
    if (staff) staffIds.add(row.id)
    const record = projectSubmission(row, staff)
    if (privateIntake(row) && !requester && !workflowStaffAccess(context, 'sunday-school') && !(school && assigned)) {
      // Preserve ordinary registration details without granting care information
      // to general event, finance or operations roles.
      record.careRestricted = true
      record.schemaSnapshot = record.schemaSnapshot.filter((field:WorkflowField) => !careField(field.key))
      for (const key of Object.keys(record.data)) if (careField(key)) delete record.data[key]
      delete record.reviewReason
    }
    return [record]
  })
  const visible = new Map(submissions.map(row => [row.id, row]))
  const workflowRuns = rows(state, 'workflowRuns', context).flatMap(row => {
    const record = visible.get(row.submissionId)
    if (!record || record.workflowRunId !== row.id || record.formId !== row.formId || record.personId !== row.personId ||
      record.householdId !== row.householdId || record.requesterPersonId !== row.requesterPersonId) return []
    const staff = staffIds.has(record.id)
    const result = pick(row, ['submissionId', 'formId', 'personId', 'householdId', 'requesterPersonId', 'status', 'assigneeRole'])
    result.history = (row.history ?? []).filter((entry: ChmsRow) => staff || entry.visibility === 'requester').map((entry: ChmsRow) => ({
      sequence: entry.sequence, at: entry.at, event: entry.event, from: entry.from, to: entry.to,
      notes: record.careRestricted ? 'Private details withheld.' : entry.notes, visibility: entry.visibility,
      ...(staff ? { actorId: entry.actorId, actorRole: entry.actorRole } : {}),
    }))
    const updates = requesterUpdates(row, context)
    const ownNotices = noticesByAuthor(row, context.actorId, 'form')
    result.notifications = (row.notifications ?? []).filter((entry: ChmsRow) =>
      entry.recipientPersonId === context.personId || staff && entry.recipientRole === context.role)
      .map((entry: ChmsRow) => ({ id:entry.id, at:entry.at, event:entry.event,
        message: privateIntake(record) ? privateUpdate : entry.message,
        ...(updates.has(entry) ? { requesterUpdate:true } : {}),
        read: ownNotices.has(entry) || (entry.readByActorIds ?? []).includes(context.actorId) }))
    return [result]
  })
  return { forms, submissions, workflowRuns }
}
export function workflowAnswer(field: WorkflowField, value: unknown): string { if (value === undefined || value === null || value === '') return '—'; if (field.type === 'money' && Number.isSafeInteger(value)) return usd(Number(value)); if (field.type === 'boolean') return value === true ? 'Yes' : 'No'; return String(value) }
export function workflowExport(projected: Partial<Collections>): string {
  return safeCsv([['Submission ID', 'Form', 'Version', 'Person ID', 'Requester person ID', 'Status', 'Assigned role', 'Created',
    'Review outcome', 'Review reason', 'Related collection', 'Related record ID', 'Answers'],
  ...(projected.submissions ?? []).map(row => {
    // Even office exports are portable. Keep private free text and identifiers
    // inside the protected request, including on older standard-classified forms.
    const restricted = privateIntake(row)
    const answers = restricted ? 'Private details withheld' : JSON.stringify(Object.fromEntries((row.schemaSnapshot ?? [])
      .map((field: WorkflowField) => [field.label, field.type === 'money' && Number.isSafeInteger(row.data?.[field.key]) ?
        decimal(row.data[field.key]) : row.data?.[field.key] ?? ''])))
    return [row.id, row.formTitle, row.formVersion, restricted ? '' : row.personId, restricted ? '' : row.requesterPersonId,
      row.status, row.assigneeRole, row.createdAt, row.reviewDecision, restricted ? '' : row.reviewReason,
      row.relatedCollection, restricted ? '' : row.relatedRecordId, answers]
  })])
}
export const workflowsModule: DomainModule = {
  id: 'workflows', collections: ['forms', 'submissions', 'workflowRuns'], seed, project,
  commands: {
    'workflows.submit': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context); keys(payload, ['formId', 'personId', 'data', 'expectedHouseholdId']); const form = writableForm(state, context, payload.formId); const type = typeOf(form)
      if (form.status !== 'published' || form.isPublic !== true && !workflowStaffAccess(context, type)) fail('This form is not published for your role.', 403)
      const person = reference(state, 'people', payload.personId, context)!
      const home = family(state, context, person)
      if (person.householdId !== context.householdId && !workflowStaffAccess(context, type)) fail('You cannot submit a private request for another family.', 403)
      if (['deceased', 'transferred'].includes(person.status)) fail('A new request requires a current living parish person.')
      // Staff can manage both homes. Pin an on-behalf-of draft to the
      // reviewed applicant's household even if the staff role could use either.
      if (can(context, 'people.manage')) {
        const expected = 'expectedHouseholdId' in payload ? payload.expectedHouseholdId :
          person.id === context.personId ? context.householdId : undefined
        if (expected !== home.id || !requestMember(person, home)) fail(INTAKE_FAMILY_CHANGED,409)
      } else if ('expectedHouseholdId' in payload) fail('Only parish staff can use office household review.',403)
      const data = validateData(state, context, form, payload.data, home)
      const record = addRow(state, 'submissions', { formId: form.id, formVersion: form.version, formTitle: form.title, formType: type, personId: person.id, householdId: person.householdId, requesterPersonId: context.personId, requesterActorId: context.actorId, status: 'submitted', assigneeRole: defaultAssignee(form), data, schemaSnapshot: validateWorkflowFields(form.fields), workflowRunId: '', reviewDecision: '', reviewReason: '', relatedRecordId: '', relatedCollection: '', completedAt: '' }, 'sub')
      const run = addRow(state, 'workflowRuns', { submissionId: record.id, formId: form.id, personId: person.id, householdId: person.householdId, requesterPersonId: context.personId, requesterActorId: context.actorId, status: 'submitted', assigneeRole: record.assigneeRole, history: [], notifications: [] }, 'run'); record.workflowRunId = run.id
      history(state, context, record, 'submitted', '', 'Request submitted for staff review.')
      return { message: type === 'office-inquiry' ? 'Your question is saved. Look for the reply in My Parish under Requests.' : 'Request submitted. No domain approval, payment or live message was performed.', record: projectSubmission(record, workflowStaffAccess(context, type)), ids: [record.id, run.id] }
    } },
    'workflows.assign': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context); keys(payload, ['id', 'assigneeRole']); const record = submission(state, context, payload.id); if (!canAssign(context, record)) fail('Only authorized workflow staff may assign this request.', 403)
      if (!['submitted', 'assigned', 'in_review'].includes(record.status)) fail('Only an open intake request may be assigned.', 409)
      const role = text(payload.assigneeRole, 'Assignee role', true) as ChmsRole; if (!ROLE_IDS.includes(role) || !workflowAssigneeRoles(record.formType).includes(role)) fail('Choose an authorized role for this form.')
      updateRow(state, 'submissions', record.id, { assigneeRole: role }, context); transition(state, context, record, 'assigned', 'assigned', `Assigned to ${role.replaceAll('_', ' ')}.`)
      return { message: 'Request assigned and local notification recorded.', ids: [record.id, record.workflowRunId] }
    } },
    'workflows.startReview': { capability: 'portal.self', run(state, context, payload) { scope(state, context); keys(payload, ['id']); const record = submission(state, context, payload.id); requireManager(context, record); if (!['submitted', 'assigned'].includes(record.status)) fail('Review can start only for submitted or assigned requests.', 409); transition(state, context, record, 'in_review', 'review_started', 'Staff review started.'); return { message: 'Request is now in review.', ids: [record.id, record.workflowRunId] } } },
    'workflows.review': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context); keys(payload, ['id', 'decision', 'reason', 'expectedHistoryLength']); const record = submission(state, context, payload.id); requireManager(context, record)
      requireCurrentReview(state, context, record, payload.expectedHistoryLength)
      if (!['submitted', 'assigned', 'in_review'].includes(record.status)) fail('This request has already been reviewed or closed.', 409)
      if (record.formType === 'office-inquiry' && payload.decision === 'answer') {
        const answer = text(payload.reason, 'Office reply', true, 2000)
        updateRow(state, 'submissions', record.id, { reviewDecision: 'answer', reviewReason: answer, completedAt: DEMO_NOW }, context)
        transition(state, context, record, 'completed', 'completed', answer)
        return { message: 'Reply saved in My Parish. This question is now closed.', ids: [record.id, record.workflowRunId] }
      }
      if (!['approve', 'reject'].includes(payload.decision)) fail('Choose approve or reject.'); const reason = text(payload.reason, 'Review reason', true, 2000)
      if (sensitivity(record.formType) !== 'standard' && (record.requesterPersonId === context.personId || record.personId === context.personId)) fail('A different authorized staff member must review your sensitive request.', 403)
      updateRow(state, 'submissions', record.id, { reviewDecision: payload.decision, reviewReason: reason }, context); transition(state, context, record, payload.decision === 'approve' ? 'approved' : 'rejected', payload.decision === 'approve' ? 'review_approved' : 'review_rejected', reason)
      return { message: payload.decision === 'approve' ? 'Intake review approved. The relevant domain must still authorize and perform any sensitive decision.' : 'Request rejected with the reason visible to its requester.', ids: [record.id, record.workflowRunId] }
    } },
    'workflows.complete': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context); keys(payload, ['id', 'notes', 'relatedRecordId', 'expectedHistoryLength']); const record = submission(state, context, payload.id); requireManager(context, record)
      requireCurrentReview(state, context, record, payload.expectedHistoryLength)
      if (record.status !== 'approved') fail('Only an approved intake request may be completed.', 409)
      const notes = text(payload.notes, 'Completion notes', true, 2000), id = text(payload.relatedRecordId, 'Related record identifier', false, 150), handoff = WORKFLOW_HANDOFFS[record.formType as WorkflowType]
      // New-member intake already has a canonical person and household. Never close it unlinked.
      const relatedId = record.formType === 'new-member' ? id || record.personId : id
      if (relatedId) validateRelated(state, context, record, relatedId)
      updateRow(state, 'submissions', record.id, { relatedRecordId: relatedId, relatedCollection: relatedId ? handoff.collection : '', completedAt: DEMO_NOW }, context); transition(state, context, record, 'completed', 'completed', notes)
      return { message: 'Intake workflow completed. No external approval, posting or live delivery was performed.', ids: [record.id, record.workflowRunId] }
    } },
    'workflows.note': { capability: 'portal.self', run(state, context, payload) { scope(state, context); keys(payload, ['id', 'notes', 'visibility']); const record = submission(state, context, payload.id), manager = workflowCanManage(context, record); if (!manager) requireRequester(state, context, record); if (finalStatuses.includes(record.status)) fail('Closed requests do not accept new notes.', 409); const visibility = payload.visibility ?? 'requester'; if (!['requester', 'staff'].includes(visibility)) fail('Choose requester-visible or staff-only notes.'); if (visibility === 'staff' && !manager) fail('Only authorized staff may add private notes.', 403); history(state, context, record, 'note_added', record.status, text(payload.notes, 'Note', true, 2000), visibility); return { message: visibility === 'staff' ? 'Private staff note recorded.' : 'Request note and local notification recorded.', ids: [record.id, record.workflowRunId] } } },
    'workflows.cancel': { capability: 'portal.self', run(state, context, payload) { scope(state, context); keys(payload, ['id', 'reason']); const record = submission(state, context, payload.id); requireRequester(state, context, record); if (!['submitted', 'assigned', 'in_review'].includes(record.status)) fail('Only a request awaiting review may be withdrawn.', 409); transition(state, context, record, 'cancelled', 'cancelled', text(payload.reason, 'Withdrawal reason', true, 2000)); return { message: 'Your request was withdrawn.', ids: [record.id, record.workflowRunId] } } },
    'workflows.acknowledge': { capability: 'portal.self', run(state, context, payload) { scope(state, context); keys(payload, ['id', 'notificationId']); const record = submission(state, context, payload.id), run = runOf(state, context, record), manager = workflowCanManage(context, record) || workflowStaffAccess(context, record.formType); if (!manager) requireRequester(state, context, record); const notification = (run.notifications ?? []).find((entry: any) => entry.id === text(payload.notificationId, 'Notification', true)); if (!notification || !(notification.recipientPersonId === context.personId || manager && notification.recipientRole === context.role)) fail('This notification is unavailable.', 404); notification.readByActorIds = [...new Set([...(notification.readByActorIds ?? []), context.actorId])]; run.updatedAt = DEMO_NOW; return { message: 'Local notification marked read.', ids: [record.id, run.id] } } },
    'workflows.saveForm': { capability: 'forms.manage', run(state, context, payload) {
      scope(state, context, 'forms.manage'); keys(payload, ['id', 'type', 'title', 'description', 'fields', 'isPublic', 'assigneeRole']); if (!WORKFLOW_TYPES.includes(payload.type)) fail('Choose a supported workflow type.'); const type = payload.type as WorkflowType
      if (!workflowStaffAccess(context, type)) fail('You cannot design sensitive forms outside your domain authority.', 403)
      const title = text(payload.title, 'Form title', true, 150), description = text(payload.description, 'Description', true, 700), fields = validateWorkflowFields(payload.fields); if (typeof payload.isPublic !== 'boolean') fail('Public access must be true or false.'); const role = text(payload.assigneeRole, 'Default assignee', true) as ChmsRole; if (!workflowAssigneeRoles(type).includes(role)) fail('Choose an authorized default assignee.')
      if (payload.id === OFFICE_INQUIRY_ID && !fields.some(field => field.key === 'question' && field.type === 'textarea' && field.required)) {
        fail('The office contact form needs a required long answer with the field key “question”.')
      }
      const values = { type, title, description, fields, isPublic: payload.isPublic, assigneeRole: role, sensitivity: sensitivity(type) }
      if (payload.id) { const form = writableForm(state, context, payload.id); if (typeOf(form) !== type) fail('A form type is immutable; create a new form instead.'); if (!workflowStaffAccess(context, form.type)) fail('This form is outside your authority.', 403); updateRow(state, 'forms', form.id, { ...values, version: form.version + 1 }, context); return { message: 'Form version saved. Existing submission schemas remain unchanged.', ids: [form.id] } }
      const form = addRow(state, 'forms', { ...values, version: 1, status: 'draft' }, 'form'); return { message: 'Reusable form saved as a draft. Publish it to accept requests.', record: pick(form, ['type', 'title', 'description', 'status', 'isPublic', 'version', 'sensitivity', 'fields', 'assigneeRole']), ids: [form.id] }
    } },
    'workflows.setFormStatus': { capability: 'forms.manage', run(state, context, payload) { scope(state, context, 'forms.manage'); keys(payload, ['id', 'status']); const form = writableForm(state, context, payload.id); if (!workflowStaffAccess(context, typeOf(form))) fail('This form is outside your authority.', 403); if (!['draft', 'published', 'archived'].includes(payload.status)) fail('Choose draft, published or archived.'); if (form.status === payload.status) fail('This form already has that status.', 409); validateWorkflowFields(form.fields); updateRow(state, 'forms', form.id, { status: payload.status }, context); return { message: `Form ${payload.status}. Existing requests are retained.`, ids: [form.id] } } },
  },
}
function validateRelated(state: ChmsState, context: ChmsContext, record: ChmsRow, id: string) {
  const handoff = WORKFLOW_HANDOFFS[record.formType as WorkflowType]
  if (record.formType === 'office-inquiry') fail('Office questions are answered directly and cannot link another record.')
  if (!handoff.collection) fail('This form links to the separate operations repository; put the existing task identifier in completion notes.')
  requireCapability(context, handoff.capability)
  const related = reference(state, handoff.collection, id, context)!
  if (['rejected', 'cancelled', 'void', 'voided', 'declined', 'archived'].includes(related.status)) fail('An unavailable domain record cannot complete this request.')
  if (handoff.collection === 'people') {
    if (related.id !== record.personId) fail('Only the person on the request can be linked.')
    if (record.formType === 'new-member') {
      const household = reference(state, 'households', record.householdId, context)!
      if (household.status !== 'active' || !household.memberIds?.includes(related.id) || ['inactive', 'transferred', 'deceased'].includes(related.status)) {
        fail('Review the current household and parish membership before completing this request.', 409)
      }
    }
    return
  }
  if (handoff.collection === 'reservations') { if (related.facilityId !== record.data.facilityId || related.start?.slice(0, 10) !== record.data.startDate || related.end?.slice(0, 10) !== record.data.endDate) fail('The reservation does not match the requested facility and dates.'); return }
  if (handoff.collection === 'pledges' && !related.personId) { if (!related.householdId || related.householdId !== record.householdId) fail('The pledge is outside the requested household.') }
  else if (related.personId !== record.personId) fail('The related record belongs to a different parish person.')
  if (related.householdId && related.householdId !== record.householdId) fail('The related record belongs to a different household.')
  if (handoff.collection === 'registrations') {
    if (related.eventId !== record.data.eventId || related.count !== record.data.attendees) fail('The registration does not match the event and requested party size.')
    // A household can change between booking and completion. Never attach an
    // outdated party just because the applicant and headcount still match.
    if (related.count > 1) {
      const home = reference(state, 'households', record.householdId, context)
      const party = related.participantIds
      if (!Array.isArray(party) || party.length !== related.count || party[0] !== record.personId ||
          new Set(party).size !== related.count ||
          party.some(id => !currentRosterMember(reference(state, 'people', id, context), home))) {
        fail('Review the current household and event roster before linking this booking.',409)
      }
    }
  }
  if (handoff.collection === 'ministryApplications' && related.ministryId !== record.data.ministryId) fail('The related application is for a different ministry.')
  if (handoff.collection === 'financialRequests' && (related.type !== 'reimbursement' || related.amountCents !== record.data.amount)) fail('The financial request must match reimbursement type and exact amount.')
  if (handoff.collection === 'pledges' && related.amountCents !== record.data.amount) fail('The pledge must match the exact commitment amount.')
  if (handoff.collection === 'worshipRequests') { const expected = record.formType === 'memorial' ? 'memorial' : record.data.requestType === 'Wedding' ? 'marriage_preparation' : 'baptism_preparation'; if (related.type !== expected) fail('The related clergy request is for a different preparation or observance.') }
}
