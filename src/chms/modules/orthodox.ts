import { noticesByAuthor } from './notice-authorship'
import { listedMember, currentRosterMember } from './member-scope'
import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_DATE, DEMO_NOW, findRow, makeRow, reference, requireCapability, rows, safeCsv, text } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, Collections, CommandResult, DomainModule } from '../core'
import { hasAuthority, intactLink, opaqueIdentifier, retainedReferences, REFERENCE_TYPES } from '../heritage/reference-grant'
import { openMemorial, removalReasons } from '../heritage/memorial-connection'
import { memorialSubject } from '../heritage/scheduled-visits'
import { eligibleApplicant, memorialOnDate } from '../heritage/remembrance'
import { currentReviews, recordFamily, requestReferenceTypes, requireReviewLink, supportsRecords } from '../heritage/register'

export const REQUEST_TYPES = ['memorial', 'house_blessing', 'catechumen', 'marriage_preparation', 'baptism_preparation', 'clergy_appointment', 'certificate'] as const
export { REFERENCE_TYPES }
export const REQUEST_STATUSES = ['submitted', 'triaged', 'information_requested', 'approved', 'scheduled', 'completed', 'rejected', 'cancelled'] as const
export const COUNCIL_POSITIONS = ['chair', 'vice_chair', 'secretary', 'treasurer', 'member'] as const
const owned: DomainModule['collections'] = ['worshipRequests', 'sacramentalReferences', 'councilMembers']
const queueRoles = ['priest', 'administrator', 'secretary']
const administrativeDecisions = ['triage', 'request_information']
const clergyDecisions = ['approve', 'reject', 'schedule', 'complete']
const terminal = ['completed', 'rejected', 'cancelled']
export const CALENDAR_DISCLAIMER = 'Sample administrative fixtures only — not an authoritative liturgical calendar, fasting rule, Paschal calculation or jurisdictional instruction. Verify with the priest and the official jurisdiction calendar.'
export interface CalendarFixture { id: string; label: string; kind: 'feast' | 'fast' | 'name_day'; newStart: string; newEnd?: string; oldStart: string; oldEnd?: string; names?: string }
export const CALENDAR_FIXTURES: readonly CalendarFixture[] = [
  { id: 'sample-feast-entry', label: 'Sample: Entry of the Theotokos', kind: 'feast', newStart: '2026-11-21', oldStart: '2026-12-04' },
  { id: 'sample-feast-nativity', label: 'Sample: Nativity', kind: 'feast', newStart: '2026-12-25', oldStart: '2027-01-07' },
  { id: 'sample-fast-nativity', label: 'Sample: Nativity fast period', kind: 'fast', newStart: '2026-11-15', newEnd: '2026-12-24', oldStart: '2026-11-28', oldEnd: '2027-01-06' },
  { id: 'sample-name-nicholas', label: 'Sample: Nicholas name day', kind: 'name_day', newStart: '2026-12-06', oldStart: '2026-12-19', names: 'Nicholas, Nikolaos' },
  { id: 'sample-name-andrew', label: 'Sample: Andrew name day', kind: 'name_day', newStart: '2026-11-30', oldStart: '2026-12-13', names: 'Andrew, Andreas' },
]
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext, capability: string) {
  if (context.tenantId !== state.tenantId) fail('Parish scope does not match.', 403)
  requireCapability(context, capability)
}
function priest(context: ChmsContext) { if (context.role !== 'priest') fail('Only the priest may make an ecclesiastical decision or authorize an OM Records reference. Administrator wildcard and automated assistants do not confer clergy authority.', 403) }
function keys(payload: Record<string, any>, allowed: string[]) { for (const key of Object.keys(payload)) if (!allowed.includes(key)) fail(`Unsupported Orthodox field: ${key}.`) }
function queue(context: ChmsContext): boolean { return queueRoles.includes(context.role) && can(context, 'worship.read') }
function familyIds(state: ChmsState, context: ChmsContext): Set<string> {
  const household = rows(state,'households',context).find(row => row.id === context.householdId && row.status === 'active')
  if (!household) return new Set()
  const members = rows(state,'people',context).filter(person => currentRosterMember(person, household))
  if (!members.some(person => person.id === context.personId)) return new Set()
  return new Set(members.map(person => person.id))
}
function assertFamily(state: ChmsState, context: ChmsContext, person: ChmsRow) {
  const members = familyIds(state, context)
  // The family may already know a departed profile. Keep the helpful
  // applicant error without revealing anyone outside its current roster.
  if (person.status === 'deceased' && members.has(context.personId) &&
      listedMember(person, rows(state, 'households', context).find(row => row.id === context.householdId))) {
    fail('Requests require a living parish-connected applicant. Enter memorial names separately.')
  }
  if (!members.has(person.id)) fail('This request is outside your authoritative own-household scope.', 403)
  assertOwn(context, person.id, person.householdId)
}
function validPerson(state: ChmsState, context: ChmsContext, id: unknown): ChmsRow {
  const person = reference(state, 'people', id, context)!
  reference(state, 'households', person.householdId, context)
  return person
}
// The optional person link belongs to the internal preparation sheet. Family
// projections keep the submitted names, without a directory key or grave data.
function validateMemorial(state: ChmsState, context: ChmsContext, applicant: ChmsRow, departedId: unknown, date: string, requestId?: string) {
  if (!queue(context)) fail('Only clergy or parish office staff may connect a memorial to a departed profile.', 403)
  if (typeof departedId !== 'string' || !departedId) fail('Choose a departed parish profile.')
  const departed = validPerson(state, context, departedId)
  if (departed.status !== 'deceased' || !departed.deceasedDate || businessDate(departed.deceasedDate) > DEMO_DATE) fail('Check the parish date of repose before preparing this request.')
  if (!eligibleApplicant(applicant, departed)) fail('Choose a current adult from the same household for this memorial.')
  if (date < departed.deceasedDate) fail('The memorial date cannot precede the date of repose.',409)
  const household = reference(state,'households',applicant.householdId,context)!
  if (household.status !== 'active' || !Array.isArray(household.memberIds) ||
      !household.memberIds.includes(applicant.id) || !household.memberIds.includes(departed.id)) {
    fail('Confirm both profiles in the same active household before linking.',409)
  }
  if (memorialOnDate(rows(state, 'worshipRequests', context), departed.id, date, requestId)) fail('A memorial already exists for this person and date. Open the existing request.', 409)
  return departed.id
}
export function memorialNames(value: unknown): string[] {
  const input = typeof value === 'string' ? value.split(/[,;\n]/).filter(name => name.trim()) : value ?? []
  if (!Array.isArray(input) || input.length > 50 || input.some(name => typeof name !== 'string')) fail('Use at most 50 names as text or a text array.')
  return [...new Set(input.map(name => text(name, 'Name', true, 120)))]
}
function touch(row: ChmsRow) { row.updatedAt = DEMO_NOW }
function notify(record: ChmsRow, context: ChmsContext, recipient: 'family' | 'queue' | 'priest', message: string, serviceDecision = false) {
  const n = (record.notifications ?? []).length + 1
  record.notifications = [...(record.notifications ?? []), { id: `${record.id}:notification:${n}`, at: DEMO_NOW, recipient, authorActorId: context.actorId, ...(serviceDecision && {serviceDecision:true}), message, channel: 'local_in_app', readBy: [] }]
}
// Every decision, question, answer and memorial connection appends to this
// request's history. Reading a notice or editing another family does not.
export const MEMORIAL_CHANGED = 'The linked profile needs review. Check the connection in Remembrance before continuing.'
export const RECIPIENT_CHANGED = 'This applicant can no longer receive the request. Check the household roster before continuing.'
export const REQUEST_CHANGED = 'This request changed. Review the latest activity before saving.'
function requireCurrentRequest(record: ChmsRow, length: unknown) {
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) {
    fail('Open the request again to review the current history before saving.')
  }
  if (length !== (record.history?.length ?? 0)) fail(REQUEST_CHANGED,409)
}
function event(record: ChmsRow, context: ChmsContext, decision: string, from: string, notes = '') {
  record.history = [...(record.history ?? []), { at: DEMO_NOW, actorId: context.actorId, role: context.role, decision, from, to: record.status, notes }]
  touch(record)
}
function pick(row: ChmsRow, fields: string[]): ChmsRow {
  return Object.fromEntries(['id', 'tenantId', 'createdAt', 'updatedAt', ...fields].filter(key => Object.hasOwn(row, key)).map(key => [key, structuredClone(row[key])])) as ChmsRow
}
function visibleNotifications(row: ChmsRow, context: ChmsContext, isFamily: boolean) {
  const ownNotices = noticesByAuthor(row, context.actorId, 'worship')
  return (row.notifications ?? []).filter((notice: ChmsRow) =>
    notice.recipient === 'family' ? isFamily : notice.recipient === 'priest' ? context.role === 'priest' : queue(context)
  ).map((notice: ChmsRow) => ({
    id: notice.id, at: notice.at, recipient: notice.recipient, message: notice.message, channel: 'local_in_app',
    ...(isFamily && notice.recipient === 'family' && notice.serviceDecision === true && {serviceDecision:true}),
    read: ownNotices.has(notice) || (notice.readBy ?? []).includes(context.actorId),
  }))
}
// A staff projection may read a request for review. Only members of the
// applicant's verified, original household can read and reply as family.
function householdAccess(state:ChmsState, context:ChmsContext) {
  const family = familyIds(state,context)
  return (record:ChmsRow) => record.householdId === context.householdId && family.has(record.personId)
}
function requestForAudience(state: ChmsState, context: ChmsContext, id: unknown, allowOffice = false) {
  const record = rows(state, 'worshipRequests', context).find(row => row.id === id)
  const family = !!record && householdAccess(state, context)(record)
  if (!record || !family && !(allowOffice && queue(context))) fail('This request is unavailable to your household.', 403)
  return {record, family}
}
// Lost-response retries are reads. Never return the earlier private snapshot
// after a change to the applicant, household or the actor's own membership.
function replayRequest(state: ChmsState, context: ChmsContext, _payload: unknown, previous: CommandResult) {
  const {record, family} = requestForAudience(state, context, previous.record?.id ?? previous.ids?.[0], true)
  return {message: previous.message, record: projectedRequest(state, record, context, family)}
}
function correspondence(record: ChmsRow, kind: 'question' | 'answer', message: string) {
  const prior = record.correspondence ?? []
  record.correspondence = [...prior, { id: record.id + ':note:' + (prior.length + 1), kind, message, at: DEMO_NOW }]
}
function projectedRequest(state: ChmsState, row: ChmsRow, context: ChmsContext, isFamily: boolean, subject?: ReturnType<typeof memorialSubject>): ChmsRow {
  const result = pick(row, ['type', 'personId', 'householdId', 'requestedDate', 'scheduleDate', 'names', 'notes', 'status'])
  if (queue(context)) {
    Object.assign(result, pick(row, ['requestedBy', 'approvedBy', 'approvedAt']))
    // Never turn a historical link into an identity join after a move.
    // A neutral flag lets staff resolve it without exposing the old identity.
    if (row.type === 'memorial' && row.departedPersonId) {
      if ((subject ?? memorialSubject(state,context))(row)) result.departedPersonId = row.departedPersonId
      else result.memorialReviewRequired = true
    }
  }
  result.history = (row.history ?? []).map((entry: ChmsRow) => {
    if (context.role === 'priest') return historyFields(entry)
    // Family readers need the sequence for safe withdrawal. The private
    // profile decision leaves the service status and date unaffected.
    const internal = ['connect_memorial','disconnect_memorial'].includes(entry.decision)
    return { at:entry.at, decision:internal && !queue(context) ? 'preparation_reviewed' : entry.decision, from:entry.from, to:entry.to,
      ...(queue(context) && administrativeDecisions.includes(entry.decision) ? {notes:entry.notes,role:entry.role} : {}) }
  })
  if ((queue(context) || isFamily) && row.correspondence?.length) {
    // Never derive the family conversation from private review history.
    result.correspondence = row.correspondence.map((entry: ChmsRow) => ({
      id:entry.id, kind:entry.kind, message:entry.message, at:entry.at,
    }))
    result.canReply = isFamily && row.status === 'information_requested' && row.correspondence.at(-1)?.kind === 'question'
  }
  result.notifications = visibleNotifications(row, context, isFamily)
  return result
}
function historyFields(entry: Record<string, any>) {
  return Object.fromEntries(['at', 'actorId', 'role', 'decision', 'from', 'to', 'notes'].filter(key => Object.hasOwn(entry, key)).map(key => [key, structuredClone(entry[key])]))
}
function sharedWithHousehold(row: ChmsRow, context: ChmsContext, family: Set<string>, index: ReturnType<typeof retainedReferences>) {
  // Legacy grants without a household binding require the subject's own
  // verified roster. A missing or contradictory roster never grants access.
  return row.visibleToFamily === true && family.has(row.personId) && hasAuthority(row) && intactLink(row, index) &&
    (row.authorizedHouseholdId === context.householdId || row.authorizedHouseholdId === undefined && row.personId === context.personId)
}
function permittedNotice(state: ChmsState, context: ChmsContext, payload: Record<string, any>) {
  scope(state, context, 'worship.read'); keys(payload, ['collection', 'id', 'notificationId'])
  if (!['worshipRequests', 'sacramentalReferences'].includes(payload.collection)) fail('Choose an Orthodox notification collection.')
  const referenceNotice = payload.collection === 'sacramentalReferences'
  const id = text(payload.id, 'Record', true)
  const records = rows(state, referenceNotice ? 'sacramentalReferences' : 'worshipRequests', context)
  const record = records.find(row => row.id === id)
  // An unshared link, a withdrawn grant and an unknown ID look identical.
  const denied = 'This notification is outside your permitted scope.'
  if (!record) fail(denied, 403)
  const family = referenceNotice
    ? sharedWithHousehold(record, context, familyIds(state, context), retainedReferences(records, context.tenantId))
    : householdAccess(state, context)(record)
  if (!family && !(referenceNotice ? context.role === 'priest' : queue(context))) fail(denied, 403)
  const notificationId = text(payload.notificationId, 'Notification', true, 180)
  if (!visibleNotifications(record, context, family).some((notice: ChmsRow) => notice.id === notificationId))
    fail('This notification is unavailable to your role.', 404)
  return { record, notice: record.notifications.find((entry: ChmsRow) => entry.id === notificationId) }
}
export function orthodoxProjection(state: ChmsState, context: ChmsContext): Partial<Collections> {
  if (state.tenantId !== context.tenantId) fail('Parish scope does not match.', 403)
  if (!can(context, 'worship.read')) return { worshipRequests: [], sacramentalReferences: [], councilMembers: [] }
  const family = familyIds(state, context)
  // Moving a person never transfers their prior family's requests to a new household.
  const ownRequest = householdAccess(state, context)
  const subject = queue(context) && state.collections.worshipRequests.some(row => row.departedPersonId)
    ? memorialSubject(state,context) : undefined
  const requests = rows(state, 'worshipRequests', context)
    .filter(row => queue(context) || ownRequest(row))
    .map(row => projectedRequest(state, row, context, ownRequest(row), subject))
  const retained = rows(state, 'sacramentalReferences', context)
  const index = retainedReferences(retained, context.tenantId)
  const shared = (row: ChmsRow) => sharedWithHousehold(row, context, family, index)
  const references = retained.filter(row => context.role === 'priest' || shared(row)).map(row => {
    const result = pick(row, ['personId', 'recordSystem', 'externalId', 'type', 'externalRecordId', 'recordType', 'status', 'visibleToFamily', 'authorizedRole', 'authorizedAt'])
    if (context.role === 'priest') {
      Object.assign(result, pick(row, ['authorizedBy', 'authorizationReason', 'authorizedHouseholdId', 'requestId']))
      result.history = (row.history ?? []).map(historyFields)
      const reviews = currentReviews(state, context, row)
      if (reviews.length) result.requestReviews = reviews
    }
    result.notifications = visibleNotifications(row, context, shared(row))
    return result
  })
  const council = rows(state, 'councilMembers', context).filter(row => queue(context) || row.status === 'active').map(row => {
    const result = pick(row, ['personId', 'position', 'termStart', 'termEnd', 'status', ...(queue(context) ? ['notes'] : [])])
    if (queue(context)) result.history = (row.history ?? []).map(historyFields)
    return result
  })
  return { worshipRequests: requests, sacramentalReferences: references, councilMembers: council }
}
export function calendarRows(calendar: 'new' | 'old'): ChmsRow[] {
  return CALENDAR_FIXTURES.map(fixture => makeRow(fixture.id, { title: fixture.label, kind: fixture.kind, start: calendar === 'old' ? fixture.oldStart : fixture.newStart, end: (calendar === 'old' ? fixture.oldEnd : fixture.newEnd) ?? '', names: fixture.names ?? '', sample: true }))
}
export function exportRequests(requests: ChmsRow[]): string {
  const fields = ['id', 'type', 'personId', 'requestedDate', 'scheduleDate', 'status', 'names']
  return safeCsv([fields, ...requests.map(row => fields.map(key => Array.isArray(row[key]) ? row[key].join('; ') : row[key] ?? ''))])
}
export function exportCouncil(council: ChmsRow[]): string {
  const fields = ['id', 'personId', 'position', 'termStart', 'termEnd', 'status']
  return safeCsv([fields, ...council.map(row => fields.map(key => row[key] ?? ''))])
}
export function exportCalendar(calendar: 'new' | 'old'): string {
  return safeCsv([['Notice', CALENDAR_DISCLAIMER], ['Calendar convention', calendar], ['Sample ID', 'Sample title', 'Kind', 'Start', 'End', 'Names'], ...calendarRows(calendar).map(row => [row.id, row.title, row.kind, row.start, row.end, row.names])])
}
function seed(): Partial<Collections> {
  const request = (id: string, type: string, personId: string, householdId: string, status: string, requestedDate: string, names: string[] = []) => makeRow(id, { type, personId, householdId, status, requestedDate, scheduleDate: status === 'scheduled' ? requestedDate : '', names, notes: 'Fictional administrative request. No live service has been requested.', requestedBy: 'demo-chms:parishioner', ...(status === 'scheduled' ? { approvedBy: 'demo-chms:priest', approvedAt: DEMO_NOW } : {}), history: [{ at: DEMO_NOW, actorId: 'fictional-seed', role: 'parishioner', decision: 'submit', from: '', to: 'submitted', notes: '' }, ...(status === 'scheduled' ? [{ at: DEMO_NOW, actorId: 'demo-chms:priest', role: 'priest', decision: 'approve', from: 'submitted', to: 'scheduled', notes: 'Fictional clergy authorization.' }] : [])], notifications: [{ id: `${id}:notification:1`, at: DEMO_NOW, recipient: 'family', message: `Fictional request ${status}.`, channel: 'local_in_app', readBy: [] }] })
  return {
    worshipRequests: [request('wr-demo-001', 'memorial', 'p009', 'h009', 'submitted', '2026-11-08', ['Fictional departed Anna', 'Fictional departed Peter']), request('wr-demo-002', 'house_blessing', 'p009', 'h009', 'scheduled', '2026-11-12'), request('wr-demo-003', 'catechumen', 'p017', 'h017', 'submitted', '2026-11-15'), request('wr-demo-004', 'marriage_preparation', 'p010', 'h010', 'submitted', '2026-11-20'), request('wr-demo-005', 'baptism_preparation', 'p011', 'h011', 'submitted', '2026-11-22'), request('wr-demo-006', 'clergy_appointment', 'p012', 'h012', 'submitted', '2026-11-09'), request('wr-demo-007', 'certificate', 'p009', 'h009', 'submitted', '2026-11-10')],
    sacramentalReferences: [makeRow('sr-demo-001', { personId: 'p009', authorizedHouseholdId: 'h009', recordSystem: 'OM Records', externalId: 'FICTIONAL-OMR-REF-009', externalRecordId: 'FICTIONAL-OMR-REF-009', type: 'baptism', recordType: 'baptism', status: 'linked', visibleToFamily: true, authorizedBy: 'demo-chms:priest', authorizedRole: 'priest', authorizedAt: DEMO_NOW, authorizationReason: 'Fictional priest-approved family profile connection. Not a real sacramental record.', history: [], notifications: [] }), makeRow('sr-demo-002', { personId: 'p009', recordSystem: 'OM Records', externalId: 'FICTIONAL-OMR-PRIVATE-009', externalRecordId: 'FICTIONAL-OMR-PRIVATE-009', type: 'certificate', recordType: 'certificate', status: 'linked', visibleToFamily: false, authorizedBy: 'demo-chms:priest', authorizedRole: 'priest', authorizedAt: DEMO_NOW, authorizationReason: 'Fictional restricted reference; clergy-only.', history: [], notifications: [] }), makeRow('sr-demo-003', { personId: 'p010', recordSystem: 'OM Records', externalId: 'FICTIONAL-OMR-REF-010', externalRecordId: 'FICTIONAL-OMR-REF-010', type: 'marriage', recordType: 'marriage', status: 'linked', visibleToFamily: true, authorizedBy: 'demo-chms:priest', authorizedRole: 'priest', authorizedAt: DEMO_NOW, authorizationReason: 'Fictional authorization for a different household.', history: [], notifications: [] })],
    councilMembers: [makeRow('cm-demo-001', { personId: 'p005', position: 'chair', termStart: '2026-01-01', termEnd: '2026-12-31', status: 'active', notes: 'Fictional elected council roster.', history: [] }), makeRow('cm-demo-002', { personId: 'p020', position: 'treasurer', termStart: '2026-01-01', termEnd: '2026-12-31', status: 'active', notes: 'Fictional council member; separate from authentication role grants.', history: [] }), makeRow('cm-demo-003', { personId: 'p021', position: 'member', termStart: '2025-01-01', termEnd: '2025-12-31', status: 'inactive', notes: 'Fictional retained historical term.', history: [] })],
  }
}
export const orthodoxModule: DomainModule = {
  id: 'orthodox', collections: owned, seed, project: orthodoxProjection,
  commands: {
    'orthodox.submitRequest': { replay: replayRequest, capability: 'worship.read', run(state, context, payload) {
      scope(state, context, 'worship.read'); keys(payload, ['type', 'personId', 'requestedDate', 'names', 'notes', 'departedPersonId', 'expectedHouseholdId'])
      if (!REQUEST_TYPES.includes(payload.type)) fail('Choose a supported Orthodox request type.')
      const person = validPerson(state, context, payload.personId)
      if (!queue(context)) {
        if (person.id === context.personId && ['deceased', 'transferred'].includes(person.status)) fail('Requests require a living parish-connected applicant.')
        assertFamily(state, context, person)
      }
      if (['deceased', 'transferred'].includes(person.status)) fail('Requests require a living parish-connected applicant. Enter memorial names separately.')
      if (!queue(context) && 'expectedHouseholdId' in payload) fail('Only parish staff can use the office applicant review.',403)
      if (queue(context) && payload.expectedHouseholdId !== person.householdId) {
        fail('This applicant’s household changed. Check the current roster before submitting.',409)
      }
      if (!currentRosterMember(person, reference(state, 'households', person.householdId, context))) {
        fail('Choose a current applicant on an active household roster to receive the request.', 409)
      }
      const requestedDate = businessDate(payload.requestedDate, 'Requested date')
      if (requestedDate < DEMO_DATE) fail('Requested date cannot precede the demo business date.')
      const names = memorialNames(payload.names), notes = text(payload.notes, 'Applicant notes', false, 2000)
      if (payload.type === 'memorial' && names.length === 0) fail('Provide at least one memorial name.')
      if ('departedPersonId' in payload && payload.type !== 'memorial') fail('A departed profile can only be linked to a memorial.')
      const memorial = 'departedPersonId' in payload
        ? { departedPersonId: validateMemorial(state, context, person, payload.departedPersonId, requestedDate) }
        : {}
      const record = addRow(state, 'worshipRequests', { ...memorial, type: payload.type, personId: person.id, householdId: person.householdId, requestedDate, names, notes, scheduleDate: '', status: 'submitted', requestedBy: context.actorId, history: [], notifications: [] }, 'wr')
      event(record, context, 'submit', '')
      notify(record, context, 'family', 'Request submitted for parish review. A requested date is not a confirmed appointment.')
      notify(record, context, 'queue', `New ${record.type.replaceAll('_', ' ')} request awaiting administrative triage.`)
      return { message: 'Request submitted persistently for review; no live appointment or communication was sent.', record: projectedRequest(state, record, context, householdAccess(state,context)(record)) }
    } },
    'orthodox.connectMemorial': { replay: replayRequest, capability: 'worship.read', run(state, context, payload) {
      scope(state, context, 'worship.read'); keys(payload, ['id', 'departedPersonId', 'expectedDate', 'expectedHistoryLength', 'reviewKey'])
      if (!queue(context)) fail('Only parish staff and clergy can connect a departed profile.', 403)
      const record = findRow(state, 'worshipRequests', text(payload.id, 'Request', true), context)
      if (record.type !== 'memorial' || !openMemorial(record.status)) {
        fail('Choose an open memorial request.', 409)
      }
      if (record.departedPersonId) fail('This request already has a linked profile. Refresh to review it.', 409)
      const applicant = validPerson(state, context, record.personId)
      if (!record.householdId || applicant.householdId !== record.householdId) fail('Check the applicant’s current household first.',409)
      const day = businessDate(record.scheduleDate || record.requestedDate, 'Memorial date')
      if (day !== text(payload.expectedDate,'Reviewed date',true)) fail('The service date changed. Refresh and review the new date.',409)
      requireCurrentRequest(record, payload.expectedHistoryLength)
      record.departedPersonId = validateMemorial(state, context, applicant, payload.departedPersonId, day, record.id)
      event(record, context, 'connect_memorial', record.status)
      return { message: 'Memorial connected. The original names and service date are unchanged.', record: projectedRequest(state, record, context, householdAccess(state,context)(record)) }
    } },
    'orthodox.disconnectMemorial': { capability: 'worship.clergy', run(state, context, payload) {
      scope(state, context, 'worship.clergy'); priest(context)
      keys(payload, ['id','reason','expectedRevision','expectedHistoryLength','reviewKey'])
      const record = findRow(state, 'worshipRequests', text(payload.id, 'Request', true), context)
      const reason = removalReasons.find(option => option.value === payload.reason)
      if (!reason) fail('Choose the reason for removing this connection.')
      // The API also verifies the opaque review key under its write lock.
      if (record.type !== 'memorial' || !openMemorial(record.status) || !record.departedPersonId ||
          payload.expectedRevision !== state.revision || typeof payload.reviewKey !== 'string' ||
          !/^[A-Za-z0-9_-]{43}$/.test(payload.reviewKey)) fail('Review the current memorial connection before removing it.',409)
      requireCurrentRequest(record, payload.expectedHistoryLength)
      delete record.departedPersonId
      event(record, context, 'disconnect_memorial', record.status, reason.note)
      return {message:'Profile connection removed. The service and source records are unchanged.', ids:[record.id]}
    }, replay(state, context, payload) {
      scope(state, context, 'worship.clergy'); priest(context)
      const record = findRow(state, 'worshipRequests', text(payload.id, 'Request', true), context)
      return {message:record.departedPersonId ? 'A connection is now on file. Review it before making another change.' :
        'The profile connection was already removed.', ids:[record.id]}
    } },
    'orthodox.replyRequest': { replay: replayRequest, capability:'worship.read', run(state, context, payload) {
      scope(state,context,'worship.read'); keys(payload,['id','questionId','message'])
      const {record} = requestForAudience(state, context, text(payload.id, 'Request', true))
      const applicant = validPerson(state, context, record.personId)
      assertFamily(state,context,applicant)
      const question = record.correspondence?.at(-1)
      if (record.status !== 'information_requested' || question?.kind !== 'question' ||
          question.id !== text(payload.questionId,'Question',true)) {
        fail('The question changed or was already answered. Refresh this request before replying.',409)
      }
      const message = text(payload.message,'Your reply',true,1500)
      correspondence(record,'answer',message)
      record.status = 'submitted'
      event(record,context,'family_reply','information_requested')
      notify(record, context, 'queue','A family replied to your question. Review the updated request.')
      notify(record, context, 'family','The parish received your reply.')
      return {message:'Your answer is ready for parish review.',record:projectedRequest(state, record,context,true)}
    } },
    'orthodox.reviewRequest': { replay: replayRequest, capability: 'worship.read', run(state, context, payload) {
      scope(state, context, 'worship.read'); keys(payload, ['id', 'decision', 'scheduleDate', 'notes', 'question', 'expectedHistoryLength', 'earlyCloseDate'])
      if (!queue(context)) fail('Only parish queue staff can process requests.', 403)
      const decision = text(payload.decision, 'Decision', true, 40)
      if (!administrativeDecisions.includes(decision) && !clergyDecisions.includes(decision)) fail('Choose a valid request decision.')
      if (clergyDecisions.includes(decision)) { requireCapability(context, 'worship.clergy'); priest(context) }
      const record = findRow(state, 'worshipRequests', text(payload.id, 'Request', true), context)
      const person = validPerson(state, context, record.personId)
      if (record.householdId !== person.householdId) fail(RECIPIENT_CHANGED, 409)
      if (['approve', 'schedule', 'request_information'].includes(decision) &&
          !currentRosterMember(person, reference(state, 'households', record.householdId, context))) {
        fail(RECIPIENT_CHANGED, 409)
      }
      requireCurrentRequest(record, payload.expectedHistoryLength)
      if (terminal.includes(record.status)) fail('This request is already closed.', 409)
      const notes = text(payload.notes, 'Review notes', true, 2000)
      if (decision !== 'request_information' && 'question' in payload) fail('Only a request for information can include a family question.')
      const question = decision === 'request_information' ? text(payload.question,'Question for the family',true,1500) : ''
      if (question && notes.trim() === question) fail('Keep the private review note separate from the question for the family.')
      const scheduleDate = payload.scheduleDate ? businessDate(payload.scheduleDate, 'Schedule date') : ''
      if (scheduleDate && scheduleDate < DEMO_DATE) fail('Schedule date cannot precede the demo business date.')
      if (scheduleDate && !['approve', 'schedule'].includes(decision)) fail('Only a priest approval or scheduling decision may set a schedule date.')
      const pending = ['submitted', 'triaged', 'information_requested'].includes(record.status)
      if (administrativeDecisions.includes(decision) && !pending) fail('Administrative triage is limited to undecided requests.', 409)
      if (decision === 'approve' && !pending) fail('Only an undecided request can be approved.', 409)
      if (decision === 'reject' && !pending) fail('Only an undecided request can be rejected; use cancellation for an approved request.', 409)
      if (decision === 'schedule' && (record.status !== 'approved' || !record.approvedBy)) fail('The request requires priest approval before scheduling.', 409)
      if (decision === 'schedule' && !scheduleDate) fail('Provide a confirmed schedule date.')
      if (decision === 'complete' && (record.status !== 'scheduled' || !record.approvedBy)) fail('Only an approved, scheduled request can be completed.', 409)
      // Early completion exists for the fictional walkthrough. A date-bound
      // acknowledgement prevents silently dropping the service from future plans.
      const early = decision === 'complete' && record.scheduleDate > DEMO_DATE
      if (early && payload.earlyCloseDate !== record.scheduleDate) {
        fail('Review the confirmed date and acknowledge early closure before removing this request from upcoming plans.',409)
      }
      if (!early && 'earlyCloseDate' in payload) fail('Early closure applies only to a future scheduled request.')
      if (record.departedPersonId && ['approve', 'schedule'].includes(decision)) {
        if (!memorialSubject(state,context)(record)) fail(MEMORIAL_CHANGED)
        validateMemorial(state, context, person, record.departedPersonId, scheduleDate || record.requestedDate, record.id)
      }
      const from = record.status
      record.status = decision === 'triage' ? 'triaged' : decision === 'request_information' ? 'information_requested' : decision === 'approve' ? scheduleDate ? 'scheduled' : 'approved' : decision === 'reject' ? 'rejected' : decision === 'schedule' ? 'scheduled' : 'completed'
      if (decision === 'approve') { record.approvedBy = context.actorId; record.approvedAt = DEMO_NOW }
      if (scheduleDate) record.scheduleDate = scheduleDate
      if (question) correspondence(record, 'question', question)
      event(record, context, decision, from, notes)
      notify(record, context, 'family', early
        ? `The parish closed this request before ${record.scheduleDate}. It is no longer on your family plans. Contact the office about any separate appointment.`
        : question ? 'The parish has a question. Open this request to reply.' : `Request ${record.status.replaceAll('_', ' ')}.${record.scheduleDate ? ` Confirmed administrative date: ${record.scheduleDate}.` : ''}`, clergyDecisions.includes(decision))
      if (administrativeDecisions.includes(decision)) notify(record, context, 'priest', `Request ${record.id} ${record.status.replaceAll('_', ' ')}; ecclesiastical review remains with the priest.`)
      return { message: `Request ${record.status.replaceAll('_', ' ')}; workflow history and local notifications saved.`, record: projectedRequest(state, record, context, householdAccess(state,context)(record)) }
    } },
    'orthodox.cancelRequest': { replay: replayRequest, capability: 'worship.read', run(state, context, payload) {
      scope(state, context, 'worship.read'); keys(payload, ['id', 'notes', 'expectedHistoryLength'])
      const {record} = requestForAudience(state, context, text(payload.id, 'Request', true), context.role === 'priest')
      const person = validPerson(state, context, record.personId)
      if (context.role !== 'priest') assertFamily(state, context, person)
      requireCurrentRequest(record, payload.expectedHistoryLength)
      if (terminal.includes(record.status)) fail('This request is already closed.', 409)
      const notes = text(payload.notes, 'Cancellation reason', true, 1000), from = record.status
      record.status = 'cancelled'; event(record, context, 'cancel', from, notes)
      notify(record, context, 'family', 'Request cancelled; prior history retained.', true); notify(record, context, 'queue', `Request ${record.id} cancelled.`)
      return { message: 'Request cancelled; no external appointment was changed.', record: projectedRequest(state, record, context, householdAccess(state,context)(record)) }
    } },
    'orthodox.linkReference': { capability: 'worship.clergy', run(state, context, payload) {
      scope(state, context, 'worship.clergy'); priest(context); keys(payload, ['personId', 'recordSystem', 'externalId', 'type', 'authorizationReason', 'visibleToFamily', 'requestId', 'householdId'])
      const person = validPerson(state, context, payload.personId)
      const recordSystem = text(payload.recordSystem, 'Authoritative record system', true, 80), externalId = text(payload.externalId, 'External reference identifier', true, 120)
      if (recordSystem !== 'OM Records') fail('This adapter accepts OM Records reference identifiers only.')
      if (!opaqueIdentifier(externalId)) fail('Use an opaque record identifier, not a URL, registry data or free-text record content.')
      if (!REFERENCE_TYPES.includes(payload.type)) fail('Choose a supported reference type.')
      if (typeof payload.visibleToFamily !== 'boolean') fail('Family visibility must be explicitly true or false.')
      if (payload.visibleToFamily) {
        const household = reference(state, 'households', person.householdId, context)!
        if (payload.type === 'burial') fail('Burial references stay with the priest.', 409)
        if (!currentRosterMember(person, household) || ('householdId' in payload && payload.householdId !== household.id)) {
          fail('Review the current household roster before sharing this reference.', 409)
        }
      }
      let requestId = ''
      if ('requestId' in payload) {
        const request = findRow(state,'worshipRequests',text(payload.requestId,'Parish request',true),context)
        if (!supportsRecords(request)) {
          fail('Open a current preparation or certificate request before linking a reference.',409)
        }
        if (!requestReferenceTypes.includes(payload.type)) {
          fail('Review burial references for a departed profile in Remembrance.',409)
        }
        if (payload.visibleToFamily) fail('References reviewed from a request must remain clergy-only.',403)
        if (!recordFamily(state,request).some(row => row.id === person.id)) {
          fail('Review the current household and the person named on the record before linking.',409)
        }
        requestId = request.id
      }
      const authorizationReason = text(payload.authorizationReason, 'Priest authorization reason', true, 1000)
      if (retainedReferences(state.collections.sacramentalReferences, context.tenantId).has(externalId)) fail('This external identifier is already retained; do not duplicate or reassign an authoritative reference.', 409)
      const record = addRow(state, 'sacramentalReferences', { ...(requestId ? {requestId} : {}), personId: person.id, authorizedHouseholdId: person.householdId, recordSystem, externalId, type: payload.type, externalRecordId: externalId, recordType: payload.type, status: 'linked', visibleToFamily: payload.visibleToFamily, authorizationReason, authorizedBy: context.actorId, authorizedRole: context.role, authorizedAt: DEMO_NOW, history: [], notifications: [] }, 'sr')
      event(record, context, 'authorize_reference', '', authorizationReason)
      if (record.visibleToFamily) notify(record, context, 'family', 'The priest authorized an OM Records reference connection to this profile. Journey does not hold the official record.')
      return { message: 'Authorized OM Records reference linked to the parish profile. No official record was copied, fetched or modified.', record }
    } },
    'orthodox.reviewReference': { capability: 'worship.clergy', run(state, context, payload) {
      scope(state, context, 'worship.clergy'); priest(context)
      keys(payload, ['id', 'requestId', 'personId', 'expectedRevision', 'outcome'])
      const { id, requestId, personId, outcome } = payload
      const { link, request } = requireReviewLink(state, context, { id, requestId, personId })
      if (payload.expectedRevision !== state.revision) fail('The parish view changed. Reopen the reference to review it again.', 409)
      if (!['reviewed', 'follow_up'].includes(outcome)) fail('Choose a private review outcome.')
      const previous = currentReviews(state, context, link).find(review => review.requestId === request.id)
      if (previous?.outcome === outcome) fail('That review is already saved for this request.', 409)
      // Keep the review off the shared request, its notices and history. The
      // reference ID on the audit entry limits that entry to clergy as well.
      link.requestReviews = [...(link.requestReviews ?? []), {
        requestId:request.id, applicantId:request.personId, householdId:request.householdId,
        subjectId:link.personId, type:link.type, outcome, actorId:context.actorId, at:DEMO_NOW,
      }]
      return { message:'Private review saved. The request status is unchanged.', ids:[link.id] }
    } },
    'orthodox.revokeReference': { capability: 'worship.clergy', run(state, context, payload) {
      scope(state, context, 'worship.clergy'); priest(context); keys(payload, ['id', 'reason'])
      const record = findRow(state, 'sacramentalReferences', text(payload.id, 'Reference', true), context)
      validPerson(state, context, record.personId)
      if (record.status !== 'linked') fail('This reference is already revoked.', 409)
      const reason = text(payload.reason, 'Revocation reason', true, 1000)
      record.status = 'revoked'; record.visibleToFamily = false; event(record, context, 'revoke_reference', 'linked', reason)
      return { message: 'Journey reference access revoked; external OM Records data remains unchanged.', record }
    } },
    'orthodox.saveSettings': { capability: 'worship.read', run(state, context, payload) {
      scope(state, context, 'worship.read'); if (!['priest', 'administrator'].includes(context.role)) fail('Only the priest or parish administrator may save administrative calendar settings.', 403)
      keys(payload, ['calendar', 'jurisdiction', 'expected'])
      // Check just these two settings so unrelated parish work cannot invalidate a draft.
      if ('expected' in payload && (payload.expected?.calendar !== state.settings.calendar ||
        payload.expected?.jurisdiction !== state.settings.jurisdiction)) {
        fail('Calendar settings changed while you were editing. Review the current parish settings before saving.', 409)
      }
      if (!['new', 'old'].includes(payload.calendar)) fail('Choose the New or Old calendar convention.')
      const jurisdiction = text(payload.jurisdiction, 'Administrative jurisdiction label', true, 200)
      state.settings.calendar = payload.calendar; state.settings.jurisdiction = jurisdiction
      state.settings.orthodoxSettingsUpdatedAt = DEMO_NOW; state.settings.orthodoxSettingsUpdatedBy = context.actorId
      return { message: 'Administrative calendar convention and jurisdiction label saved. Sample dates remain unverified; this is not a canonical jurisdiction change.' }
    } },
    'orthodox.saveCouncilMember': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage'); if (!queue(context)) fail('Council roster administration requires parish staff.', 403)
      keys(payload, ['id', 'personId', 'position', 'termStart', 'termEnd', 'status', 'notes'])
      const existing = payload.id ? findRow(state, 'councilMembers', text(payload.id, 'Council record', true), context) : undefined
      const person = validPerson(state, context, payload.personId)
      if (existing && existing.personId !== person.id) fail('A council term cannot be reassigned to another person; close it and create a new term.')
      if (!COUNCIL_POSITIONS.includes(payload.position)) fail('Choose a supported council position.')
      if (!['active', 'inactive'].includes(payload.status)) fail('Choose active or inactive council status.')
      const termStart = businessDate(payload.termStart, 'Term start'), termEnd = businessDate(payload.termEnd, 'Term end'), notes = text(payload.notes, 'Administrative roster notes', false, 1000)
      if (termEnd < termStart) fail('Term end must be on or after term start.')
      const adultCutoff = new Date(DEMO_DATE + 'T12:00:00Z'); adultCutoff.setUTCFullYear(adultCutoff.getUTCFullYear() - 18)
      if (payload.status === 'active' && (person.status !== 'active' || !person.birthDate || businessDate(person.birthDate, 'Member birth date') > adultCutoff.toISOString().slice(0, 10))) fail('An active council term requires an active adult parish member with a known valid birth date.')
      const overlap = rows(state, 'councilMembers', context).filter(row => row.id !== existing?.id && row.status === 'active' && row.termStart <= termEnd && row.termEnd >= termStart)
      if (payload.status === 'active' && overlap.some(row => row.personId === person.id || payload.position !== 'member' && row.position === payload.position)) fail('This active term overlaps the same person or a council officer position.', 409)
      const fields = { personId: person.id, position: payload.position, termStart, termEnd, status: payload.status, notes }
      const from = existing?.status ?? ''
      const record = existing ? Object.assign(existing, fields) : addRow(state, 'councilMembers', { ...fields, history: [] }, 'cm')
      event(record, context, 'save_council_term', from, notes)
      return { message: 'Council term saved with administrative history; this does not grant a user role or record a canonical appointment.', record }
    } },
    'orthodox.readNotification': { capability: 'worship.read', run(state, context, payload) {
      const {record, notice} = permittedNotice(state, context, payload)
      notice.readBy = [...new Set([...(notice.readBy ?? []), context.actorId])]; touch(record)
      return { message: 'Local Orthodox notification marked read.', ids: [record.id] }
    }, replay(state, context, payload) {
      const {record} = permittedNotice(state, context, payload)
      return { message: 'Local Orthodox notification marked read.', ids: [record.id] }
    } },
  },
}
