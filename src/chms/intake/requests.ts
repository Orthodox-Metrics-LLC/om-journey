import { can, ROLE_LABELS, type ChmsContext, type ChmsRole, type ChmsRow, type ChmsState } from '../core'
import { WORKFLOW_HANDOFFS, workflowCanManage, workflowStaffAccess, type WorkflowType } from '../modules/workflows'

export const lifecycle = ['submitted', 'assigned', 'in_review', 'approved', 'rejected', 'completed', 'cancelled']
export const label = (value: string) => value.replace(/[-_]/g, ' ').replace(/^./, char => char.toUpperCase())
export const roleLabel = (value: string) => ROLE_LABELS[value as ChmsRole] || 'Unassigned'
export const open = (row: ChmsRow) => ['submitted', 'assigned', 'in_review'].includes(row.status)
export const terminal = (row: ChmsRow) => !open(row) && row.status !== 'approved'
export const ownRequest = (context: ChmsContext, row: ChmsRow) =>
  row.requesterPersonId === context.personId && (!row.requesterActorId || row.requesterActorId === context.actorId)
export const independentReview = (context: ChmsContext, row: ChmsRow) =>
  ['stewardship', 'reimbursement', 'memorial', 'baptism-wedding', 'sunday-school'].includes(row.formType) &&
  (row.personId === context.personId || row.requesterPersonId === context.personId)

export function handoffFor(row: ChmsRow) {
  const handoff = WORKFLOW_HANDOFFS[row.formType as WorkflowType]
  const linked = row.relatedRecordId && encodeURIComponent(row.relatedRecordId)
  let href = handoff.href
  if (row.formType === 'new-member') href = '/people/welcome/request/' + encodeURIComponent(row.id)
  if (row.formType === 'visitor') href = '/people/' + encodeURIComponent(row.personId)
  if (row.formType === 'stewardship') href = '/stewardship/funds'
  if (row.formType === 'reimbursement') href = '/stewardship/finance' + (linked ? '?request=' + linked : '')
  if (['memorial','baptism-wedding'].includes(row.formType) && linked) href = '/orthodox/' + linked
  if (['volunteer','sunday-school'].includes(row.formType) && row.data?.ministryId)
    href = '/ministries/' + encodeURIComponent(row.data.ministryId) + '/applications'
  if (row.formType === 'event-registration' && row.data?.eventId)
    href = '/events/' + encodeURIComponent(row.data.eventId) + '/guests'
  return { ...handoff, href }
}

// This controls navigation only. Operations checks its own signed-in profile
// and record permissions. An assigned volunteer may follow only their intake.
export function canOpenHandoff(context: ChmsContext, row: ChmsRow) {
  if (row.formType !== 'maintenance') return can(context, handoffFor(row).capability)
  return row.tenantId === context.tenantId && workflowCanManage(context, row) &&
    (can(context, 'operations.read') || can(context, 'operations.assigned'))
}

// Use the projected catalog only. The report's free text and any repair
// records held in Operations never become home-screen summaries.
export function maintenanceSummary(state: ChmsState, context: ChmsContext, request: ChmsRow) {
  if (request.formType !== 'maintenance' || context.tenantId !== state.tenantId || !canOpenHandoff(context, request)) return
  const answer = (key: string, type: string) => request.schemaSnapshot?.some(
    (field: {key:string;type:string}) => field.key === key && field.type === type,
  ) ? request.data?.[key] : undefined
  const catalog = state.settings.operationsCatalog
  const facilityId = answer('facilityId', 'facility')
  const assetId = answer('assetId', 'asset')
  const facility = facilityId && catalog?.facilities?.find((row: ChmsRow) =>
    row.tenant_id === state.tenantId && row.id === facilityId)
  const asset = assetId && facility && catalog?.assets?.find((row: ChmsRow) =>
    row.tenant_id === state.tenantId && row.id === assetId && row.facility_id === facilityId)
  const urgency = answer('urgency', 'select')
  const priority = ['Urgent', 'Soon', 'Routine'].includes(urgency) ? urgency : ''
  const ref = request.id.match(/^sub0*(\d+)$/)?.[1]
  return {
    detail: [priority, asset?.name || facility?.name, ref && '#' + ref].filter(Boolean).join(' · '),
    urgent: priority === 'Urgent',
  }
}

export function nextAction(context: ChmsContext, row: ChmsRow): string {
  if (row.status === 'rejected') return 'Read the decision'
  if (row.status === 'cancelled') return 'View withdrawal'
  if (row.status === 'completed') return row.formType === 'office-inquiry' ? 'View reply' : 'View outcome'
  const manager = workflowCanManage(context, row)
  if (row.status === 'approved') {
    if (!manager) return 'Await staff follow-up'
    if (!canOpenHandoff(context, row)) return 'Coordinate follow-up'
    if (row.formType === 'maintenance') return 'Check maintenance tasks'
    if (row.formType === 'new-member') return 'Review this household'
    if (row.formType === 'volunteer') return 'Review application'
    if (row.formType === 'event-registration') return 'Check registration'
    return 'Complete follow-up'
  }
  if (!manager) return 'Await review'
  if (row.formType === 'office-inquiry') return 'Answer question'
  if (independentReview(context, row)) return 'Route for independent review'
  return row.status === 'in_review' ? 'Record a decision' : 'Review request'
}

