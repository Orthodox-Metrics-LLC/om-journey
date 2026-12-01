import type { DomainRecords } from '../domain/types'
import { decimalToCents } from '../domain/money'
import { can, type ChmsContext, ChmsError, type ChmsState } from './core'
export interface ManagementRow { id: string; source: string; date: string; direction: string; amountCents: number; description: string; sourceRecordId: string; sourceContributionId?: string }
export function exactSum(values: number[]): number { const value = values.reduce((sum, item) => sum + BigInt(item), 0n); if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new ChmsError(400, 'Management total is outside the exact-money range.'); return Number(value) }
export function managementRows(records: DomainRecords, state: ChmsState, context: ChmsContext, month: string): ManagementRow[] {
  if (state.tenantId !== context.tenantId) throw new ChmsError(403, 'Financial management parish scope does not match.')
  if (!(can(context, 'finance.read') || can(context, 'finance.summary') || can(context, 'giving.read'))) throw new ChmsError(403, 'Financial management reporting is not available for this role.')
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw new ChmsError(400, 'Choose a valid reporting month.')
  const operations = records.oj_transactions.filter(row => row.tenant_id === context.tenantId && row.status === 'posted' && row.transaction_date.startsWith(month)).map(row => ({ id: `operations:${row.id}`, source: 'Existing operations ledger', date: row.transaction_date, direction: row.direction, amountCents: decimalToCents(row.amount), description: row.description, sourceRecordId: row.id }))
  const operationIds = new Set(operations.map(row => row.sourceRecordId))
  const giving = state.collections.financialEntries.filter(row => row.tenantId === context.tenantId && row.status === 'posted' && String(row.date ?? '').startsWith(month) && !operationIds.has(String(row.legacyTransactionId ?? ''))).map(row => ({ id: `chms:${row.id}`, source: 'ChMS contribution / request ledger', date: String(row.date), direction: String(row.direction), amountCents: Number(row.amountCents), description: String(row.description ?? row.memo ?? 'Stewardship posting'), sourceRecordId: row.id, sourceContributionId: row.sourceContributionId }))
  return [...operations, ...giving].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}
