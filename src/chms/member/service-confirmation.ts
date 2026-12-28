import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { ChmsApi } from '../api'
import type { ChmsContext, ChmsRow } from '../core'
import type { portalRequestPayload } from '../modules/portal'

type Session = ChmsApi['refresh']
type Payload = ReturnType<typeof portalRequestPayload>
export type ServiceAttempt = { digest: string; key: string; retry: boolean }

// A new role gets a new provider, even when returning to a previous role.
// Never keep an applicant, name list, free text or full payload after leaving.
const pending = new WeakMap<Session, Map<string, string>>()
const needsRead = new WeakSet<Session>()

export function serviceAttempt(session: Session, context: ChmsContext, payload: Payload, newKey: string): ServiceAttempt {
  const scoped = [context.tenantId, context.role, context.actorId, context.personId, context.householdId, payload]
  const digest = bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(scoped))))
  const previous = pending.get(session)?.get(digest)
  return { digest, key: previous ?? newKey, retry: !!previous }
}

export function interruptedService(session: Session, attempt: ServiceAttempt) {
  const entries = pending.get(session) ?? new Map<string, string>()
  entries.set(attempt.digest, attempt.key)
  pending.set(session, entries)
  needsRead.add(session)
}

export function finishService(session: Session, attempt: ServiceAttempt) {
  const entries = pending.get(session)
  if (entries?.get(attempt.digest) === attempt.key) entries.delete(attempt.digest)
  if (!entries?.size) needsRead.delete(session)
}

export const checkOnReturn = (session: Session) => needsRead.has(session)
export const checkedOnReturn = (session: Session) => needsRead.delete(session)

// Only compare an authorized household request. An identical entry is a
// warning, not proof of which command produced it.
export function matchesService(row: ChmsRow, context: ChmsContext, payload: Payload) {
  return row.tenantId === context.tenantId && row.householdId === context.householdId &&
    row.personId === payload.personId && row.type === payload.type && row.requestedDate === payload.requestedDate &&
    (row.notes || '') === payload.notes && Array.isArray(row.names) && row.names.join('\n') === payload.names
}

export async function checkServices(checkWork: ChmsApi['checkWork'], controller: AbortController) {
  const timer = window.setTimeout(() => controller.abort(), 12000)
  try {
    const status = await checkWork(controller.signal)
    return status === 'superseded' || controller.signal.aborted ? 'unavailable' : status
  } catch {
    return 'unavailable'
  } finally { window.clearTimeout(timer) }
}
