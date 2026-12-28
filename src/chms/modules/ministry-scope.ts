import type { ChmsContext, ChmsRow, ChmsState } from '../core'
import { currentPerson } from './member-scope'

// A role label or a name left on the ministry after a transfer is insufficient.
// Use the same current parish identity and active roster for all team work.
export function leadsGroup(state: ChmsState, context: ChmsContext, group?: ChmsRow) {
  if (context.role !== 'ministry_leader' || context.tenantId !== state.tenantId || context.ministryId !== 'm001' ||
      !group || group.tenantId !== state.tenantId || group.id !== context.ministryId ||
      group.status !== 'active' || group.leaderPersonId !== context.personId) return false
  const actor = state.collections.people.find(row => row.tenantId === state.tenantId && row.id === context.personId)
  return currentPerson(actor) && state.collections.volunteers.some(row =>
    row.tenantId === state.tenantId && row.ministryId === group.id && row.personId === context.personId && row.status === 'active')
}

export function currentLeader(state: ChmsState, context: ChmsContext) {
  return leadsGroup(state, context, state.collections.ministries.find(row =>
    row.tenantId === context.tenantId && row.id === context.ministryId))
}
