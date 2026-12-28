import { ChmsError, demoContext, reference, requireCapability, ROLE_IDS, rows } from '../core'
import type { ChmsContext, ChmsRow, ChmsState } from '../core'

// The office may see the two directory profiles. Never expose protected
// record IDs, names, values, counts or review outcomes through this check.
export interface MergeReview {
  sourceId: string
  targetId: string
  revision: number
  allowed: boolean
  blockers: string[]
  warnings: string[]
  addedTags: string[]
  relationshipCount: number
}

const sameProfile = 'Choose two different people.'
const roleIdentity = 'This profile belongs to a parish account. Keep it as the retained profile.'
const linkedRecords = 'Ask the priest to reconcile the linked parish records before merging these profiles.'
const demoPeople = new Set(ROLE_IDS.map(role => demoContext(role).personId))
const directed = new Set(['child', 'guardian', 'godparent', 'sponsor'])

export function requireMergeRole(context: ChmsContext) {
  requireCapability(context, 'people.manage')
  if (!['administrator', 'priest'].includes(context.role)) {
    throw new ChmsError(403, 'Only the parish administrator or priest can review or approve a merge.')
  }
}

export function requireApprovedPair(review: MergeReview, expectedRevision: unknown) {
  const reason = review.blockers[0]
  if (reason) throw new ChmsError([sameProfile, roleIdentity].includes(reason) ? 400 : 409, reason)
  if (expectedRevision !== review.revision) throw new ChmsError(409, 'The parish records changed. Refresh and review both profiles again.')
}

function linkedRequest(state: ChmsState, sourceId: string, targetId: string, connected: boolean) {
  // Even closed requests and withdrawn grants describe the original person.
  // Preserve both parties to clergy reviews and never rewrite signed answers.
  if (rows(state, 'worshipRequests').some(row => row.personId === sourceId || row.departedPersonId === sourceId ||
    row.departedPersonId === targetId && !['rejected', 'cancelled', 'completed'].includes(row.status))) return true
  if (rows(state, 'sacramentalReferences').some(row =>
    row.personId === sourceId && (connected || row.status || row.recordSystem || row.authorizedBy || row.requestId) ||
    row.personId === targetId && row.type === 'burial' && row.status === 'linked' ||
    row.requestReviews?.some((review: ChmsRow) => [review.applicantId, review.subjectId].includes(sourceId)))) return true

  const involves = (row: ChmsRow) => row.personId === sourceId || row.requesterPersonId === sourceId
  if (rows(state, 'workflowRuns').some(row => involves(row) ||
    row.notifications?.some((notice: ChmsRow) => notice.recipientPersonId === sourceId))) return true
  const forms = new Map(rows(state, 'forms').map(form => [form.id, form]))
  return rows(state, 'submissions').some(row => involves(row) ||
    row.relatedCollection === 'people' && row.relatedRecordId === sourceId ||
    row.data?.sponsorPersonId === sourceId ||
    forms.get(row.formId)?.fields?.some((field: ChmsRow) => field.type === 'reference' &&
      field.collection === 'people' && row.data?.[field.key] === sourceId))
}

// A direct relationship, or an indirect line of descent, is evidence that
// the two IDs belong to different people. Dates may be missing during intake.
function familyConflict(state: ChmsState, source: ChmsRow, target: ChmsRow, links: ChmsRow[]) {
  const descendants = new Map<string, string[]>()
  const people = new Map(rows(state, 'people').map(row => [row.id, row]))
  const spouses = new Set<string>(), dependents = new Set<string>()
  const seen = new Map<string, ChmsRow>()
  for (const row of links) {
    const from = row.fromPersonId === source.id ? target.id : row.fromPersonId
    const to = row.toPersonId === source.id ? target.id : row.toPersonId
    if (from === target.id || to === target.id) {
      if (from === to) {
        if (row.kind !== 'extended_family' || row.status) {
          return 'These profiles are related to each other. Keep their family records separate.'
        }
        continue
      }
      const relative = from === target.id ? to : from
      const direction = directed.has(row.kind) && from === target.id ? 'older' : 'other'
      const key = [relative, row.kind, direction].join('|')
      const previous = seen.get(key)
      if (previous && (previous.status !== 'active' || row.status !== 'active')) {
        return 'The same family relationship has conflicting histories. Review both family records first.'
      }
      seen.set(key, row)
      if (row.status !== 'active') continue
      if (row.kind === 'spouse') spouses.add(relative)
      if (directed.has(row.kind)) {
        dependents.add(relative)
        const older = people.get(from), younger = people.get(to)
        if (!older || !younger || older.birthDate && younger.birthDate && older.birthDate >= younger.birthDate) {
          return 'The recorded ages do not fit these family relationships. Check the birth dates and relatives first.'
        }
      }
    }
    if (directed.has(row.kind) && row.status === 'active') {
      const children = descendants.get(from) ?? []
      children.push(to)
      descendants.set(from, children)
    }
  }
  if (spouses.size > 1) return 'Each profile has a different active spouse. Review the family records first.'
  if ([...spouses].some(id => dependents.has(id))) return 'A spouse would also become a parent or dependent. Review the relationships first.'
  const queue = [...(descendants.get(target.id) ?? [])], visited = new Set<string>()
  for (const id of queue) {
    if (id === target.id) return 'The merge would make a person their own ancestor or guardian. Check the family records.'
    if (visited.has(id)) continue
    visited.add(id)
    queue.push(...(descendants.get(id) ?? []))
  }
}

