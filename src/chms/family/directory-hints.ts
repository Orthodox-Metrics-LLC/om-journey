import { businessDate, can, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { familySearch } from './welcome'

export function birthYear(person: ChmsRow) {
  if (!person.birthDate) return ''
  try { return 'Born ' + businessDate(person.birthDate).slice(0, 4) } catch { return '' }
}

// Compare the complete staff directory so filtering and paging never change
// which profiles need a hint. Directory, household and donor summaries are
// intentionally excluded even if they contain additional fields.
export function directoryHints(state: ChmsState, context: ChmsContext) {
  const hints = new Map<string, string>()
  if (state.tenantId !== context.tenantId || !can(context, 'people.read') || !can(context, 'people.manage')) return hints
  const names = new Map<string, ChmsRow[]>()
  for (const person of state.collections.people) {
    if (person.tenantId !== context.tenantId || person.projection) continue
    const name = familySearch([person.firstName, person.lastName].join(' '))
    if (!name) continue
    const group = names.get(name) ?? []
    group.push(person)
    names.set(name, group)
  }
  for (const group of names.values()) {
    if (group.length < 2) continue
    const years = group.map(birthYear)
    const counts = new Map<string, number>()
    for (const year of years) counts.set(year, (counts.get(year) ?? 0) + 1)
    group.forEach((person, index) => {
      const year = years[index]
      hints.set(person.id, year && counts.get(year) === 1 ? year : 'Profile ' + person.id)
    })
  }
  return hints
}
