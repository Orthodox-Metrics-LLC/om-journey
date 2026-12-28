import type { ChmsContext, ChmsRow } from '../core'
import { distinctSources } from './scheduled-visits'
import type { RemembranceSource, RemembranceSources } from './remembrance'

type Selected = {person:ChmsRow; requests:ChmsRow[]; source?:RemembranceSource}

// The visit never needs an applicant, a disclosure ID, priest notes, or a
// register preview. Keep the comparison to what the sheet or guide shows.
export function visitItem({person,requests,source}:Selected) {
  const register = source?.register
  return {
    personId:person.id,
    profileName:person.name ?? person.title ?? ([person.firstName,person.lastName].filter(Boolean).join(' ') || person.id),
    grave:source?.grave ?? null,
    placementReview:!!source?.placementReview,
    ...(register?.status === 'linked' ?
      {register:{name:register.name,repose:register.repose,burial:register.burial}} : {}),
    services:requests.filter(row => row.status === 'scheduled' && row.scheduleDate)
      .map(row => ({id:row.id,date:row.scheduleDate,names:row.names})).sort((a,b) => a.id.localeCompare(b.id)),
  }
}

export const changedVisit = 'The visit details changed. Check the latest list before continuing.'
export const unavailableVisit = 'We couldn’t confirm this visit. Check your connection and try again.'

export async function confirmVisit(context:ChmsContext, entries:Selected[], day:string | undefined, signal:AbortSignal) {
  const headers = {'X-OM-Demo-Role':context.role, 'X-OM-Tenant':context.tenantId}
  // First check the actual placements and links, including corrections
  // outside Journey. Recheck the same selection against the parish write
  // queue afterwards, so an intervening withdrawal invalidates this read.
  const response = await fetch('/api/chms/remembrance',{headers,signal,cache:'no-store'})
  if (!response.ok) throw new Error(unavailableVisit)
  const sources:RemembranceSources = await response.json()
  if (!sources.demo || !Number.isSafeInteger(sources.revision) || !Array.isArray(sources.entries)) throw new Error(unavailableVisit)
  const current = distinctSources(sources.entries)
  const reviewed = entries.map(visitItem)
  if (!entries.length || entries.some((entry,index) => {
    const source = current.get(entry.person.id)
    return !source || JSON.stringify(reviewed[index]) !== JSON.stringify(visitItem({...entry,source}))
  })) throw new Error(changedVisit)
  const selection = {revision:sources.revision, people:reviewed.map(item => item.personId), day}
  const check = await fetch('/api/chms/remembrance/visit',{
    headers:{...headers,'X-OM-Visit':JSON.stringify(selection)},signal,cache:'no-store',
  })
  if (!check.ok) throw new Error(check.status === 409 ? changedVisit : unavailableVisit)
  const fresh = await check.json()
  if (fresh.tenantId !== context.tenantId || fresh.actorId !== context.actorId || fresh.role !== context.role ||
      fresh.day !== day || fresh.revision !== sources.revision || JSON.stringify(fresh.items) !== JSON.stringify(reviewed)) {
    throw new Error(changedVisit)
  }
}
