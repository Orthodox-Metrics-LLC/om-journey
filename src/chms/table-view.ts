export type SortDirection = 'ascending' | 'descending'
export type SortValue = string | number | boolean | null | undefined
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
export function sortTableRows<T>(rows: readonly T[], value: (row: T) => SortValue, direction: SortDirection): T[] {
  const sign = direction === 'descending' ? -1 : 1
  return rows.map((row, index) => ({ row, index, value: value(row) })).sort((a, b) => {
    const missingA = a.value === null || a.value === undefined || a.value === ''
    const missingB = b.value === null || b.value === undefined || b.value === ''
    if (missingA || missingB) return missingA === missingB ? a.index - b.index : missingA ? 1 : -1
    const compared = typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : collator.compare(String(a.value), String(b.value))
    return compared ? compared * sign : a.index - b.index
  }).map(item => item.row)
}
