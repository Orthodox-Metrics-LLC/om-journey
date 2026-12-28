import { can, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { memorialSubject } from '../heritage/scheduled-visits'
import { currentRosterMember } from '../modules/member-scope'

export type PrayerList = { groups:string[][]; count:number; withheld:string[] }

// Free-text requests can include pasted notes or contact information. Keep
// spelling, script and order intact. Ask for review of the entire group
// when a name is unsafe to reproduce. Never try to extract a name from it.
function printable(value:unknown):value is string {
  return typeof value === 'string' && value.length <= 120 && value.trim() === value &&
    /\p{L}/u.test(value) && !/[\p{N}\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069@#/:<>]/u.test(value) &&
    !/(?:www\.|\p{L}\.\p{L}{2,}\b)/iu.test(value)
}

export function printableMemorialNames(value:unknown):value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 50 && value.every(printable)
}

function authorized(row:ChmsRow) {
  if (!row.approvedBy || !Array.isArray(row.history) ||
      row.history.some((item:unknown) => !item || typeof item !== 'object')) return false
  const approval = row.history.map((item:ChmsRow) => item.decision).lastIndexOf('approve')
  if (approval < 0) return false
  const decision = row.history[approval]
  if (decision.role !== 'priest' || decision.actorId !== row.approvedBy) return false
  return decision.to === 'scheduled' || decision.to === 'approved' && row.history.slice(approval + 1)
    .some((item:ChmsRow) => item.role === 'priest' && !!item.actorId &&
      item.decision === 'schedule' && item.from === 'approved' && item.to === 'scheduled')
}

// A grave is optional. Prayer names come only from the scheduled request,
// even when a profile, funeral record or grave has a different name.
export function sundayCommemorations(state:ChmsState, context:ChmsContext, day:string):PrayerList {
  const list:PrayerList = {groups:[],count:0,withheld:[]}
  if (state.tenantId !== context.tenantId || context.role !== 'priest' || !can(context,'worship.clergy')) return list
  const local = (row:ChmsRow) => row.tenantId === context.tenantId
  const subject = memorialSubject(state,context)
  for (const row of state.collections.worshipRequests) {
    if (!local(row) || row.type !== 'memorial' || row.status !== 'scheduled' || row.scheduleDate !== day) continue
    const person = state.collections.people.find(item => local(item) && item.id === row.personId)
    const home = state.collections.households.find(item => local(item) && item.id === row.householdId)
    if (!authorized(row) || !currentRosterMember(person,home) || row.memorialReviewRequired ||
        (row.departedPersonId && !subject(row)) || !printableMemorialNames(row.names)) {
      list.withheld.push(row.id)
      continue
    }
    list.groups.push(row.names.slice())
    list.count += row.names.length
  }
  return list
}
