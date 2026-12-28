import type { ChmsRow } from '../core'

// A returned family question should lead to the same work from all entry points.
export const replied = (row:ChmsRow) => row.status === 'submitted' && row.correspondence?.at(-1)?.kind === 'answer'
function priority(row:ChmsRow) {
  if (row.canReply || replied(row)) return 0
  if (['submitted','triaged','approved'].includes(row.status)) return 1
  if (row.status === 'scheduled') return 2
  return row.status === 'information_requested' ? 3 : 4
}

export function compareRequests(a:ChmsRow,b:ChmsRow) {
  const date = (row:ChmsRow) => String(row.scheduleDate || row.requestedDate || '9999')
  return priority(a) - priority(b) || date(a).localeCompare(date(b))
}
