import { currentPerson } from './member-scope'
import { ministryEventDate, ministryOpenings } from './ministry-openings'
import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_DATE, DEMO_NOW, findRow, makeRow, reference, requireCapability, rows, safeCsv, text } from '../core'
import { eventVisible, eventInvitesPerson } from './events'
import type { ChmsContext, ChmsRow, ChmsState, Collections, DomainModule } from '../core'

export { ministryEventDate, canRecruitForEvent, type MinistryOpening } from './ministry-openings'

const owned: DomainModule['collections'] = ['ministries', 'volunteers', 'assignments', 'ministryApplications']
export const MINISTRY_RECURRENCES = ['none', 'weekly', 'biweekly', 'monthly'] as const
const publicMinistryFields = ['name', 'leaderPersonId', 'description', 'status']
const ministryFields = [...publicMinistryFields, 'announcement', 'documentReferences']
const volunteerFields = ['ministryId', 'personId', 'availability', 'status', 'roleLabel', 'joinedDate']
const personalAssignmentFields = ['ministryId', 'personId', 'volunteerId', 'eventId', 'date', 'roleLabel', 'recurrence', 'endDate', 'status', 'response', 'responseVersion', 'present', 'attendanceRecordedAt']
const assignmentFields = [...personalAssignmentFields, 'seriesId', 'substitutePersonId', 'replacementAssignmentId', 'replacesAssignmentId']
const applicationFields = ['ministryId', 'personId', 'availability', 'serviceNote', 'status', 'submittedDate', 'reviewedDate', 'decision', 'openingId', 'assignmentId']
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext, capability: string) {
  if (context.tenantId !== state.tenantId) fail('Parish scope does not match.', 403)
  requireCapability(context, capability)
}
function payloadKeys(payload: Record<string, any>, allowed: string[]) {
  for (const key of Object.keys(payload)) if (!allowed.includes(key)) fail(`Unsupported ministry field: ${key}.`)
}
function touch(row: ChmsRow) { row.updatedAt = DEMO_NOW }

// The demo clock is fixed. Scope the review to the duty, including a possible
// person merge or a round trip through the same status with a newer decision.
export const ASSIGNMENT_CHANGED = 'This assignment changed.'
export function assignmentReview(row: ChmsRow) {
  return { expectedResponseVersion: row.responseVersion ?? 0, expectedPersonId: row.personId, expectedStatus: row.status }
}
const reviewKeys = ['expectedResponseVersion', 'expectedPersonId', 'expectedStatus']
function checkReview(row: ChmsRow, payload: Record<string, any>) {
  if (Object.entries(assignmentReview(row)).every(([key, value]) => payload[key] === value)) return
  const current: Record<string, string> = {
    pending: 'The invitation is awaiting a reply.', accepted: 'The invitation was accepted.',
    declined: 'The invitation was declined.', substitute_requested: 'A substitute was requested.',
    substituted: 'The duty was reassigned.', cancelled: 'The duty was cancelled.', completed: 'Attendance was recorded.',
  }
  const detail = row.personId === payload.expectedPersonId && Object.hasOwn(current,row.status) ? current[row.status] : ''
  fail([ASSIGNMENT_CHANGED, detail, 'Your change was not saved.'].filter(Boolean).join(' '), 409)
}
function saveDecision(row: ChmsRow) {
  row.responseVersion = (row.responseVersion ?? 0) + 1
  touch(row)
}

function pick(row: ChmsRow, fields: string[]): ChmsRow {
  const result = structuredClone(Object.fromEntries(['id', 'tenantId', 'createdAt', 'updatedAt', ...fields].filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]))) as ChmsRow
  if ('documentReferences' in result) result.documentReferences = (Array.isArray(result.documentReferences) ? result.documentReferences : []).map((doc: Record<string, any>) => ({ label: String(doc.label ?? ''), reference: String(doc.reference ?? '') }))
  return result
}
// A replacement inherits the original volunteer's series identifier. Even a
// hidden link can disclose another person's assignment or private roster.
function assignmentView(row: ChmsRow, context?: ChmsContext): ChmsRow {
  const manager = context && can(context, 'ministries.manage')
  const view = pick(row, manager ? assignmentFields : personalAssignmentFields)
  if (!manager && !row.replacesAssignmentId && row.seriesId && row.recurrence !== 'none') view.seriesId = row.seriesId
  if (row.status === 'substitute_requested' && ['accepted', 'pending'].includes(row.priorStatus)) view.priorStatus = row.priorStatus
  return view
}
export function memberAssignment(row: ChmsRow) { return assignmentView(row) }

// The original apply payload and older applications use "availability" for
// both kinds of offer. Only a general application supplies a standing schedule.
function applicationView(row: ChmsRow) {
  const view = pick(row, applicationFields)
  if (row.openingId) {
    view.serviceNote = row.serviceNote ?? row.availability
    delete view.availability
  }
  return view
}

