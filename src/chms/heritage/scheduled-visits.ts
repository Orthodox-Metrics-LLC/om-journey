import { businessDate, can, DEMO_DATE, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { eligibleApplicant, graveLabel, placementKey, type RemembranceSource } from './remembrance'

// Both the Sunday list and individual visit sheets require the current family
// connection. A historical link on a service request is not sufficient.
export function memorialSubject(state: ChmsState, context: ChmsContext) {
  const local = (row: ChmsRow) => row.tenantId === context.tenantId
  const people = new Map(state.collections.people.filter(local).map(row => [row.id,row]))
  const homes = new Map(state.collections.households.filter(local).map(row => [row.id,row]))
  return (request: ChmsRow) => {
    if (state.tenantId !== context.tenantId || !local(request) || request.type !== 'memorial' ||
        !can(context,'people.read') || !can(context,'worship.read')) return
    const person = people.get(request.departedPersonId)
    const applicant = people.get(request.personId)
    const home = homes.get(request.householdId)
    if (!person || person.status !== 'deceased' || !applicant || !eligibleApplicant(applicant,person) ||
        home?.id !== person.householdId || home?.status !== 'active' || !Array.isArray(home.memberIds) ||
        !home.memberIds.includes(applicant.id) || !home.memberIds.includes(person.id)) return
    try {
      const date = businessDate(person.deceasedDate, 'Date of repose')
      const service = businessDate(request.status === 'scheduled' ? request.scheduleDate : request.requestedDate)
      if (date > DEMO_DATE || date > service) return
    } catch { return }
    return person
  }
}

export function distinctSources(entries: RemembranceSource[]) {
  const index = new Map<string, RemembranceSource | undefined>()
  for (const item of entries) index.set(item.personId, index.has(item.personId) ? undefined : item)
  return index
}

export function scheduledVisits(state:ChmsState, context:ChmsContext, day:string, entries:RemembranceSource[]) {
  const stops: { person:ChmsRow; source:RemembranceSource; requests:ChmsRow[]; key:string }[] = []
  const unresolved: { request:ChmsRow; reason:string }[] = []
  if (state.tenantId !== context.tenantId || !can(context,'people.read') || !can(context,'worship.read')) return {stops,unresolved}
  const local = (row:ChmsRow) => row.tenantId === context.tenantId
  const c = state.collections
  const subject = memorialSubject(state,context)
  const sources = distinctSources(entries)
  const requests = c.worshipRequests.filter(row => local(row) && row.type === 'memorial' &&
    row.status === 'scheduled' && row.scheduleDate === day)
  for (const request of requests) {
    const person = subject(request)
    if (!person) {
      unresolved.push({request,reason:request.departedPersonId || request.memorialReviewRequired ? 'Check the linked household' : 'Connect a departed profile'})
      continue
    }
    const source = sources.get(person.id)
    const grave = source?.grave
    if (!source || source.placementReview || !grave?.section || !grave.row || !(grave.plot || grave.grave)) {
      unresolved.push({request,reason:source?.placementReview ? 'Check placement in OM Cemetery' : 'No confirmed grave'})
      continue
    }
    const prior = stops.find(stop => stop.person.id === person.id)
    if (prior) prior.requests.push(request)
    else stops.push({person,source,requests:[request],key:placementKey(person.id,grave)})
  }
  for (const stop of stops) stop.key = JSON.stringify([stop.key,stop.requests.map(row => row.id).sort()])
  stops.sort((a,b) => graveLabel(a.source.grave!).localeCompare(graveLabel(b.source.grave!),'en',{numeric:true}))
  return {stops,unresolved}
}
