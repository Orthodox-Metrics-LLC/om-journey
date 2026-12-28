import type { ChmsRow } from '../core'

export function currentPerson(person?: ChmsRow): boolean {
  return !!person && ['active', 'visitor', 'catechumen'].includes(person.status)
}

// A person-side household ID alone cannot establish membership on a roster.
// Older request forms predate rosters. They can use the original household
// association only when the roster is absent, never if it disagrees.
export function listedMember(person?: ChmsRow, household?: ChmsRow, legacyRequest = false): boolean {
  return !!person && !!household && person.tenantId === household.tenantId && person.householdId === household.id &&
    (legacyRequest && household.memberIds === undefined ||
      Array.isArray(household.memberIds) && household.memberIds.includes(person.id))
}

// A new worship request or grant needs the person's current, active roster.
export function currentRosterMember(person?: ChmsRow, household?: ChmsRow): boolean {
  return household?.status === 'active' && currentPerson(person) && listedMember(person, household)
}

export function requestMember(person?: ChmsRow, household?: ChmsRow): boolean {
  return household?.status === 'active' && currentPerson(person) && listedMember(person, household, true)
}