// Keep completed and past service history when a member leaves the roster.
// An outstanding duty needs today's membership in the very same team. This
// check is shared by the member projection and staff's personal My Parish tab.
export function personalDuties(state: ChmsState, context: ChmsContext, today = DEMO_DATE) {
  const person = rows(state, 'people', context).find(row => row.id === context.personId)
  const groups = new Set(rows(state, 'ministries', context).filter(group => group.status === 'active').map(group => group.id))
  const roster = new Map(rows(state, 'volunteers', context)
    .filter(row => row.personId === context.personId).map(row => [row.id, row]))
  return (row: ChmsRow) => {
    const volunteer = roster.get(row.volunteerId)
    if (row.personId ? row.personId !== context.personId : !volunteer) return false
    if (!row.date || row.date < today || ['completed', 'cancelled', 'substituted'].includes(row.status)) return true
    return currentPerson(person) && groups.has(row.ministryId) &&
      volunteer?.status === 'active' && volunteer.ministryId === row.ministryId
  }
}
function leadsGroup(state: ChmsState, context: ChmsContext, group: ChmsRow) {
  return context.ministryId === 'm001' && group.id === context.ministryId && group.status === 'active' &&
    group.leaderPersonId === context.personId && currentPerson(rows(state, 'people', context).find(row => row.id === context.personId)) &&
    rows(state, 'volunteers', context).some(row => row.ministryId === group.id && row.personId === context.personId && row.status === 'active')
}
function ministry(state: ChmsState, context: ChmsContext, id: unknown, manage = false): ChmsRow {
  const row = reference(state, 'ministries', id, context)!
  if (context.role === 'ministry_leader' && !leadsGroup(state, context, row)) fail('This ministry is outside your leadership scope.', 403)
  if (manage) requireCapability(context, 'ministries.manage')
  return row
}
function activeMinistry(row: ChmsRow) { if (row.status !== 'active') fail('This ministry is not accepting applications or assignments.', 409) }
function eligiblePerson(state: ChmsState, context: ChmsContext, id: unknown): ChmsRow {
  const person = reference(state, 'people', id, context)!
  if (!currentPerson(person)) fail('This parishioner is not currently eligible for a ministry assignment.', 409)
  return person
}
function ownPerson(context: ChmsContext, id: string) {
  // No household delegation for private volunteer records; assertOwn alone permits staff.
  if (context.personId !== id) fail('Only your own volunteer record can be changed with self-service.', 403)
  assertOwn(context, id)
}
function manageOrOwn(state: ChmsState, context: ChmsContext, row: ChmsRow) {
  ministry(state, context, row.ministryId)
  if (can(context, 'ministries.manage')) ministry(state, context, row.ministryId, true)
  else ownPerson(context, row.personId)
}
function activeVolunteer(state: ChmsState, context: ChmsContext, ministryId: string, personId: string): ChmsRow {
  const row = rows(state, 'volunteers', context).find(item => item.ministryId === ministryId && item.personId === personId)
  if (!row || row.status !== 'active') fail('Choose an active volunteer on this ministry roster.', 409)
  eligiblePerson(state, context, personId)
  return row
}
function conflict(state: ChmsState, context: ChmsContext, personId: string, date: string, exceptId?: string) {
  if (rows(state, 'assignments', context).some(row => row.id !== exceptId && row.personId === personId && row.date === date && !['declined', 'substituted', 'cancelled'].includes(row.status))) fail('This volunteer already has an assignment on that date. Review the schedule first.', 409)
}
function documentReferences(value: unknown): { label: string; reference: string }[] {
  if (!Array.isArray(value) || value.length > 10) fail('Provide at most ten document references.')
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail('Document references need a label and reference identifier.')
    payloadKeys(item, ['label', 'reference'])
    const label = text(item.label, 'Document label', true, 100), ref = text(item.reference, 'Document reference', true, 160)
    if (!/^[A-Za-z0-9][A-Za-z0-9_./:# -]*$/.test(ref)) fail('Use a document identifier, not an executable or remote URL.')
    if (/^(?:https?|javascript|data):/i.test(ref)) fail('Use an OM document reference, not a remote URL.')
    return { label, reference: ref }
  })
}
export function assignmentDates(dateValue: unknown, recurrenceValue: unknown, endValue: unknown): string[] {
  const date = businessDate(dateValue, 'Assignment date'), recurrence = text(recurrenceValue || 'none', 'Recurrence', true, 20)
  if (!(MINISTRY_RECURRENCES as readonly string[]).includes(recurrence)) fail('Choose a supported assignment recurrence.')
  const endDate = endValue ? businessDate(endValue, 'End date') : date
  if (recurrence !== 'none' && !endValue) fail('Recurring assignments require an end date.')
  if (endDate < date || Date.parse(endDate + 'T12:00:00Z') - Date.parse(date + 'T12:00:00Z') > 366 * 86400000) fail('The end date must be within one year of the first assignment.')
  if (recurrence === 'none' && endDate !== date) fail('A single assignment must end on its assignment date.')
  const result: string[] = [], start = new Date(date + 'T12:00:00Z')
  for (let index = 0; index < 54; index++) {
    const next = new Date(start)
    if (recurrence === 'monthly') {
      next.setUTCDate(1); next.setUTCMonth(start.getUTCMonth() + index)
      const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
      next.setUTCDate(Math.min(start.getUTCDate(), last))
    } else next.setUTCDate(start.getUTCDate() + index * (recurrence === 'biweekly' ? 14 : 7))
    const current = next.toISOString().slice(0, 10)
    if (current > endDate) break
    result.push(current)
    if (recurrence === 'none') break
  }
  if (result.length > 53) fail('Schedule at most 53 occurrences per command.')
  return result
}

