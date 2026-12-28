import type { ChmsRow } from '../core'

// The fictional clock is fixed. Version only this person's consent and the
// identity, contact and listing details on which a decision was based.
const fields = ['firstName','lastName','ecclesiasticalName','householdId','status','birthDate','deceasedDate',
  'email','phone','directoryVisible','directoryContactVisible','emailConsent','smsConsent'] as const

export const PREFERENCES_CHANGED = 'This profile or its preferences changed. Review the latest choices before saving.'
export const preferenceVersion = (person: ChmsRow): number => person.preferenceVersion ?? 0
export function affectsPreferences(person: ChmsRow, changes: Record<string,unknown>) {
  return fields.some(key => Object.hasOwn(changes,key) && changes[key] !== person[key])
}
export function samePreferences(before: ChmsRow, current: ChmsRow) {
  return before.tenantId === current.tenantId && before.id === current.id &&
    preferenceVersion(before) === preferenceVersion(current) && fields.every(key => before[key] === current[key])
}
