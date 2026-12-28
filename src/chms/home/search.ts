import { can, type ChmsContext, type ChmsState } from '../core'
import { familySearch } from '../family/welcome'
import { eventSpan } from '../modules/event-calendar'
import { isOffice, personLabel, shortDate } from './day'

type Result = { label: string; group: string; path: string; symbol: string; terms?: string }
export function searchParish(state: ChmsState, context: ChmsContext, query: string): Result[] {
  const search = familySearch(query)
  if (state.tenantId !== context.tenantId || search.length < 2) return []
  const rows: Result[] = []
  const c = state.collections
  const local = (row: {tenantId:string}) => row.tenantId === context.tenantId
  const office = isOffice(context)
  if (can(context, 'people.directory')) {
    const visible = new Set<string>()
    for (const person of c.people) {
      // The API also returns donor contacts for finance. Don't turn those into directory results.
      if (!local(person) || (!office && !['family', 'directory'].includes(person.projection))) continue
      visible.add(person.id)
      const name = personLabel(person)
      const group = person.ecclesiasticalName ? 'People · ' + person.ecclesiasticalName : 'People'
      rows.push({ symbol: 'people', label: name, group, path: '/people/' + person.id,
        terms: [person.ecclesiasticalName, person.baptismalName].filter(Boolean).join(' ') })
      if (office && person.status === 'deceased') rows.push({ symbol: 'candle', label: name, group: 'Remembrance', path: '/remembrance/' + person.id, terms: 'cemetery memorial' })
    }
    if (office) {
      for (const family of c.households) {
        if (local(family) && visible.has(family.anchorPersonId)) rows.push({
          symbol: 'family', label: family.name, group: 'Household · Open family contact', path: '/people/' + family.anchorPersonId, terms: 'family',
        })
      }
    }
  }
  if (can(context, 'events.read')) for (const event of c.events) {
    if (local(event) && event.status === 'published') rows.push({
      symbol: 'calendar', label: event.title, group: 'Event · ' + shortDate(eventSpan(event, state.settings.timezone).first), path: '/events/' + event.id,
    })
  }
  if (can(context,'ministries.read')) for (const group of c.ministries) {
    if (local(group) && group.status === 'active') rows.push({ symbol: 'ministries', label: group.name, group: 'Ministry', path: '/ministries/' + group.id })
  }
  const tokens = search.split(' ')
  return rows.filter(item => {
    const title = familySearch(item.label + ' ' + (item.terms ?? '') + ' ' + item.group)
    return tokens.every(token => title.includes(token))
  }).sort((a, b) => {
    const score = (item: Result) => familySearch(item.label) === search ? 0 : familySearch(item.label).startsWith(search) ? 1 : 2
    return score(a) - score(b)
  })
}
