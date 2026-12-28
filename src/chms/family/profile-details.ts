import { businessDate, can, type ChmsContext, type ChmsRow } from '../core'
import { confirmedAdult } from '../modules/people'

// Use the same point of reference on a household card and after following a
// profile link. Never infer a relationship from ages or ordering in the list.
function relationToPrimary(row: ChmsRow, primaryId: string) {
  const outgoing = row.fromPersonId === primaryId
  switch (row.kind) {
    case 'spouse': return 'Spouse'
    case 'child': return outgoing ? 'Child' : 'Parent'
    case 'guardian': return outgoing ? '' : 'Guardian'
    case 'godparent': return outgoing ? 'Godchild' : 'Godparent'
    case 'godchild': return outgoing ? 'Godparent' : 'Godchild'
    case 'sponsor': return outgoing ? '' : 'Sponsor'
    default: return ''
  }
}

function birthYear(person: ChmsRow) {
  if (!person.birthDate) return ''
  try { return 'Born ' + businessDate(person.birthDate).slice(0, 4) } catch { return '' }
}

/** Only annotate repeated names within one projected household. */
export function householdHints(household: ChmsRow | undefined, members: ChmsRow[], relationships: ChmsRow[]) {
  const hints = new Map<string, string>()
  if (!household || household.projection || members.length < 2) return hints
  const groups = new Map<string, ChmsRow[]>()
  for (const person of members) {
    if (person.tenantId !== household.tenantId || person.householdId !== household.id ||
      (person.projection && person.projection !== 'family')) continue
    const name = [person.firstName, person.lastName].join(' ').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
    const group = groups.get(name) ?? []
    group.push(person)
    groups.set(name, group)
  }
  const duplicates = [...groups.values()].filter(group => group.length > 1)
  if (!duplicates.length) return hints
  const visible = [...groups.values()].flat()
  const primary = visible.find(person => person.id === household.anchorPersonId)
  const roles = new Map<string, string>()
  if (primary) {
    roles.set(primary.id, 'Primary member')
    // A profile may belong to any relative, including the child. A standalone
    // “Spouse” chip would misleadingly point to the selected person.
    const reference = visible.some(person => person !== primary && person.firstName === primary.firstName)
      ? [primary.firstName, primary.lastName].filter(Boolean).join(' ') : primary.firstName
    for (const row of relationships) {
      if (row.tenantId !== household.tenantId || row.status !== 'active' ||
        (row.fromPersonId !== primary.id && row.toPersonId !== primary.id)) continue
      const id = row.fromPersonId === primary.id ? row.toPersonId : row.fromPersonId
      const role = relationToPrimary(row, primary.id)
      if (role && reference && !roles.has(id)) roles.set(id, role + ' of ' + reference)
    }
  }
  for (const group of duplicates) {
    const descriptions = group.map(person => [roles.get(person.id), birthYear(person)].filter(Boolean).join(' · '))
    group.forEach((person, index) => {
      const hint = descriptions[index]
      const ambiguous = !hint || descriptions.indexOf(hint) !== descriptions.lastIndexOf(hint)
      hints.set(person.id, [hint, ambiguous && person.id].filter(Boolean).join(' · '))
    })
  }
  return hints
}

export type ProfileContact = { label: 'Email' | 'Phone'; value: string }

/** A projected contact on file alone does not grant consent to use a channel. */
export function profileContacts(person: ChmsRow, context: ChmsContext): ProfileContact[] {
  const staff = can(context, 'people.manage') && !person.projection
  const family = person.projection === 'family' && person.householdId === context.householdId
  if (person.tenantId !== context.tenantId || (!staff && !family) || !confirmedAdult(person) ||
    person.deceasedDate || !['active', 'visitor', 'catechumen'].includes(person.status)) return []
  const contacts: ProfileContact[] = []
  if (person.emailConsent === true && typeof person.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) {
    contacts.push({ label: 'Email', value: person.email })
  }
  if (person.smsConsent === true && typeof person.phone === 'string' &&
    /^[\d+(). \-]{5,40}$/.test(person.phone) && person.phone.replace(/\D/g, '').length >= 5) {
    contacts.push({ label: 'Phone', value: person.phone })
  }
  return contacts
}
