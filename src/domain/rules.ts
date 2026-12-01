import { assertBusinessDate, assertUtcTimestamp } from './dates.ts';
import { decimalToCents } from './money.ts';
import { isUnresolved } from './selectors.ts';
import type {
  Asset, CommandContext, DemoAccessView, DomainRecords, Facility, Id, JourneyDocument,
  MaintenanceTask, TaskStatus, TenantOwned, Transaction, UtcTimestamp,
} from './types.ts';

export class DomainRuleError extends Error {
  readonly code: string;
  readonly field?: string;
  constructor(code: string, message: string, field?: string) {
    super(message);
    this.name = 'DomainRuleError';
    this.code = code;
    this.field = field;
  }
}
function fail(code: string, message: string, field?: string): never {
  throw new DomainRuleError(code, message, field);
}
function required(value: string | null | undefined, field: string): void {
  if (typeof value !== 'string' || !value.trim()) fail('REQUIRED', 'Enter ' + field + '.', field);
}
function oneOf(value: string, values: readonly string[], field: string): void {
  if (!values.includes(value)) fail('INVALID_VALUE', 'Unsupported ' + field + '.', field);
}
function date(value: string, field: string, timestamp = false): void {
  try { timestamp ? assertUtcTimestamp(value) : assertBusinessDate(value); }
  catch { fail('INVALID_DATE', 'Enter a valid ' + field + '.', field); }
}
export function assertSameTenant(tenantId: Id, ...records: readonly { tenant_id: Id }[]): void {
  required(tenantId, 'tenant_id');
  for (const record of records) {
    if (record.tenant_id !== tenantId) fail('TENANT_MISMATCH', 'Record belongs to another parish.');
  }
}
/** Demo presets only. Production must obtain this capability from OM authorization. */
export const canMutateDemo = (view: DemoAccessView): boolean => view === 'administrator';
export function assertCanMutate(context: CommandContext): void {
  required(context.tenantId, 'tenant_id');
  if (context.canWrite !== true) fail('READ_ONLY', 'This view cannot change parish records.');
}
function base(record: TenantOwned, tenantId: Id, previous?: TenantOwned): void {
  required(record.id, 'id');
  assertSameTenant(tenantId, record);
  date(record.created_at, 'created_at', true);
  date(record.updated_at, 'updated_at', true);
  if (previous) {
    assertSameTenant(tenantId, previous);
    if (previous.id !== record.id) fail('IMMUTABLE_ID', 'An update must preserve the record ID.', 'id');
  }
}
function link<T extends TenantOwned>(
  rows: readonly T[], id: Id | null, tenantId: Id, field: string,
): T | undefined {
  if (id === null) return undefined;
  required(id, field);
  const record = rows.find((row) => row.id === id);
  if (!record) fail('MISSING_REFERENCE', 'Linked record does not exist.', field);
  assertSameTenant(tenantId, record);
  return record;
}
function activeForNewLink(
  record: { status: string } | undefined, id: Id | null, previousId: Id | null | undefined, field: string,
): void {
  if (record && id !== previousId && record.status !== 'active') {
    fail('INACTIVE_REFERENCE', 'Choose an active record for a new association.', field);
  }
}

/** Validators do not persist. Commands must call the permission gate, then validate. */
export function validateAsset(asset: Asset, data: DomainRecords, tenantId: Id, previous?: Asset): void {
  base(asset, tenantId, previous);
  required(asset.name, 'name'); required(asset.category, 'category');
  required(asset.unit_of_measure, 'unit_of_measure');
  oneOf(asset.status, ['active', 'retired', 'disposed'], 'status');
  oneOf(asset.condition, ['good', 'fair', 'poor', 'needs_repair'], 'condition');
  if (typeof asset.quantity !== 'string' || !/^\d+(?:\.\d+)?$/.test(asset.quantity)) {
    fail('INVALID_QUANTITY', 'Quantity must be a nonnegative decimal string.', 'quantity');
  }
  if (asset.acquisition_value !== null) {
    try { decimalToCents(asset.acquisition_value); }
    catch { fail('INVALID_AMOUNT', 'Acquisition value must be nonnegative with at most two decimals.', 'acquisition_value'); }
  }
  if (asset.purchase_date !== null) date(asset.purchase_date, 'purchase_date');
  const facility = link(data.oj_facilities, asset.facility_id, tenantId, 'facility_id');
  activeForNewLink(facility, asset.facility_id, previous?.facility_id, 'facility_id');
  if (asset.inventory_code !== null) {
    required(asset.inventory_code, 'inventory_code');
    // The demo compares trimmed, case-insensitive codes; match the production collation in the adapter.
    const code = asset.inventory_code.trim().toLowerCase();
    if (data.oj_assets.some((other) => other.tenant_id === tenantId && other.id !== asset.id &&
      other.inventory_code?.trim().toLowerCase() === code)) {
      fail('DUPLICATE_CODE', 'Inventory code is already used in this parish.', 'inventory_code');
    }
  }
}