function roleConflict(state: ChmsState, source: ChmsRow, target: ChmsRow) {
  const removed = (row: ChmsRow) => row.personId === source.id
  if (rows(state, 'ministries').some(row => row.leaderPersonId === source.id) || rows(state, 'councilMembers').some(removed)) {
    return 'A leadership or council appointment must stay with its original holder. Keep that profile.'
  }
  const volunteers = rows(state, 'volunteers'), assignments = rows(state, 'assignments')
  const targetRosters = new Set(volunteers.filter(row => row.personId === target.id).map(row => row.ministryId))
  const scheduled = assignments.filter(row => !['declined', 'substituted', 'cancelled'].includes(row.status))
  const targetDays = new Set(scheduled.filter(row => row.personId === target.id).map(row => row.date))
  if (volunteers.some(row => removed(row) && targetRosters.has(row.ministryId)) ||
      scheduled.some(row => removed(row) && targetDays.has(row.date)) ||
      assignments.some(row => row.substitutePersonId === source.id || removed(row) && row.substitutePersonId === target.id) ||
      rows(state, 'ministryApplications').some(removed)) {
    return 'Review the ministry roster, applications and assignments before combining these profiles.'
  }
  const registrations = rows(state, 'registrations')
  const attends = (row: ChmsRow, id: string) => row.personId === id || row.participantIds?.includes(id)
  const targetEvents = new Set(registrations.filter(row => row.status !== 'cancelled' && attends(row, target.id)).map(row => row.eventId))
  if (registrations.some(row => row.audiencePersonId === source.id || attends(row, source.id) &&
    (attends(row, target.id) || row.householdId && row.householdId !== target.householdId ||
      row.status !== 'cancelled' && targetEvents.has(row.eventId)))) {
    return 'Review the event bookings first. Each seat must belong to one eligible attendee.'
  }
  if (rows(state, 'events').some(row => row.visibility === 'private' && row.invitedPersonIds?.includes(source.id)) ||
      rows(state, 'deliveries').some(removed) || rows(state, 'notifications').some(removed) ||
      rows(state, 'messages').some(row => row.audienceKind === 'person' && row.audienceId === source.id && row.status !== 'draft')) {
    return 'Personal communications must stay with their original recipient. Keep that profile.'
  }
}

function givingConflict(state: ChmsState, source: ChmsRow, target: ChmsRow, connected: boolean) {
  const outside = (row: ChmsRow) => row.personId === source.id && row.householdId !== target.householdId
  return rows(state, 'financialRequests').some(row => row.personId === source.id) ||
    rows(state, 'pledges').some(outside) || rows(state, 'recurringGifts').some(outside) ||
    rows(state, 'contributions').some(row => outside(row) && (connected || row.donorType || row.status || row.fundId)) ||
    rows(state, 'financialEntries').some(row => row.sourcePersonId === source.id && row.sourceHouseholdId !== target.householdId)
}