function seed(): Partial<Collections> {
  const definitions = [
    ['Choir', 'Sung responses and rehearsals for parish worship.'],
    ['Altar servers', 'Clergy-directed service in the sanctuary.'],
    ['Readers', 'Epistle readings and service readings with clergy guidance.'],
    ['Chanters', 'Chanting at Vespers, Matins and feast-day services.'],
    ['Sunday school', 'Age-appropriate Orthodox Christian education.'],
    ['Youth', 'Fellowship, service and formation for parish youth.'],
    ['Hospitality', 'Welcome visitors and coordinate coffee-hour service.'],
    ['Charitable outreach', 'Coordinate parish charitable service and assistance.'],
    ['Festival committee', 'Plan and staff the parish festival.'],
    ['Prosphora', 'Prepare offering bread according to parish practice.'],
    ['Council support', 'Administrative support for parish council meetings.'],
    ['Grounds', 'Care for parish grounds alongside operations volunteers.'],
  ]
  const pid = (n: number) => `p${String(n).padStart(3, '0')}`, mid = (n: number) => `m${String(n).padStart(3, '0')}`
  const volunteers: ChmsRow[] = []
  for (let n = 1; n <= 60; n++) {
    let group = Math.floor((n - 1) / 5) + 1
    if ([6, 9].includes(n)) group = 1
    if ([4, 5].includes(n)) group = 2
    volunteers.push(makeRow(`v${String(n).padStart(3, '0')}`, { ministryId: mid(group), personId: pid(n), availability: n % 2 ? 'Sunday mornings; please confirm one week ahead.' : 'Weekends with advance notice.', status: [19, 37, 38, 43, 57].includes(n) ? 'inactive' : 'active', roleLabel: group === 1 ? 'Choir member' : 'Team volunteer', joinedDate: '2025-11-01' }))
  }
  const ministries = definitions.map(([name, description], index) => {
    const id = mid(index + 1), leader = index === 0 ? 'p006' : volunteers.find(row => row.ministryId === id && row.status === 'active')!.personId
    return makeRow(id, { name, description, leaderPersonId: leader, status: 'active', openings: [], announcement: index === 0 ? 'Please confirm your next service assignment and arrive before the service.' : '', documentReferences: [] })
  })
  const assignments: ChmsRow[] = []
  const addSeed = (ministryId: string, eventId: string, date: string, roleLabel: string, offset = 0) => {
    const roster = volunteers.filter(row => row.ministryId === ministryId && row.status === 'active')
    const volunteer = roster[offset % roster.length]
    assignments.push(makeRow(`as${String(assignments.length + 1).padStart(3, '0')}`, { ministryId, personId: volunteer.personId, volunteerId: volunteer.id, eventId, date, roleLabel, recurrence: 'none', endDate: date, seriesId: '', status: date <= DEMO_DATE ? 'accepted' : 'pending', response: date <= DEMO_DATE ? 'accept' : '', substitutePersonId: '', present: null }))
  }
  // Shared e001 is the initial Divine Liturgy team reference; no copied event/person datasets.
  for (const [id, label] of [['m001', 'Choir'], ['m002', 'Altar server'], ['m003', 'Reader'], ['m004', 'Chanter'], ['m007', 'Hospitality']]) addSeed(id, 'e001', '2026-11-08', label, id === 'm001' ? 4 : 0)
  // Assignment fields only. Dates align with the shared events module's e002..e025.
  const plans: [number, number, string, string][] = [
    [2, 9, '2026-11-14', 'Festival welcome team'], [3, 1, '2026-09-06', 'Choir'],
    [4, 7, '2026-09-19', 'Fellowship hospitality'], [5, 1, '2026-10-01', 'Choir rehearsal'],
    [6, 4, '2026-10-04', 'Chanter'], [7, 8, '2026-10-10', 'Outreach supper team'],
    [8, 6, '2026-10-17', 'Youth fellowship team'], [9, 11, '2026-10-24', 'Council retreat support'],
    [10, 7, '2026-11-04', 'Parish gathering hospitality'], [11, 3, '2026-11-01', 'Memorial reader'],
    [12, 12, '2026-11-05', 'Festival grounds briefing'], [13, 4, '2026-11-07', 'Vespers chanter'],
    [14, 5, '2026-11-08', 'Sunday school helper'], [15, 5, '2026-11-10', 'Class preparation'],
    [16, 1, '2026-11-12', 'Choir practice'], [17, 8, '2026-11-13', 'Outreach packing'],
    [18, 7, '2026-11-22', 'Thanksgiving hospitality'], [19, 10, '2026-11-21', 'Prosphora preparation'],
    [20, 11, '2026-11-24', 'Council meeting support'], [21, 6, '2026-12-05', 'Youth service team'],
    [22, 7, '2026-12-06', 'St. Nicholas hospitality'], [23, 1, '2026-12-17', 'Nativity rehearsal'],
    [24, 2, '2026-12-25', 'Nativity altar server'], [25, 7, '2026-12-31', 'New Year hospitality'],
  ]
  for (const [eventNumber, ministryNumber, date, label] of plans) addSeed(mid(ministryNumber), `e${String(eventNumber).padStart(3, '0')}`, date, label, eventNumber)
  return { ministries, volunteers, assignments, ministryApplications: [] }
}

