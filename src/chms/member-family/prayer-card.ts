import { type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { currentPerson, listedMember } from '../modules/member-scope'
import { portalIdentity } from '../modules/portal'
import { prayerNames } from './family-remembrance'

export const sides = ['living','departed'] as const
export type Side = typeof sides[number]
export type Names = Record<Side, string[]>
export type PrayerChoice = {
  personId: string
  display: string
  side: Side
  names: ReturnType<typeof prayerNames>
}

export function prayerHousehold(state: ChmsState, context: ChmsContext): PrayerChoice[] {
  if (context.role !== 'parishioner' || context.tenantId !== state.tenantId) return []
  let household: ChmsRow
  try {
    const identity = portalIdentity(state, context)
    if (identity.person.projection !== 'family' || identity.household.status !== 'active') return []
    household = identity.household
  } catch { return [] }

  // A baptismal name isn't evidence of a sacrament, and a register link or
  // a grave isn't authority to put someone in either column of this list.
  const rows = state.collections.people.filter(row => row.tenantId === context.tenantId)
  const seen = new Set<string>(), repeated = new Set<string>()
  for (const row of rows) {
    if (seen.has(row.id)) repeated.add(row.id)
    seen.add(row.id)
  }
  if (repeated.has(context.personId)) return []
  const choices: PrayerChoice[] = []
  for (const person of rows) {
    if (person.projection !== 'family' || !listedMember(person,household) || repeated.has(person.id)) continue
    const departed = person.status === 'deceased'
    if (!departed && (!currentPerson(person) || person.deceasedDate)) continue
    const names = prayerNames(person)
    if (!names.length) continue
    choices.push({
      personId:person.id, display:[person.firstName,person.lastName].filter(Boolean).join(' ') || names[0].name,
      side:departed ? 'departed' : 'living', names,
    })
  }
  return choices
}

// Keep duplicate prayer names. Two people in the same family can share one.
// Store a choice, never a second copy of a profile or a link to another product.
export function chosenNames(roster: PrayerChoice[], selections: ReadonlyMap<string,string>) {
  const result: Names = {living:[],departed:[]}
  for (const row of roster) {
    const name = selections.get(row.personId)
    if (name && row.names.some(option => option.name === name)) result[row.side].push(name)
  }
  return result
}

export function extraNames(input: string) {
  const names = input.split(/[\n,;\u2028\u2029]/u).map(value => value.trim()).filter(Boolean)
  const error = names.some(name => Array.from(name).length > 60)
    ? 'Please keep each name to 60 characters or fewer.' : ''
  return {names, error}
}

// Keep the two headings on every printed leaf. The pocket card has about
// 60 mm per column. Reserve extra lines for long names and wide scripts,
// never separate a name from its heading or shrink the font to make it fit.
export function prayerSheets(names: Names) {
  const pages: Names[] = []
  for (const side of sides) {
    let page = 0, lines = 0
    for (const name of names[side]) {
      const height = Math.max(1, Math.ceil(Array.from(name).length / 10))
      if (lines && lines + height > 12) { page++; lines = 0 }
      pages[page] ??= {living:[],departed:[]}
      pages[page][side].push(name)
      lines += height
    }
  }
  return pages
}
