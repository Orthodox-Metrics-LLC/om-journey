// The mapping and original columns stay in the browser. A household label is
// display text only. An optional grouping token is local to this batch.
export const IMPORT_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'householdName', 'ecclesiasticalName', 'baptismalName',
  'birthDate', 'status', 'deceasedDate', 'transferParish', 'address', 'tags',
] as const
export type ImportField = typeof IMPORT_FIELDS[number]
export type ImportRow = Partial<Record<ImportField, string>> & { group?: string }
export type ImportMatch = { id: string; by: ('name' | 'email' | 'phone')[]; blocking: boolean }
export interface ImportReview {
  index: number
  status: 'ready' | 'duplicate' | 'invalid'
  candidateIds: string[]
  matches: ImportMatch[]
  matchCount: number
  groupSize: number
  error?: string
}

export function mapImportRows(
  rows: readonly Record<string, string>[],
  mapping: Partial<Record<ImportField, string>>,
  groupColumn = '',
): ImportRow[] {
  const homes = new Map<string, string>()
  return rows.map(source => {
    const row: ImportRow = {}
    for (const field of IMPORT_FIELDS) {
      const heading = mapping[field]
      if (!heading || !Object.hasOwn(source, heading)) continue
      const value = source[heading].trim()
      if (value) row[field] = value
    }
    const key = groupColumn && Object.hasOwn(source, groupColumn) ? source[groupColumn].trim() : ''
    if (key) {
      if (!homes.has(key)) homes.set(key, 'home-' + (homes.size + 1))
      row.group = homes.get(key)
    }
    return row
  })
}
