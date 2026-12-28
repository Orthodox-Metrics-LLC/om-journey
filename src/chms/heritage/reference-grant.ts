import type { ChmsRow } from '../core'

export const REFERENCE_TYPES = ['baptism', 'chrismation', 'marriage', 'burial', 'certificate'] as const
export function opaqueIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(value)
}

// Build this index before filtering out private or withdrawn links. A key
// claimed by two rows, even through a compatibility field, has no safe owner.
// Preserve exact opaque identifiers. Never infer a match from a person's name.
export function retainedReferences(links: ChmsRow[], tenantId: string) {
  const index = new Map<string, ChmsRow | null>()
  for (const link of links) {
    // This collection accepts only OM Records. A legacy row missing its
    // system label still reserves its key, without authorizing any lookup.
    if (link.tenantId !== tenantId) continue
    for (const key of new Set([link.externalId, link.externalRecordId])) {
      if (opaqueIdentifier(key)) index.set(key, index.has(key) ? null : link)
    }
  }
  return index
}

export function hasAuthority(row: ChmsRow) {
  return [row.authorizedBy, row.authorizationReason].every(value => typeof value === 'string' && value.trim())
}

// The family projection intentionally omits the priest's name and reason.
// Verify both on the retained row before constructing that projection.
export function intactLink(row: ChmsRow, index: ReturnType<typeof retainedReferences>) {
  return row.status === 'linked' && row.recordSystem === 'OM Records' &&
    opaqueIdentifier(row.externalId) && row.externalId === row.externalRecordId && index.get(row.externalId) === row &&
    REFERENCE_TYPES.includes(row.type) && row.type === row.recordType &&
    row.authorizedRole === 'priest' && typeof row.authorizedAt === 'string' && !!row.authorizedAt.trim() &&
    (row.visibleToFamily === false || row.visibleToFamily === true && row.type !== 'burial') &&
    (row.requestId === undefined || row.visibleToFamily === false && row.type !== 'burial' &&
      typeof row.requestId === 'string' && !!row.requestId.trim())
}
