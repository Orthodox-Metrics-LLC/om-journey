import { can, DEMO_DATE, DEMO_NOW, ROLE_LABELS, type ChmsContext, type ChmsRole, type ChmsRow, type ChmsState } from '../core'
import { replied } from '../worship/request-order'
import { serviceIcon } from '../worship/service-icons'
import { workflowCanManage } from '../modules/workflows'
import { maintenanceSummary } from '../intake/requests'
import { dateInTimeZone } from '../../domain/dates'
import { clockText, dayText, eventSpan, shiftDay } from '../modules/event-calendar'

export type Category = 'Requests' | 'Team' | 'Welcome'
const requestTypes = {
  service: ['service', 'services'],
  form: ['form', 'forms'],
  question: ['question', 'questions'],
  correction: ['profile correction', 'profile corrections'],
  expense: ['expense', 'expenses'],
  application: ['application', 'applications'],
} as const
export type ParishTask = {
  key?: string
  href: string
  title: string
  detail: string
  action: string
  date?: string
  icon: string
  urgent?: boolean
} & ({ category: 'Requests'; requestType: keyof typeof requestTypes }
  | { category: Exclude<Category, 'Requests'>; requestType?: never })

// Count actionable rows, not every submission in the corresponding modules.
export function requestBreakdown(tasks: ParishTask[]) {
  const counts = new Map<keyof typeof requestTypes, number>()
  for (const task of tasks) {
    const type = task.requestType
    if (type) counts.set(type, (counts.get(type) || 0) + 1)
  }
  return Array.from(counts, ([type, count]) => count + ' ' + requestTypes[type][count === 1 ? 0 : 1]).join(' · ')
}
export const shortDate = (date: string) => dayText(date, { month: 'short', day: 'numeric' })
export const human = (label: string) => label.replace(/[_-]/g, ' ').replace(/^./, letter => letter.toUpperCase())
export const isOffice = (context: ChmsContext) => ['administrator', 'priest', 'secretary'].includes(context.role)
export const applicationPath = (row: ChmsRow) => '/ministries/' + row.ministryId + '/applications/' + row.id
export const assignmentPath = (row: ChmsRow) => '/ministries/' + row.ministryId + '/assignments/' + row.id

export function parishEventTime(event: ChmsRow, timezone: string) {
  // A midnight finish belongs to the following calendar date on a clock,
  // even though it occupies no time on that day for filtering purposes.
  const first = dateInTimeZone(event.start, timezone)
  const last = dateInTimeZone(event.end, timezone)
  const start = clockText(event.start, timezone)
  const end = clockText(event.end, timezone)
  const dated = (day: string) => dayText(day, { weekday: 'short', month: 'short', day: 'numeric' })
  const label = first === last
    ? dayText(first, { weekday: 'long' }) + ' · ' + start + ' – ' + end
    : dated(first) + ' · ' + start + ' – ' + dated(last) + ' · ' + end
  return { start, end, label, overnight: first !== last }
}

export function upcomingEvents(state: ChmsState) {
  return state.collections.events.filter(event => event.status === 'published' && Date.parse(event.end) > Date.parse(DEMO_NOW))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}
export function personLabel(row?: ChmsRow) {
  return row ? [row.firstName, row.lastName].filter(Boolean).join(' ') : ''
}

