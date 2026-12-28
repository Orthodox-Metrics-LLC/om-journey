import { ChmsError, makeRow, text, type ChmsRow, type Collections } from '../core'
import { IMPORT_FIELDS, type ImportMatch, type ImportReview } from './import'
import { possibleMatches } from './welcome'

type Profile = Record<string, any>
type Home = { name: string; address: string; label: string; members: number[]; existing?: ChmsRow; conflict?: string }
type Entry = { fields: Profile; home: Home }

function plain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))
}

const allowed = new Set<string>([...IMPORT_FIELDS, 'group'])
function invalid(message: string): never { throw new ChmsError(400, message) }

// A v2 client has already removed unselected columns. The legacy adapter is
// kept for explicitly mapped, active parish homes. Never infer an ID column.
function mapper(payload: Profile) {
  if (payload.version === 2) {
    if (Object.keys(payload).some(key => !['version', 'reviewOnly', 'rows'].includes(key))) invalid('Only mapped rows are accepted.')
    if (typeof payload.reviewOnly !== 'boolean') invalid('Choose review or apply for this import.')
    return (source: Record<string, unknown>) => {
      if (Object.keys(source).some(key => !allowed.has(key))) invalid('Use mapped person fields only. Existing household IDs and permissions cannot be imported.')
      return source
    }
  }
  if (payload.version !== undefined || payload.reviewOnly !== undefined && typeof payload.reviewOnly !== 'boolean') invalid('Invalid import version or review mode.')
  const mapping = payload.mapping
  if (mapping !== undefined && !plain(mapping)) invalid('Choose a valid column mapping.')
  for (const [key, column] of Object.entries(mapping ?? {})) {
    if (![...IMPORT_FIELDS, 'householdId'].includes(key) || typeof column !== 'string' || column.length > 160) invalid('Unsupported import mapping.')
  }
  return (source: Record<string, unknown>) => {
    const mapped: Record<string, unknown> = {}
    for (const key of [...IMPORT_FIELDS, 'householdId']) {
      const column = mapping ? mapping[key] : key === 'householdId' ? '' : key
      if (column && Object.hasOwn(source, column)) mapped[key] = source[column]
    }
    if (!mapping && source.householdId) invalid('An existing household requires an explicit mapping.')
    return mapped
  }
}

function readRow(input: unknown, map: ReturnType<typeof mapper>) {
  if (!plain(input)) invalid('Expected a person row.')
  const row: Record<string, string> = {}
  for (const [key, value] of Object.entries(map(input))) {
    if (typeof value !== 'string') invalid('Mapped fields must be text.')
    if (value.trim()) row[key] = value.trim()
  }
  return row
}

function candidates(people: ChmsRow[], fields: Profile): ImportMatch[] {
  return possibleMatches(people, fields).map(({ person, by }) => ({
    id: person.id,
    by: by as ImportMatch['by'],
    blocking: by.includes('email') || (by.includes('name') && (!person.birthDate || !fields.birthDate || person.birthDate === fields.birthDate)),
  })).sort((a,b) => Number(b.blocking) - Number(a.blocking))
}

const comparable = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').toLocaleLowerCase('en-US')

export function reviewPeopleImport(payload: Profile, directory: Partial<Collections>, validate: (fields: Profile) => Profile) {
  const map = mapper(payload)
  if (!Array.isArray(payload.rows) || !payload.rows.length || payload.rows.length > 500) invalid('Import between 1 and 500 rows at a time.')
  const people = [...(directory.people ?? [])]
  const existing = new Map((directory.households ?? []).filter(row => row.status === 'active').map(row => [row.id, row]))
  const homes = new Map<string, Home>()
  const entries: Entry[] = []
  const review: ImportReview[] = payload.rows.map((input: unknown, index: number) => {
    const item: ImportReview = { index, status:'ready', candidateIds:[], matches:[], matchCount:0, groupSize:1 }
    try {
      const { householdName, householdId, group, ...person } = readRow(input, map)
      const label = text(householdName, 'Household name', false, 160)
      const token = text(group, 'New household group', false, 160)
      const previous = householdId ? existing.get(householdId) : undefined
      if (householdId && !previous) invalid('Choose an active household in this parish.')
      if (previous && label && comparable(previous.name) !== comparable(label)) invalid('The mapped household name and ID disagree.')
      const fields = validate(person)
      const key = previous ? 'existing:' + previous.id : token ? 'group:' + token : 'row:' + index
      const home: Home = homes.get(key) ?? { name: fields.lastName + ' household', label:'', address:'', members:[], existing:previous }
      if (!previous) {
        if (home.label && label && comparable(home.label) !== comparable(label)) home.conflict = 'The new household has different names. Check the group or separate these people.'
        if (home.address && fields.address && comparable(home.address) !== comparable(fields.address)) home.conflict = 'The new household has different addresses. Check the group or separate these people.'
        if (label && !home.label) home.name = home.label = label
        if (!home.address && fields.address) home.address = fields.address
      }
      home.members.push(index)
      homes.set(key,home)
      entries.push({fields,home})
      const matches = candidates(people, fields)
      item.matchCount = matches.length
      item.matches = matches.slice(0,10)
      item.candidateIds = item.matches.map(match => match.id)
      if (matches[0]?.blocking) item.status = 'duplicate'
      people.push(makeRow('import-row-' + (index + 1), fields))
    } catch (error) {
      if (!(error instanceof ChmsError)) throw error
      item.status = 'invalid'
      item.error = error.message
    }
    return item
  })
  for (const home of homes.values()) for (const index of home.members) {
    const item = review[index]
    item.groupSize = home.members.length
    if (home.conflict) { item.status = 'invalid'; item.error = home.conflict }
  }
  const counts = {
    validCount: review.filter(item => item.status === 'ready').length,
    duplicateCount: review.filter(item => item.status === 'duplicate').length,
    errorCount: review.filter(item => item.status === 'invalid').length,
    householdCount: [...homes.values()].filter(home => !home.existing && home.members.some(index => review[index].status === 'ready')).length,
  }
  // The apply plan contains normalized personal fields. Only review and
  // aggregate counts may be returned to the caller before a commit.
  return { entries, review, counts }
}
