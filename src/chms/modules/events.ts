import { currentPerson, currentRosterMember, listedMember } from './member-scope'
import { requireEventIntake } from './workflows'
import { checkInOpen, parishInput, parishInstant, shiftDay, shiftMonth } from './event-calendar'
import originalSeed from '../../../data/seed.json'
import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_NOW, decimal, findRow, makeRow, moneyCents, reference, requireCapability, ROLE_IDS, rows, safeCsv, text, usd } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, Collections, DomainModule } from '../core'

const owned: DomainModule['collections'] = ['events', 'registrations', 'reservations', 'attendance']
type CatalogItem = { id: string; tenantId: string; name: string; status: string; facilityId?: string }
// Original operations catalog is read-only. Never import the operations repository or open IndexedDB here.
export const eventsOperationsCatalog: Readonly<{ facilities: readonly CatalogItem[]; assets: readonly CatalogItem[]; vendors: readonly CatalogItem[] }> = Object.freeze({
  facilities: Object.freeze(originalSeed.oj_facilities.map(r => Object.freeze({ id: r.id, tenantId: r.tenant_id, name: r.name, status: r.status }))),
  assets: Object.freeze(originalSeed.oj_assets.map(r => Object.freeze({ id: r.id, tenantId: r.tenant_id, name: r.name, status: r.status, facilityId: r.facility_id }))),
  vendors: Object.freeze(originalSeed.oj_vendors.map(r => Object.freeze({ id: r.id, tenantId: r.tenant_id, name: r.name, status: r.status }))),
})
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext, capability: string) { if (state.tenantId !== context.tenantId) fail('Parish scope does not match.', 403); requireCapability(context, capability) }
function touch(row: ChmsRow) { row.updatedAt = DEMO_NOW }
function integer(value: unknown, label: string, min = 1, max = 10000): number {
  if (!/^\d+$/.test(String(value ?? ''))) fail(`${label} must be a whole number.`)
  const n = Number(value); if (!Number.isSafeInteger(n) || n < min || n > max) fail(`${label} must be between ${min} and ${max}.`); return n
}
function ids(value: unknown, label: string, max = 300): string[] {
  if (value === undefined || value === null || value === '') return []
  if (!Array.isArray(value) || value.length > max) fail(`${label} must be an array with at most ${max} IDs.`)
  const result = value.map(v => text(v, label, true, 80)); if (new Set(result).size !== result.length) fail(`${label} contains duplicate IDs.`); return result
}
function instant(value: unknown, label: string): string {
  const v = text(value, label, true, 40)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)) fail(`${label} must include a date, time and UTC offset.`)
  businessDate(v.slice(0, 10), label)
  if (!Number.isFinite(Date.parse(v)) || Number(v.slice(11, 13)) > 23 || Number(v.slice(14, 16)) > 59 || (v.slice(17, 19) && /^\d\d$/.test(v.slice(17, 19)) && Number(v.slice(17, 19)) > 59)) fail(`${label} is not a valid time.`)
  return new Date(v).toISOString()
}
function period(payload: Record<string, any>): { start: string; end: string } {
  const start = instant(payload.start, 'Start'), end = instant(payload.end, 'End')
  if (start >= end) fail('End must be after start.'); if (Date.parse(end) - Date.parse(start) > 31 * 86400000) fail('A single event can last at most 31 days.'); return { start, end }
}
export function currentOperationsCatalog(state: Pick<ChmsState, 'settings'>): typeof eventsOperationsCatalog {
  const synced = state.settings.operationsCatalog
  if (!synced) return eventsOperationsCatalog
  const convert = (kind: 'facilities' | 'assets' | 'vendors'): CatalogItem[] => (synced[kind] ?? []).map((r: any) => ({ id: r.id, tenantId: r.tenant_id, name: r.name, status: r.status, ...(r.facility_id ? { facilityId: r.facility_id } : {}) }))
  return { facilities: convert('facilities'), assets: convert('assets'), vendors: convert('vendors') }
}
function catalog(state: ChmsState, kind: 'facilities' | 'assets' | 'vendors', value: unknown, context: ChmsContext, optional = false): CatalogItem | undefined {
  if (!value && optional) return undefined
  const id = text(value, 'Operations reference', true, 80), item = currentOperationsCatalog(state)[kind].find(r => r.id === id && r.tenantId === context.tenantId)
  if (!item) fail('This operations catalog record is unavailable in this parish.', 404)
  if (item.status !== 'active') fail('Inactive operations records cannot receive new bookings.'); return item
}
function recurrence(value: unknown, start: string) {
  if (!value || value === 'none') return { frequency: 'none', interval: 1, until: '' }
  const input: Record<string, any> = typeof value === 'string' ? { frequency: value } : value as Record<string, any>
  if (!input || typeof input !== 'object' || Array.isArray(input) || !['weekly', 'monthly'].includes(input.frequency)) fail('Recurrence must be none, weekly or monthly.')
  const interval = integer(input.interval ?? 1, 'Recurrence interval', 1, 12), until = input.until ? businessDate(input.until, 'Recurrence end') : ''
  if (until && until < start.slice(0, 10)) fail('Recurrence end cannot precede the first occurrence.'); return { frequency: input.frequency, interval, until }
}
function isHouseholdMember(person: ChmsRow | undefined, household: ChmsRow | undefined): boolean {
  return household?.status === 'active' && listedMember(person, household)
}
function familyHome(state: ChmsState, context: ChmsContext) {
  const actor = reference(state, 'people', context.personId, context)!
  const household = rows(state, 'households', context).find(h => h.id === context.householdId)
  if (!currentPerson(actor) || !isHouseholdMember(actor, household)) fail('Your family identity does not match the parish record.', 403)
  return household
}