function editOpening(state: ChmsState, context: ChmsContext, payload: Record<string, any>, close: boolean) {
  scope(state, context, 'ministries.manage')
  payloadKeys(payload, close ? ['ministryId', 'openingId'] : ['ministryId', 'eventId', 'roleLabel', 'needed', 'description', 'expectedStart', 'expectedEnd'])
  const group = ministry(state, context, payload.ministryId, true)
  if (!close) activeMinistry(group)
  const openings = ministryOpenings(state, context)
  const openingId = close ? openings.close(group, payload.openingId) : openings.post(group, payload)
  touch(group)
  return { message: close ? 'Volunteer opening closed.' : 'Volunteer opening posted.', openingId,
    record: { ...pick(group, ministryFields), openings: openings.project(group, true, new Set()) } }
}

const commands: DomainModule['commands'] = {
  'ministries.openRole': { capability: 'ministries.manage', run: (state, context, payload) => editOpening(state, context, payload, false) },
  'ministries.closeRole': { capability: 'ministries.manage', run: (state, context, payload) => editOpening(state, context, payload, true) },
  'ministries.create': { capability: 'ministries.manage', run(state, context, payload) {
    scope(state, context, 'ministries.manage'); payloadKeys(payload, ['name', 'leaderPersonId', 'description'])
    if (context.role === 'ministry_leader') fail('Only parish administrators or clergy may create a ministry.', 403)
    const name = text(payload.name, 'Ministry name', true, 120), description = text(payload.description, 'Description', true, 2000)
    const leader = eligiblePerson(state, context, payload.leaderPersonId)
    if (rows(state, 'ministries', context).some(row => row.name.toLocaleLowerCase('en-US') === name.toLocaleLowerCase('en-US'))) fail('A ministry with this name already exists.', 409)
    const row = addRow(state, 'ministries', { name, leaderPersonId: leader.id, description, status: 'active', openings: [], announcement: '', documentReferences: [] }, 'm')
    const volunteer = addRow(state, 'volunteers', { ministryId: row.id, personId: leader.id, availability: 'Leader: availability not yet supplied.', status: 'active', roleLabel: 'Ministry leader', joinedDate: DEMO_DATE }, 'v')
    return { message: 'Ministry created with its leader on the roster.', record: { ...pick(row, ministryFields), openings: [] }, ids: [row.id, volunteer.id] }
  } },
  'ministries.update': { capability: 'ministries.manage', run(state, context, payload) {
    scope(state, context, 'ministries.manage'); payloadKeys(payload, ['id', 'name', 'leaderPersonId', 'description', 'announcement', 'documentReferences'])
    const row = ministry(state, context, payload.id, true), changes: Record<string, any> = {}
    if ('name' in payload) {
      changes.name = text(payload.name, 'Ministry name', true, 120)
      if (rows(state, 'ministries', context).some(item => item.id !== row.id && item.name.toLocaleLowerCase('en-US') === changes.name.toLocaleLowerCase('en-US'))) fail('A ministry with this name already exists.', 409)
    }
    if ('description' in payload) changes.description = text(payload.description, 'Description', true, 2000)
    if ('announcement' in payload) changes.announcement = text(payload.announcement, 'Announcement', false, 2000)
    if ('documentReferences' in payload) changes.documentReferences = documentReferences(payload.documentReferences)
    if ('leaderPersonId' in payload) {
      if (context.role === 'ministry_leader' && payload.leaderPersonId !== row.leaderPersonId) fail('Only parish administrators or clergy may change a ministry leader.', 403)
      const leader = eligiblePerson(state, context, payload.leaderPersonId)
      changes.leaderPersonId = leader.id
      const existing = rows(state, 'volunteers', context).find(item => item.ministryId === row.id && item.personId === leader.id)
      if (existing) { existing.status = 'active'; existing.roleLabel = 'Ministry leader'; touch(existing) }
      else addRow(state, 'volunteers', { ministryId: row.id, personId: leader.id, availability: 'Leader: availability not yet supplied.', status: 'active', roleLabel: 'Ministry leader', joinedDate: DEMO_DATE }, 'v')
    }
    if (!Object.keys(changes).length) fail('Supply at least one ministry change.')
    Object.assign(row, changes); touch(row)
    return { message: 'Ministry details saved.',
      record: { ...pick(row, ministryFields), openings: ministryOpenings(state, context).project(row, true, new Set()) } }
  } },
  'ministries.apply': { capability: 'ministries.read', run(state, context, payload) {
    scope(state, context, 'ministries.read'); payloadKeys(payload, ['ministryId', 'personId', 'availability', 'openingId'])
    const group = ministry(state, context, payload.ministryId); activeMinistry(group)
    if (can(context, 'ministries.manage')) ministry(state, context, group.id, true)
    else ownPerson(context, payload.personId)
    const person = eligiblePerson(state, context, payload.personId)
    if (typeof payload.availability !== 'string') fail('Enter your availability as plain text.')
    const availability = text(payload.availability, 'Availability', true, 1000)
    const volunteer = rows(state, 'volunteers', context).find(row => row.ministryId === group.id && row.personId === person.id)
    const applications = rows(state, 'ministryApplications', context).filter(row => row.ministryId === group.id && row.personId === person.id)
    let openingId: string | undefined
    if ('openingId' in payload) {
      if (typeof payload.openingId !== 'string' || !payload.openingId.trim()) fail('Choose a volunteer opening.')
      const offer = ministryOpenings(state, context).offer(group, payload.openingId)
      if (applications.some(row => row.openingId === offer.openingId)) fail('An offer was already submitted for this opening.', 409)
      if (volunteer && volunteer.status !== 'active') fail('Ask the ministry leader to review this inactive membership before offering to help.', 409)
      conflict(state, context, person.id, offer.date)
      openingId = offer.openingId
    } else {
      if (volunteer?.status === 'active') fail('This parishioner is already on the active ministry roster.', 409)
      if (applications.some(row => !row.openingId && row.status === 'pending')) fail('An application is already awaiting review.', 409)
    }
    const row = addRow(state, 'ministryApplications', { ministryId: group.id, personId: person.id,
      ...(openingId ? { openingId, serviceNote:availability, rosterAtOffer: volunteer?.id ?? '' } : { availability }),
      status: 'pending', submittedDate: DEMO_DATE, reviewedDate: '', decision: '', submittedBy: context.actorId }, 'ma')
    return { message: openingId ? 'Offer submitted for review.' : 'Ministry application submitted for review.', record: applicationView(row) }
  } },
  'ministries.reviewApplication': { capability: 'ministries.manage', run(state, context, payload) {
    scope(state, context, 'ministries.manage'); payloadKeys(payload, ['id', 'decision'])
    const row = reference(state, 'ministryApplications', payload.id, context)!, group = ministry(state, context, row.ministryId, true)
    if (row.status !== 'pending') fail('This application has already been reviewed.', 409)
    const decision = text(payload.decision, 'Decision', true, 20)
    if (!['approve', 'decline'].includes(decision)) fail('Choose approve or decline.')
    let volunteer: ChmsRow | undefined
    if (decision === 'approve') {
      activeMinistry(group)
      const person = eligiblePerson(state, context, row.personId)
      const offer = row.openingId ? ministryOpenings(state, context).offer(group, row.openingId) : undefined
      volunteer = rows(state, 'volunteers', context).find(item => item.ministryId === group.id && item.personId === person.id)
      if (offer) {
        if ((row.rosterAtOffer && row.rosterAtOffer !== volunteer?.id) || (volunteer && volunteer.status !== 'active')) {
          fail('The volunteer’s membership has changed. Review the roster first.', 409)
        }
        conflict(state, context, person.id, offer.date)
      } else if (volunteer?.status === 'active' && volunteer.availability !== '') {
        // A dated offer may have been approved first. A separate regular
        // application can fill the blank, never overwrite a newer direct edit.
        fail('This volunteer already has regular availability. Review the roster before resolving this application.', 409)
      }
      if (!volunteer) volunteer = addRow(state, 'volunteers', { ministryId: group.id, personId: person.id, availability: offer ? '' : row.availability,
        status: 'active', roleLabel: 'Team volunteer', joinedDate: DEMO_DATE }, 'v')
      else if (!offer) { Object.assign(volunteer, { status: 'active', availability: row.availability }); touch(volunteer) }
      if (offer) {
        // One transaction and receipt. Reuse the scheduler's event, volunteer
        // and conflict checks without creating a second independent command.
        const {eventId, roleLabel, date} = offer
        const invited = commands['ministries.assign'].run(state, context, {
          ministryId:group.id, personId:person.id, eventId, roleLabel, date, recurrence:'none',
        })
        row.assignmentId = invited.record!.id
      }
    }
    Object.assign(row, { status: decision === 'approve' ? 'approved' : 'declined', decision, reviewedDate: DEMO_DATE, reviewedBy: context.actorId }); touch(row)
    const message = decision === 'decline' ? 'Application declined.' : row.assignmentId
      ? 'Offer approved. The volunteer can confirm the assignment in My Parish.' : 'Application approved and volunteer roster updated.'
    return { message, record: applicationView(row), ids: [row.id, ...(volunteer ? [volunteer.id] : []), ...(row.assignmentId ? [row.assignmentId] : [])] }
  } },
  'ministries.availability': { capability: 'ministries.read', run(state, context, payload) {
    scope(state, context, 'ministries.read'); payloadKeys(payload, ['id', 'availability'])
    const row = reference(state, 'volunteers', payload.id, context)!
    manageOrOwn(state, context, row); reference(state, 'people', row.personId, context)
    row.availability = text(payload.availability, 'Availability', true, 1000); touch(row)
    return { message: 'Volunteer availability saved.', record: pick(row, volunteerFields) }
  } },
  'ministries.roster': { capability: 'ministries.manage', run(state, context, payload) {
    scope(state, context, 'ministries.manage'); payloadKeys(payload, ['id', 'status'])
    const row = reference(state, 'volunteers', payload.id, context)!, group = ministry(state, context, row.ministryId, true)
    if (!['active', 'inactive'].includes(payload.status)) fail('Choose active or inactive roster status.')
    if (row.status === payload.status) fail('This roster status is already saved.', 409)
    if (payload.status === 'active') { activeMinistry(group); eligiblePerson(state, context, row.personId) }
    else {
      if (row.personId === group.leaderPersonId) fail('Assign a new ministry leader before inactivating this leader.', 409)
      if (rows(state, 'assignments', context).some(item => item.volunteerId === row.id && ['pending', 'accepted', 'substitute_requested'].includes(item.status))) fail('Resolve outstanding assignments before inactivating this volunteer.', 409)
    }
    row.status = payload.status; touch(row)
    return { message: 'Ministry roster status saved.', record: pick(row, volunteerFields) }
  } },
  'ministries.assign': { capability: 'ministries.manage', run(state, context, payload) {
    scope(state, context, 'ministries.manage'); payloadKeys(payload, ['ministryId', 'personId', 'eventId', 'date', 'roleLabel', 'recurrence', 'endDate'])
    const group = ministry(state, context, payload.ministryId, true); activeMinistry(group)
    const person = eligiblePerson(state, context, payload.personId), volunteer = activeVolunteer(state, context, group.id, person.id)
    const event = reference(state, 'events', payload.eventId, context)!
    if (!['published', 'scheduled'].includes(event.status)) fail('Choose an available, published event.', 409)
    if (context.role === 'ministry_leader' && (event.visibility === 'private' || event.isPublic === false)) {
      const actor = findRow(state, 'people', context.personId, context)
      const invited = event.ministryId === group.id || (event.ministryIds ?? []).includes(group.id) || (event.invitedPersonIds ?? []).includes(context.personId) || actor.householdId === context.householdId && (event.invitedHouseholdIds ?? []).includes(context.householdId) || (event.allowedRoles ?? []).includes(context.role)
      if (!invited) fail('This private event is outside your ministry invitation scope.', 403)
    }
    if (!eventInvitesPerson(state, context, event, person.id)) fail('Choose a volunteer invited to this private event.', 409)
    const dates = assignmentDates(payload.date, payload.recurrence, payload.endDate)
    if (dates[0] < DEMO_DATE) fail('New assignments cannot begin before the demo business date.')
    const eventDate = ministryEventDate(event, state.settings.timezone)
    if (eventDate && eventDate !== dates[0]) fail('The first assignment must match the selected event date.')
    const roleLabel = text(payload.roleLabel, 'Service role', true, 100)
    for (const date of dates) conflict(state, context, person.id, date)
    const created = dates.map(date => addRow(state, 'assignments', { ministryId: group.id, personId: person.id, volunteerId: volunteer.id, eventId: event.id, date, roleLabel, recurrence: payload.recurrence || 'none', endDate: dates.length === 1 && (!payload.recurrence || payload.recurrence === 'none') ? dates[0] : businessDate(payload.endDate, 'End date'), seriesId: '', status: 'pending', response: '', substitutePersonId: '', present: null, assignedBy: context.actorId }, 'as'))
    for (const row of created) row.seriesId = created[0].id
    return { message: `${created.length} ministry assignment${created.length === 1 ? '' : 's'} scheduled.`, record: assignmentView(created[0], context), ids: created.map(row => row.id) }
  } },
  'ministries.respond': { capability: 'ministries.read', run(state, context, payload) {
    scope(state, context, 'ministries.read'); payloadKeys(payload, ['id', 'response', 'substitutePersonId', ...reviewKeys])
    const row = reference(state, 'assignments', payload.id, context)!
    manageOrOwn(state, context, row)
    const group = ministry(state, context, row.ministryId); activeMinistry(group)
    const event = reference(state, 'events', row.eventId, context)!
    if (!eventVisible(state, context, event)) fail('This assignment is outside your permitted event scope.', 403)
    const response = text(payload.response, 'Response', true, 30)
    if (!['accept', 'decline', 'substitute', 'cover_decline', 'approve_substitute', 'reject_substitute', 'cancel'].includes(response)) fail('Choose a supported assignment response.')
    if (['cancel', 'cover_decline', 'approve_substitute', 'reject_substitute'].includes(response)) {
      ministry(state, context, row.ministryId, true)
    } else if (!can(context, 'ministries.manage') && !personalDuties(state, context)(row)) {
      fail('This assignment is no longer available.', 403)
    }
    checkReview(row, payload)
    if (['substituted', 'cancelled', 'completed'].includes(row.status) || row.present !== null && row.present !== undefined) fail('This assignment is final and cannot be changed.', 409)
    if (['accept', 'substitute', 'approve_substitute', 'cover_decline'].includes(response) && !['published', 'scheduled'].includes(event.status)) fail('This event is no longer available for service assignments.', 409)
    if (['substitute', 'approve_substitute', 'cover_decline'].includes(response) && row.date < DEMO_DATE) fail('Past assignments cannot create substitute assignments.', 409)
    if (response === 'cancel') {
      row.status = 'cancelled'; row.response = 'cancel'; row.substitutePersonId = ''; saveDecision(row)
      return { message: 'Assignment cancelled; its history is retained.', record: assignmentView(row, context) }
    }
    if (['cover_decline', 'approve_substitute', 'reject_substitute'].includes(response)) {
      if (response === 'cover_decline') {
        if (row.status !== 'declined') fail('This assignment is no longer declined. Refresh the service plan.', 409)
      } else if (row.status !== 'substitute_requested') fail('There is no pending substitute request for this assignment.', 409)
      if (response === 'reject_substitute') { row.status = row.priorStatus === 'accepted' ? 'accepted' : 'pending'; row.response = 'reject_substitute'; row.substitutePersonId = ''; saveDecision(row); return { message: 'Substitute request declined; original assignment retained.', record: assignmentView(row, context) } }
      const nomineeId = text(payload.substitutePersonId || row.substitutePersonId, 'Substitute parishioner', true)
      if (nomineeId === row.personId) fail('Choose a different volunteer as substitute.')
      const volunteer = activeVolunteer(state, context, group.id, nomineeId)
      if (!eventInvitesPerson(state, context, event, volunteer.personId)) fail('Choose a volunteer invited to this private event.', 409)
      conflict(state, context, volunteer.personId, row.date)
      const replacement = addRow(state, 'assignments', { ministryId: group.id, personId: volunteer.personId, volunteerId: volunteer.id, eventId: row.eventId, date: row.date, roleLabel: row.roleLabel, recurrence: 'none', endDate: row.date, seriesId: row.seriesId, status: 'pending', response: '', substitutePersonId: '', replacesAssignmentId: row.id, present: null, assignedBy: context.actorId }, 'as')
      row.status = 'substituted'; row.response = response; row.substitutePersonId = nomineeId; row.replacementAssignmentId = replacement.id; saveDecision(row)
      return { message: 'Substitute assigned; the replacement must confirm separately.', record: assignmentView(row, context), ids: [row.id, replacement.id] }
    }
    const volunteer = activeVolunteer(state, context, group.id, row.personId)
    if (volunteer.id !== row.volunteerId) fail('Your ministry roster changed. Ask the ministry leader to review this assignment.', 409)
    if (row.personId === context.personId && !eventInvitesPerson(state, context, event, row.personId)) {
      fail('This assignment is outside your permitted event scope.', 403)
    }
    if (response === 'substitute') {
      if (!['pending', 'accepted'].includes(row.status)) fail('Only an open assignment can request a substitute.', 409)
      const nominee = text(payload.substitutePersonId, 'Substitute parishioner', false, 100)
      if (nominee) {
        if (nominee === row.personId) fail('Choose a different volunteer as substitute.')
        // Ordinary self-service may nominate only an identifier; no other roster is exposed.
        activeVolunteer(state, context, group.id, nominee)
        if (!eventInvitesPerson(state, context, event, nominee)) fail('Choose a volunteer invited to this private event.', 409)
        conflict(state, context, nominee, row.date)
      }
      row.priorStatus = row.status; row.status = 'substitute_requested'; row.substitutePersonId = nominee
    } else {
      if (payload.substitutePersonId) fail('A substitute can be supplied only for a substitute request.')
      if (!['pending', 'accepted', 'declined'].includes(row.status)) fail('Resolve the substitute request before changing this response.', 409)
      if (row.status === (response === 'accept' ? 'accepted' : 'declined')) fail('This assignment response is already saved.', 409)
      if (response === 'accept') conflict(state, context, row.personId, row.date, row.id)
      row.status = response === 'accept' ? 'accepted' : 'declined'; row.substitutePersonId = ''
    }
    row.response = response; row.respondedBy = context.actorId; saveDecision(row)
    return { message: response === 'substitute' ? 'Substitute request sent to the ministry leader for review.' : response === 'accept' ? 'Assignment accepted.' : 'Assignment declined.', record: assignmentView(row, context) }
  } },
  'ministries.attendance': { capability: 'ministries.manage', run(state, context, payload) {
    scope(state, context, 'ministries.manage'); payloadKeys(payload, ['assignmentId', 'present', ...reviewKeys])
    const row = reference(state, 'assignments', payload.assignmentId, context)!
    ministry(state, context, row.ministryId, true); const event = reference(state, 'events', row.eventId, context)!; reference(state, 'people', row.personId, context)
    if (!eventVisible(state, context, event)) fail('This assignment is outside your permitted event scope.', 403)
    checkReview(row, payload)
    if (['cancelled', 'draft', 'archived'].includes(event.status)) fail('Attendance cannot be recorded for an unavailable event.', 409)
    if (typeof payload.present !== 'boolean') fail('Attendance must be true or false.')
    if (row.date > DEMO_DATE) fail('Attendance cannot be recorded for a future assignment.')
    if (row.status !== 'accepted') fail('Only an accepted assignment can be marked attended or absent.', 409)
    Object.assign(row, { present: payload.present, status: 'completed', attendanceRecordedAt: DEMO_NOW, attendanceRecordedBy: context.actorId }); saveDecision(row)
    return { message: payload.present ? 'Volunteer attendance recorded: present.' : 'Volunteer attendance recorded: absent.', record: assignmentView(row, context) }
  } },
}