// Only consume the server's current projection. A future scheduled service, a paid invoice
// or a completed registration must never count as something to review.
export function parishTasks(state: ChmsState, context: ChmsContext): ParishTask[] {
  const c = state.collections
  const people = new Map(c.people.map(row => [row.id, personLabel(row)]))
  const events = new Map(c.events.map(row => [row.id, row]))
  const ministries = new Map(c.ministries.map(row => [row.id, row.name]))
  const tasks: ParishTask[] = []
  if (isOffice(context)) {
    for (const row of c.worshipRequests) {
      const clergy = context.role === 'priest'
      const action = row.status === 'submitted' ? (replied(row) ? 'Review reply' : 'Review')
        : row.status === 'triaged' && clergy ? 'Decide'
        : row.status === 'approved' && clergy ? 'Schedule'
        : row.status === 'scheduled' && row.scheduleDate && row.scheduleDate <= DEMO_DATE && clergy ? 'Follow up' : ''
      if (action) tasks.push({
        href: '/orthodox/' + row.id, icon: serviceIcon(row.type), category: 'Requests', requestType: 'service',
        title: row.type === 'memorial' ? 'Memorial service' : human(row.type), action, urgent:action === 'Review reply',
        date: row.scheduleDate || row.requestedDate, detail: people.get(row.personId) || 'Faith & worship',
      })
    }
    for (const row of c.corrections) {
      if (row.tenantId !== context.tenantId || row.status !== 'pending' || !row.reviewer || !can(context,'people.manage')) continue
      tasks.push({
        href:'/people/corrections/' + encodeURIComponent(row.id), category:'Requests', requestType:'correction', icon:'people',
        title:'Profile correction', detail:row.id.replace(/^cor0*(\d+)$/,'Request #$1'), action:'Review',
        date:dateInTimeZone(row.createdAt,state.settings.timezone),
      })
    }
    for (const household of c.households) {
      const task = household.welcomeTask
      if (task?.status === 'open' && people.has(task.personId)) tasks.push({
        category: 'Welcome', icon: 'family', title: task.title, detail: [people.get(task.personId), ROLE_LABELS[task.assigneeRole as ChmsRole]].filter(Boolean).join(' · '),
        date: task.dueDate, href: '/people/' + task.personId, action: task.dueDate < DEMO_DATE ? 'Overdue' : 'Follow up', urgent: task.dueDate <= DEMO_DATE,
      })
    }
  }
  const runs = new Map(c.workflowRuns.map(row => [row.id,row]))
  for (const row of c.submissions) {
    if (!['submitted', 'assigned', 'in_review', 'approved'].includes(row.status) || !workflowCanManage(context, row)) continue
    if (row.formType === 'maintenance') {
      if (row.tenantId !== context.tenantId || state.tenantId !== context.tenantId) continue
      const summary = maintenanceSummary(state, context, row)
      if (summary) {
        tasks.push({
          href: '/forms/' + encodeURIComponent(row.id), category: 'Requests', requestType: 'form', icon: 'forms',
          title: row.formTitle || 'Maintenance request', ...summary,
          action: row.status === 'approved' ? 'Follow up' : row.status === 'in_review' ? 'Continue' : 'Review',
        })
        continue
      }
    }
    if (row.formType === 'office-inquiry') {
      // Several questions can come from one household in the same minute.
      // A stable reference distinguishes them without quoting the message.
      const run = runs.get(row.workflowRunId)
      const latest = run?.submissionId === row.id && run.tenantId === context.tenantId ? run.history?.at(-1) : undefined
      const corrected = latest?.event === 'note_added' && latest.visibility === 'requester' &&
        !!row.requesterActorId && latest.actorId === row.requesterActorId && latest.actorId !== context.actorId
      const when = (corrected && latest.at) || row.createdAt
      const day = when && Number.isFinite(Date.parse(when)) ? dateInTimeZone(when,state.settings.timezone) : undefined
      const ref = row.id.replace(/^sub0*(\d+)$/, '#$1')
      const from = people.get(row.requesterPersonId) || ROLE_LABELS[row.assigneeRole as ChmsRole] || 'Parish office'
      tasks.push({
        href:'/forms/' + encodeURIComponent(row.id), category:'Requests', requestType:'question', icon:'message',
        title:row.formTitle || 'Office question', detail:from + ' · ' + ref, date:day,
        action:corrected ? 'Review update' : row.status === 'approved' ? 'Finish' : row.status === 'in_review' ? 'Continue' : 'Reply',
        urgent:corrected,
      })
      continue
    }
    const assignee = ROLE_LABELS[row.assigneeRole as ChmsRole] || 'Parish office'
    const applicant = isOffice(context) && people.get(row.personId)
    tasks.push({
      href: '/forms/' + row.id, category: 'Requests', requestType: 'form', icon: 'forms', title: row.formTitle || 'Parish request',
      detail: applicant ? applicant + ' · Assigned to ' + assignee.toLowerCase() : assignee,
      action: row.status === 'approved' ? 'Finish intake' : row.status === 'in_review' ? 'Continue form' : 'Review form',
    })
  }
  for (const row of c.financialRequests) {
    const review = row.status === 'submitted' && can(context, 'finance.approve') && row.requestedBy !== context.actorId
    const post = row.status === 'approved' && can(context, 'finance.manage')
    if (review || post) tasks.push({
      href: '/stewardship?tab=finance&request=' + encodeURIComponent(row.id), category: 'Requests', requestType: 'expense', icon: 'giving',
      title: human(row.type), detail: row.payee || 'Stewardship', action: review ? 'Review' : 'Record expense',
    })
  }
  const manager = can(context, 'ministries.manage')
  for (const row of c.ministryApplications) {
    if (!manager || row.status !== 'pending' || !ministries.has(row.ministryId)) continue
    tasks.push({
      key: 'application-' + row.id, href: applicationPath(row), category: 'Requests', requestType: 'application', icon: 'ministries', title: ministries.get(row.ministryId) + ' application',
      detail: people.get(row.personId) || 'Volunteer', action: 'Review',
    })
  }
  for (const row of c.assignments) {
    const event = events.get(row.eventId)
    if (row.date < DEMO_DATE || row.date > shiftDay(DEMO_DATE, 6) || !ministries.has(row.ministryId) || event && (event.status !== 'published' || row.date === DEMO_DATE && eventSpan(event, state.settings.timezone).last === row.date && Date.parse(event.end) <= Date.parse(DEMO_NOW))) continue
    const own = row.personId === context.personId
    const gap = ['declined', 'substitute_requested'].includes(row.status)
    if ((!manager && !own) || (row.status !== 'pending' && !(manager && gap))) continue
    tasks.push({
      href: assignmentPath(row), category: 'Team', icon: 'ministries', title: row.roleLabel || ministries.get(row.ministryId),
      detail: [people.get(row.personId), event?.title].filter(Boolean).join(' · ') || 'Service team',
      date: row.date, action: gap ? 'Find cover' : own ? 'Respond' : 'Follow up', urgent: gap,
    })
  }
  return tasks.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || (a.date || '9999').localeCompare(b.date || '9999'))
}