// One test for both the projected roster and command authorization. A family booking
// belongs to its original household. An individual registration follows its attendee.
function registrationAccess(state: ChmsState, context: ChmsContext, personal = false): (registration: ChmsRow) => boolean {
  if (!personal && can(context, 'events.manage')) return () => true
  const people = new Map(rows(state, 'people', context).map(p => [p.id, p]))
  const actor = people.get(context.personId)
  const household = rows(state, 'households', context).find(h => h.id === context.householdId)
  const verified = currentPerson(actor) && isHouseholdMember(actor, household)
  return registration => {
    const ids = registration.participantIds ?? [registration.personId]
    if (!actor || !verified || !Array.isArray(ids) || ids[0] !== registration.personId || ids.length !== registration.count || new Set(ids).size !== ids.length) return false
    if (!registration.householdId) {
      return ids.length === 1 && (registration.personId === actor.id || isHouseholdMember(people.get(registration.personId), household))
    }
    return registration.householdId === household?.id && Array.from(ids).every(id => isHouseholdMember(people.get(id), household))
  }
}
function ownRegistration(state: ChmsState, context: ChmsContext, registration: ChmsRow) {
  if (!registrationAccess(state, context)(registration)) fail('This record is outside your permitted family scope.', 403)
}

function listed(entries: unknown, id: string) {
  return Array.isArray(entries) && entries.includes(id)
}
function inScope(state: ChmsState, event: ChmsRow, person: ChmsRow, role?: string, householdId = person.householdId): boolean {
  if (event.visibility === 'public') return true
  if (event.visibility !== 'private') return false
  if (listed(event.invitedPersonIds, person.id) || role && listed(event.allowedRoles, role)) return true
  if (householdId && listed(event.invitedHouseholdIds, householdId) &&
    isHouseholdMember(person, rows(state, 'households').find(h => h.id === householdId))) return true
  return rows(state, 'volunteers').some(v => v.personId === person.id && v.status === 'active' &&
    listed(event.ministryIds, v.ministryId) && rows(state, 'ministries').some(m => m.id === v.ministryId && m.status === 'active'))
}

/** Check the nominee's actual invitation, independent of the scheduler's management rights. */
export function eventInvitesPerson(state: ChmsState, context: ChmsContext, event: ChmsRow, personId: string): boolean {
  if (state.tenantId !== context.tenantId || event.tenantId !== context.tenantId) return false
  const person = rows(state, 'people', context).find(p => p.id === personId)
  if (!person || !currentPerson(person)) return false
  return person.id === context.personId ? inScope(state, event, person, context.role, context.householdId) : inScope(state, event, person)
}
export function eventVisible(state: ChmsState, context: ChmsContext, event: ChmsRow): boolean {
  if (context.tenantId !== state.tenantId || event.tenantId !== context.tenantId) return false
  if (can(context, 'events.manage')) return true
  return event.status === 'published' && (event.visibility === 'public' || eventInvitesPerson(state, context, event, context.personId))
}
function eventFor(state: ChmsState, context: ChmsContext, id: unknown): ChmsRow {
  const event = findRow(state, 'events', text(id, 'Event', true, 80), context); if (!eventVisible(state, context, event)) fail('This event is outside your invitation scope.', 403); return event
}
function openEvent(event: ChmsRow) { if (event.status !== 'published') fail('Only published events accept registrations.'); if (Date.parse(event.end) <= Date.parse(DEMO_NOW)) fail('Registration for this event has closed.', 409) }
function exactMultiply(cents: number, count: number): number { const n = cents * count; if (!Number.isSafeInteger(n)) fail('Event fee total exceeds the exact-money range.'); return n }
export function eventTotals(state: Pick<ChmsState, 'collections' | 'tenantId'>, eventId?: string) {
  const registrations = state.collections.registrations.filter(r => r.tenantId === state.tenantId && (!eventId || r.eventId === eventId))
  const active = registrations.filter(r => ['confirmed', 'checked_in'].includes(r.status))
  return { occupied: active.reduce((n, r) => n + r.count, 0), waitlisted: registrations.filter(r => r.status === 'waitlisted').reduce((n, r) => n + r.count, 0), checkedIn: state.collections.attendance.filter(r => r.tenantId === state.tenantId && (!eventId || r.eventId === eventId) && r.status === 'present').reduce((n, r) => n + r.count, 0), feeDueCents: active.filter(r => r.paymentStatus === 'due').reduce((n, r) => n + r.feeCents, 0), paidCents: registrations.filter(r => r.paymentStatus === 'paid_simulated').reduce((n, r) => n + r.feeCents, 0), refundedCents: registrations.filter(r => r.paymentStatus === 'refunded_simulated').reduce((n, r) => n + r.feeCents, 0) }
}
function conflicts(state: ChmsState, context: ChmsContext, eventId: string, facilityId: string, assetId: string, start: string, end: string) {
  const conflict = rows(state, 'reservations', context).find(r => r.status === 'active' && r.eventId !== eventId && Date.parse(r.start) < Date.parse(end) && Date.parse(start) < Date.parse(r.end) && (facilityId && r.facilityId === facilityId || assetId && r.assetId === assetId))
  if (conflict) fail('The facility or equipment is already reserved during that time.', 409)
}
function reserve(state: ChmsState, context: ChmsContext, event: ChmsRow, facilityId: string, assetId: string, start: string, end: string): ChmsRow {
  if (!facilityId && !assetId) fail('Choose a facility or equipment record.')
  catalog(state, 'facilities', facilityId, context, true); catalog(state, 'assets', assetId, context, true)
  conflicts(state, context, event.id, facilityId, assetId, start, end)
  const existing = rows(state, 'reservations', context).find(r => r.eventId === event.id && r.status === 'active' && r.facilityId === facilityId && r.assetId === assetId && r.start === start && r.end === end)
  if (existing) return existing
  return addRow(state, 'reservations', { eventId: event.id, facilityId, assetId, start, end, status: 'active', source: 'original_operations_catalog' }, 'res')
}
function bookEvent(state: ChmsState, context: ChmsContext, event: ChmsRow) {
  reserve(state, context, event, event.facilityId, '', event.start, event.end)
  for (const id of event.assetIds) reserve(state, context, event, '', id, event.start, event.end)
}
export const ARRIVAL_REVIEW_MESSAGE = 'This booking is no longer eligible for check-in. Review participants with the parish office.'

