import { can, type ChmsContext, type ChmsRow, type ChmsState } from '../core'

export function currentReferenceSubject(person?: ChmsRow) {
  return !!person && ['active', 'visitor', 'catechumen'].includes(person.status)
}

// The reference owner has already checked the priest's grant. A handoff
// also needs a current family roster, even for legacy personal grants.
export function certificateApplicant(view: ChmsState, context: ChmsContext, personId: string) {
  if (!view.settings.demo || view.tenantId !== context.tenantId || context.role !== 'parishioner' ||
      !can(context, 'worship.read') || !can(context, 'portal.self')) return false
  const home = view.collections.households.find(row => row.tenantId === view.tenantId && row.id === context.householdId)
  if (home?.status !== 'active' || !Array.isArray(home.memberIds)) return false
  return [context.personId, personId].every(id => home.memberIds.includes(id) && view.collections.people.some(person =>
    person.id === id && person.tenantId === view.tenantId && person.householdId === home.id &&
    person.projection === 'family' && currentReferenceSubject(person)))
}

export function canRequestCopy(view: ChmsState, context: ChmsContext, row: ChmsRow) {
  return row.tenantId === view.tenantId && row.status === 'linked' && row.recordSystem === 'OM Records' &&
    row.type === 'baptism' && row.recordType === row.type && row.authorizedRole === 'priest' && !!row.authorizedAt &&
    row.visibleToFamily === true && !row.requestId && view.collections.sacramentalReferences.includes(row) &&
    certificateApplicant(view, context, row.personId)
}
