import { addWelcomeTask, checkContact, checkFields, checkReview, retireWelcomeTask, updateWelcomeTask } from '../family/welcome'
import { workflowsModule } from './workflows'
import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_DATE, DEMO_NOW, findRow, makeRow, reference, requireCapability, rows, safeCsv, text, updateRow } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, Collections, DomainModule } from '../core'

export const PERSON_STATUSES = ['active', 'visitor', 'catechumen', 'inactive', 'transferred', 'deceased'] as const
export const RELATIONSHIP_KINDS = ['spouse', 'child', 'guardian', 'extended_family', 'godparent', 'godchild', 'sponsor'] as const
export const IMPORT_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'householdName', 'householdId', 'ecclesiasticalName', 'baptismalName', 'birthDate', 'status', 'deceasedDate', 'transferParish', 'address', 'tags'] as const
const owned: DomainModule['collections'] = ['people', 'households', 'relationships', 'memberships', 'corrections', 'transfers']
const profileFields = ['firstName', 'lastName', 'email', 'phone', 'ecclesiasticalName', 'baptismalName', 'birthDate', 'address', 'photoDataUrl', 'tags', 'customFields', 'status', 'householdId', 'deceasedDate', 'transferParish', 'staffNotes', 'directoryVisible', 'directoryContactVisible', 'emailConsent', 'smsConsent']
const correctionFields = ['firstName', 'lastName', 'email', 'phone', 'ecclesiasticalName', 'baptismalName', 'birthDate', 'address', 'photoDataUrl']
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext, capability: string) { if (context.tenantId !== state.tenantId) fail('Parish scope does not match.', 403); requireCapability(context, capability) }
function own(state: ChmsState, context: ChmsContext, person: ChmsRow) {
  if (can(context, 'people.manage')) return
  const actor = findRow(state, 'people', context.personId, context)
  if (actor.householdId !== context.householdId) fail('Your family identity does not match the parish record.', 403)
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
function defaults(fields: Record<string, any>) { return { firstName: '', lastName: '', email: '', phone: '', ecclesiasticalName: '', baptismalName: '', birthDate: '', address: '', photoDataUrl: '', tags: [], customFields: {}, status: 'active', directoryVisible: false, directoryContactVisible: false, emailConsent: false, smsConsent: false, deceasedDate: '', transferParish: '', staffNotes: '', history: [], ...fields } }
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
export interface ImportReview { index: number; status: 'ready' | 'duplicate' | 'invalid'; candidateIds: string[]; normalized?: Record<string, any>; error?: string }
function reviewImport(state: ChmsState, context: ChmsContext, payload: Record<string, any>): ImportReview[] {
  if (!Array.isArray(payload.rows) || !payload.rows.length || payload.rows.length > 500) fail('Import between 1 and 500 rows at a time.')
  const mapping = payload.mapping ? plain(payload.mapping, 'Column mapping') : {}
  for (const [key, column] of Object.entries(mapping)) { if (!(IMPORT_FIELDS as readonly string[]).includes(key)) fail(`Unsupported import field: ${key}.`); if (column !== '') text(column, 'Column name', true, 160) }
  const candidates: Record<string, any>[] = rows(state, 'people', context).map(person => ({ ...person }))
  return payload.rows.map((input: unknown, index: number) => {
    try {
      const source = plain(input, `Row ${index + 1}`), mapped: Record<string, any> = {}
      for (const key of IMPORT_FIELDS) { const column = mapping[key] ?? key; if (column !== '' && Object.hasOwn(source, column) && source[column] !== '') mapped[key] = source[column] }
      const householdName = text(mapped.householdName, 'Household name', false, 160); delete mapped.householdName
      const person = sanitize({ firstName: mapped.firstName, lastName: mapped.lastName, ...mapped, status: mapped.status || 'active' })
      validateStatus(person)
      if (person.householdId) reference(state, 'households', person.householdId, context)
      const duplicates = candidates.filter(other => person.email && normal(person.email) === normal(other.email) || normal(person.firstName) === normal(other.firstName) && normal(person.lastName) === normal(other.lastName) && (!person.birthDate || !other.birthDate || person.birthDate === other.birthDate))
      candidates.push({ ...person, id: `import-row-${index + 1}` })
      return { index, status: duplicates.length ? 'duplicate' : 'ready', candidateIds: duplicates.map(row => row.id), normalized: { ...person, householdName: householdName || `${person.lastName} household` } } as ImportReview
    } catch (error) { return { index, status: 'invalid', candidateIds: [], error: error instanceof Error ? error.message : 'Invalid row.' } as ImportReview }
  })
}
// Only explicit person-reference keys are rewritten; notes and unrelated IDs are never substituted.
function rewriteReferences(value: any, sourceId: string, targetId: string, key = ''): number {
  if (key === 'customFields') return 0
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
  if (can(context, 'people.read')) return Object.fromEntries(owned.map(name => [name, structuredClone(rows(state, name, context))])) as Partial<Collections>
  const actor = rows(state, 'people', context).find(person => person.id === context.personId)
  const familyId = actor?.householdId === context.householdId ? context.householdId : ''
  const family = new Set(rows(state, 'people', context).filter(person => person.id === context.personId || familyId && person.householdId === familyId).map(person => person.id))
  const donors = new Set<string>()
  if (context.role === 'treasurer') for (const name of ['contributions', 'pledges', 'recurringGifts'] as const) for (const row of rows(state, name, context)) if (row.personId) donors.add(row.personId)
  const people = rows(state, 'people', context).flatMap(person => {
    if (family.has(person.id)) return [{ ...pick(person, profileFields.filter(key => !['staffNotes'].includes(key))), projection: 'family' }]
    if (donors.has(person.id) || context.role === 'treasurer' && confirmedAdult(person) && ['active', 'visitor', 'catechumen'].includes(person.status)) return [{ ...pick(person, ['firstName', 'lastName', 'email', 'phone', 'householdId']), projection: 'donor_contact' }]
    if (can(context, 'people.directory') && person.directoryVisible === true && confirmedAdult(person) && person.status === 'active') return [{ ...pick(person, ['firstName', 'lastName', 'ecclesiasticalName', ...(person.directoryContactVisible === true ? ['email', 'phone'] : [])]), projection: 'directory' }]
    return []
  })
  const households = rows(state, 'households', context).filter(row => row.id === familyId || context.role === 'treasurer').map(row => row.id === familyId ? pick(row, ['name', 'anchorPersonId', 'memberIds', 'address', 'status', 'registrationDate']) : { ...pick(row, ['name']), projection: 'donor_household' })
  return { people, households, relationships: rows(state, 'relationships', context).filter(row => family.has(row.fromPersonId) && family.has(row.toPersonId)).map(row => pick(row, ['fromPersonId', 'toPersonId', 'kind', 'status'])), memberships: rows(state, 'memberships', context).filter(row => family.has(row.personId)).map(row => pick(row, ['personId', 'householdId', 'status', 'previousStatus', 'effectiveDate'])), transfers: rows(state, 'transfers', context).filter(row => family.has(row.personId)).map(row => pick(row, ['personId', 'householdId', 'direction', 'parish', 'effectiveDate', 'status'])), corrections: rows(state, 'corrections', context).filter(row => row.requestedBy === context.actorId && row.householdId === familyId && family.has(row.personId)).map(row => pick(row, ['personId', 'changes', 'reason', 'status', 'requestedBy', 'reviewReason', 'reviewedAt'])) }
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
      checkFields(payload, ['personId', 'householdId', 'members', 'reviewedMatchIds', 'welcomeTask', 'submissionId', 'completionNotes'])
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
          id: intake.id, relatedRecordId: person.id, notes: payload.completionNotes,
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
      const { id, reason: reasonValue, ...fields } = payload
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
      scope(state, context, 'people.manage'); requireCapability(context, 'people.manage')
      const review = reviewImport(state, context, payload)
      const counts = { validCount: review.filter(row => row.status === 'ready').length, duplicateCount: review.filter(row => row.status === 'duplicate').length, errorCount: review.filter(row => row.status === 'invalid').length }
      if (payload.reviewOnly === true) return { message: 'Import reviewed; no people were created.', review, ...counts }
      if (counts.duplicateCount || counts.errorCount) fail('Import not committed. Resolve every invalid row and duplicate in review first.', 409)
      const ids: string[] = []
      for (const item of review) {
        const { householdName, ...fields } = item.normalized!
        let household = fields.householdId ? reference(state, 'households', fields.householdId, context)! : undefined
        if (!household) { const matches = rows(state, 'households', context).filter(row => normal(row.name) === normal(householdName)); if (matches.length > 1) fail('Household name is ambiguous; map an explicit householdId.'); household = matches[0] ?? addRow(state, 'households', { name: householdName, anchorPersonId: '', memberIds: [], address: fields.address ?? '', status: 'active', registrationDate: DEMO_DATE }, 'h') }
        ids.push(insertPerson(state, context, household, fields).id)
      }
      return { message: `${ids.length} people imported after duplicate validation.`, ids, ...counts }
    } },
    'people.merge': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage'); requireCapability(context, 'people.manage')
      if (!['administrator', 'priest'].includes(context.role)) fail('Only the parish administrator or priest can approve a merge.', 403)
      const source = reference(state, 'people', payload.sourceId, context)!, target = reference(state, 'people', payload.targetId, context)!, reason = text(payload.reason, 'Merge approval reason', true, 500)
      if (source.id === target.id) fail('Choose two different people.')
      if (/^p00[1-9]$/.test(source.id)) fail('A core demo-role person identity cannot be removed by merging.')
      if ((source.status === 'deceased') !== (target.status === 'deceased') || (source.status === 'transferred') !== (target.status === 'transferred')) fail('Reconcile deceased or transferred status before merging.')
      if (source.status === 'deceased' && (!source.deceasedDate || source.deceasedDate !== target.deceasedDate))
        fail('Reconcile the dates of repose before merging these profiles.', 409)
      const affected = new Set([source.id, target.id])
      if (rows(state, 'sacramentalReferences', context).some(row => row.status === 'linked' &&
            (row.personId === source.id || row.type === 'burial' && row.personId === target.id)) ||
          rows(state, 'worshipRequests', context).some(row => affected.has(row.departedPersonId) &&
            !['rejected', 'cancelled', 'completed'].includes(row.status)))
        fail('Ask the priest to reconcile the linked parish records before merging these profiles.', 409)
      const sourceHousehold = reference(state, 'households', source.householdId, context)!, targetHousehold = reference(state, 'households', target.householdId, context)!
      const spouses = new Set(rows(state, 'relationships', context).filter(row => row.kind === 'spouse' && row.status === 'active' && [row.fromPersonId, row.toPersonId].some(id => [source.id, target.id].includes(id))).flatMap(row => [row.fromPersonId, row.toPersonId]).filter(id => ![source.id, target.id].includes(id)))
      if (spouses.size > 1) fail('Merge would create conflicting active spouse relationships; reconcile family records first.', 409)
      if (sourceHousehold.id !== targetHousehold.id || ['deceased', 'transferred', 'inactive'].includes(target.status)) {
        retireWelcomeTask(state, context, sourceHousehold, source.id)
      }
      let rewritten = 0
      for (const collection of Object.values(state.collections)) for (const row of collection) if (row.tenantId === context.tenantId) { const count = rewriteReferences(row, source.id, target.id); rewritten += count; if (count) touch(row) }
      for (const household of rows(state, 'households', context)) {
        household.memberIds = [...new Set((household.memberIds ?? []).filter((id: string) => id !== target.id || household.id === targetHousehold.id))]
        if (household.anchorPersonId === target.id && household.id !== targetHousehold.id) household.anchorPersonId = household.memberIds[0] ?? ''
      }
      targetHousehold.memberIds = [...new Set([...targetHousehold.memberIds, target.id])]
      const seen = new Set<string>()
      state.collections.relationships = state.collections.relationships.filter(row => {
        if (row.tenantId !== context.tenantId) return true
        if (row.fromPersonId === row.toPersonId) return false
        if (['spouse', 'extended_family'].includes(row.kind) && row.fromPersonId > row.toPersonId) [row.fromPersonId, row.toPersonId] = [row.toPersonId, row.fromPersonId]
        const key = `${row.fromPersonId}|${row.toPersonId}|${row.kind}`; if (seen.has(key)) return false; seen.add(key); return true
      })
      target.tags = [...new Set([...(target.tags ?? []), ...(source.tags ?? [])])].slice(0, 20)
      target.history = [...(target.history ?? []), { at: DEMO_NOW, action: 'approved_merge', mergedFromId: source.id, sourceName: `${source.firstName} ${source.lastName}`, actorId: context.actorId, reason }]
      // Keep target contact fields and consent; merging never silently broadens consent.
      touch(target); touch(sourceHousehold); touch(targetHousehold)
      state.collections.people = state.collections.people.filter(person => person.id !== source.id || person.tenantId !== context.tenantId)
      return { message: `Approved merge completed; ${rewritten} person references rewritten. Target profile and consent retained.`, record: target, ids: [source.id, target.id], rewrittenReferences: rewritten }
    } },
    'people.requestCorrection': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self')
      const person = reference(state, 'people', payload.personId, context)!; own(state, context, person)
      const changes = sanitize(plain(payload.changes, 'Requested changes'), correctionFields)
      if (!Object.keys(changes).length) fail('Provide at least one correction.')
      const reason = text(payload.reason, 'Correction reason', true, 500)
      const before = Object.fromEntries(Object.keys(changes).map(key => [key, person[key] ?? '']))
      const record = addRow(state, 'corrections', { personId: person.id, householdId: person.householdId, changes, before, reason, status: 'pending', requestedBy: context.actorId }, 'cor')
      return { message: 'Correction requested for staff review; profile has not changed.', record: pick(record, ['personId', 'changes', 'reason', 'status', 'requestedBy']) }
    } },
    'people.reviewCorrection': { capability: 'people.manage', run(state, context, payload) {
      scope(state, context, 'people.manage'); requireCapability(context, 'people.manage')
      const record = reference(state, 'corrections', payload.id, context)!
      if (record.status !== 'pending') fail('This correction has already been reviewed.', 409)
      if (!['approve', 'reject'].includes(payload.decision)) fail('Choose approve or reject.')
      const reason = text(payload.reason, 'Review reason', true, 500)
      if (record.requestedBy === context.actorId) fail('A different staff reviewer must decide this correction.', 403)
      const person = reference(state, 'people', record.personId, context)!
      if (payload.decision === 'approve') {
        for (const [key, value] of Object.entries(record.before)) if ((person[key] ?? '') !== value) fail('Profile changed since the request. Reject and request a fresh correction.', 409)
        save(state, context, person.id, sanitize(record.changes, correctionFields), reason)
      }
      updateRow(state, 'corrections', record.id, { status: payload.decision === 'approve' ? 'approved' : 'rejected', reviewedBy: context.actorId, reviewedAt: DEMO_NOW, reviewReason: reason }, context)
      return { message: `Correction ${record.status}.`, record, ids: [record.id, record.personId] }
    } },
    'people.preferences': { capability: 'portal.self', run(state, context, payload) {
      scope(state, context, 'portal.self')
      const person = reference(state, 'people', payload.personId, context)!; own(state, context, person)
      const fields = { directoryVisible: boolean(payload.directoryVisible, 'Directory visibility'), emailConsent: boolean(payload.emailConsent, 'Email consent'), smsConsent: boolean(payload.smsConsent, 'SMS consent') }
      updateRow(state, 'people', person.id, fields, context)
      return { message: 'Directory and communication preferences saved.', record: pick(person, ['firstName', 'lastName', 'directoryVisible', 'emailConsent', 'smsConsent']) }
    } },
  },
}