// Check the actual party against parish records. A desk role must never act
// as a private invitation for the people attending. Legacy role receipts
// refer only to the primary attendee when no separate role holder was saved.
function currentParty(state: ChmsState, context: ChmsContext) {
  const people = new Map(rows(state, 'people', context).map(person => [person.id, person]))
  const households = new Map(rows(state, 'households', context).map(group => [group.id, group]))
  return (registration: ChmsRow, event: ChmsRow): boolean => {
    const { personId, householdId, count, participantIds = [personId] } = registration
    if (registration.eventId !== event.id || !Number.isSafeInteger(count) || count < 1 || count > 300 ||
      !Array.isArray(participantIds) || participantIds.length !== count || participantIds[0] !== personId ||
      new Set(participantIds).size !== count) return false
    const household = householdId ? households.get(householdId) : undefined
    if (householdId ? !household : count !== 1) return false
    const roleHolder = registration.audiencePersonId ?? personId
    for (const id of participantIds) {
      if (typeof id !== 'string' || !id) return false
      const person = people.get(id)
      if (!person || !currentPerson(person) ||
        (household && !isHouseholdMember(person, household))) return false
      const role = id === roleHolder && ROLE_IDS.includes(registration.audienceRole) ? registration.audienceRole : undefined
      if (!inScope(state, event, person, role)) return false
    }
    return true
  }
}

