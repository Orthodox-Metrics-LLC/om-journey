import { businessDate, can, DEMO_DATE, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { eligibleApplicant, graveLabel, type RemembranceSource } from './remembrance'

export function scheduledVisits(state:ChmsState, context:ChmsContext, day:string, entries:RemembranceSource[]) {
  const stops: { person:ChmsRow; source:RemembranceSource; requests:ChmsRow[]; key:string }[] = []
  const unresolved: { request:ChmsRow; reason:string }[] = []
  if (state.tenantId !== context.tenantId || !can(context,'people.read') || !can(context,'worship.read')) return {stops,unresolved}
  const local = (row:ChmsRow) => row.tenantId === context.tenantId
  const c = state.collections
  const people = new Map(c.people.filter(local).map(row => [row.id,row]))
  const homes = new Map(c.households.filter(local).map(row => [row.id,row]))
  const requests = c.worshipRequests.filter(row => local(row) && row.type === 'memorial' &&
    row.status === 'scheduled' && row.scheduleDate === day)
  for (const request of requests) {
    const person = people.get(request.departedPersonId)
    const applicant = people.get(request.personId)
    const home = homes.get(request.householdId)
    let date = ''
    try { date = businessDate(person?.deceasedDate,'Date of repose') } catch { /* Leave unverified. */ }
    if (!person || person.status !== 'deceased' || !date || date > DEMO_DATE || date > day ||
        !applicant || !eligibleApplicant(applicant,person) || home?.id !== person.householdId ||
        home?.status !== 'active' || !Array.isArray(home.memberIds) ||
        !home.memberIds.includes(applicant.id) || !home.memberIds.includes(person.id)) {
      unresolved.push({request,reason:request.departedPersonId ? 'Check the linked household' : 'Connect a departed profile'})
      continue
    }
    const sources = entries.filter(row => row.personId === person.id)
    const source = sources[0]
    const grave = source?.grave
    if (sources.length !== 1 || !grave?.section || !grave.row || !(grave.plot || grave.grave)) {
      unresolved.push({request,reason:'No confirmed grave'})
      continue
    }
    const prior = stops.find(stop => stop.person.id === person.id)
    if (prior) prior.requests.push(request)
    else stops.push({person,source,requests:[request],key:JSON.stringify([person.id,grave.section,grave.row,grave.plot,grave.grave])})
  }
  for (const stop of stops) stop.key = JSON.stringify([stop.key,stop.requests.map(row => row.id).sort()])
  stops.sort((a,b) => graveLabel(a.source.grave!).localeCompare(graveLabel(b.source.grave!),'en',{numeric:true}))
  return {stops,unresolved}
}
