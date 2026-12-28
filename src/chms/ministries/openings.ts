import type { ChmsRow, ChmsState } from '../core'
import { clockText, dayText, eventSpan } from '../modules/event-calendar'

import { canRecruitForEvent, type MinistryOpening as Opening } from '../modules/ministries'
export type { Opening }
export interface Listing { position:Opening; team:ChmsRow; event:ChmsRow }

export function postedRoles(team:ChmsRow) {
  return Array.isArray(team.openings) ? team.openings as Opening[] : []
}

export function upcomingService(event:ChmsRow) {
  return canRecruitForEvent(event) && !!event.start && !!event.end
}

// Consume only the role-filtered projection, even in the leader's own
// member view. A missing or private service never supplies a display title.
export function openings(state:ChmsState,teamId?:string):Listing[] {
  const services = new Map(state.collections.events
    .filter(row => row.tenantId === state.tenantId && upcomingService(row)).map(row => [row.id,row]))
  return state.collections.ministries.filter(row => row.tenantId === state.tenantId &&
    (!teamId || teamId === row.id) && row.status === 'active')
    .flatMap(team => postedRoles(team).flatMap(position => {
      const event = services.get(position.eventId)
      if (!event || !position.available || position.status !== 'open' || position.remaining <= 0) return []
      return [{team,position,event}]
    })).sort((a,b) => a.event.start.localeCompare(b.event.start) || a.team.name.localeCompare(b.team.name))
}

export function roleTime(event:ChmsRow,zone:string) {
  const {first,last} = eventSpan(event,zone)
  const date = (day:string) => dayText(day,{weekday:'short',month:'short',day:'numeric'})
  return date(first) + ' · ' + clockText(event.start,zone) + ' – ' + (last === first ? '' : date(last)+' ') + clockText(event.end,zone)
}

export function needed(count:number) {
  return count === 1 ? '1 place open' : count + ' places open'
}

export const remaining = (team:ChmsRow) => postedRoles(team).reduce((sum,position) =>
  position.available ? sum + position.remaining : sum,0)

export function offerDetails(state:ChmsState,application:ChmsRow) {
  if (!application.openingId) return
  const team = state.collections.ministries.find(row => row.tenantId === state.tenantId && row.id === application.ministryId)
  const position = team && postedRoles(team).find(item => item.id === application.openingId)
  const event = position && state.collections.events.find(row => row.id === position.eventId && row.tenantId === state.tenantId)
  if (team && position && event && event.visibility === 'public' && event.status === 'published') {
    return {team,position,event}
  }
}
