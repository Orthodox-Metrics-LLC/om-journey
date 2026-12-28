import type { ChmsRow } from '../core'

// The historical notification order for a worship decision. Other decisions,
// hand-authored fixtures and incomplete imports have no safe fallback.
function recipients(decision: string) {
  switch (decision) {
    case 'submit': case 'cancel': return ['family', 'queue']
    case 'family_reply': return ['queue', 'family']
    case 'triage': case 'request_information': return ['family', 'priest']
    case 'approve': case 'reject': case 'schedule': case 'complete': case 'authorize_reference': return ['family']
    case 'connect_memorial': case 'disconnect_memorial': return []
  }
}

/** Called on the source record before filtering by recipient. Do not project
 * authors or infer them from the current role, membership, text or time alone. */
export function noticesByAuthor(row: ChmsRow, actorId: string, source: 'form' | 'worship') {
  const notices: ChmsRow[] = row.notifications ?? []
  const authored = new Set(notices.filter(item => item.authorActorId === actorId))
  if (!Array.isArray(row.history) || !notices.some(item => !Object.hasOwn(item, 'authorActorId'))) return authored

  // Legacy records use append-only, ordered history and generated notice IDs.
  // Only trust a complete match; multiple events can have identical timestamps.
  const legacy: ChmsRow[] = []
  const form = source === 'form'
  let cursor = 0
  for (const [index, entry] of row.history.entries()) {
    if (typeof entry?.actorId !== 'string' || !entry.actorId || !entry.at) return authored
    if (form && (entry.sequence !== index + 1 || !entry.event || !['staff', 'requester'].includes(entry.visibility))) return authored
    const slots = form ? (entry.visibility === 'staff' ? ['role'] : ['requester', 'role']) : recipients(entry.decision)
    if (!slots) return authored
    for (const slot of slots) {
      const notice = notices[cursor++]
      const id = form ? row.id + '-n' + cursor : row.id + ':notification:' + cursor
      if (notice?.id !== id || notice.at !== entry.at) return authored
      if (form) {
        if (notice.event !== entry.event) return authored
        if (slot === 'requester') {
          if (!row.requesterPersonId || notice.recipientPersonId !== row.requesterPersonId || notice.recipientRole) return authored
        } else if (!notice.recipientRole || notice.recipientPersonId) return authored
      } else if (notice.recipient !== slot) return authored
      if (Object.hasOwn(notice, 'authorActorId')) {
        if (notice.authorActorId !== entry.actorId) return authored
      } else if (entry.actorId === actorId) legacy.push(notice)
    }
  }
  if (cursor === notices.length) for (const notice of legacy) authored.add(notice)
  return authored
}
