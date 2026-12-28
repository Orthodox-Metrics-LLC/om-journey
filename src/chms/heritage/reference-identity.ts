import { can, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { householdHints } from '../family/profile-details'
import { listedMember } from '../modules/member-scope'

/** Match the directory's duplicate-name hints, even after a search narrows
 * the choices. Only clergy working with projected parish profiles need them. */
export function referenceSubjectHints(state: ChmsState, context: ChmsContext) {
  const hints = new Map<string, string>()
  if (state.tenantId !== context.tenantId || context.role !== 'priest' || !can(context, 'people.read')) return hints
  const local = (row: ChmsRow) => row.tenantId === context.tenantId && !row.projection
  const homes = new Map(state.collections.households.filter(local).map(home => [home.id, home]))
  const roster = new Map<string, ChmsRow[]>()
  const names = new Map<string, ChmsRow[]>()
  for (const member of state.collections.people.filter(local)) {
    const name = [member.firstName, member.lastName].join(' ').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
    const group = names.get(name) ?? []
    group.push(member)
    names.set(name, group)
    if (listedMember(member, homes.get(member.householdId))) {
      const members = roster.get(member.householdId) ?? []
      members.push(member)
      roster.set(member.householdId, members)
    }
  }
  const byHome = new Map<string, Map<string, string>>()
  for (const group of names.values()) {
    if (group.length < 2) continue
    const labels = group.map(person => {
      const home = homes.get(person.householdId)
      if (!home || !listedMember(person, home)) return ''
      if (!byHome.has(home.id)) {
        byHome.set(home.id, householdHints(home, roster.get(home.id) ?? [], state.collections.relationships))
      }
      return byHome.get(home.id)?.get(person.id) || home.name || ''
    })
    group.forEach((person, index) => {
      const label = labels[index]
      const ambiguous = !label || labels.indexOf(label) !== labels.lastIndexOf(label)
      hints.set(person.id, [label, ambiguous && person.id].filter(Boolean).join(' · '))
    })
  }
  return hints
}

// A link authorized by a priest is distinct from an independently matched
// funeral entry. It never establishes a burial date or cemetery placement.
export function hasClergyBurialLink(state: ChmsState, context: ChmsContext, person: ChmsRow) {
  return state.tenantId === context.tenantId && context.role === 'priest' && person.tenantId === state.tenantId &&
    person.status === 'deceased' && state.collections.sacramentalReferences.some(link =>
      link.tenantId === state.tenantId && link.personId === person.id && link.recordSystem === 'OM Records' &&
      link.type === 'burial' && link.status === 'linked' && link.visibleToFamily === false &&
      link.authorizedRole === 'priest' && link.authorizedBy && link.authorizedAt && link.authorizationReason)
}
