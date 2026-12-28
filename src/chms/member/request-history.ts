import { businessDate, DEMO_DATE, type ChmsRow } from '../core'
import { dayText } from '../modules/event-calendar'
import { currentPerson, listedMember } from '../modules/member-scope'
import type { PortalSummary } from '../modules/portal'

function validDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try { return businessDate(value, 'Request date') === value } catch { return false }
}

export function previouslyScheduled(request: ChmsRow) {
  return !!request.scheduleDate && (request.status === 'cancelled' ||
    request.status === 'completed' && request.scheduleDate > DEMO_DATE)
}

export function dateForService(request: ChmsRow) {
  if (validDate(request.scheduleDate)) {
    const date = dayText(request.scheduleDate, {dateStyle:'medium'})
    if (request.status === 'scheduled') return 'Scheduled for ' + date
    if (previouslyScheduled(request)) return 'Previously scheduled · ' + date
    if (request.status === 'completed') return 'Service date · ' + date
  }
  return validDate(request.requestedDate) ? 'Requested for ' + dayText(request.requestedDate, {dateStyle:'medium'}) : ''
}

export function dateForForm(record: ChmsRow) {
  const key = record.formType === 'memorial' ? 'memorialDate' :
    record.formType === 'baptism-wedding' ? 'preferredDate' :
    record.formType === 'facility-rental' ? 'startDate' : ''
  const date = key && record.data?.[key]
  return validDate(date) ? 'Requested for ' + dayText(date, {dateStyle:'medium'}) : ''
}

// Private date-only reminders for the current household. Never add them to the
// event collection, downloadable schedules, or shared parish calendars.
export function scheduledServices(summary: PortalSummary, today = DEMO_DATE) {
  const { person, household, family, requests } = summary
  if (household.status !== 'active' || !currentPerson(person) || !listedMember(person, household)) return []
  const members = new Set(family.filter(row => currentPerson(row) && listedMember(row, household)).map(row => row.id))
  return requests.filter(request => request.status === 'scheduled' && request.tenantId === household.tenantId &&
    request.householdId === household.id && members.has(request.personId) &&
    validDate(request.scheduleDate) && request.scheduleDate >= today)
    .sort((a, b) => a.scheduleDate.localeCompare(b.scheduleDate))
    .map(({ id, type, scheduleDate }) => ({ id, type, scheduleDate }))
}
