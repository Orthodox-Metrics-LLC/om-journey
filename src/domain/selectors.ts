import { decimalToCents, sumCents } from './money.ts';
import { assertBusinessDate, dateInTimeZone, mondayWeek, monthBounds } from './dates.ts';
import type {
  Asset, BusinessDate, FinancialQuery, Id, JourneyDocument, MaintenanceTask,
  Transaction, YearMonth,
} from './types.ts';

export const isUnresolved = (task: Pick<MaintenanceTask, 'status'>): boolean =>
  task.status === 'open' || task.status === 'in_progress';

/** Returned rows are the same rows the ledger/export should display. */
export function selectTransactions(
  transactions: readonly Transaction[], query: FinancialQuery,
): Transaction[] {
  const { start, end } = monthBounds(query.period);
  const filters = query.filters ?? {};
  const status = filters.status ?? 'posted';
  const search = filters.search?.trim().toLowerCase() ?? '';
  return transactions.filter((row) =>
    row.tenant_id === query.tenantId &&
    row.transaction_date >= start && row.transaction_date <= end &&
    (status === 'all' || row.status === status) &&
    (filters.direction === undefined || row.direction === filters.direction) &&
    (filters.categoryId === undefined || row.category_id === filters.categoryId) &&
    (filters.facilityId === undefined || row.facility_id === filters.facilityId) &&
    (filters.vendorId === undefined || row.vendor_id === filters.vendorId) &&
    (!search || (row.description + ' ' + (row.reference_number ?? '')).toLowerCase().includes(search))
  );
}

export function financialTotals(transactions: readonly Transaction[], query: FinancialQuery) {
  const rows = selectTransactions(transactions, query);
  const posted = rows.filter((row) => row.status === 'posted');
  const currency = query.currency ?? 'USD';
  const categoryTotalsCents: Record<string, number> = Object.create(null);
  const incomes: number[] = [];
  const expenses: number[] = [];
  for (const row of posted) {
    if (row.currency !== currency) throw new RangeError('Cannot combine different currencies.');
    assertBusinessDate(row.transaction_date);
    const cents = decimalToCents(row.amount);
    if (cents <= 0) throw new RangeError('Transaction amounts must be greater than zero.');
    if (row.direction === 'income') incomes.push(cents);
    else if (row.direction === 'expense') expenses.push(cents);
    else throw new RangeError('Unknown transaction direction.');
    categoryTotalsCents[row.category_id] = sumCents([categoryTotalsCents[row.category_id] ?? 0, cents]);
  }
  const incomeCents = sumCents(incomes);
  const expenseCents = sumCents(expenses);
  return {
    rows, matchingCount: rows.length, postedCount: posted.length, currency,
    incomeCents, expenseCents, netCents: sumCents([incomeCents, -expenseCents]),
    categoryTotalsCents,
  };
}

export function maintenanceMetrics(
  tasks: readonly MaintenanceTask[],
  options: { tenantId: Id; asOf: BusinessDate; completionMonth?: YearMonth; timeZone?: string },
) {
  const week = mondayWeek(options.asOf);
  const completionMonth = options.completionMonth ?? options.asOf.slice(0, 7);
  const completionPeriod = monthBounds(completionMonth);
  const timeZone = options.timeZone ?? 'America/New_York';
  const scoped = tasks.filter((task) => task.tenant_id === options.tenantId);
  const openTasks = scoped.filter(isUnresolved);
  const overdueTasks = openTasks.filter((task) => task.due_date !== null && task.due_date < options.asOf);
  const dueThisWeekTasks = openTasks.filter((task) =>
    task.due_date !== null && task.due_date >= week.start && task.due_date <= week.end);
  const completedTasks = scoped.filter((task) => {
    if (task.status !== 'completed' || !task.completed_at) return false;
    const date = dateInTimeZone(task.completed_at, timeZone);
    return date >= completionPeriod.start && date <= completionPeriod.end;
  });
  return {
    asOf: options.asOf, week, completionMonth, timeZone,
    openTasks, overdueTasks, dueThisWeekTasks, completedTasks,
    openCount: openTasks.length, overdueCount: overdueTasks.length,
    dueThisWeekCount: dueThisWeekTasks.length, completedCount: completedTasks.length,
  };
}

/** Include retained deleted evidence, deduplicate transaction IDs, retain void history. */
export function taskExpenses(
  taskId: Id, documents: readonly JourneyDocument[], transactions: readonly Transaction[],
  options: { tenantId: Id; period?: YearMonth; currency?: string },
) {
  const evidenceIds = new Set(documents.filter((doc) =>
    doc.tenant_id === options.tenantId && doc.task_id === taskId && doc.transaction_id !== null
  ).map((doc) => doc.transaction_id!));
  const bounds = options.period ? monthBounds(options.period) : null;
  const seen = new Set<Id>();
  const rows = transactions.filter((row) => {
    if (row.tenant_id !== options.tenantId || row.direction !== 'expense' ||
        !evidenceIds.has(row.id) || seen.has(row.id)) return false;
    if (bounds && (row.transaction_date < bounds.start || row.transaction_date > bounds.end)) return false;
    seen.add(row.id);
    return true;
  });
  const posted = rows.filter((row) => row.status === 'posted');
  const currency = options.currency ?? 'USD';
  const expenseCents = sumCents(posted.map((row) => {
    if (row.currency !== currency) throw new RangeError('Cannot combine different currencies.');
    const cents = decimalToCents(row.amount);
    if (cents <= 0) throw new RangeError('Transaction amounts must be greater than zero.');
    return cents;
  }));
  return {
    rows, expenseCents, currency,
    postedCount: posted.length, voidCount: rows.filter((row) => row.status === 'void').length,
  };
}

/** Record counts are deliberately separate from decimal quantities with different units. */
export function assetMetrics(assets: readonly Asset[], tenantId: Id) {
  const active = assets.filter((asset) => asset.tenant_id === tenantId && asset.status === 'active');
  return {
    activeRecordCount: active.length,
    locationCount: new Set(active.map((asset) => asset.facility_id).filter(Boolean)).size,
    needsAttentionCount: active.filter((asset) =>
      asset.condition === 'poor' || asset.condition === 'needs_repair').length,
  };
}
