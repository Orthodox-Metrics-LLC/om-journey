import type { ChmsContext, ChmsRow, ChmsState } from '../core'
import { confirmedAdult } from '../modules/people'
import { preferenceVersion, PREFERENCES_CHANGED, samePreferences } from '../modules/preference-version'
import { portalIdentity } from '../modules/portal'

export const sections = ['Contact details', 'Name & birth date', 'Parish names'] as const
export const fields = [
  { key: 'email', label: 'Email', group: 0, type: 'email' },
  { key: 'phone', label: 'Phone', group: 0, type: 'tel' },
  { key: 'address', label: 'Postal address', group: 0, type: 'textarea' },
  { key: 'firstName', label: 'First name', group: 1, type: 'text' },
  { key: 'lastName', label: 'Last name', group: 1, type: 'text' },
  { key: 'birthDate', label: 'Birth date', group: 1, type: 'date' },
  { key: 'ecclesiasticalName', label: 'Ecclesiastical name', group: 2, type: 'text' },
  { key: 'baptismalName', label: 'Baptismal name', group: 2, type: 'text' },
] as const
type FieldKey = typeof fields[number]['key']
export type Draft = Partial<Record<FieldKey, string>>
export const preferences = [
  { key: 'directoryVisible', label: 'Parish directory' },
  { key: 'emailConsent', label: 'Parish email' },
  { key: 'smsConsent', label: 'Text messages' },
] as const
export type Settings = Record<typeof preferences[number]['key'], boolean>
export function savedSettings(person: ChmsRow): Settings {
  return {
    directoryVisible: person.directoryVisible === true,
    emailConsent: person.emailConsent === true,
    smsConsent: person.smsConsent === true,
  }
}

export function directoryStatus(person: ChmsRow, optedIn: boolean) {
  const eligible = person.status === 'active' && confirmedAdult(person)
  const contact = person.directoryContactVisible === true
  const scope = contact ? 'Name, email and phone' : 'Name only'
  const listing = optedIn && eligible ? scope : 'Hidden'
  const details = contact ? 'name, email and phone' : 'name only'
  const help = eligible
    ? (optedIn ? scope + ' visible to directory members.' : 'Opting in shares ' + details + '.')
    : 'Only active adults with a birth date on file appear. ' +
      (optedIn ? 'If this profile qualifies later, the directory will automatically show ' : 'Opting in allows future listing of ') + details + '.'
  return { listing, help }
}

export function directoryEffect(person: ChmsRow, draft: Draft) {
  if (!person.directoryVisible || draft.birthDate === undefined) return ''
  const prev = directoryStatus(person, true).listing
  const next = directoryStatus({ ...person, birthDate: draft.birthDate }, true).listing
  if (prev === next) return ''
  return next === 'Hidden'
    ? 'If approved, this birth date change will hide the profile from the parish directory.'
    : 'If approved, this profile will appear in the parish directory with ' + next.toLowerCase() + '. You can change this in Privacy settings.'
}

export function changesFor(person: ChmsRow, draft: Draft) {
  // Only touched, editable fields may reach the preview or the service.
  return fields.flatMap(({ key, label, group }) => {
    if (!Object.hasOwn(draft, key)) return []
    const before = String(person[key] ?? '')
    const after = String(draft[key] ?? '').trim()
    return before === after ? [] : [{ key, label, group, before, after }]
  })
}

/** The UI must stay inside My Parish even when staff have a wider projection. */
export function currentMember(state: ChmsState, context: ChmsContext, personId: string) {
  const { household } = portalIdentity(state, context)
  const person = state.collections.people.find(row => row.tenantId === context.tenantId && row.id === personId && row.householdId === household.id)
  if (!person || Array.isArray(household.memberIds) && !household.memberIds.includes(personId)) {
    throw new Error('This person is no longer in your household. Close this draft and refresh My Parish.')
  }
  return person
}

export function correctionPayload(person: ChmsRow, draft: Draft, reason: string, current: ChmsRow) {
  const changes = changesFor(person, draft)
  if (!changes.length) throw new Error('Change at least one detail to request a correction.')
  const blankName = changes.find(row => (row.key === 'firstName' || row.key === 'lastName') && !row.after)
  if (blankName) throw new Error(blankName.label + ' is required.')
  if (!reason.trim()) throw new Error('Tell the parish office why this correction is needed.')
  if (person.id !== current.id || changes.some(row => String(current[row.key] ?? '') !== row.before)) {
    throw new Error('The parish record changed while you were editing. Close this draft and check the latest details.')
  }
  return { personId: person.id, changes: Object.fromEntries(changes.map(row => [row.key, row.after])), reason: reason.trim() }
}

export type PreferenceScope = 'family' | 'profile' | 'messages'

export function privacyPayload(person: ChmsRow, settings: Settings, current: ChmsRow, scope: PreferenceScope = 'family') {
  if (current.status === 'deceased') throw new Error('Communication preferences are unavailable for a departed family member.')
  if (!samePreferences(person, current)) throw new Error(PREFERENCES_CHANGED)
  const {directoryVisible,emailConsent,smsConsent} = savedSettings({...person,...settings})
  return { personId: person.id, scope, expectedPreferenceVersion: preferenceVersion(person),
    ...(scope !== 'messages' && {directoryVisible}), emailConsent, smsConsent }
}

// An untouched choice belongs to the current profile, even if it changed while
// editing. Showing this proposal is not authorization to save it.
export function reviewPreferences(person: ChmsRow, settings: Settings, current: ChmsRow) {
  const before = savedSettings(person)
  const next = savedSettings(current)
  for (const {key} of preferences) if (before[key] !== settings[key]) next[key] = settings[key]
  return next
}

export function dateLabel(date: string) {
  if (!date) return ''
  const value = new Date(date.length === 10 ? date + 'T12:00:00Z' : date)
  if (!Number.isFinite(value.valueOf())) return 'Date unavailable'
  return value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

export function detailLabel(key: string, value: string) {
  return key === 'birthDate' ? dateLabel(value) : value
}
