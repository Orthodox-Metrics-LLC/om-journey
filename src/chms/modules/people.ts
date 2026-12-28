import { checkProfileVersion, correctionFields, correctionOrigin, correctionView, NO_CORRECTION, personalCorrection,
  profileVersion, recordProfileChanges, retireCorrections, reviewableCorrection } from './correction-scope'
import { affectsPreferences, preferenceVersion, PREFERENCES_CHANGED } from './preference-version'
import { currentPerson, listedMember } from './member-scope'
import { inspectMerge, requireApprovedPair } from './merge-review'
import { addWelcomeTask, checkContact, checkFields, checkReview, retireWelcomeTask, updateWelcomeTask } from '../family/welcome'
import { workflowsModule } from './workflows'
import { reviewPeopleImport } from '../family/import-review'
import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_DATE, DEMO_NOW, findRow, makeRow, reference, requireCapability, rows, safeCsv, text, updateRow } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, Collections, DomainModule } from '../core'

export const PERSON_STATUSES = ['active', 'visitor', 'catechumen', 'inactive', 'transferred', 'deceased'] as const
export const RELATIONSHIP_KINDS = ['spouse', 'child', 'guardian', 'extended_family', 'godparent', 'godchild', 'sponsor'] as const
export { IMPORT_FIELDS, type ImportReview } from '../family/import'
const owned: DomainModule['collections'] = ['people', 'households', 'relationships', 'memberships', 'corrections', 'transfers']
const profileFields = ['firstName', 'lastName', 'email', 'phone', 'ecclesiasticalName', 'baptismalName', 'birthDate', 'address', 'photoDataUrl', 'tags', 'customFields', 'status', 'householdId', 'deceasedDate', 'transferParish', 'staffNotes', 'directoryVisible', 'directoryContactVisible', 'emailConsent', 'smsConsent']
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext, capability: string) { if (context.tenantId !== state.tenantId) fail('Parish scope does not match.', 403); requireCapability(context, capability) }
function own(state: ChmsState, context: ChmsContext, person: ChmsRow, personal = false) {
  if (!personal && can(context, 'people.manage')) return
  const actor = findRow(state, 'people', context.personId, context)
  const home = rows(state, 'households', context).find(row => row.id === context.householdId)
  if (!currentPerson(actor) || !listedMember(actor, home) || home?.status !== undefined && home.status !== 'active') {
    fail('Your family identity does not match the parish record.', 403)
  }
  if (!listedMember(person, home) || !currentPerson(person) && person.status !== 'deceased') {
    fail('This record is outside your permitted family scope.', 403)
  }
  assertOwn(context, person.id, person.householdId)
}
function boolean(value: unknown, label: string): boolean { if (typeof value !== 'boolean') fail(`${label} must be true or false.`); return value }
function plain(value: unknown, label: string): Record<string, any> { if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${label} must be a plain object.`); return value as Record<string, any> }
function normal(value: unknown) { return String(value ?? '').trim().toLocaleLowerCase('en-US') }
const adultCutoff = new Date(DEMO_DATE + 'T12:00:00Z')
adultCutoff.setUTCFullYear(adultCutoff.getUTCFullYear() - 18)
const adultBirthDate = adultCutoff.toISOString().slice(0, 10)
// A missing or malformed birth date cannot authorize directory or prospective donor disclosure.
export function confirmedAdult(person: Record<string, any>) {
  if (typeof person.birthDate !== 'string' || !person.birthDate) return false
  try { return businessDate(person.birthDate) <= adultBirthDate } catch { return false }
}
function touch(row: ChmsRow) { row.updatedAt = DEMO_NOW }
export function validatePhoto(value: unknown): string {
  const url = String(value ?? '')
  if (!url) return ''
  if (url.length > 700000) fail('Photo must be at most 512 KiB.')
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (!match || match[2].length % 4 !== 0) fail('Use an uploaded PNG, JPEG or WebP photo, not a remote URL or SVG.')
  let decoded = ''
  try { decoded = atob(match[2]) } catch { fail('Photo encoding is invalid.') }
  if (decoded.length > 524288) fail('Photo must be at most 512 KiB.')
  const bytes = Array.from(decoded.slice(0, 12), char => char.charCodeAt(0))
  const valid = match[1] === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) : match[1] === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : decoded.slice(0, 4) === 'RIFF' && decoded.slice(8, 12) === 'WEBP'
  if (!valid) fail('Photo contents do not match the image format.')
  return url
}
function sanitize(fields: Record<string, any>, allowed = profileFields): Record<string, any> {
  for (const key of Object.keys(fields)) if (!allowed.includes(key)) fail(`Unsupported profile field: ${key}.`)
  const result: Record<string, any> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (['directoryVisible', 'directoryContactVisible', 'emailConsent', 'smsConsent'].includes(key)) result[key] = boolean(value, key)
    else if (key === 'tags') {
      const tags = typeof value === 'string' ? value.split(',').filter(v => v.trim()) : value
      if (!Array.isArray(tags) || tags.length > 20) fail('Use at most 20 tags.')
      result[key] = [...new Set(tags.map(tag => text(tag, 'Tag', true, 60)))]
    } else if (key === 'customFields') {
      const custom = plain(value, 'Custom fields')
      if (Object.keys(custom).length > 20) fail('Use at most 20 custom fields.')
      result[key] = Object.fromEntries(Object.entries(custom).map(([name, v]) => {
        if (!/^[A-Za-z][A-Za-z0-9_ -]{0,59}$/.test(name) || ['constructor', 'prototype', '__proto__'].includes(name) || !['string', 'number', 'boolean'].includes(typeof v) || typeof v === 'number' && !Number.isFinite(v)) fail('Custom fields need safe keys and simple finite values.')
        return [name, typeof v === 'string' ? text(v, 'Custom value', false, 300) : v]
      }))
    } else if (key === 'photoDataUrl') result[key] = validatePhoto(value)
    else if (['birthDate', 'deceasedDate'].includes(key)) { result[key] = value ? businessDate(value, key === 'birthDate' ? 'Birth date' : 'Deceased date') : ''; if (result[key] > DEMO_DATE) fail('A birth or deceased date cannot be after the demo business date.') }
    else if (key === 'status') { if (!PERSON_STATUSES.includes(value)) fail('Choose a valid membership status.'); result[key] = value }
    else {
      const v = text(value, key, ['firstName', 'lastName', 'householdId'].includes(key), key === 'staffNotes' ? 2000 : key === 'address' ? 500 : 160)
      if (key === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail('Enter a valid email address.')
      if (key === 'phone' && v && !/^[\d+().\-\s]{5,40}$/.test(v)) fail('Enter a valid phone number.')
      result[key] = v
    }
  }
  return result
}
function validateStatus(person: Record<string, any>, previous?: ChmsRow) {
  if (!PERSON_STATUSES.includes(person.status)) fail('Choose a valid membership status.')
  if (person.status === 'deceased' && !person.deceasedDate) fail('A deceased date is required for deceased status.')
  if (person.status === 'transferred' && !person.transferParish) fail('Destination parish is required for transferred status.')
  if (previous?.status === 'deceased' && person.status !== 'deceased') fail('Deceased status is final; use a documented correction process outside this demo.')
}
// Historical contact details remain available for permitted corrections.
// A departed profile cannot carry a current consent or listing preference.
const noContact = { directoryVisible:false, directoryContactVisible:false, emailConsent:false, smsConsent:false }
function defaults(fields: Record<string, any>) { return { firstName: '', lastName: '', email: '', phone: '', ecclesiasticalName: '', baptismalName: '', birthDate: '', address: '', photoDataUrl: '', tags: [], customFields: {}, status: 'active', directoryVisible: false, directoryContactVisible: false, emailConsent: false, smsConsent: false, deceasedDate: '', transferParish: '', staffNotes: '', history: [], ...fields, ...(fields.status === 'deceased' ? noContact : {}) } }
function history(state: ChmsState, context: ChmsContext, person: ChmsRow, priorStatus: string, reason: string) {
  person.history = [...(person.history ?? []), { at: DEMO_NOW, from: priorStatus, to: person.status, actorId: context.actorId, reason }]
  addRow(state, 'memberships', { personId: person.id, householdId: person.householdId, status: person.status, previousStatus: priorStatus, effectiveDate: DEMO_DATE, reason, actorId: context.actorId }, 'mem')
  if (person.status === 'transferred' || priorStatus === 'transferred') addRow(state, 'transfers', { personId: person.id, householdId: person.householdId, direction: person.status === 'transferred' ? 'out' : 'return', parish: person.transferParish || 'St. Mark Orthodox Parish', effectiveDate: DEMO_DATE, reason, status: 'recorded' }, 'tr')
}
function insertPerson(state: ChmsState, context: ChmsContext, household: ChmsRow, fields: Record<string, any>) {
  const person = addRow(state, 'people', defaults({ ...fields, householdId: household.id }), 'p')
  household.memberIds = [...(household.memberIds ?? []), person.id]; if (!household.anchorPersonId) household.anchorPersonId = person.id; touch(household)
  history(state, context, person, '', 'Registered in the fictional parish')
  return person
}
function save(state: ChmsState, context: ChmsContext, id: unknown, fields: Record<string, any>, reason: string): ChmsRow {
  const person = reference(state, 'people', id, context)!
  const normalized = sanitize(fields)
  const next = { ...person, ...normalized }
  validateStatus(next, person)
  if (next.status === 'deceased') Object.assign(normalized,noContact)
  if (/^p00[1-9]$/.test(person.id) && next.householdId !== person.householdId) fail('Demo-role family identities must stay in their assigned household.')
  if (normalized.householdId) reference(state, 'households', normalized.householdId, context)
  if (next.householdId !== person.householdId || ['deceased', 'transferred', 'inactive'].includes(next.status)) {
    retireWelcomeTask(state, context, reference(state, 'households', person.householdId, context)!, person.id)
  }
  if (next.householdId !== person.householdId) {
    const oldHousehold = reference(state, 'households', person.householdId, context)!
    const newHousehold = reference(state, 'households', next.householdId, context)!
    oldHousehold.memberIds = oldHousehold.memberIds.filter((member: string) => member !== person.id)
    if (oldHousehold.anchorPersonId === person.id) oldHousehold.anchorPersonId = oldHousehold.memberIds[0] ?? ''
    newHousehold.memberIds = [...new Set([...newHousehold.memberIds, person.id])]; if (!newHousehold.anchorPersonId) newHousehold.anchorPersonId = person.id
    touch(oldHousehold); touch(newHousehold)
  }
  const priorStatus = person.status
  if (affectsPreferences(person, normalized)) normalized.preferenceVersion = preferenceVersion(person) + 1
  recordProfileChanges(state,person,normalized)
  updateRow(state, 'people', person.id, normalized, context)
  if (priorStatus !== person.status) history(state, context, person, priorStatus, reason)
  if (person.status === 'deceased' && priorStatus !== 'deceased') for (const relation of rows(state, 'relationships', context)) if (relation.kind === 'spouse' && relation.status === 'active' && [relation.fromPersonId, relation.toPersonId].includes(person.id)) { relation.status = 'inactive'; relation.endedDate = person.deceasedDate; relation.endReason = reason; touch(relation) }
  return person
}
function relationship(state: ChmsState, context: ChmsContext, fromId: unknown, toId: unknown, kindValue: unknown) {
  const from = reference(state, 'people', fromId, context)!, to = reference(state, 'people', toId, context)!
  own(state, context, from); own(state, context, to)
  if (!RELATIONSHIP_KINDS.includes(kindValue as any)) fail('Choose a supported family relationship.')
  if (from.id === to.id) fail('A person cannot have a relationship with themselves.')
  let kind = String(kindValue), a = from.id, b = to.id
  if (kind === 'godchild') { kind = 'godparent'; a = to.id; b = from.id }
  if (['spouse', 'extended_family'].includes(kind) && a > b) [a, b] = [b, a]
  const existing = rows(state, 'relationships', context)
  if (existing.some(row => row.fromPersonId === a && row.toPersonId === b && row.kind === kind)) fail('This relationship already exists.', 409)
  if (kind === 'spouse') {
    // Keep dates optional during family intake. A recorded minor cannot be assigned a spouse.
    if ([from, to].some(person => person.status === 'deceased' || (person.birthDate && !confirmedAdult(person)))) fail('New spouse relationships require two living adults.')
    if (existing.some(row => row.kind === 'spouse' && row.status === 'active' && [a, b].some(id => [row.fromPersonId, row.toPersonId].includes(id)))) fail('An active spouse relationship already exists; review the family record first.', 409)
  }
  const older = a === from.id ? from : to, younger = b === to.id ? to : from
  if (['child', 'guardian', 'godparent', 'sponsor'].includes(kind) && older.birthDate && younger.birthDate && older.birthDate >= younger.birthDate) fail('The parent, guardian, godparent or sponsor must be older than the related person.')
  return addRow(state, 'relationships', { fromPersonId: a, toPersonId: b, kind, status: 'active' }, 'rel')
}
function seed(): Partial<Collections> {
  const people: ChmsRow[] = [], households: ChmsRow[] = [], relationships: ChmsRow[] = [], memberships: ChmsRow[] = [], transfers: ChmsRow[] = []
  const firstNames = ['Alexis', 'Mira', 'Nicholas', 'Helen', 'Theodore', 'Anna', 'Gabriel', 'Sophia', 'Peter', 'Marina', 'Daniel', 'Irene', 'Matthew', 'Vera', 'Simon', 'Lydia', 'Andrew', 'Nadia', 'Thomas', 'Clara']
  const surnames = ['Alder', 'Brook', 'Cedar', 'Dale', 'Elm', 'Field', 'Grove', 'Hill', 'Iris', 'Juniper', 'Lake', 'Maple', 'North', 'Oak', 'Pine', 'Reed', 'Stone', 'Vale', 'Willow', 'Wood']
  const pid = (n: number) => `p${String(n).padStart(3, '0')}`, hid = (n: number) => `h${String(n).padStart(3, '0')}`
  for (let n = 1; n <= 120; n++) households.push(makeRow(hid(n), { name: `${surnames[(n - 1) % 20]} ${String(n).padStart(3, '0')} household`, anchorPersonId: pid(n), memberIds: [pid(n), pid(n + 120), ...(n <= 60 ? [pid(n + 240)] : [])], address: `${100 + n} Fictional Parish Lane, Demo City`, status: 'active', registrationDate: '2025-11-01' }))
  for (let n = 1; n <= 300; n++) {
    const family = n <= 120 ? n : n <= 240 ? n - 120 : n - 240
    const child = n > 240
    const status = n <= 9 || child ? 'active' : n % 43 === 0 ? 'deceased' : n % 37 === 0 ? 'transferred' : n % 17 === 0 ? 'catechumen' : n % 13 === 0 ? 'visitor' : n % 19 === 0 ? 'inactive' : 'active'
    const person = makeRow(pid(n), defaults({ firstName: firstNames[(n - 1 + (n > 120 ? 3 : 0)) % 20], lastName: `${surnames[(family - 1) % 20]}${String(family).padStart(3, '0')}`, householdId: hid(family), email: child ? '' : `fictional.person${n}@example.invalid`, phone: child ? '' : `202-555-${String(100 + n).padStart(4, '0')}`, ecclesiasticalName: firstNames[(n + 3) % 20], baptismalName: firstNames[(n + 3) % 20], birthDate: `${child ? 2012 + n % 8 : 1968 + n % 25}-${String(n % 12 + 1).padStart(2, '0')}-10`, address: households[family - 1].address, status, directoryVisible: !child && status === 'active' && n % 4 !== 0, directoryContactVisible: n % 3 === 0, emailConsent: !child && n % 5 !== 0, smsConsent: !child && n % 4 === 0, tags: [child ? 'Sunday school' : n % 2 ? 'Parish family' : 'Volunteer'], customFields: { preferredLanguage: n % 3 ? 'English' : 'Greek' }, deceasedDate: status === 'deceased' ? (n === 43 ? '2026-10-02' : n === 86 ? '2026-10-30' : '2026-08-12') : '', transferParish: status === 'transferred' ? 'Fictional Holy Wisdom Parish' : '', staffNotes: 'Fictional registration record; not pastoral-care data.', history: [{ at: '2025-11-01T15:00:00Z', from: '', to: status, reason: 'Demo registration' }] }))
    people.push(person)
    memberships.push(makeRow(`mem${String(n).padStart(3, '0')}`, { personId: person.id, householdId: person.householdId, status, previousStatus: '', effectiveDate: '2025-11-01', reason: 'Demo registration' }))
    if (status === 'transferred') transfers.push(makeRow(`tr${String(n).padStart(3, '0')}`, { personId: person.id, householdId: person.householdId, direction: 'out', parish: person.transferParish, effectiveDate: '2026-05-01', status: 'recorded', reason: 'Fictional transfer' }))
  }
  const rel = (from: number, to: number, kind: string) => relationships.push(makeRow(`rel${String(relationships.length + 1).padStart(4, '0')}`, { fromPersonId: pid(from), toPersonId: pid(to), kind, status: kind === 'spouse' && [people[from - 1].status, people[to - 1].status].includes('deceased') ? 'inactive' : 'active' }))
  for (let n = 1; n <= 120; n++) rel(n, n + 120, 'spouse')
  for (let n = 1; n <= 60; n++) { rel(n, n + 240, 'child'); rel(n + 120, n + 240, 'child') }
  for (let n = 1; n <= 10; n++) { rel(n + 60, n + 240, 'guardian'); rel(n + 70, n + 240, 'godparent'); rel(n + 80, n + 240, 'sponsor'); rel(n, n + 60, 'extended_family') }
  return { people, households, relationships, memberships, transfers, corrections: [] }
}
function validateImportPerson(input: Record<string, string>) {
  const fields = sanitize({
    ...input,
    firstName: text(input.firstName, 'First name', true, 160),
    lastName: text(input.lastName, 'Last name', true, 160),
    status: input.status?.toLowerCase() || 'active',
    tags: input.tags?.replace(/;/g, ',') || '',
  })
  validateStatus(fields)
  if (fields.phone && fields.phone.replace(/\D/g, '').length < 7) fail('Enter a phone number with at least seven digits.')
  if (fields.birthDate && fields.deceasedDate && fields.birthDate > fields.deceasedDate) fail('The deceased date cannot precede the birth date.')
  if (fields.status !== 'deceased' && fields.deceasedDate) fail('A deceased date requires deceased status.')
  if (fields.status !== 'transferred' && fields.transferParish) fail('A destination parish requires transferred status.')
  return fields
}
function rewriteReferences(value: any, sourceId: string, targetId: string, key = ''): number {
  if (key === 'customFields' || key === 'data') return 0
  let count = 0
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (/personIds$|^memberIds$|^participantIds$/i.test(key) && value[i] === sourceId) { value[i] = targetId; count++ }
      else if (typeof value[i] === 'object' && value[i]) count += rewriteReferences(value[i], sourceId, targetId)
    }
  } else if (value && typeof value === 'object') {
    for (const field of Object.keys(value)) {
      if ((/personId$/i.test(field) || field === 'audienceId' && value.audienceKind === 'person') && value[field] === sourceId) { value[field] = targetId; count++ }
      else if (value[field] && typeof value[field] === 'object') count += rewriteReferences(value[field], sourceId, targetId, field)
    }
  }
  return count
}
function pick(row: ChmsRow, keys: string[]): ChmsRow { return Object.fromEntries(['id', 'tenantId', 'createdAt', 'updatedAt', ...keys].filter(key => Object.hasOwn(row, key)).map(key => [key, structuredClone(row[key])])) as ChmsRow }
export function peopleProjection(state: ChmsState, context: ChmsContext): Partial<Collections> {
  if (state.tenantId !== context.tenantId) fail('Parish scope does not match.', 403)
  const corrections = rows(state,'corrections',context).flatMap(row => correctionView(state,context,row) ?? [])
  if (can(context, 'people.read')) return Object.fromEntries(owned.map(name =>
    [name, name === 'corrections' ? corrections : structuredClone(rows(state,name,context))])) as Partial<Collections>
  const actor = rows(state, 'people', context).find(person => person.id === context.personId)
  const home = rows(state, 'households', context).find(row => row.id === context.householdId)
  const familyId = currentPerson(actor) && listedMember(actor, home) && (home?.status === undefined || home.status === 'active') ? context.householdId : ''
  // Keep a person's own profile and family memorial history. Neither a stale
  // person-side link nor a stale ID left on a roster grants family access.
  const family = new Set(rows(state, 'people', context).filter(person => person.id === context.personId ||
    familyId && listedMember(person, home) && (currentPerson(person) || person.status === 'deceased')).map(person => person.id))
  const donors = new Set<string>()
  if (context.role === 'treasurer') for (const name of ['contributions', 'pledges', 'recurringGifts'] as const) for (const row of rows(state, name, context)) if (row.personId) donors.add(row.personId)
  const people = rows(state, 'people', context).flatMap(person => {
    if (family.has(person.id)) return [{ ...pick(person, [...profileFields.filter(key => key !== 'staffNotes'), 'preferenceVersion', 'profileVersion']), projection: 'family' }]
    if (donors.has(person.id) || context.role === 'treasurer' && confirmedAdult(person) && ['active', 'visitor', 'catechumen'].includes(person.status)) return [{ ...pick(person, ['firstName', 'lastName', 'email', 'phone', 'householdId']), projection: 'donor_contact' }]
    if (can(context, 'people.directory') && person.directoryVisible === true && confirmedAdult(person) && person.status === 'active') return [{ ...pick(person, ['firstName', 'lastName', 'ecclesiasticalName', ...(person.directoryContactVisible === true ? ['email', 'phone'] : [])]), projection: 'directory' }]
    return []
  })
  const households = rows(state, 'households', context).filter(row => row.id === familyId || context.role === 'treasurer').map(row => {
    if (row.id !== familyId) return { ...pick(row, ['name']), projection: 'donor_household' }
    const record = pick(row, ['name', 'anchorPersonId', 'memberIds', 'address', 'status', 'registrationDate'])
    record.memberIds = record.memberIds.filter((id: string) => family.has(id))
    if (!family.has(record.anchorPersonId)) delete record.anchorPersonId
    return record
  })
  // A new household does not inherit the previous home's membership or transfer history.
  const familyHistory = (row: ChmsRow) => family.has(row.personId) && row.householdId === familyId
  return { people, households, relationships: rows(state, 'relationships', context).filter(row => family.has(row.fromPersonId) && family.has(row.toPersonId)).map(row => pick(row, ['fromPersonId', 'toPersonId', 'kind', 'status'])), memberships: rows(state, 'memberships', context).filter(familyHistory).map(row => pick(row, ['personId', 'householdId', 'status', 'previousStatus', 'effectiveDate'])), transfers: rows(state, 'transfers', context).filter(familyHistory).map(row => pick(row, ['personId', 'householdId', 'direction', 'parish', 'effectiveDate', 'status'])), corrections }
}
export function exportPeople(people: ChmsRow[]): string {
  const keys = ['id', 'firstName', 'lastName', 'ecclesiasticalName', 'email', 'phone', 'householdId', 'status', 'birthDate', 'address', 'tags', 'directoryVisible', 'emailConsent', 'smsConsent']
  const visibleKeys = keys.filter(key => people.some(person => Object.hasOwn(person, key)) || ['id', 'firstName', 'lastName'].includes(key))
  return safeCsv([visibleKeys, ...people.map(person => visibleKeys.map(key => Array.isArray(person[key]) ? person[key].join('; ') : person[key] ?? ''))])
}
export function parsePeopleCsv(input: string): Record<string, string>[] {
  if (input.length > 2000000) fail('CSV must be at most 2 MB.')
  const matrix: string[][] = []; let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (ch === '"') { if (quoted && input[i + 1] === '"') { cell += '"'; i++ } else if (!quoted && cell) fail('Invalid quote in CSV field.'); else quoted = !quoted }
    else if (ch === ',' && !quoted) { row.push(cell); cell = '' }
    else if ((ch === '\n' || ch === '\r') && !quoted) { if (ch === '\r' && input[i + 1] === '\n') i++; row.push(cell); if (row.some(value => value.trim())) matrix.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (quoted) fail('CSV contains an unclosed quoted field.')
  row.push(cell); if (row.some(value => value.trim())) matrix.push(row)
  const headers = matrix.shift()?.map(value => value.replace(/^\uFEFF/, '').trim()) ?? []
  if (!headers.length || headers.some(value => !value) || new Set(headers).size !== headers.length) fail('CSV needs unique, nonempty column headers.')
  return matrix.map((values, index) => { if (values.length !== headers.length) fail(`CSV row ${index + 2} has the wrong number of columns.`); return Object.fromEntries(headers.map((header, i) => [header, values[i]])) })
}
function familyMembers(members: unknown) {
  const additions = members === undefined ? [] : members
  if (!Array.isArray(additions) || additions.length > 20) fail('Use at most 20 additional family members.')
  const normalized = additions.map((value: unknown) => { const { kind, ...data } = plain(value, 'Family member'); if (!['spouse', 'child', 'extended_family'].includes(kind)) fail('Family registration members must be spouse, child or extended family.'); const member = sanitize(data); if (!member.firstName || !member.lastName) fail('Every family member needs first and last names.'); validateStatus(defaults(member)); if (member.householdId) fail('Registered members must join the new household.'); return { fields: member, kind } })
  if (normalized.filter(member => member.kind === 'spouse').length > 1) fail('Register at most one spouse.')
  return normalized
}
function insertMembers(state: ChmsState, context: ChmsContext, household: ChmsRow, person: ChmsRow, members: ReturnType<typeof familyMembers>) {
  return members.map(member => {
    const added = insertPerson(state, context, household, member.fields)
    relationship(state, context, person.id, added.id, member.kind)
    return added.id
  })
}

function checkPreferenceVersion(person: ChmsRow, expected: unknown, replay = false) {
  if (typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 0 ||
      expected + Number(replay) !== preferenceVersion(person)) fail(PREFERENCES_CHANGED, 409)
}

function preferences(state: ChmsState, context: ChmsContext, payload: Record<string, any>, replay: boolean) {
  scope(state, context, 'portal.self')
  const person = reference(state, 'people', payload.personId, context)!
  const personal = payload.scope === 'family' || payload.scope === 'messages'
  own(state, context, person, personal)
  if (payload.scope === 'messages' && person.id !== context.personId) fail('Choose your own message preferences.', 403)
  if (person.status === 'deceased') fail('Communication preferences are unavailable for a departed family member.', 409)
  if (payload.scope !== undefined && !personal && payload.scope !== 'profile') fail('Choose a valid preference view.')
  const fields = {
    ...(payload.scope !== 'messages' && {directoryVisible: boolean(payload.directoryVisible, 'Directory visibility')}),
    emailConsent: boolean(payload.emailConsent, 'Email consent'),
    smsConsent: boolean(payload.smsConsent, 'SMS consent'),
  }
  const allowed = ['personId','scope','expectedPreferenceVersion',...Object.keys(fields)]
  if (Object.keys(payload).some(key => !allowed.includes(key))) fail('Only the preferences shown in this view may be saved.')
  checkPreferenceVersion(person, payload.expectedPreferenceVersion, replay)
  if (!replay) updateRow(state, 'people', person.id, { ...fields, preferenceVersion: preferenceVersion(person) + 1 }, context)
  // No previous contact, name or values need to be copied into audit or receipts.
  return { message: payload.scope === 'messages' ? 'Communication preferences saved.' : 'Directory and communication preferences saved.', ids: [person.id] }
}

export const peopleModule: DomainModule = {
  id: 'people', collections: owned, seed, project: peopleProjection,
  commands: {
    'people.createFamily': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage')
      const householdName = text(payload.householdName, 'Household name', true, 160)
      const { householdName: _name, members, welcomeTask, reviewedMatchIds, ...input } = payload
      const fields = sanitize(input); if (!fields.firstName || !fields.lastName) fail('First and last names are required.'); validateStatus(defaults(fields))
      if (fields.householdId) fail('New-family registration cannot use an existing household ID.')
      const normalized = familyMembers(members)
      checkReview(state, context, [fields, ...normalized.map(member => member.fields)], reviewedMatchIds)
      const household = addRow(state, 'households', { name: householdName, anchorPersonId: '', memberIds: [], address: fields.address ?? '', status: 'active', registrationDate: DEMO_DATE }, 'h')
      const person = insertPerson(state, context, household, fields)
      const ids = [household.id, person.id, ...insertMembers(state, context, household, person, normalized)]
      if (welcomeTask !== undefined) addWelcomeTask(state, context, household, person, welcomeTask)
      return { message: welcomeTask ? 'Family registered and welcome task scheduled.' : 'Family registered. No authentication account was created.', record: person, ids }
    } },
    'people.welcomeHousehold': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage')
      checkFields(payload, ['personId', 'householdId', 'members', 'reviewedMatchIds', 'welcomeTask', 'submissionId', 'completionNotes', 'expectedHistoryLength'])
      if (!payload.submissionId && 'expectedHistoryLength' in payload) fail('Choose an intake request for the history check.')
      const person = reference(state, 'people', payload.personId, context)!
      const household = reference(state, 'households', payload.householdId, context)!
      checkContact(person, household)
      const members = familyMembers(payload.members)
      if (!members.length && payload.welcomeTask === undefined && !payload.submissionId) fail('Add a member or a welcome task first.')
      checkReview(state, context, members.map(member => member.fields), payload.reviewedMatchIds)
      const ids = [household.id, person.id, ...insertMembers(state, context, household, person, members)]
      if (payload.welcomeTask !== undefined) addWelcomeTask(state, context, household, person, payload.welcomeTask)
      if (payload.submissionId) {
        const intake = reference(state, 'submissions', payload.submissionId, context)!
        if (intake.formType !== 'new-member' || intake.personId !== person.id || intake.householdId !== household.id) fail('Choose the household and person named on the family request.', 409)
        // Reuse all workflow guards, history and notification handling within this atomic command.
        const closed = workflowsModule.commands['workflows.complete'].run(state, context, {
          id: intake.id, relatedRecordId: person.id, notes: payload.completionNotes, expectedHistoryLength: payload.expectedHistoryLength,
        })
        ids.push(...(closed.ids ?? []))
      }
      return { message: payload.submissionId ? 'Family linked and registration request completed.' : 'Household updated. Existing profiles and contact preferences are unchanged.', ids, record: person }
    } },
    'people.updateWelcomeTask': { capability: 'people.manage', run: updateWelcomeTask },
    'people.addPerson': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage')
      const { householdId, relatedPersonId, relationshipKind, ...input } = payload
      const household = reference(state, 'households', householdId, context)!, fields = sanitize(input)
      if (!fields.firstName || !fields.lastName) fail('First and last names are required.'); validateStatus(defaults(fields))
      if (relatedPersonId) reference(state, 'people', relatedPersonId, context)
      const person = insertPerson(state, context, household, fields)
      if (relatedPersonId) relationship(state, context, relatedPersonId, person.id, relationshipKind)
      return { message: 'Person added to the household.', record: person, ids: [person.id, household.id] }
    } },
    'people.savePerson': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage'); requireCapability(context, 'people.manage')
      const { id, reason: reasonValue, expectedPreferenceVersion, expectedProfileVersion, ...fields } = payload
      if (Object.hasOwn(payload,'expectedProfileVersion')) checkProfileVersion(reference(state,'people',id,context)!,payload)
      if (Object.hasOwn(payload, 'expectedPreferenceVersion')) {
        checkPreferenceVersion(reference(state, 'people', id, context)!, expectedPreferenceVersion)
      }
      const reason = text(reasonValue, 'Change reason', false, 500) || 'Staff profile update'
      const person = save(state, context, id, fields, reason)
      return { message: 'Person profile saved.', record: person }
    } },
    'people.addRelationship': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self')
      const record = relationship(state, context, payload.fromPersonId, payload.toPersonId, payload.kind)
      return { message: 'Family relationship added.', record }
    } },
    'people.endRelationship': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage')
      const record = reference(state, 'relationships', payload.id, context)!
      reference(state, 'people', record.fromPersonId, context); reference(state, 'people', record.toPersonId, context)
      if (record.status !== 'active') fail('This relationship is already inactive.', 409)
      const reason = text(payload.reason, 'Relationship change reason', true, 500)
      updateRow(state, 'relationships', record.id, { status: 'inactive', endedDate: DEMO_DATE, endReason: reason, endedBy: context.actorId }, context)
      return { message: 'Relationship ended; historical reference retained.', record }
    } },
    'people.import': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage')
      const { review, entries, counts } = reviewPeopleImport(payload, peopleProjection(state, context), validateImportPerson)
      if (payload.reviewOnly === true) return { message: 'Import reviewed. No people were created.', review, reviewedRevision: state.revision, ...counts }
      if (counts.duplicateCount || counts.errorCount) fail('Import not committed. Resolve every invalid row and duplicate in review first.', 409)
      const households = new Map<typeof entries[number]['home'], ChmsRow>()
      const ids: string[] = []
      for (const { fields, home } of entries) {
        let household = households.get(home)
        if (!household) {
          household = home.existing ? reference(state, 'households', home.existing.id, context)! : addRow(state, 'households', {
            name: home.name, anchorPersonId: '', memberIds: [], address: home.address, status: 'active', registrationDate: DEMO_DATE,
          }, 'h')
          households.set(home, household)
        }
        ids.push(insertPerson(state, context, household, fields).id)
      }
      return { message: ids.length + ' people imported after duplicate validation.', ids, ...counts }
    } },
    'people.merge': { capability: 'people.manage', run(state, context, payload) {
      const { review, source, target, sourceHousehold, targetHousehold } = inspectMerge(state, context, payload, confirmedAdult)
      const reason = text(payload.reason, 'Merge approval reason', true, 500)
      requireApprovedPair(review, Object.hasOwn(payload, 'expectedRevision') ? payload.expectedRevision : state.revision)
      if (sourceHousehold.id !== targetHousehold.id || ['deceased', 'transferred', 'inactive'].includes(target.status)) {
        retireWelcomeTask(state, context, sourceHousehold, source.id)
      }
      const affected = new Set(rows(state, 'relationships', context).filter(row =>
        row.fromPersonId === source.id || row.toPersonId === source.id))
      retireCorrections(state,source.id)
      let rewritten = 0
      for (const collection of Object.values(state.collections)) for (const row of collection) if (row.tenantId === context.tenantId) {
        const count = rewriteReferences(row, source.id, target.id)
        rewritten += count
        if (count) touch(row)
      }
      targetHousehold.memberIds = [...new Set(targetHousehold.memberIds)]
      if (sourceHousehold !== targetHousehold) {
        sourceHousehold.memberIds = sourceHousehold.memberIds.filter((id: string) => id !== target.id)
        if (sourceHousehold.anchorPersonId === target.id) sourceHousehold.anchorPersonId = sourceHousehold.memberIds[0] ?? ''
      }
      // Preserve existing target relationship IDs when the same active
      // relationship was on both profiles. Do not alter unrelated families.
      const key = (row: ChmsRow) => [row.fromPersonId, row.toPersonId, row.kind].join('|')
      const seen = new Set(rows(state, 'relationships', context).filter(row => !affected.has(row)).map(key))
      state.collections.relationships = state.collections.relationships.filter(row => {
        if (!affected.has(row)) return true
        if (row.fromPersonId === row.toPersonId) return false
        if (['spouse', 'extended_family'].includes(row.kind) && row.fromPersonId > row.toPersonId) [row.fromPersonId, row.toPersonId] = [row.toPersonId, row.fromPersonId]
        const identity = key(row)
        if (seen.has(identity)) return false
        seen.add(identity)
        return true
      })
      target.tags = [...(target.tags ?? []), ...review.addedTags]
      target.history = [...(target.history ?? []), { at: DEMO_NOW, action: 'approved_merge', mergedFromId: source.id, sourceName: `${source.firstName} ${source.lastName}`, actorId: context.actorId, reason }]
      // Keep target contact fields and consent; merging never silently broadens consent.
      target.preferenceVersion = preferenceVersion(target) + 1
      touch(target); touch(sourceHousehold); touch(targetHousehold)
      state.collections.people = state.collections.people.filter(person => person.id !== source.id || person.tenantId !== context.tenantId)
      return { message: `Approved merge completed; ${rewritten} person references rewritten. Target profile and consent retained.`, record: target, ids: [source.id, target.id], rewrittenReferences: rewritten }
    } },
    'people.requestCorrection': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self')
      const person = reference(state,'people',payload.personId,context)!
      const origin = correctionOrigin(state,context,person,payload.scope === 'family')
      checkProfileVersion(person,payload)
      const changes = sanitize(plain(payload.changes, 'Requested changes'), correctionFields)
      if (!Object.keys(changes).length) fail('Provide at least one correction.')
      const reason = text(payload.reason, 'Correction reason', true, 500)
      const before = Object.fromEntries(Object.keys(changes).map(key => [key,person[key] ?? '']))
      const record = addRow(state,'corrections',{...origin, changes, before, reason, status:'pending',profileVersion:profileVersion(person)},'cor')
      return {message:'Correction sent to the parish office for review.',record:pick(record,['personId','changes','reason','status','requestedBy'])}
    }, replay(state,context,payload,previous) {
      scope(state,context,'portal.self')
      const row = reference(state,'corrections',previous.record?.id,context)!
      const view = correctionView(state,context,row)
      if (!view || view.restricted || view.requestedBy !== context.actorId || view.requesterPersonId !== context.personId ||
          view.personId !== payload.personId || !view.personal && (!view.officeOnly || payload.scope === 'family')) fail(NO_CORRECTION,403)
      return {message:'Correction already submitted.',record:pick(view,['personId','changes','reason','status','requestedBy'])}
    } },
    'people.reviewCorrection': { capability: 'people.manage', run(state, context, payload) {
      scope(state,context,'people.manage')
      const row = reference(state,'corrections',payload.id,context)!
      const view = reviewableCorrection(state,context,row)
      if (row.status !== 'pending') fail('This correction has already been reviewed.',409)
      if (!['approve','reject'].includes(payload.decision)) fail('Choose approve or reject.')
      const approve = payload.decision === 'approve'
      if (view.restricted && (approve || payload.closeRestricted !== true) || !view.restricted && payload.closeRestricted === true)
        fail('The household changed. Reopen this correction to check the available options.',409)
      const reason = view.restricted ? 'Closed after a change in access.' : text(payload.reason,'Review reason',true,500)
      if (!view.restricted) {
        const person = reference(state,'people',row.personId,context)!
        checkProfileVersion(person,payload)
        if (approve) {
          if (view.stale) fail('The profile changed since this request. Ask for a fresh correction.',409)
          save(state,context,person.id,sanitize(row.changes,correctionFields),reason)
        }
      }
      updateRow(state,'corrections',row.id,{status:approve ? 'approved' : 'rejected',reviewedBy:context.actorId,
        reviewerPersonId:context.personId,reviewedAt:DEMO_NOW,reviewReason:reason,responseUnread:!view.restricted && !view.officeOnly},context)
      const record = reviewableCorrection(state,context,row)
      return {message:record.restricted ? 'Correction closed.' : 'Correction ' + record.status + '.',record,
        ids:record.restricted ? [record.id] : [record.id,record.personId]}
    }, replay(state,context,payload) {
      scope(state,context,'people.manage')
      const row = reference(state,'corrections',payload.id,context)!
      const record = reviewableCorrection(state,context,row)
      if (row.reviewedBy !== context.actorId || row.reviewerPersonId !== undefined && row.reviewerPersonId !== context.personId ||
          row.status !== (payload.decision === 'approve' ? 'approved' : 'rejected') ||
          record.restricted && payload.closeRestricted !== true) fail(NO_CORRECTION,403)
      return {message:'This correction was already reviewed.',record,ids:record.restricted ? [record.id] : [record.id,record.personId]}
    } },
    'people.readCorrection': { capability:'portal.self', run(state,context,payload) {
      scope(state,context,'portal.self')
      const row = reference(state,'corrections',payload.id,context)!
      const view = personalCorrection(state,context,row)
      if (!view.reviewedAt || !['approved','rejected'].includes(view.status)) fail(NO_CORRECTION,403)
      updateRow(state,'corrections',row.id,{responseUnread:false},context)
      return {message:'Update marked as read.',ids:[row.id]}
    }, replay(state,context,payload) {
      scope(state,context,'portal.self')
      const row = personalCorrection(state,context,reference(state,'corrections',payload.id,context)!)
      if (row.responseUnread !== false || !row.reviewedAt) fail(NO_CORRECTION,403)
      return {message:'Update marked as read.',ids:[row.id]}
    } },
    'people.preferences': {
      capability: 'portal.self',
      run: (state, context, payload) => preferences(state, context, payload, false),
      replay: (state, context, payload) => preferences(state, context, payload, true),
    },
  },
}