export function validateTask(
  task: MaintenanceTask, data: DomainRecords, tenantId: Id, previous?: MaintenanceTask,
): void {
  base(task, tenantId, previous); required(task.title, 'title');
  oneOf(task.status, ['open', 'in_progress', 'completed', 'cancelled'], 'status');
  oneOf(task.priority, ['low', 'normal', 'high'], 'priority');
  if (previous) assertTaskTransition(previous.status, task.status);
  if (task.due_date !== null) date(task.due_date, 'due_date');
  if (task.status === 'completed') {
    if (!task.completed_at) fail('COMPLETION_REQUIRED', 'Completed work needs a completion timestamp.', 'completed_at');
    date(task.completed_at, 'completed_at', true);
  } else if (task.completed_at !== null) {
    fail('COMPLETION_STATE', 'Uncompleted work cannot retain a completion timestamp.', 'completed_at');
  }
  const facility = link(data.oj_facilities, task.facility_id, tenantId, 'facility_id');
  const asset = link(data.oj_assets, task.asset_id, tenantId, 'asset_id');
  const vendor = link(data.oj_vendors, task.vendor_id, tenantId, 'vendor_id');
  activeForNewLink(facility, task.facility_id, previous?.facility_id, 'facility_id');
  activeForNewLink(asset, task.asset_id, previous?.asset_id, 'asset_id');
  activeForNewLink(vendor, task.vendor_id, previous?.vendor_id, 'vendor_id');
  // Historical locations remain valid after an asset moves. Reopening must reconcile them.
  if (isUnresolved(task)) {
    if (facility?.status === 'inactive') fail('INACTIVE_REFERENCE', 'Resolve the inactive facility before reopening.', 'facility_id');
    if (asset?.facility_id && task.facility_id && asset.facility_id !== task.facility_id) {
      fail('FACILITY_CONFLICT', 'The active task and its asset must use the same facility.', 'facility_id');
    }
  }
}

function assertTaskTransition(current: TaskStatus, next: TaskStatus): void {
  if (current === next) return;
  const allowed: Record<TaskStatus, readonly TaskStatus[]> = {
    open: ['in_progress', 'completed', 'cancelled'],
    in_progress: ['completed', 'cancelled'],
    completed: ['open'],
    cancelled: ['open'],
  };
  if (!allowed[current]?.includes(next)) fail('INVALID_TRANSITION', 'Use an explicit supported task transition.');
}

/** Caller must validate links (especially on reopen) and atomically persist this result. */
export function transitionTask(task: MaintenanceTask, next: TaskStatus, now: UtcTimestamp): MaintenanceTask {
  date(now, 'updated_at', true);
  assertTaskTransition(task.status, next);
  if (task.status === next) return task;
  return { ...task, status: next, completed_at: next === 'completed' ? now : null, updated_at: now };
}

