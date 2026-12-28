import { can, type ChmsContext, type ChmsRow } from '../core'

export type PartyChoice = { primary: string; others: string[] }

// Only a change of section on this same event can keep an open registration.
// The welcome desk and walk-in flow have their own guest and arrival state.
export function registrationSection(path: string | undefined, eventId: string) {
  const base = '/events/' + eventId
  return !!path && (path === base || ['overview','register','guests','prepare','invite']
    .some(section => path === base + '/' + section))
}

export function registrationCandidates(rows: ChmsRow[], context: ChmsContext, familyOnly: boolean) {
  const manager = !familyOnly && can(context,'events.manage')
  return rows.filter(person => person.tenantId === context.tenantId &&
    (manager || person.id === context.personId || Boolean(context.householdId && person.householdId === context.householdId)) &&
    !['inactive', 'transferred', 'deceased'].includes(person.status))
}

export function changeFirst(choice: PartyChoice, id: string): PartyChoice {
  if (id === choice.primary) return choice
  // Promoting a selected guest changes only the order of an existing party.
  const others = choice.others.includes(id) ? [choice.primary, ...choice.others.filter(other => other !== id)] : []
  return { primary: id, others }
}

// Use only the current, role-projected people and event registrations. A
// partial or changed group must never silently turn into a smaller booking.
export function reviewParty(eventId: string, choice: PartyChoice, people: ChmsRow[], households: ChmsRow[], registrations: ChmsRow[]) {
  const enrolled = new Set<string>(registrations.filter(row => row.eventId === eventId && row.status !== 'cancelled')
    .flatMap(row => row.participantIds ?? [row.personId]))
  const person = people.find(row => row.id === choice.primary && !enrolled.has(row.id))
  const household = person && households.find(row => row.status === 'active' &&
    row.id === person.householdId && row.memberIds?.includes(person.id))
  const family = household ? people.filter(row => row.householdId === household.id &&
    household.memberIds.includes(row.id) && row.id !== choice.primary) : []
  const selected = [choice.primary, ...choice.others]
  const complete = person && selected.length === new Set(selected).size &&
    choice.others.every(id => !enrolled.has(id) && family.some(row => row.id === id))
  const payload = complete ? {
    eventId, personId: choice.primary, householdId: choice.others.length ? household!.id : '',
    participantIds: selected, count: selected.length,
  } : undefined
  return { person, family, household, enrolled, payload }
}