export function ministriesProjection(state: ChmsState, context: ChmsContext): Partial<Collections> {
  scope(state, context, 'ministries.read')
  const manager = can(context, 'ministries.manage') && context.role !== 'ministry_leader'
  const leader = context.role === 'ministry_leader'
  const groups = rows(state, 'ministries', context).filter(row => leader ? leadsGroup(state, context, row) : manager || row.status === 'active')
  const ids = new Set(groups.map(row => row.id))
  const openings = ministryOpenings(state, context)
  const authorized = (row: ChmsRow) => ids.has(row.ministryId) && (manager || leader || row.personId === context.personId)
  const ownDuty = personalDuties(state, context)
  const assignments = rows(state, 'assignments', context).filter(row => authorized(row) && openings.events.has(row.eventId) && (manager || leader || ownDuty(row)))
  const assignmentById = new Map(assignments.map(row => [row.id, row]))
  const applications = rows(state, 'ministryApplications', context).filter(authorized)
  const ownOffers = new Set<string>(applications.filter(row => row.personId === context.personId && row.openingId).map(row => row.openingId))
  const volunteers = rows(state, 'volunteers', context).filter(authorized)
  const roster = new Set(volunteers.filter(row => row.personId === context.personId && row.status === 'active').map(row => row.ministryId))
  const current = currentPerson(rows(state, 'people', context).find(row => row.id === context.personId))
  return {
    ministries: groups.map(row => {
      const teamAccess = manager || leader || current && row.status === 'active' && roster.has(row.id)
      return { ...pick(row, teamAccess ? ministryFields : publicMinistryFields), openings: openings.project(row, manager || leader, ownOffers) }
    }),
    volunteers: volunteers.map(row => pick(row, volunteerFields)),
    assignments: assignments.map(row => assignmentView(row, context)),
    ministryApplications: applications.map(row => {
      const application = applicationView(row)
      const duty = assignmentById.get(row.assignmentId)
      if (!duty || duty.ministryId !== row.ministryId || duty.personId !== row.personId) delete application.assignmentId
      return application
    }),
  }
}
export function ministriesCsv(state: ChmsState, context: ChmsContext, ministryId?: string): string {
  const projected = ministriesProjection(state, context), groups = projected.ministries ?? []
  const ids = new Set(groups.filter(row => !ministryId || row.id === ministryId).map(row => row.id))
  return safeCsv([['Record type', 'ID', 'Ministry ID', 'Person ID', 'Event ID', 'Date', 'Role', 'Status', 'Availability', 'Present', 'Service note'],
    ...(projected.volunteers ?? []).filter(row => ids.has(row.ministryId)).map(row => ['Volunteer', row.id, row.ministryId, row.personId, '', row.joinedDate, row.roleLabel, row.status, row.availability, '', '']),
    ...(projected.assignments ?? []).filter(row => ids.has(row.ministryId)).map(row => ['Assignment', row.id, row.ministryId, row.personId, row.eventId, row.date, row.roleLabel, row.status, '', typeof row.present === 'boolean' ? row.present ? 'Yes' : 'No' : '', '']),
    ...(projected.ministryApplications ?? []).filter(row => ids.has(row.ministryId)).map(row => ['Application', row.id, row.ministryId, row.personId, '', row.submittedDate, '', row.status, row.availability, '', row.serviceNote]),
  ])
}
export const ministriesModule: DomainModule = { id: 'ministries', collections: owned, seed, commands, project: ministriesProjection }
