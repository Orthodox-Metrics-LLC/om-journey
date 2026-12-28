import { can, ChmsError, DEMO_TENANT, type ChmsContext, type ChmsRow, type ChmsState } from '../core'

export type ReviewOutcome = 'reviewed' | 'follow_up'
export const requestReferenceTypes = ['baptism', 'chrismation', 'marriage', 'certificate'] as const
export type ReviewSummary = { requestId: string; outcome: ReviewOutcome }
export type RegisterCard =
  | { kind: 'baptism' | 'chrismation' | 'reception' | 'baptism_and_chrismation'; name: string; birthDate: string; date: string }
  | { kind: 'marriage'; name: string; party: 'bride' | 'groom'; date: string }

export type RegisterPreview = {
  requestId: string
  card: RegisterCard | null
  previous: ReviewSummary | null
}

export function supportsRecords(request: ChmsRow) {
  return ['certificate', 'baptism_preparation', 'marriage_preparation', 'catechumen'].includes(request.type) &&
    ['submitted', 'triaged', 'information_requested', 'approved', 'scheduled'].includes(request.status)
}

// A family request does not identify the subject. Both profiles must still
// belong to the household that submitted it, on both sides of the roster.
export function recordFamily(state: ChmsState, request: ChmsRow) {
  const { people, households } = state.collections
  const home = households.find(row => row.tenantId === state.tenantId && row.id === request.householdId)
  if (request.tenantId !== state.tenantId || home?.status !== 'active' || !Array.isArray(home.memberIds)) return []
  const members = people.filter(row => row.tenantId === state.tenantId && row.householdId === home.id &&
    home.memberIds.includes(row.id) && ['active', 'visitor', 'catechumen', 'inactive'].includes(row.status))
  return members.some(row => row.id === request.personId) ? members : []
}

export function reviewableLink(link: ChmsRow, request: ChmsRow) {
  // A legacy link predating household grants may only be checked against
  // its subject's own request. It never confers access through a relative.
  const scoped = link.authorizedHouseholdId === undefined
    ? !link.requestId && link.personId === request.personId
    : link.authorizedHouseholdId === request.householdId
  return supportsRecords(request) && link.tenantId === request.tenantId && link.recordSystem === 'OM Records' &&
    requestReferenceTypes.includes(link.type) && link.status === 'linked' &&
    link.authorizedRole === 'priest' && scoped &&
    (!link.requestId || link.requestId === request.id && link.visibleToFamily === false) &&
    [link.authorizedAt, link.authorizedBy, link.authorizationReason].every(value => typeof value === 'string' && value.trim())
}

export type ReviewSelection = { id: unknown; personId: unknown; requestId: unknown }

// The preview and the command check the same grant. Never resolve by name,
// date, a supplied external identifier or a relation to the applicant alone.
function reviewLink(state: ChmsState, { id, personId, requestId }: ReviewSelection) {
  const request = state.collections.worshipRequests.find(row => row.id === requestId && row.tenantId === state.tenantId)
  const links = state.collections.sacramentalReferences
  const link = links.find(row => row.id === id && row.tenantId === state.tenantId)
  if (!request || !link || !reviewableLink(link, request) || link.personId !== personId ||
      !recordFamily(state, request).some(row => row.id === personId) ||
      typeof link.externalId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(link.externalId) ||
      link.externalId !== link.externalRecordId || link.type !== link.recordType ||
      links.some(other => other !== link && other.tenantId === state.tenantId &&
        other.recordSystem === link.recordSystem && other.externalId === link.externalId)) return
  return { request, link }
}

function authorized(state:ChmsState, context:ChmsContext) {
  return context.role === 'priest' && can(context, 'worship.clergy') && can(context, 'people.read') &&
    context.tenantId === state.tenantId && state.tenantId === DEMO_TENANT && state.settings.demo === true
}

export function requireReviewLink(state: ChmsState, context: ChmsContext, selection: ReviewSelection) {
  if (!authorized(state, context)) throw new ChmsError(403, 'Only the priest can review references in this demonstration parish.')
  const selected = reviewLink(state, selection)
  if (!selected) throw new ChmsError(404, 'This reference is unavailable for this request. Refresh the parish view.')
  return selected
}

// Only the latest decision for each still-authorized request can be reviewed.
// Older decisions remain private in the local audit trail.
export function currentReviews(state: ChmsState, context: ChmsContext, link: ChmsRow) {
  const latest = new Map<string, ReviewSummary>()
  if (!Array.isArray(link.requestReviews) || !authorized(state, context)) return []
  for (let i = link.requestReviews.length - 1; i >= 0; i--) {
    const review = link.requestReviews[i]
    if (!review || latest.has(review.requestId) || review.subjectId !== link.personId || review.type !== link.type ||
        !['reviewed', 'follow_up'].includes(review.outcome)) continue
    const selected = reviewLink(state, { id:link.id, personId:link.personId, requestId:review.requestId })
    if (selected && review.applicantId === selected.request.personId && review.householdId === selected.request.householdId) {
      latest.set(review.requestId, { requestId:review.requestId, outcome:review.outcome })
    }
  }
  return Array.from(latest.values())
}
