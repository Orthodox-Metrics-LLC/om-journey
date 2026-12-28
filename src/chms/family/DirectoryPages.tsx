import { useRecordPages } from '../RecordPages'

const settings = {
  People: { singular: 'person' },
  Parishioners: { singular: 'person', fixedSize: 24 },
  Households: { singular: 'household', fixedSize: 12 },
  Matches: { singular: 'match', fixedSize: 8 }
}

export function useDirectoryPages(kind: keyof typeof settings, total: number, filterKey: string) {
  return useRecordPages(kind, total, filterKey, settings[kind])
}
