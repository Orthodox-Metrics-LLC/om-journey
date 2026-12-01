import { centsToDecimal, decimalToCents } from './money.ts'
import { financialTotals } from './selectors.ts'
import type { DomainRecords, FinancialFilters, FinancialQuery, Transaction } from './types.ts'

export const FINANCIAL_CSV_HEADER = [
  'Transaction ID', 'Date', 'Direction', 'Category', 'Description', 'Facility',
  'Vendor', 'Reference', 'Amount', 'Currency', 'Status',
] as const

export interface FinancialReportRow {
  id: string
  date: string
  direction: Transaction['direction']
  category: string
  categoryId: string
  description: string
  facility: string
  vendor: string
  reference: string
  amount: string
  amountCents: number
  currency: string
  status: Transaction['status']
}

export interface FinancialReportModel {
  tenantId: string
  parish: string
  period: string
  currency: string
  filters: FinancialFilters
  rows: FinancialReportRow[]
  rowIds: string[]
  rowCount: number
  postedCount: number
  incomeCents: number
  expenseCents: number
  netCents: number
  expenseCategoryTotals: Array<{ categoryId: string; category: string; cents: number; rowCount: number }>
}

export function normalizeFinancialFilters(filters: FinancialFilters = {}): FinancialFilters {
  const normalized: FinancialFilters = {}
  if (filters.status && filters.status !== 'posted') normalized.status = filters.status
  if (filters.direction) normalized.direction = filters.direction
  if (filters.categoryId) normalized.categoryId = filters.categoryId
  if (filters.facilityId) normalized.facilityId = filters.facilityId
  if (filters.vendorId) normalized.vendorId = filters.vendorId
  if (filters.search?.trim()) normalized.search = filters.search.trim()
  return normalized
}

function compareNumericIdsDescending(left: string, right: string): number {
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
    const a = BigInt(left)
    const b = BigInt(right)
    return a > b ? -1 : a < b ? 1 : 0
  }
  return right.localeCompare(left)
}

export function sortTransactions(rows: readonly Transaction[]): Transaction[] {
  return [...rows].sort((a, b) =>
    b.transaction_date.localeCompare(a.transaction_date) || compareNumericIdsDescending(a.id, b.id))
}

export function buildFinancialReport(records: DomainRecords, query: FinancialQuery): FinancialReportModel {
  const filters = normalizeFinancialFilters(query.filters)
  const totals = financialTotals(records.oj_transactions, { ...query, filters })
  const categories = new Map(records.oj_financial_categories.map((row) => [row.id, row.name]))
  const facilities = new Map(records.oj_facilities.map((row) => [row.id, row.name]))
  const vendors = new Map(records.oj_vendors.map((row) => [row.id, row.name]))
  const tenant = records.oj_tenants.find((row) => row.tenant_id === query.tenantId)
  if (!tenant) throw new Error('The selected parish is unavailable.')
  const rows = sortTransactions(totals.rows).map((row): FinancialReportRow => ({
    id: row.id,
    date: row.transaction_date,
    direction: row.direction,
    category: categories.get(row.category_id) ?? 'Unknown category',
    categoryId: row.category_id,
    description: row.description,
    facility: row.facility_id ? facilities.get(row.facility_id) ?? 'Unknown facility' : '',
    vendor: row.vendor_id ? vendors.get(row.vendor_id) ?? 'Unknown vendor' : '',
    reference: row.reference_number ?? '',
    amount: centsToDecimal(decimalToCents(row.amount)),
    amountCents: decimalToCents(row.amount),
    currency: row.currency,
    status: row.status,
  }))
  const breakdown = new Map<string, { categoryId: string; category: string; cents: number; rowCount: number }>()
  for (const row of rows) {
    if (row.status !== 'posted' || row.direction !== 'expense') continue
    const current = breakdown.get(row.categoryId) ?? {
      categoryId: row.categoryId, category: row.category, cents: 0, rowCount: 0,
    }
    current.cents += row.amountCents
    current.rowCount += 1
    breakdown.set(row.categoryId, current)
  }
  return {
    tenantId: query.tenantId,
    parish: tenant.name,
    period: query.period,
    currency: query.currency ?? tenant.currency,
    filters,
    rows,
    rowIds: rows.map((row) => row.id),
    rowCount: rows.length,
    postedCount: totals.postedCount,
    incomeCents: totals.incomeCents,
    expenseCents: totals.expenseCents,
    netCents: totals.netCents,
    expenseCategoryTotals: [...breakdown.values()].sort((a, b) =>
      b.cents - a.cents || a.category.localeCompare(b.category)),
  }
}

const formulaLike = /^[\s\u0000-\u001f\u007f\uFEFF]*[=+@\-＝＋＠－]/u
const leadingLineControl = /^[ \p{Zs}\uFEFF]*[\t\r\n]/u

export function spreadsheetSafeText(value: string): string {
  return formulaLike.test(value) || leadingLineControl.test(value) ? `'${value}` : value
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

export function financialReportCsv(model: FinancialReportModel): string {
  const lines = [FINANCIAL_CSV_HEADER.map(csvCell).join(',')]
  for (const row of model.rows) {
    const values = [
      row.id, row.date, row.direction, spreadsheetSafeText(row.category),
      spreadsheetSafeText(row.description), spreadsheetSafeText(row.facility),
      spreadsheetSafeText(row.vendor), spreadsheetSafeText(row.reference),
      row.amount, row.currency, row.status,
    ]
    lines.push(values.map(csvCell).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}