type ProtectedIdentity = (tenantId: string, sourceId: string, targetId: string) => boolean
export function inspectMerge(state: ChmsState, context: ChmsContext, selection: Record<string, unknown>,
  confirmedAdult: (person: ChmsRow) => boolean, protectedIdentity?: ProtectedIdentity) {
  requireMergeRole(context)
  if (state.tenantId !== context.tenantId) throw new ChmsError(403, 'Parish scope does not match.')
  if (typeof selection.sourceId !== 'string' || typeof selection.targetId !== 'string') throw new ChmsError(400, 'Choose two profiles to review.')
  const source = reference(state, 'people', selection.sourceId, context)!
  const target = reference(state, 'people', selection.targetId, context)!
  const sourceHousehold = reference(state, 'households', source.householdId, context)!
  const targetHousehold = reference(state, 'households', target.householdId, context)!
  const links = rows(state, 'relationships')
  const blockers: string[] = [], warnings: string[] = []
  const homes = rows(state, 'households')
  const atHome = (person: ChmsRow, household: ChmsRow) => household.status === 'active' &&
    Array.isArray(household.memberIds) && household.memberIds.filter((id: string) => id === person.id).length === 1 &&
    !homes.some(other => other !== household && (other.anchorPersonId === person.id || other.memberIds?.includes(person.id)))
  if (source.id === target.id) blockers.push(sameProfile)
  else if (source.id === context.personId || source.id === context.actorId || demoPeople.has(source.id) || source.actorId || source.accountId) blockers.push(roleIdentity)
  else {
    // Connected services must also protect historical links that predate
    // explicit grant and donor metadata. Standalone modules can only infer
    // ownership from the fields supplied by the related domain.
    const connected = protectedIdentity !== undefined
    if (protectedIdentity?.(state.tenantId, source.id, target.id) || linkedRequest(state, source.id, target.id, connected)) blockers.push(linkedRecords)
    if (!atHome(source, sourceHousehold) || !atHome(target, targetHousehold)) blockers.push('Verify both households and their current members first.')
    if (['deceased', 'transferred', 'inactive'].some(status => (source.status === status) !== (target.status === status))) {
      blockers.push('Reconcile the membership statuses before merging.')
    } else if (source.status === 'deceased' && (!source.deceasedDate || source.deceasedDate !== target.deceasedDate)) {
      blockers.push('Reconcile the dates of repose before merging these profiles.')
    } else if (source.status === 'transferred' && source.transferParish !== target.transferParish) {
      blockers.push('The transfer destinations differ. Check both parish records first.')
    } else if (source.status !== target.status) warnings.push('Membership statuses differ. The retained status will stay in place.')

    const minor = (person: ChmsRow) => person.birthDate && !confirmedAdult(person)
    if ((minor(source) || minor(target)) && (source.birthDate !== target.birthDate || source.householdId !== target.householdId)) {
      blockers.push('For a child, both profiles must have the same verified birth date and household.')
    } else if (!source.birthDate || !target.birthDate) warnings.push('A birth date is missing. Verify the person with the family.')
    else if (source.birthDate !== target.birthDate) warnings.push('Birth dates differ. Verify the correct date with the family.')
    const family = familyConflict(state, source, target, links)
    if (family) blockers.push(family)
    const roles = roleConflict(state, source, target)
    if (roles) blockers.push(roles)
    if (givingConflict(state, source, target, connected)) blockers.push('Ask the treasurer to review the original household and its records first.')
    if (rows(state, 'corrections').some(row => row.personId === source.id && row.status === 'pending')) {
      blockers.push('Resolve the pending profile correction before merging.')
    }
    if (sourceHousehold.welcomeTask?.status === 'open' && sourceHousehold.welcomeTask.personId === source.id) {
      warnings.push(sourceHousehold !== targetHousehold || ['inactive', 'deceased', 'transferred'].includes(target.status)
        ? 'The previous household’s welcome task will close.' : 'The open welcome task will use the retained profile.')
    }
    if (sourceHousehold.id !== targetHousehold.id) warnings.push(sourceHousehold.memberIds?.length === 1
      ? 'The previous household will remain on file with no members.' : 'Other family members will stay in the previous household.')
    if (['email', 'phone', 'address', 'emailConsent', 'smsConsent', 'directoryVisible', 'directoryContactVisible'].some(key => source[key] !== target[key])) {
      warnings.push('Contact details or permissions differ. Only the retained choices will apply.')
    }
  }
  const tags = new Set<string>(target.tags ?? [])
  const extra = [...new Set<string>(source.tags ?? [])].filter(tag => !tags.has(tag))
  const addedTags = extra.slice(0, Math.max(0, 20 - tags.size))
  if (addedTags.length !== extra.length) warnings.push('Only the listed tags fit the 20-tag profile limit.')
  const relationshipCount = links.filter(link => link.fromPersonId === source.id || link.toPersonId === source.id).length
  const review: MergeReview = { sourceId: source.id, targetId: target.id, revision: state.revision, allowed: !blockers.length,
    blockers, warnings, addedTags, relationshipCount }
  // The raw rows are only for the in-memory command. Return just review over HTTP.
  return { review, source, target, sourceHousehold, targetHousehold }
}