export function comingSunday(day = DEMO_DATE) {
  return shiftDay(day, (7 - new Date(day + 'T12:00:00Z').getUTCDay()) % 7)
}

export function sundayPlan(state: ChmsState, context: ChmsContext, day: string) {
  const c = state.collections
  const events = c.events.filter(event => {
    if (event.status !== 'published') return false
    const range = eventSpan(event, state.settings.timezone)
    return range.first <= day && day <= range.last
  }).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  // A recurring duty keeps the original event ID. Each shift has its own service date.
  const permittedEvents = new Set(c.events.filter(event => event.status === 'published').map(event => event.id))
  const team = c.assignments.filter(row => row.date === day && permittedEvents.has(row.eventId) && !['cancelled', 'substituted'].includes(row.status))
  const approved = isOffice(context) ? c.worshipRequests.filter(row => row.status === 'scheduled' && row.scheduleDate === day) : []
  const requested = isOffice(context) ? c.worshipRequests.filter(row => ['submitted', 'triaged', 'approved', 'information_requested'].includes(row.status) && row.requestedDate === day) : []
  return { events, team, approved, requested }
}

export const shiftSection = (row: ChmsRow) => {
  if (row.status === 'pending') return 'pending'
  if (row.status === 'declined' || row.status === 'substitute_requested') return 'cover'
  if (row.status === 'accepted' || row.status === 'completed') return 'confirmed'
}
export const serviceSection = (row: ChmsRow) =>
  row.status === 'scheduled' ? 'scheduled' : row.status === 'information_requested' ? 'waiting' : 'review'

// Only managers see other volunteers' responses. The secretary's personal
// assignments must never stand in for a parish-wide headcount.
export function sundayGroups({ team, requested, approved }: ReturnType<typeof sundayPlan>, context: ChmsContext) {
  const manager = can(context, 'ministries.manage')
  const shifts = manager ? team : []
  const pending = shifts.filter(row => shiftSection(row) === 'pending')
  const cover = shifts.filter(row => shiftSection(row) === 'cover')
  const confirmed = shifts.filter(row => shiftSection(row) === 'confirmed')
  const review = requested.filter(row => serviceSection(row) === 'review')
  const waiting = requested.filter(row => serviceSection(row) === 'waiting')
  return { pending, cover, confirmed, review, waiting, approved, shifts }
}

export function sundayBriefing(state: ChmsState, context: ChmsContext, day = comingSunday()) {
  return sundayGroups(sundayPlan(state, context, day), context)
}
