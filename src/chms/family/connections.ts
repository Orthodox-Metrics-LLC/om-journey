import { dateInTimeZone } from '../../domain/dates'
import { businessDate, can, DEMO_DATE, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { assignmentPath, human, isOffice } from '../home/day'
import { REFERENCE_TYPES } from '../modules/orthodox'

export type Activity = { title: string; detail: string; href: string; date?: string; status: string }

function day(value: unknown) {
  try { return businessDate(value) } catch { return undefined }
}

function byDay(a: Activity, b: Activity) {
  const first = a.date ?? '', second = b.date ?? ''
  if (first >= DEMO_DATE && second >= DEMO_DATE) return first.localeCompare(second)
  return second.localeCompare(first)
}

/** Consume only the server's current role projection. A household is never evidence
 * of personal attendance, donation, volunteer service or a sacramental link. */
export function profileConnections(state: ChmsState, context: ChmsContext, person: ChmsRow) {
  const local = (row: ChmsRow) => row.tenantId === context.tenantId
  const subject = (row: ChmsRow) => local(row) && row.personId === person.id
  if (state.tenantId !== context.tenantId || !local(person) || !can(context, 'people.directory')) return
  const c = state.collections
  const staff = isOffice(context) && can(context, 'people.read')
  const priest = context.role === 'priest' && can(context, 'worship.clergy')
  const family = person.projection === 'family' && person.householdId === context.householdId &&
    c.households.some(row => local(row) && row.id === context.householdId && row.status === 'active' &&
      Array.isArray(row.memberIds) && row.memberIds.includes(context.personId) && row.memberIds.includes(person.id))
  const full = staff || family
  const worship = full && can(context, 'worship.read')
  const departed = staff && worship && person.status === 'deceased'
  const references = worship ? c.sacramentalReferences.filter(row =>
    subject(row) && row.status === 'linked' && row.recordSystem === 'OM Records' &&
    row.authorizedRole === 'priest' && row.authorizedAt && REFERENCE_TYPES.includes(row.type) &&
    typeof row.externalId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(row.externalId) &&
    (priest ? row.authorizedBy && row.authorizationReason : family && row.visibleToFamily === true && !row.requestId)) : []

  const linked = new Set(references.map(row => row.requestId).filter(Boolean))
  const requests: Activity[] = []
  if (worship) for (const row of c.worshipRequests) {
    if (!local(row) || !row.id || !row.type || !row.status) continue
    const memorial = departed && row.type === 'memorial' && row.departedPersonId === person.id
    const applicant = subject(row) && (staff || row.householdId === context.householdId)
    const named = priest && linked.has(row.id) && row.householdId === person.householdId
    if (!memorial && !applicant && !named) continue
    requests.push({
      title: human(row.type), href: '/orthodox/' + row.id, status: row.status,
      detail: [named && !applicant && 'Record subject', row.scheduleDate ? 'Confirmed' : 'Requested'].filter(Boolean).join(' · '),
      date: day(row.scheduleDate || row.requestedDate),
    })
  }
  const closed = (row: Activity) => Number(['cancelled', 'rejected', 'completed'].includes(row.status))
  requests.sort((a, b) => closed(a) - closed(b) || byDay(a, b))

  const service: Activity[] = []
  const registrations = new Map<string, Activity>()
  if (full && !['deceased', 'transferred'].includes(person.status)) {
    const events = new Map(c.events.filter(row => local(row) && row.status === 'published').map(row => [row.id, row]))
    if (can(context, 'ministries.read') && (can(context, 'ministries.manage') || person.id === context.personId)) {
      const ministries = new Map(c.ministries.filter(local).map(row => [row.id, row]))
      for (const volunteer of c.volunteers.filter(subject)) {
        const group = ministries.get(volunteer.ministryId)
        if (group) service.push({ href: '/ministries/' + group.id, title: group.name, detail: 'Joined', date: day(volunteer.joinedDate), status: volunteer.status })
      }
      for (const row of c.assignments.filter(subject)) {
        const event = events.get(row.eventId)
        if (event && ministries.has(row.ministryId) && !['cancelled', 'substituted'].includes(row.status)) {
          service.push({ href: assignmentPath(row), title: row.roleLabel, detail: event.title, date: day(row.date), status: row.status })
        }
      }
    }
    if (can(context, 'events.read')) for (const row of c.registrations) {
      if (!local(row) || (Array.isArray(row.participantIds) ? !row.participantIds.includes(person.id) : !subject(row))) continue
      const event = events.get(row.eventId)
      if (!event || (registrations.has(event.id) && row.status === 'cancelled')) continue
      let date: string
      try { date = dateInTimeZone(event.start, state.settings.timezone) } catch { continue }
      registrations.set(event.id, { title: event.title, href: '/events/' + event.id, detail: 'Registration', date, status: row.status })
    }
  }
  const bookings = Array.from(registrations.values())
  // Some self-service projections contain household gifts. Never show another
  // donor's gifts on a relative's profile, or attribute household-only gifts.
  const giving = can(context, 'giving.read') || (family && person.id === context.personId && can(context, 'giving.self'))
  const gifts = giving ? c.contributions.filter(row => subject(row) && row.donorType === 'person' &&
    ['posted', 'recorded'].includes(row.status) && Number.isSafeInteger(row.amountCents) && day(row.date))
    .sort((a, b) => b.date.localeCompare(a.date)) : []
  if (!departed && !references.length && !requests.length && !bookings.length && !service.length && !gifts.length) return
  return { departed, priest, references, requests, bookings: bookings.sort(byDay), service: service.sort(byDay), gifts }
}

export type ProfileLinks = NonNullable<ReturnType<typeof profileConnections>>
