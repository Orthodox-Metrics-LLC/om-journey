import { assertOwn, businessDate, can, ChmsError, decimal, DEMO_DATE, DEMO_NOW, demoContext, findRow, moneyCents, reference, requireCapability, rows, text } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, DomainModule } from '../core'
import { annualStatement } from './stewardship'
import { eventInvitesPerson } from './events'
import { assignmentReview, memberAssignment, personalDuties } from './ministries'
import { currentPerson, listedMember } from './member-scope'

/** Canonical shared demo identity. The portal never changes roles or creates a login. */
export const PORTAL_DEMO_CONTEXT: Readonly<ChmsContext> = Object.freeze(demoContext('parishioner'))
/** No shadow dataset, commands, or competing projections. Actions belong to their services. */
export const portalModule: DomainModule = { id: 'portal', collections: [], seed: () => ({}), commands: {}, project: () => ({}) }

export function portalIdentity(state: ChmsState, context: ChmsContext): { person: ChmsRow; household: ChmsRow } {
  requireCapability(context, 'portal.self')
  if (state.tenantId !== context.tenantId) throw new ChmsError(403, 'Parish scope does not match.')
  const person = findRow(state, 'people', context.personId, context)
  const household = reference(state, 'households', context.householdId, context)!
  if (!currentPerson(person) || !listedMember(person, household) || household.status !== undefined && household.status !== 'active') throw new ChmsError(403, 'Your parish identity does not match this family. Contact the parish office.')
  assertOwn(context, person.id, household.id)
  return { person, household }
}
export function eventStart(event: ChmsRow): string { return String(event.start ?? event.startAt ?? event.startsAt ?? event.date ?? '') }
export function eventInProgress(event: ChmsRow, now = Date.parse(DEMO_NOW)) {
  return event.status === 'published' && Date.parse(event.start) <= now && now < Date.parse(event.end)
}
export function assignmentStart(assignment: ChmsRow, events: ChmsRow[]): string { return String(assignment.date ?? assignment.startAt ?? eventStart(events.find(event => event.id === assignment.eventId) ?? assignment)) }
export function exactTotal(records: ChmsRow[], field = 'amountCents'): number {
  return records.reduce((sum, row) => {
    const amount = row[field]
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(sum + amount)) throw new ChmsError(400, 'The giving total is outside the exact-money range.')
    return sum + amount
  }, 0)
}
export interface PortalSummary {
  person: ChmsRow; household: ChmsRow; family: ChmsRow[]; contributions: ChmsRow[]; annualGifts: ChmsRow[]; annualTotalCents: number;
  upcoming: ChmsRow[]; openEvents: ChmsRow[]; registrations: ChmsRow[]; volunteers: ChmsRow[]; assignments: ChmsRow[]; pendingAssignments: ChmsRow[];
  applications: ChmsRow[]; corrections: ChmsRow[]; requests: ChmsRow[]; submissions: ChmsRow[]; notifications: ChmsRow[];
}
/** Input is the useChms server projection, never an unprojected browser cache. */
export function portalSummary(state: ChmsState, context: ChmsContext, date = DEMO_DATE): PortalSummary {
  const today = businessDate(date, 'Portal business date'), { person, household } = portalIdentity(state, context)
  const family = rows(state, 'people', context).filter(row =>
    listedMember(row, household) && (currentPerson(row) || row.status === 'deceased'))
  const familyIds = new Set(family.map(row => row.id))
  const current = new Set(family.filter(currentPerson).map(row => row.id))
  // Moving a person into this home must not transfer a different household's requests.
  // Older, unscoped requests may only appear for the signed-in person themselves.
  const familyRequest = (row: ChmsRow) => current.has(row.personId) &&
    (row.householdId === household.id || (row.householdId === undefined && row.personId === person.id))
  // Sharing a household does not put another adult's giving on your personal statement.
  const contributions = rows(state, 'contributions', context).filter(row => row.personId === person.id)
  const annualGifts = contributions.filter(row => row.status === 'posted' && String(row.date ?? '').slice(0, 4) === today.slice(0, 4))
  // A parish calendar manager can see events that aren't personal invitations.
  const events = rows(state, 'events', context).filter(event => event.status === 'published' &&
    (event.visibility === 'public' || event.visibility === undefined || event.visibility === 'private' &&
      (event.personallyInvited ?? eventInvitesPerson(state, context, event, person.id)) === true))
  const visible = new Set(events.map(event => event.id))
  const threshold = Date.parse(today === DEMO_DATE ? DEMO_NOW : today + 'T00:00:00Z')
  // The finder includes events still accepting arrivals. Calendar downloads
  // and upcoming totals retain their original start-time boundary.
  const upcoming = (row: ChmsRow) => eventStart(row).length === 10 ? eventStart(row) >= today : Date.parse(eventStart(row)) >= threshold
  const openEvents = events.filter(row => upcoming(row) || eventInProgress(row, threshold))
    .sort((a, b) => eventStart(a).localeCompare(eventStart(b)))
  // Staff can see the wider register in Events. My Parish is always personal.
  const registrations = rows(state, 'registrations', context).filter(row => {
    if (!visible.has(row.eventId) || row.householdId && row.householdId !== household.id) return false
    // The event owner redacts participants on bookings awaiting office review.
    // Only a separately verified family can still release its seats.
    if (row.requiresParticipantReview) return row.familyReview === true
    const ids = row.participantIds ?? row.personIds ?? [row.personId]
    return Array.isArray(ids) && ids.length > 0 && (!row.personId || ids[0] === row.personId) &&
      (row.householdId || ids.length === 1) && (row.count === undefined || ids.length === row.count) &&
      new Set(ids).size === ids.length && Array.from(ids).every(id => familyIds.has(id))
  }).map(row => !row.requiresParticipantReview && !row.participantIds && Array.isArray(row.personIds)
    ? { ...row, participantIds: row.personIds } : row)
  const volunteers = rows(state, 'volunteers', context).filter(row => row.personId === person.id)
  const ownDuty = personalDuties(state, context, today)
  const assignments = rows(state, 'assignments', context).filter(row => visible.has(row.eventId) && ownDuty(row))
    .map(memberAssignment).sort((a, b) => assignmentStart(a, events).localeCompare(assignmentStart(b, events)))
  return {
    person, household, family, contributions, annualGifts, annualTotalCents: exactTotal(annualGifts), openEvents, upcoming: openEvents.filter(upcoming), registrations, volunteers, assignments,
    pendingAssignments: assignments.filter(row => row.status === 'pending' && assignmentStart(row, events).slice(0, 10) >= today),
    applications: rows(state, 'ministryApplications', context).filter(row => row.personId === person.id),
    // Only the people service may mark a correction personal. Staff can
    // see other households in the office queue, never in My Parish.
    corrections: rows(state,'corrections',context).filter(row => row.personal === true && !row.restricted &&
      row.requestedBy === context.actorId && row.requesterPersonId === context.personId && familyIds.has(row.personId) &&
      (row.householdId === undefined || row.householdId === household.id)),
    requests: rows(state, 'worshipRequests', context).filter(familyRequest),
    submissions: rows(state, 'submissions', context).filter(row => familyRequest(row) && (row.requesterPersonId === person.id || row.requesterPersonId === undefined && row.personId === person.id) && (row.requesterActorId === undefined || row.requesterActorId === context.actorId)),
    notifications: rows(state, 'notifications', context).filter(row => row.personId === person.id),
  }
}
/** These are payload adapters, not command handlers. The owner command revalidates before persistence. */
export function portalPaymentPayload(state: ChmsState, context: ChmsContext, values: Record<string, any>, paymentKey: string) {
  portalIdentity(state, context); requireCapability(context, 'giving.self')
  return { personId: context.personId, householdId: context.householdId, paymentKey: text(paymentKey, 'Simulation payment key', true, 120), amount: decimal(moneyCents(values.amount)), date: DEMO_DATE, fundId: text(values.fundId, 'Fund', true), campaignId: text(values.campaignId), memorialName: text(values.memorialName, 'Memorial name', false, 160) }
}
export function portalRegistrationPayload(state: ChmsState, context: ChmsContext, eventId: string, household = false) {
  const identity = portalIdentity(state, context)
  const eligible = rows(state, 'people', context).filter(row => listedMember(row, identity.household) && currentPerson(row))
  return { eventId, personId: context.personId, ...(household ? { householdId: context.householdId, count: eligible.length } : { count: 1 }) }
}
export function portalApplicationPayload(state: ChmsState, context: ChmsContext, values: Record<string, any>) {
  portalIdentity(state, context); requireCapability(context, 'ministries.read')
  return { personId: context.personId, ministryId: text(values.ministryId, 'Ministry', true),
    ...('openingId' in values ? { openingId: text(values.openingId, 'Opening', true, 100) } : {}),
    availability: text(values.availability, 'Availability', true, 1000) }
}
export function portalAssignmentPayload(state: ChmsState, context: ChmsContext, id: string, response: 'accept' | 'decline') {
  portalIdentity(state, context); requireCapability(context, 'ministries.read')
  const assignment = reference(state, 'assignments', id, context)!
  if (assignment.personId !== context.personId) throw new ChmsError(403, 'Only your own assignment can be answered in this workspace.')
  return { id: assignment.id, response, ...assignmentReview(assignment) }
}
export function portalRequestPayload(state: ChmsState, context: ChmsContext, values: Record<string, any>) {
  const identity = portalIdentity(state, context); requireCapability(context, 'worship.read')
  const person = reference(state, 'people', values.personId || context.personId, context)!
  if (!listedMember(person, identity.household) || !currentPerson(person)) throw new ChmsError(403, 'Only your own family may submit requests here.')
  assertOwn(context, person.id, identity.household.id)
  const office = ['priest','administrator','secretary'].includes(context.role)
  return { ...(office ? {expectedHouseholdId:identity.household.id} : {}), type: text(values.type, 'Request type', true), personId: person.id, requestedDate: businessDate(values.requestedDate, 'Preferred date'), names: text(values.names, 'Memorial names', false, 2000), notes: text(values.notes, 'Request details', false, 2000) }
}
export function portalFormPayload(state: ChmsState, context: ChmsContext, formId: string, personId: string, data: Record<string, any>) {
  const identity = portalIdentity(state, context), person = reference(state, 'people', personId, context)!
  if (!listedMember(person, identity.household) || !currentPerson(person)) throw new ChmsError(403, 'This form is outside your family scope.')
  const form = reference(state, 'forms', formId, context)!
  if (form.status !== 'published' || form.isPublic !== true) throw new ChmsError(403, 'Only published parishioner forms can be submitted here.')
  return { formId: form.id, personId: person.id, data, ...(can(context, 'people.manage') ? { expectedHouseholdId:identity.household.id } : {}) }
}
export function portalContactPayload(state: ChmsState, context: ChmsContext, values: Record<string, any>) {
  portalIdentity(state, context); requireCapability(context, 'communications.manage')
  const person = reference(state, 'people', values.recipientId, context)!
  return { channel: 'direct', audienceKind: 'person', audienceId: person.id, title: text(values.title, 'Subject', true, 180), body: text(values.body, 'Message', true, 12000) }
}
export function personalStatement(state: ChmsState, context: ChmsContext, year: string) {
  portalIdentity(state, context)
  requireCapability(context, can(context, 'giving.self') ? 'giving.self' : 'giving.read')
  if (!/^\d{4}$/.test(year) || +year < 1900 || +year > +DEMO_DATE.slice(0, 4)) throw new ChmsError(400, 'Choose a supported statement year.')
  // Use the owning stewardship export after authorization; never invent a separate statement dataset.
  return annualStatement(state, context, context.personId, year)
}
/** Calendar export from events already in the role projection. */
export function portalCalendar(events: ChmsRow[]): string {
  const escape = (value: unknown) => String(value ?? '').replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('\r', '').replaceAll(';', '\\;').replaceAll(',', '\\,')
  const stamp = (value: string, name: 'DTSTART' | 'DTEND') => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${name};VALUE=DATE:${businessDate(value).replaceAll('-', '')}`
    const parsed = Date.parse(value)
    if (!Number.isFinite(parsed)) throw new ChmsError(400, 'An event has no valid calendar start or end.')
    return `${name}:${new Date(parsed).toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}/, '')}`
  }
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OM Journey//Local Parish Calendar//EN', 'CALSCALE:GREGORIAN']
  for (const event of events) {
    lines.push('BEGIN:VEVENT', `UID:${escape(event.id)}@om-journey.local`, 'DTSTAMP:20261104T150000Z', stamp(eventStart(event), 'DTSTART'))
    if (event.end) lines.push(stamp(String(event.end), 'DTEND'))
    lines.push(`SUMMARY:${escape(event.title ?? event.name)}`, `DESCRIPTION:${escape(event.description)}`, `LOCATION:${escape(event.location ?? '')}`, 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  // Fold at 75 octets without splitting a UTF-8 code point (RFC 5545).
  return lines.map(line => {
    let result = '', chunk = '', length = 0
    for (const character of line) {
      const size = new TextEncoder().encode(character).length
      if (length + size > 75) { result += chunk + '\r\n'; chunk = ' '; length = 1 }
      chunk += character; length += size
    }
    return result + chunk
  }).join('\r\n') + '\r\n'
}