// Keep the picker in step with workflows.complete. The service owns the final check.
export function relatedRecords(state: ChmsState, context: ChmsContext, request: ChmsRow) {
  const { collection, capability } = handoffFor(request)
  if (!collection || !workflowCanManage(context, request) || !can(context, capability)) return []
  const data = request.data || {}
  return state.collections[collection].filter(row => {
    if (row.tenantId !== context.tenantId || ['rejected', 'cancelled', 'void', 'voided', 'declined', 'archived'].includes(row.status)) return false
    if (collection === 'people') return row.id === request.personId
    if (collection === 'reservations') return !!data.facilityId && row.facilityId === data.facilityId &&
      !!data.startDate && !!data.endDate && row.start?.slice(0, 10) === data.startDate && row.end?.slice(0, 10) === data.endDate
    if (row.householdId && row.householdId !== request.householdId) return false
    if (collection === 'pledges' && !row.personId) {
      if (!row.householdId || row.householdId !== request.householdId) return false
    } else if (row.personId !== request.personId) return false
    if (collection === 'registrations') return !!data.eventId && row.eventId === data.eventId && row.count === data.attendees
    if (collection === 'ministryApplications') return !!data.ministryId && row.ministryId === data.ministryId
    if (collection === 'financialRequests') return row.type === 'reimbursement' && Number.isSafeInteger(data.amount) && row.amountCents === data.amount
    if (collection === 'pledges') return Number.isSafeInteger(data.amount) && row.amountCents === data.amount
    if (collection === 'worshipRequests') {
      const kind = request.formType === 'memorial' ? 'memorial' : data.requestType === 'Wedding' ? 'marriage_preparation' : 'baptism_preparation'
      return row.type === kind
    }
    return false
  })
}

export const blankFilters = { search: '', status: '', type: '', segment: 'all', role: '' }
export type Filters = typeof blankFilters
export const questionQueue = '/forms?inbox=questions'
export const questionFilters = { ...blankFilters, segment:'mine', type:'office-inquiry' }
const assignedToRole = (context:ChmsContext, row:ChmsRow) => row.tenantId === context.tenantId &&
  !terminal(row) && row.assigneeRole === context.role && workflowCanManage(context,row)

// Use the same scope as My role, including questions kept open for follow-up.
// This is a count of assignments, independent of personal notification receipts.
export function officeQuestions(state:ChmsState, context:ChmsContext) {
  if (state.tenantId !== context.tenantId || !can(context,'forms.manage') ||
      !workflowStaffAccess(context,'office-inquiry')) return null
  return state.collections.submissions.filter(row =>
    row.formType === questionFilters.type && assignedToRole(context,row)).length
}
export const defaultView = { sort: 'priority', descending: false, compact: false }
export type View = typeof defaultView
export function requestQueue(state: ChmsState, context: ChmsContext, filters: Filters, view = defaultView) {
  const { submissions, people, workflowRuns } = state.collections
  const peopleNames = new Map(people.map(row => [row.id, [row.firstName, row.lastName].filter(Boolean).join(' ')]))
  const unread = new Map(workflowRuns.map(run => [run.submissionId, (run.notifications ?? []).filter((notice: { read: boolean }) => !notice.read).length as number]))
  const mine = (row: ChmsRow) => assignedToRole(context,row)
  const matches: Record<string, (row: ChmsRow) => boolean> = {
    all: () => true, mine, open, follow: row => row.status === 'approved', closed: terminal,
    unread: row => !!unread.get(row.id),
  }
  const term = filters.search.trim().toLowerCase()
  const priority = (row: ChmsRow) => terminal(row) ? 3 : mine(row) ? 0 : workflowCanManage(context, row) ? 1 : 2
  const candidates = submissions.filter(row =>
    (!filters.type || row.formType === filters.type) && (!filters.role || filters.role === row.assigneeRole) &&
    [row.id, row.formTitle, row.personId, peopleNames.get(row.personId), row.status, label(row.status), row.assigneeRole, roleLabel(row.assigneeRole)]
      .join(' ').toLowerCase().includes(term),
  )
  // The summary buttons replace the status filter and respect all other filters.
  const counts = Object.fromEntries(Object.entries(matches).map(([key, match]) => [key, candidates.filter(match).length]))
  const key = (row: ChmsRow): string => view.sort === 'person' ? peopleNames.get(row.personId) || row.personId :
    view.sort === 'assignment' ? roleLabel(row.assigneeRole) : row[view.sort]
  const compare = (a: ChmsRow, b: ChmsRow) => view.sort === 'priority' ?
    priority(a) - priority(b) || a.createdAt.localeCompare(b.createdAt) : key(a).localeCompare(key(b), 'en', {numeric:true})
  const results = candidates.filter(row => (!filters.status || row.status === filters.status) && matches[filters.segment](row))
    .sort((a, b) => (view.descending ? -1 : 1) * compare(a, b))
  return { results, unread, peopleNames, counts }
}