export function validateTransaction(
  transaction: Transaction, data: DomainRecords, tenantId: Id, previous?: Transaction,
): void {
  base(transaction, tenantId, previous); required(transaction.description, 'description');
  oneOf(transaction.direction, ['income', 'expense'], 'direction');
  oneOf(transaction.status, ['posted', 'void'], 'status');
  date(transaction.transaction_date, 'transaction_date');
  let cents: number;
  try { cents = decimalToCents(transaction.amount); }
  catch { fail('INVALID_AMOUNT', 'Enter a positive amount with at most two decimals.', 'amount'); }
  if (cents! <= 0) fail('INVALID_AMOUNT', 'Amount must be greater than zero.', 'amount');
  if ('task_id' in transaction || 'asset_id' in transaction) {
    fail('UNSUPPORTED_FIELD', 'Transactions link to tasks/assets through document evidence.');
  }
  const tenant = data.oj_tenants.find((row) => row.tenant_id === tenantId);
  if (!tenant || transaction.currency !== tenant.currency) fail('CURRENCY_MISMATCH', 'Use the parish currency.', 'currency');
  const category = link(data.oj_financial_categories, transaction.category_id, tenantId, 'category_id');
  if (!category || category.direction !== transaction.direction) {
    fail('CATEGORY_DIRECTION', 'Category must match income or expense.', 'category_id');
  }
  if (category.is_active === false && previous?.category_id !== category.id) {
    fail('INACTIVE_REFERENCE', 'Choose an active category.', 'category_id');
  }
  const facility = link(data.oj_facilities, transaction.facility_id, tenantId, 'facility_id');
  const vendor = link(data.oj_vendors, transaction.vendor_id, tenantId, 'vendor_id');
  activeForNewLink(facility, transaction.facility_id, previous?.facility_id, 'facility_id');
  activeForNewLink(vendor, transaction.vendor_id, previous?.vendor_id, 'vendor_id');
  if (transaction.status === 'void') {
    required(transaction.void_reason, 'void_reason');
    if (!transaction.voided_at) fail('VOID_REQUIRED', 'Voiding needs a timestamp.', 'voided_at');
    date(transaction.voided_at, 'voided_at', true);
  } else if (transaction.voided_at !== null || transaction.void_reason !== null) {
    fail('VOID_STATE', 'Posted entries cannot carry void metadata.');
  }
  if (previous) {
    assertSameTenant(tenantId, previous);
    const immutable = ['id', 'transaction_date', 'direction', 'category_id', 'currency', 'facility_id', 'vendor_id'] as const;
    if (immutable.some((key) => transaction[key] !== previous[key]) ||
        decimalToCents(transaction.amount) !== decimalToCents(previous.amount)) {
      fail('POSTED_IMMUTABLE', 'Void and re-enter to correct a posted financial entry.');
    }
    if (previous.status === 'void' && transaction.status !== 'void') {
      fail('VOID_IMMUTABLE', 'A voided transaction cannot be posted again.');
    }
    if (previous.status === 'void' &&
        (previous.void_reason !== transaction.void_reason || previous.voided_at !== transaction.voided_at)) {
      fail('VOID_IMMUTABLE', 'Retain the original void reason and timestamp.');
    }
  }
}

export function assertFacilityCanDeactivate(facility: Facility, data: DomainRecords, tenantId: Id): void {
  assertSameTenant(tenantId, facility);
  if (data.oj_assets.some((asset) => asset.tenant_id === tenantId && asset.facility_id === facility.id && asset.status === 'active') ||
      data.oj_maintenance_tasks.some((task) => task.tenant_id === tenantId && task.facility_id === facility.id && isUnresolved(task))) {
    fail('FACILITY_DEPENDENTS', 'Move active assets and resolve open work before inactivating this facility.');
  }
}

export function validateDocument(
  document: JourneyDocument, data: DomainRecords, tenantId: Id, previous?: JourneyDocument,
): void {
  base(document, tenantId, previous);
  for (const field of ['title', 'category', 'original_filename', 'mime_type', 'storage_key'] as const) required(document[field], field);
  if (!Number.isSafeInteger(document.size_bytes) || document.size_bytes < 0) fail('INVALID_SIZE', 'File size must be nonnegative bytes.', 'size_bytes');
  if (!/^[a-f0-9]{64}$/i.test(document.sha256)) fail('INVALID_CHECKSUM', 'Supply the stored file SHA-256.', 'sha256');
  if (document.deleted_at !== null) date(document.deleted_at, 'deleted_at', true);
  if (data.oj_documents.some((other) => other.id !== document.id && other.storage_key === document.storage_key)) {
    fail('DUPLICATE_STORAGE_KEY', 'Every document needs a unique storage key.', 'storage_key');
  }
  link(data.oj_facilities, document.facility_id, tenantId, 'facility_id');
  link(data.oj_assets, document.asset_id, tenantId, 'asset_id');
  link(data.oj_vendors, document.vendor_id, tenantId, 'vendor_id');
  link(data.oj_maintenance_tasks, document.task_id, tenantId, 'task_id');
  link(data.oj_transactions, document.transaction_id, tenantId, 'transaction_id');
  if (previous?.transaction_id) {
    assertSameTenant(tenantId, previous);
    const evidence = ['transaction_id', 'task_id', 'storage_key', 'sha256', 'size_bytes'] as const;
    if (evidence.some((key) => previous[key] !== document[key])) {
      fail('EVIDENCE_IMMUTABLE', 'Preserve original evidence; corrections require a new document and storage key.');
    }
  }
}
