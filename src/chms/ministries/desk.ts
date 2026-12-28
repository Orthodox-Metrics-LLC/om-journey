import { can, DEMO_DATE, DEMO_NOW, rows, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { clockText, dayText, matchesSearch, shiftDay } from '../modules/event-calendar'
import { assignmentDates, memberAssignment, ministryEventDate } from '../modules/ministries'

export const mediumDate = (date: string) => dayText(date, { month: 'short', day: 'numeric', year: 'numeric' })
export const personName = (person?: ChmsRow) => person ? [person.firstName, person.lastName].filter(Boolean).join(' ') : 'Protected parish identity'
export const needsCover = (row: ChmsRow) => ['declined', 'substitute_requested'].includes(row.status)
export const canSchedule = (row: ChmsRow) => ['published', 'scheduled'].includes(row.status)
export const openDuty = (row: ChmsRow) => ['accepted', 'pending', 'declined', 'substitute_requested'].includes(row.status)
export const occupiesDate = (row: ChmsRow) => !['cancelled', 'declined', 'substituted'].includes(row.status)
export const eligible = (person: ChmsRow) => !person.status || ['active', 'visitor', 'catechumen'].includes(person.status)
export const teamPath = (id: string) => '/ministries/' + id
export const ministryTab = (id: string, tab: string) => (id ? teamPath(id) : '/ministries') + (tab === 'schedule' ? '' : '/' + tab)

export type Duty = {
  row: ChmsRow
  group: ChmsRow
  event: ChmsRow
  person?: ChmsRow
  time: string
  upcoming: boolean
}

export type MinistryDesk = ReturnType<typeof ministryDesk>

// Start from the server's projection. A private event outside this view never
// supplies even a timing hint for a date conflict or suggested replacement.
export function ministryDesk(state: ChmsState, context: ChmsContext) {
  const manager = can(context, 'ministries.manage')
  const leader = context.role === 'ministry_leader'
  const zone = state.settings.timezone
  const groups = state.tenantId === context.tenantId && can(context, 'ministries.read')
    ? rows(state, 'ministries', context).filter(group => !leader ||
      group.id === context.ministryId && group.leaderPersonId === context.personId) : []
  const teams = new Map(groups.map(row => [row.id, row]))
  const people = new Map(rows(state, 'people', context).map(row => [row.id, row]))
  const byEvent = new Map(rows(state, 'events', context).map(row => [row.id, row]))
  const authorized = (row: ChmsRow) => teams.has(row.ministryId) && (manager || row.personId === context.personId)
  const volunteers = rows(state, 'volunteers', context).filter(authorized)
  const applications = rows(state, 'ministryApplications', context).filter(authorized)
    .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.submittedDate.localeCompare(a.submittedDate))
  const events = [...byEvent.values()].filter(event => canSchedule(event) && ministryEventDate(event, zone) >= DEMO_DATE)
    .sort((a, b) => a.start.localeCompare(b.start))
  const duties: Duty[] = []
  for (const row of rows(state, 'assignments', context)) {
    const group = teams.get(row.ministryId), event = byEvent.get(row.eventId)
    if (!authorized(row) || !group || !event) continue
    const original = ministryEventDate(event, zone) === row.date
    const upcoming = openDuty(row) && canSchedule(event) && row.date >= DEMO_DATE &&
      (row.date !== DEMO_DATE || !original || Date.parse(event.end) > Date.parse(DEMO_NOW))
    duties.push({ row: manager ? row : memberAssignment(row), group, event, person: people.get(row.personId), upcoming,
      time: original ? clockText(event.start, zone) : '' })
  }
  duties.sort((a, b) => a.row.date.localeCompare(b.row.date) || Number(!a.time) - Number(!b.time) ||
    a.event.start.localeCompare(b.event.start) || a.event.id.localeCompare(b.event.id) || a.row.id.localeCompare(b.row.id))
  const options = [...people.values()].filter(eligible).map(person => ({
    value: person.id, label: personName(person) + ' (' + person.id + ')',
  })).sort((a, b) => a.label.localeCompare(b.label))
  return { manager, leader, zone, groups, teams, people, volunteers, applications, duties, events, options }
}

export function filterVolunteers(desk: MinistryDesk, ministryId: string, name: string, availability: string, role: string, status: string) {
  return desk.volunteers.filter(row => {
    if (ministryId && row.ministryId !== ministryId || status !== 'all' && row.status !== status) return false
    const group = desk.teams.get(row.ministryId)
    if (!matchesSearch(name, [personName(desk.people.get(row.personId)), row.id, group?.name]) ||
      !matchesSearch(availability, [row.availability])) return false
    const roles = desk.duties.filter(duty => duty.row.volunteerId === row.id).map(duty => duty.row.roleLabel)
    return matchesSearch(role, [row.roleLabel, ...roles])
  }).sort((a, b) => personName(desk.people.get(a.personId)).localeCompare(personName(desk.people.get(b.personId))))
}

export function coverage(duties: Duty[], range: string) {
  const end = range === 'week' ? shiftDay(DEMO_DATE, 6) : range === 'month' ? shiftDay(DEMO_DATE, 29) : null
  const active = duties.filter(duty => duty.upcoming && (!end || duty.row.date <= end))
  const confirmed = active.filter(({ row }) => row.status === 'accepted').length
  const waiting = active.filter(({ row }) => row.status === 'pending').length
  return { active, confirmed, waiting, gaps: active.length - confirmed - waiting }
}

export function previewAssignments(desk: MinistryDesk, volunteer: string, event: ChmsRow | undefined, first: string, recurrence: string, end: string) {
  const empty = { dates: [] as string[], conflicts: [] as Duty[], error: '' }
  if (!event || !first) return empty
  if (first !== ministryEventDate(event, desk.zone)) return { ...empty, error: 'Use the parish event date for the first assignment.' }
  if (!canSchedule(event) || first < DEMO_DATE) return { ...empty, error: 'Choose a current or upcoming published event.' }
  try {
    const dates = assignmentDates(first, recurrence, end)
    const conflicts = desk.duties.filter(({ row }) =>
      row.personId === volunteer && dates.includes(row.date) && occupiesDate(row))
    return { dates, conflicts, error: '' }
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : 'Check the dates of this assignment.' }
  }
}
