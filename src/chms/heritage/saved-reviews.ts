import { can, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { compareRequests } from '../worship/request-order'
import { recordFamily, reviewableLink } from './register'

export type SavedReview = { request: ChmsRow; link: ChmsRow; subject: ChmsRow }

// Distinguish several reviews of the same type without revealing register keys.
export function reviewPosition(items:SavedReview[], item:SavedReview) {
  const same = items.filter(other => other.request.id === item.request.id && other.subject.id === item.subject.id &&
    other.link.type === item.link.type)
  return same.length > 1 ? ' · '+(same.indexOf(item)+1)+' of '+same.length : ''
}

// Only the priest projection contains reviewedFor. It names the open requests
// that still have a saved review, without providing the decision or record ID.
export function savedReviews(state:ChmsState, context:ChmsContext, requestId?:string) {
  const result: SavedReview[] = []
  if (context.role !== 'priest' || !state.settings.demo || state.tenantId !== context.tenantId ||
      !can(context,'worship.clergy') || !can(context,'people.read')) return result
  const requests = new Map(state.collections.worshipRequests.filter(row => row.tenantId === context.tenantId &&
    (!requestId || row.id === requestId)).map(row => [row.id,row]))
  const families = new Map<string,ChmsRow[]>()
  for (const link of state.collections.sacramentalReferences) {
    if (!Array.isArray(link.reviewedFor) || link.type !== link.recordType) continue
    for (const id of new Set<string>(link.reviewedFor)) {
      const request = requests.get(id)
      if (!request || !reviewableLink(link,request)) continue
      if (!families.has(id)) families.set(id,recordFamily(state,request))
      const subject = families.get(id)?.find(person => person.id === link.personId)
      if (subject) result.push({request,link,subject})
    }
  }
  return result.sort((a,b) => compareRequests(a.request,b.request))
}