function promote(state: ChmsState, context: ChmsContext, event: ChmsRow): string[] {
  let available = event.capacity - eventTotals(state, event.id).occupied; const promoted: string[] = []
  const eligible = currentParty(state, context)
  // Strict FIFO, whole-family promotion: never split or bypass the first waiting family.
  for (const waiting of rows(state, 'registrations', context).filter(r => r.eventId === event.id && r.status === 'waitlisted').sort((a, b) => a.queueOrder - b.queueOrder)) {
    if (!eligible(waiting, event)) { waiting.status = 'cancelled'; waiting.paymentStatus = 'void'; waiting.cancelledAt = DEMO_NOW; waiting.cancellationReason = 'Participant eligibility or private invitation changed before promotion.'; touch(waiting); continue }
    if (waiting.count > available) break
    waiting.status = 'confirmed'; waiting.paymentStatus = waiting.feeCents ? 'due' : 'no_fee'; waiting.promotedAt = DEMO_NOW; touch(waiting); available -= waiting.count; promoted.push(waiting.id)
  }
  return promoted
}
function pick(row: ChmsRow, fields: string[]): ChmsRow { return Object.fromEntries(['id', 'tenantId', 'createdAt', 'updatedAt', ...fields].filter(k => Object.hasOwn(row, k)).map(k => [k, structuredClone(row[k])])) as ChmsRow }
export function eventsProjection(state: ChmsState, context: ChmsContext): Partial<Collections> {
  scope(state, context, 'events.read')
  const manager = can(context, 'events.manage'), eventRows = rows(state, 'events', context).filter(e => eventVisible(state, context, e)), eventIds = new Set(eventRows.map(e => e.id))
  // A family needs to know whom they can include, never the parish-wide
  // guest list. Only the signed-in person can use a role invitation.
  const home = rows(state,'households',context).find(row => row.id === context.householdId)
  const active = rows(state,'people',context).filter(person => currentRosterMember(person,home))
  const family = active.some(person => person.id === context.personId) ? active : []
  const invitation = (event:ChmsRow) => {
    if (event.visibility !== 'private') return {}
    const personallyInvited = eventInvitesPerson(state,context,event,context.personId)
    const bookingPartyIds = personallyInvited ? family.filter(person =>
      inScope(state,event,person,!manager && person.id === context.personId ? context.role : undefined)
    ).map(person => person.id) : []
    return {personallyInvited,bookingPartyIds}
  }
  const allowed = registrationAccess(state, context)
  const calendar = new Map(eventRows.map(event => [event.id, event]))
  const eligible = currentParty(state, context)
  const registrations = rows(state, 'registrations', context).filter(r => eventIds.has(r.eventId) && allowed(r))
  const registrationIds = new Set(registrations.map(r => r.id))
  // A registration reference and seat count let the office locate a booking
  // without presenting former family members as today's party. Keep the
  // stored booking and any past attendance intact for review and undo.
  const familyAccess = manager ? registrationAccess(state, context, true) : allowed
  // Cancelling a booking or ending an event must not reveal the identities
  // hidden while the party was awaiting review.
  const review = new Set(registrations.filter(row => !eligible(row, calendar.get(row.eventId)!)).map(row => row.id))
  return {
    events: eventRows.map(e => ({ ...pick(e, ['title', 'description', 'start', 'end', 'facilityId', 'assetIds', 'capacity', 'visibility', 'type', 'recurrence', 'seriesId', 'status', 'feeCents', ...(manager ? ['vendorId', 'invitedPersonIds', 'invitedHouseholdIds', 'allowedRoles', 'ministryIds', 'deliveryHistory', 'websiteAdapter', 'createdBy'] : [])]), ...{ ...invitation(e), occupied: eventTotals(state, e.id).occupied, waitlisted: eventTotals(state, e.id).waitlisted, checkedIn: eventTotals(state, e.id).checkedIn }, ...(manager ? { finances: eventTotals(state, e.id) } : {}) })),
    registrations: registrations.map(row => ({
      ...pick(row, ['eventId', 'count', 'status', 'queueOrder', 'feeCents', 'paymentStatus', 'paymentReference', 'paymentAt',
        'promotedAt', 'cancelledAt', 'refundReference', ...(review.has(row.id) ? [] : ['personId', 'householdId', 'participantIds'])]),
      ...(review.has(row.id) ? { requiresParticipantReview: true,
        // Only the original, still-authorized family can release its seats.
        // No attendee identity or old invitation is needed for this action.
        ...(familyAccess(row) ? { familyReview: true } : {}) } : {}),
    })),
    reservations: manager ? rows(state, 'reservations', context).filter(r => eventIds.has(r.eventId)).map(r => pick(r, ['eventId', 'facilityId', 'assetId', 'start', 'end', 'status', 'source'])) : [],
    attendance: rows(state, 'attendance', context).filter(row => eventIds.has(row.eventId) && (manager || registrationIds.has(row.registrationId)))
      .map(row => pick(row, ['eventId', 'registrationId', 'count', 'status', 'checkedInAt', ...(manager ? ['checkedInBy'] : []),
        ...(review.has(row.registrationId) ? [] : ['personId', 'householdId'])])),
  }
}
const eventDefinitions: Array<[string, string, string, string, string, number, string?]> = [
  ['Divine Liturgy', '2026-11-08T14:00:00Z', '2026-11-08T16:00:00Z', '101', 'liturgical', 200, 'weekly'],
  ['Parish festival', '2026-11-14T16:00:00Z', '2026-11-14T22:00:00Z', '102', 'community', 120],
  ['September Divine Liturgy', '2026-09-06T13:00:00Z', '2026-09-06T15:00:00Z', '101', 'liturgical', 200],
  ['Harvest fellowship', '2026-09-19T16:00:00Z', '2026-09-19T19:00:00Z', '102', 'community', 120],
  ['Choir rehearsal', '2026-10-01T22:00:00Z', '2026-10-02T00:00:00Z', '101', 'liturgical', 30],
  ['October Divine Liturgy', '2026-10-04T13:00:00Z', '2026-10-04T15:00:00Z', '101', 'liturgical', 200],
  ['Charitable outreach supper', '2026-10-10T21:00:00Z', '2026-10-11T00:00:00Z', '102', 'community', 80],
  ['Youth fellowship', '2026-10-17T18:00:00Z', '2026-10-17T20:00:00Z', '102', 'community', 40],
  ['Council planning retreat', '2026-10-24T14:00:00Z', '2026-10-24T17:00:00Z', '103', 'community', 12],
  ['Wednesday parish gathering', '2026-11-04T13:00:00Z', '2026-11-04T17:00:00Z', '102', 'community', 60],
  ['Memorial prayers', '2026-11-01T17:00:00Z', '2026-11-01T18:00:00Z', '101', 'liturgical', 80],
  ['Festival committee briefing', '2026-11-05T23:00:00Z', '2026-11-06T01:00:00Z', '102', 'community', 30],
  ['Great Vespers', '2026-11-07T22:00:00Z', '2026-11-07T23:00:00Z', '101', 'liturgical', 150, 'weekly'],
  ['Sunday school', '2026-11-08T17:00:00Z', '2026-11-08T18:00:00Z', '102', 'community', 60, 'weekly'],
  ['Catechumen class', '2026-11-10T23:00:00Z', '2026-11-11T00:00:00Z', '103', 'community', 20, 'weekly'],
  ['Choir team practice', '2026-11-12T23:00:00Z', '2026-11-13T01:00:00Z', '101', 'liturgical', 30],
  ['Outreach packing day', '2026-11-13T16:00:00Z', '2026-11-13T19:00:00Z', '102', 'community', 40],
  ['Thanksgiving parish supper', '2026-11-22T18:00:00Z', '2026-11-22T21:00:00Z', '102', 'community', 100],
  ['Entrance of the Theotokos Liturgy', '2026-11-21T14:00:00Z', '2026-11-21T16:00:00Z', '101', 'liturgical', 200],
  ['Parish council meeting', '2026-11-24T23:00:00Z', '2026-11-25T01:00:00Z', '103', 'community', 15, 'monthly'],
  ['Youth Advent service project', '2026-12-05T16:00:00Z', '2026-12-05T19:00:00Z', '104', 'community', 35],
  ['St. Nicholas fellowship', '2026-12-06T17:00:00Z', '2026-12-06T20:00:00Z', '102', 'community', 100],
  ['Nativity choir rehearsal', '2026-12-17T23:00:00Z', '2026-12-18T01:00:00Z', '101', 'liturgical', 30],
  ['Nativity Divine Liturgy', '2026-12-25T14:00:00Z', '2026-12-25T16:00:00Z', '101', 'liturgical', 200],
  ['New Year parish fellowship', '2026-12-31T23:00:00Z', '2027-01-01T01:00:00Z', '102', 'community', 100],
]
function seed(): Partial<Collections> {
  const privateIds = new Set(['e009', 'e012', 'e015', 'e020'])
  const events = eventDefinitions.map(([title, rawStart, rawEnd, facilityId, type, capacity, frequency], i) => {
    const start = instant(rawStart, 'Start'), end = instant(rawEnd, 'End')
    const id = `e${String(i + 1).padStart(3, '0')}`, assetIds = i === 0 ? ['201', '203', '211'] : i === 1 ? ['202', '203', '210'] : facilityId === '101' ? ['201'] : facilityId === '102' ? ['202'] : []
    return makeRow(id, { title, description: 'Fictional parish event. Times are shown in the configured parish timezone.', start, end, facilityId, assetIds, vendorId: i === 1 ? '306' : '', capacity, visibility: privateIds.has(id) ? 'private' : 'public', type, recurrence: recurrence(frequency ?? 'none', start), seriesId: id, feeCents: i === 1 ? 1500 : i === 17 ? 1000 : 0, status: 'published', invitedPersonIds: id === 'e015' ? ['p009'] : [], invitedHouseholdIds: id === 'e012' ? ['h009'] : [], allowedRoles: ['e009', 'e020'].includes(id) ? ['council', 'priest'] : [], ministryIds: id === 'e012' ? ['m009'] : [], deliveryHistory: [], websiteAdapter: { status: 'not_exported', mode: 'simulation' }, createdBy: 'demo-chms:administrator' })
  })
  const reservations: ChmsRow[] = []
  for (const event of events) for (const resource of [{ facilityId: event.facilityId, assetId: '' }, ...event.assetIds.map((assetId: string) => ({ facilityId: '', assetId }))]) reservations.push(makeRow(`res${String(reservations.length + 1).padStart(4, '0')}`, { eventId: event.id, ...resource, start: event.start, end: event.end, status: 'active', source: 'original_operations_catalog' }))
  const registrations: ChmsRow[] = [], attendance: ChmsRow[] = []
  for (const event of events.filter(e => e.visibility === 'public')) for (let family = 1; family <= 4; family++) {
    const personId = `p${String(family).padStart(3, '0')}`, householdId = `h${String(family).padStart(3, '0')}`, count = family === 1 ? 3 : 1, id = `reg${String(registrations.length + 1).padStart(4, '0')}`, past = event.end < DEMO_NOW
    const registration = makeRow(id, { eventId: event.id, personId, householdId: count > 1 ? householdId : '', participantIds: count === 3 ? [personId, `p${String(family + 120).padStart(3, '0')}`, `p${String(family + 240).padStart(3, '0')}`] : [personId], count, status: past ? 'checked_in' : 'confirmed', queueOrder: family, feeCents: event.feeCents * count, paymentStatus: event.feeCents ? family <= 2 ? 'paid_simulated' : 'due' : 'no_fee', paymentReference: event.feeCents && family <= 2 ? `SIM-${id}` : '', paymentAt: event.feeCents && family <= 2 ? DEMO_NOW : '' })
    registrations.push(registration)
    if (past) attendance.push(makeRow(`att${String(attendance.length + 1).padStart(4, '0')}`, { eventId: event.id, registrationId: id, personId, householdId: registration.householdId, count, status: 'present', checkedInAt: event.start, checkedInBy: 'demo-chms:secretary' }))
  }
  return { events, registrations, reservations, attendance }
}
function adapterDelivery(state: ChmsState, context: ChmsContext, event: ChmsRow, purpose: 'invitation' | 'reminder', people: ChmsRow[], channel: string) {
  if (!['in_app', 'email', 'sms'].includes(channel)) fail('Choose in-app, email or SMS simulation.')
  const deliveries = people.map(p => ({ personId: p.id, householdId: p.householdId, channel, status: channel === 'email' && (!p.emailConsent || !p.email) || channel === 'sms' && (!p.smsConsent || !p.phone) ? 'skipped_no_consent' : 'simulated', purpose, at: DEMO_NOW, actorId: context.actorId, mode: 'simulation' }))
  event.deliveryHistory = [...(event.deliveryHistory ?? []), ...deliveries]; touch(event)
  return { message: `${deliveries.filter(d => d.status === 'simulated').length} ${purpose}s simulated; ${deliveries.filter(d => d.status !== 'simulated').length} skipped for consent/contact. Nothing was sent.`, ids: [event.id], simulated: true }
}
export const eventsModule: DomainModule = {
  id: 'events', collections: owned, seed, project: eventsProjection,
  commands: {
    'events.create': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage')
      const { start, end } = period(payload), title = text(payload.title, 'Event title', true, 160), facilityId = catalog(state, 'facilities', payload.facilityId, context)!.id, assetIds = ids(payload.assetIds, 'Equipment', 30)
      assetIds.forEach(id => catalog(state, 'assets', id, context)); const vendorId = catalog(state, 'vendors', payload.vendorId, context, true)?.id ?? ''
      if (!['public', 'private'].includes(payload.visibility)) fail('Choose public or private visibility.'); if (!['liturgical', 'community'].includes(payload.type)) fail('Choose liturgical or community type.')
      const capacity = integer(payload.capacity, 'Capacity'), feeCents = moneyCents(payload.fee ?? '0', true), repeated = recurrence(payload.recurrence, start)
      conflicts(state, context, '', facilityId, '', start, end); assetIds.forEach(id => conflicts(state, context, '', '', id, start, end))
      const event = addRow(state, 'events', { title, description: text(payload.description, 'Description', false, 2000), start, end, facilityId, assetIds, vendorId, capacity, visibility: payload.visibility, type: payload.type, recurrence: repeated, feeCents, status: 'draft', invitedPersonIds: [], invitedHouseholdIds: [], allowedRoles: [], ministryIds: [], deliveryHistory: [], websiteAdapter: { mode: 'simulation', status: 'not_exported' }, createdBy: context.actorId }, 'e')
      event.seriesId = event.id; bookEvent(state, context, event); return { message: 'Event draft saved and operations resources reserved. Publish to open registration.', record: event }
    } },
    'events.register': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self'); const event = eventFor(state, context, payload.eventId); openEvent(event)
      if ('intakeId' in payload || 'expectedHistoryLength' in payload) requireEventIntake(state, context, payload)
      const person = reference(state, 'people', payload.personId, context)!, household = reference(state, 'households', payload.householdId, context, true), count = integer(payload.count ?? 1, 'Party size', 1, 300)
      if (['deceased', 'transferred', 'inactive'].includes(person.status)) fail('This person is not eligible for a new event registration.')
      if (household && !isHouseholdMember(person, household)) fail('The person must belong to the selected active family.')
      if (!household && count !== 1) fail('Family registration requires a household reference.')
      if (!can(context, 'events.manage')) {
        const home = familyHome(state, context)
        assertOwn(context, person.id, person.householdId)
        if (!isHouseholdMember(person, home)) fail('This person is outside your permitted family scope.', 403)
      }
      const actorId = !can(context, 'events.manage') ? context.personId : ''
      if (!inScope(state, event, person, person.id === actorId ? context.role : undefined)) fail('This participant is outside the private event invitation scope.', 403)
      const members = household ? rows(state, 'people', context).filter(p => isHouseholdMember(p, household) && !['deceased', 'transferred', 'inactive'].includes(p.status)).sort((a, b) => a.id === person.id ? -1 : b.id === person.id ? 1 : a.id.localeCompare(b.id)) : [person]
      if (count > members.length) fail('Party size exceeds the eligible members of this household.')
      // Legacy clients send only a count. The calendar can pick specific family members.
      const participantIds = payload.participantIds === undefined
        ? members.slice(0, count).map(p => p.id)
        : ids(payload.participantIds, 'Attendees')
      if (participantIds.length !== count || participantIds[0] !== person.id) fail('Choose the primary attendee first and confirm the party size.')
      const eligible = new Map(members.map(p => [p.id, p]))
      const participants = participantIds.map(id => eligible.get(id) ?? fail('Choose eligible members of this household only.', 403))
      if (participants.some(p => !inScope(state, event, p, p.id === actorId ? context.role : undefined))) fail('Every family attendee must be covered by the private invitation scope.', 403)
      if (rows(state, 'registrations', context).some(r => r.eventId === event.id && r.status !== 'cancelled' && (r.participantIds ?? [r.personId]).some((id: string) => participantIds.includes(id)))) fail('A participant already has an active registration for this event.', 409)
      const existingWaitlist = rows(state, 'registrations', context).some(r => r.eventId === event.id && r.status === 'waitlisted'), status = !existingWaitlist && eventTotals(state, event.id).occupied + count <= event.capacity ? 'confirmed' : 'waitlisted'
      const feeCents = exactMultiply(event.feeCents, count), queueOrder = Math.max(0, ...rows(state, 'registrations', context).filter(r => r.eventId === event.id).map(r => r.queueOrder ?? 0)) + 1
      const audiencePersonId = participantIds.includes(actorId) ? actorId : ''
      const registration = addRow(state, 'registrations', {
        eventId: event.id, personId: person.id, householdId: household?.id ?? '', participantIds, count, status, queueOrder, feeCents,
        audiencePersonId, audienceRole: audiencePersonId ? context.role : '',
        paymentStatus: feeCents ? status === 'waitlisted' ? 'deferred' : 'due' : 'no_fee', paymentReference: '', paymentAt: '',
      }, 'reg')
      return { message: status === 'confirmed' ? `Registration confirmed for ${count}; fee ${usd(feeCents)}${feeCents ? ' is due (simulation only)' : ''}.` : `Party of ${count} added to the FIFO waitlist. No payment collected.`, record: registration }
    } },
    'events.checkIn': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const registration = reference(state, 'registrations', payload.registrationId, context)!, event = eventFor(state, context, registration.eventId)
      if (event.status !== 'published' || !['confirmed', 'checked_in'].includes(registration.status)) fail('Only confirmed registrations for published events can check in.', 409)
      if (!checkInOpen(event)) fail('Check-in is available from two hours before the event until one day after it ends.', 409)
      if (!currentParty(state, context)(registration, event)) fail(ARRIVAL_REVIEW_MESSAGE, 409)
      const prior = rows(state, 'attendance', context).find(r => r.registrationId === registration.id && r.status === 'present'); if (prior) return { message: 'This registration is already checked in.', record: prior, alreadyPresent: true }
      registration.status = 'checked_in'; touch(registration)
      const attendance = addRow(state, 'attendance', { eventId: event.id, registrationId: registration.id, personId: registration.personId, householdId: registration.householdId, count: registration.count, status: 'present', checkedInAt: DEMO_NOW, checkedInBy: context.actorId }, 'att')
      return { message: `${registration.count} ${registration.count === 1 ? 'attendee' : 'attendees'} checked in.`, record: attendance, ids: [attendance.id, registration.id, event.id] }
    } },
    'events.undoCheckIn': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage')
      const attendance = reference(state, 'attendance', payload.attendanceId, context)!
      const registration = reference(state, 'registrations', attendance.registrationId, context)!
      const event = eventFor(state, context, attendance.eventId)
      if (attendance.checkedInBy !== context.actorId) fail('Only the staff member who recorded this arrival can undo it.', 403)
      if (!checkInOpen(event)) fail('The check-in window has closed.', 409)
      if (registration.eventId !== event.id || registration.status !== 'checked_in' || attendance.status !== 'present') fail('That arrival is no longer current. Refresh the welcome desk.', 409)
      // Keep the original actor, time, attendance ID and audit history. A later arrival gets a new ID.
      attendance.status = 'reversed'; attendance.reversedAt = DEMO_NOW; touch(attendance)
      registration.status = 'confirmed'; touch(registration)
      return { message: 'Check-in undone. The party is back on the expected list.', ids: [attendance.id, registration.id, event.id] }
    } },
    'events.cancelRegistration': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self'); const registration = reference(state, 'registrations', payload.id, context)!; ownRegistration(state, context, registration); const event = eventFor(state, context, registration.eventId)
      if (registration.status === 'cancelled') return { message: 'This registration is already cancelled.', ids: [registration.id] }
      if (registration.status === 'checked_in' || event.end <= DEMO_NOW) fail('Attended or closed-event registrations cannot be cancelled.', 409)
      registration.status = 'cancelled'; registration.cancelledAt = DEMO_NOW
      if (registration.paymentStatus === 'paid_simulated') { registration.paymentStatus = 'refunded_simulated'; registration.refundReference = `SIM-REFUND-${registration.id}` } else registration.paymentStatus = 'void'
      touch(registration); const promoted = promote(state, context, event)
      return { message: `Registration cancelled${registration.refundReference ? '; simulated refund recorded' : ''}. ${promoted.length} waiting parties promoted.`, ids: can(context, 'events.manage') ? [registration.id, ...promoted] : [registration.id], ...(can(context, 'events.manage') ? { promotedIds: promoted } : { promotedCount: promoted.length }) }
    } },
    'events.reserve': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const event = eventFor(state, context, payload.eventId); if (!['draft', 'published'].includes(event.status) || event.end <= DEMO_NOW) fail('Only open events can receive reservations.', 409)
      const { start, end } = period(payload); if (Date.parse(start) < Date.parse(event.start) || Date.parse(end) > Date.parse(event.end)) fail('Reservation must fall within the event occurrence.')
      const facilityId = text(payload.facilityId, 'Facility', false, 80), assetId = text(payload.assetId, 'Equipment', false, 80)
      const reservation = reserve(state, context, event, facilityId, assetId, start, end); return { message: 'Operations resource reservation saved.', record: reservation }
    } },
    'events.publish': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const event = eventFor(state, context, payload.id)
      if (!['draft', 'published'].includes(event.status) || event.end <= DEMO_NOW) fail('Only open event drafts can be published.', 409)
      bookEvent(state, context, event); event.status = 'published'
      event.websiteAdapter = { mode: 'simulation', status: event.visibility === 'public' ? 'export_ready' : 'private_not_exported', at: DEMO_NOW, payload: event.visibility === 'public' ? { id: event.id, title: event.title, description: event.description, start: event.start, end: event.end, type: event.type, facilityId: event.facilityId, fee: decimal(event.feeCents), currency: 'USD' } : null }; touch(event)
      return { message: event.visibility === 'public' ? 'Event published locally; public website adapter payload is ready. No website was contacted.' : 'Private event published for permitted invitees only; not exported to a public website.', ids: [event.id], simulated: true }
    } },
    'events.payRegistration': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self'); const registration = reference(state, 'registrations', payload.registrationId, context)!; ownRegistration(state, context, registration); const event = eventFor(state, context, registration.eventId)
      if (!['confirmed', 'checked_in'].includes(registration.status) || event.status !== 'published' || !registration.feeCents) fail('This registration does not have a payable event fee.', 409)
      if (registration.paymentStatus === 'paid_simulated') return { message: 'Simulated fee payment already recorded.', ids: [registration.id] }
      if (registration.paymentStatus !== 'due') fail('Only due fees can receive a simulated payment.', 409)
      if (!currentParty(state, context)(registration, event)) fail('Ask the parish office to review this booking before recording a simulated payment.', 409)
      if (payload.amount !== undefined && moneyCents(payload.amount) !== registration.feeCents) fail('Payment amount must exactly match the linked registration fee.')
      registration.paymentStatus = 'paid_simulated'; registration.paymentReference = `SIM-${registration.id}`; registration.paymentAt = DEMO_NOW; touch(registration)
      return { message: `${usd(registration.feeCents)} simulated payment linked to ${registration.id}. No charge or ledger posting occurred.`, ids: [registration.id, event.id], simulated: true }
    } },
    'events.invite': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const event = eventFor(state, context, payload.eventId); if (event.end <= DEMO_NOW || !['draft', 'published'].includes(event.status)) fail('Invitations require an open event.', 409)
      const personIds = ids(payload.personIds, 'Invitees'), householdIds = ids(payload.householdIds, 'Invited families', 120)
      personIds.forEach(id => reference(state, 'people', id, context)); householdIds.forEach(id => reference(state, 'households', id, context))
      if (!personIds.length && !householdIds.length) fail('Choose at least one person or family to invite.')
      event.invitedPersonIds = [...new Set([...(event.invitedPersonIds ?? []), ...personIds])]; event.invitedHouseholdIds = [...new Set([...(event.invitedHouseholdIds ?? []), ...householdIds])]
      const people = rows(state, 'people', context).filter(p => (personIds.includes(p.id) || householdIds.includes(p.householdId)) && !['deceased', 'transferred', 'inactive'].includes(p.status))
      return adapterDelivery(state, context, event, 'invitation', people, payload.channel ?? 'in_app')
    } },
    'events.setScope': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const event = eventFor(state, context, payload.eventId)
      if (event.end <= DEMO_NOW || !['draft', 'published'].includes(event.status)) fail('Only open events can change invitation scopes.', 409)
      if (event.visibility !== 'private') fail('Audience scopes apply only to private events.')
      const allowedRoles = ids(payload.allowedRoles, 'Allowed roles', ROLE_IDS.length), ministryIds = ids(payload.ministryIds, 'Ministry scopes', 100)
      if (allowedRoles.some(role => !(ROLE_IDS as readonly string[]).includes(role))) fail('Choose valid parish roles for the private audience.')
      for (const id of ministryIds) { const ministry = reference(state, 'ministries', id, context)!; if (ministry.status !== 'active') fail('Private event scopes require active ministries.') }
      event.allowedRoles = allowedRoles; event.ministryIds = ministryIds; touch(event)
      return { message: 'Private event role and active-ministry audience scopes saved. Existing named invitations remain.', ids: [event.id] }
    } },
    'events.remind': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const event = eventFor(state, context, payload.eventId); openEvent(event)
      const participantIds = new Set(rows(state, 'registrations', context).filter(r => r.eventId === event.id && ['confirmed', 'checked_in'].includes(r.status)).flatMap(r => r.participantIds ?? [r.personId]))
      return adapterDelivery(state, context, event, 'reminder', rows(state, 'people', context).filter(p => participantIds.has(p.id)), payload.channel ?? 'in_app')
    } },
    'events.scheduleNext': { capability: 'events.manage', run(state, context, payload) {
      scope(state, context, 'events.manage'); const source = eventFor(state, context, payload.id), rule = source.recurrence
      if (!rule || rule.frequency === 'none' || source.status !== 'published') fail('Choose a published recurring event.')
      // Repeat on the same local weekday and clock time across changes to daylight saving.
      const zone = state.settings.timezone, local = parishInput(source.start, zone), day = local.slice(0, 10)
      const nextDay = rule.frequency === 'weekly' ? shiftDay(day, 7 * rule.interval) : shiftMonth(day, rule.interval)
      if (rule.frequency === 'monthly' && nextDay.slice(8) !== day.slice(8)) fail('The next month does not contain this day. Create a reviewed occurrence manually.')
      if (rule.until && nextDay > rule.until) fail('The recurrence end date has been reached.')
      let next: number
      try { next = Date.parse(parishInstant(nextDay + local.slice(10), zone)) + Date.parse(source.start) % 60000 }
      catch (error) { fail(error instanceof Error ? error.message : 'Choose a valid parish time.') }
      const start = new Date(next).toISOString(), end = new Date(next + Date.parse(source.end) - Date.parse(source.start)).toISOString()
      if (rows(state, 'events', context).some(e => e.seriesId === source.seriesId && e.start === start)) fail('This recurring occurrence already exists.', 409)
      conflicts(state, context, '', source.facilityId, '', start, end); source.assetIds.forEach((id: string) => conflicts(state, context, '', '', id, start, end))
      catalog(state, 'facilities', source.facilityId, context); source.assetIds.forEach((id: string) => catalog(state, 'assets', id, context)); catalog(state, 'vendors', source.vendorId, context, true)
      const fields = pick(source, ['title', 'description', 'facilityId', 'assetIds', 'vendorId', 'capacity', 'visibility', 'type', 'recurrence', 'seriesId', 'feeCents', 'invitedPersonIds', 'invitedHouseholdIds', 'allowedRoles', 'ministryIds'])
      const event = addRow(state, 'events', { ...Object.fromEntries(Object.entries(fields).filter(([k]) => !['id', 'tenantId', 'createdAt', 'updatedAt'].includes(k))), start, end, status: 'draft', deliveryHistory: [], websiteAdapter: { mode: 'simulation', status: 'not_exported' }, createdBy: context.actorId }, 'e'); bookEvent(state, context, event)
      return { message: 'Next recurring occurrence saved as a draft with conflict-checked reservations. Review the parish time and publish.', record: event }
    } },
  },
}
export function eventsCsv(events: ChmsRow[]): string {
  const fields = ['id', 'title', 'start', 'end', 'type', 'visibility', 'status', 'facilityId', 'capacity', 'occupied', 'waitlisted', 'checkedIn', 'fee']
  return safeCsv([fields, ...events.map(e => fields.map(k => k === 'fee' ? decimal(e.feeCents) : e[k] ?? ''))])
}
function icsEscape(value: unknown): string { return String(value ?? '').replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('\r', '').replaceAll(',', '\\,').replaceAll(';', '\\;') }
export function eventsIcs(events: ChmsRow[], facilities = eventsOperationsCatalog.facilities): string {
  const stamp = (value: string) => value.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OM Journey//Local Parish Events//EN', 'CALSCALE:GREGORIAN']
  for (const event of events.filter(e => e.status === 'published')) lines.push('BEGIN:VEVENT', `UID:${icsEscape(event.id)}@omjourney.invalid`, `DTSTAMP:${stamp(DEMO_NOW)}`, `DTSTART:${stamp(event.start)}`, `DTEND:${stamp(event.end)}`, `SUMMARY:${icsEscape(event.title)}`, `DESCRIPTION:${icsEscape(event.description)}`, `CLASS:${event.visibility === 'private' ? 'PRIVATE' : 'PUBLIC'}`, `LOCATION:${icsEscape(facilities.find(f => f.tenantId === event.tenantId && f.id === event.facilityId)?.name ?? event.facilityId)}`, 'END:VEVENT')
  lines.push('END:VCALENDAR')
  // RFC5545 folds by UTF-8 octets, not JS character count; unfold preserves Unicode.
  return lines.map(line => { const parts: string[] = []; let part = '', bytes = 0; for (const char of line) { const size = new TextEncoder().encode(char).length; if (bytes + size > 75) { parts.push(part); part = ' '; bytes = 1 } part += char; bytes += size } parts.push(part); return parts.join('\r\n') }).join('\r\n') + '\r\n'
}
export function publicWebsiteExport(events: ChmsRow[]): string { return JSON.stringify({ adapter: 'OM Workshop/public website', mode: 'simulation', exportedAt: DEMO_NOW, events: events.filter(e => e.visibility === 'public' && e.status === 'published').map(e => ({ id: e.id, title: e.title, description: e.description, start: e.start, end: e.end, type: e.type, facilityId: e.facilityId, fee: decimal(e.feeCents), currency: 'USD' })) }, null, 2) + '\n' }
