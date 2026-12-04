// Run from the kit directory: node --test validation/domain.test.ts (Node 24+).
// These are domain checks, not a claim that browser workflows/persistence have been tested.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decimalToCents, centsToDecimal, formatUsdCents, sumCents } from '../src/domain/money.ts';
import { dateInTimeZone, formatParishDate, mondayWeek, monthBounds } from '../src/domain/dates.ts';
import { assetMetrics, financialTotals, maintenanceMetrics, taskExpenses } from '../src/domain/selectors.ts';
import {
  assertCanMutate, assertFacilityCanDeactivate, canMutateDemo, DomainRuleError,
  transitionTask, validateAsset, validateDocument, validateTask, validateTransaction,
} from '../src/domain/rules.ts';
import type { DomainRecords, JourneyDocument, MaintenanceTask, Tenant, Transaction } from '../src/domain/types.ts';

const seed = JSON.parse(readFileSync(new URL('../data/seed.json', import.meta.url), 'utf8')) as DomainRecords;
const tenantId = '1';
const now = '2026-11-04T15:00:00Z';
const october = { tenantId, period: '2026-10' };
const tx = (id: string) => seed.oj_transactions.find((row) => row.id === id)!;
const task = (id: string) => seed.oj_maintenance_tasks.find((row) => row.id === id)!;
const errorCode = (code: string) => (error: unknown) => error instanceof DomainRuleError && error.code === code;

test('tenant status contract is active or suspended while operational records use active or inactive', () => {
  const suspended: Tenant['status'] = 'suspended';
  assert.equal(suspended, 'suspended');
  assert.equal(seed.oj_tenants[0].status, 'active');
});

test('money converts exact cents and rejects rounding, signs, non-string input, and overflow', () => {
  assert.equal(decimalToCents('0.29'), 29);
  assert.equal(decimalToCents('12.3'), 1230);
  assert.equal(formatUsdCents(decimalToCents('90071992500000.01')), '$90,071,992,500,000.01');
  assert.equal(centsToDecimal(sumCents([decimalToCents('0.10'), decimalToCents('0.20')])), '0.30');
  assert.equal(centsToDecimal(-1367500), '-13675.00');
  assert.equal(decimalToCents('90071992547409.91'), Number.MAX_SAFE_INTEGER);
  assert.equal(centsToDecimal(Number.MAX_SAFE_INTEGER), '90071992547409.91');
  for (const value of ['1.001', '-1.00', '+1', '1e2', '1,000', ' 1.00', '', '1.']) {
    assert.throws(() => decimalToCents(value));
  }
  assert.throws(() => decimalToCents(1.23 as unknown as string));
  assert.throws(() => decimalToCents('90071992547409.92'));
  assert.throws(() => sumCents([Number.MAX_SAFE_INTEGER, 1]));
  assert.throws(() => centsToDecimal(1.5));
});

test('seed financial rows reconcile; filters and void history do not silently change semantics', () => {
  const total = financialTotals(seed.oj_transactions, october);
  assert.deepEqual([total.incomeCents, total.expenseCents, total.netCents, total.rows.length],
    [3241000, 1873500, 1367500, 18]);
  assert.deepEqual({ ...total.categoryTotalsCents, '401': 0, '402': 0, '403': 0, '404': 0, '405': 0 },
    { '401': 0, '402': 0, '403': 0, '404': 0, '405': 0, '406': 490000, '407': 625000, '408': 384000, '409': 374500 });
  const maintenance = financialTotals(seed.oj_transactions, { ...october, filters: { categoryId: '407' } });
  assert.equal(maintenance.rows.length, 3);
  assert.equal(maintenance.expenseCents, 625000);
  const voids = financialTotals(seed.oj_transactions, { ...october, filters: { status: 'void' } });
  assert.equal(voids.matchingCount, 1);
  assert.equal(voids.postedCount, 0);
  assert.equal(voids.expenseCents, 0);
  assert.equal(financialTotals(seed.oj_transactions, { ...october, tenantId: 'other' }).rows.length, 0);
});

test('a new October expense changes totals; void restores them; November remains separate', () => {
  const added: Transaction = { ...tx('618'), id: 'test-extra', amount: '100.00' };
  validateTransaction(added, seed, tenantId);
  const rows = [...seed.oj_transactions, added];
  const total = financialTotals(rows, october);
  assert.deepEqual([total.expenseCents, total.netCents, total.categoryTotalsCents['406']], [1883500, 1357500, 500000]);
  const voided: Transaction = { ...added, status: 'void', void_reason: 'Duplicate', voided_at: now };
  validateTransaction(voided, seed, tenantId, added);
  assert.equal(financialTotals([...seed.oj_transactions, voided], october).expenseCents, 1873500);
  const november = { ...added, id: 'test-november', transaction_date: '2026-11-04', amount: '650.00' };
  assert.equal(financialTotals([...seed.oj_transactions, november], october).expenseCents, 1873500);
  const next = financialTotals([...seed.oj_transactions, november], { tenantId, period: '2026-11' });
  assert.deepEqual([next.incomeCents, next.expenseCents, next.netCents], [320000, 85000, 235000]);
});

test('parish display hides raw instants and preserves civil dates', () => {
  const zone = 'America/New_York';
  assert.match(formatParishDate(now, zone), /Nov 4, 2026.*10:00\s*AM/);
  assert.equal(formatParishDate('2026-11-04T02:00:00Z', zone, 'date'), 'Nov 3, 2026');
  assert.equal(formatParishDate('2026-11-04', zone), 'Nov 4, 2026');
  assert.equal(formatParishDate(null, zone), '—');
  assert.equal(formatParishDate('invalid', zone), '—');
});

test('calendar dates, leap months, week bounds, and completion timezone stay explicit', () => {
  assert.deepEqual(monthBounds('2028-02'), { start: '2028-02-01', end: '2028-02-29' });
  assert.throws(() => monthBounds('2026-13'));
  assert.deepEqual(mondayWeek('2026-11-04'), { start: '2026-11-02', end: '2026-11-08' });
  assert.equal(dateInTimeZone('2026-11-01T02:00:00Z', 'America/New_York'), '2026-10-31');
  assert.throws(() => mondayWeek('2026-02-30'));
  const boundary: MaintenanceTask = { ...task('511'), id: 'boundary', completed_at: '2026-11-01T02:00:00Z' };
  const result = maintenanceMetrics([boundary], { tenantId, asOf: '2026-11-04', completionMonth: '2026-11' });
  assert.equal(result.completedCount, 0);
});

test('maintenance metrics reconcile and completion/reopen changes the correct counts', () => {
  const metrics = maintenanceMetrics(seed.oj_maintenance_tasks, { tenantId, asOf: '2026-11-04' });
  assert.deepEqual([metrics.openCount, metrics.overdueCount, metrics.dueThisWeekCount, metrics.completedCount], [8, 2, 5, 1]);
  const completed = transitionTask(task('505'), 'completed', now);
  validateTask(completed, seed, tenantId, task('505'));
  const tasks = seed.oj_maintenance_tasks.map((row) => row.id === completed.id ? completed : row);
  const after = maintenanceMetrics(tasks, { tenantId, asOf: '2026-11-04' });
  assert.deepEqual([after.openCount, after.overdueCount, after.completedCount], [7, 1, 2]);
  const reopened = transitionTask(completed, 'open', now);
  assert.equal(reopened.completed_at, null);
  assert.throws(() => transitionTask(completed, 'in_progress', now), errorCode('INVALID_TRANSITION'));
  assert.equal(maintenanceMetrics([task('512')], { tenantId, asOf: '2026-11-04' }).overdueCount, 0);
});

test('task expenses use distinct linked transactions, including deleted evidence and void history', () => {
  const invoice = seed.oj_documents.find((row) => row.id === '706')!;
  const documents = [
    { ...invoice, deleted_at: now },
    { ...invoice, id: 'extra-proof', storage_key: 'test/extra-proof' },
    { ...invoice, id: 'foreign-proof', tenant_id: 'other', transaction_id: '618' },
  ];
  const result = taskExpenses('509', documents, seed.oj_transactions, { tenantId });
  assert.equal(result.rows.length, 1);
  assert.equal(result.expenseCents, 65000);
  assert.equal(taskExpenses('509', documents, seed.oj_transactions, { tenantId, period: '2026-11' }).expenseCents, 0);
  const replacement = { ...tx('617'), id: 'replacement', amount: '700.00' };
  const voided: Transaction = { ...tx('617'), status: 'void', void_reason: 'Entry correction', voided_at: now };
  const revised = taskExpenses('509', [...documents, { ...invoice, id: 'replacement-doc', transaction_id: replacement.id }],
    [voided, replacement], { tenantId });
  assert.deepEqual([revised.expenseCents, revised.postedCount, revised.voidCount], [70000, 1, 1]);
});

test('assets keep quantities separate from record counts and enforce tenant-wide codes', () => {
  assert.deepEqual(assetMetrics(seed.oj_assets, tenantId), { activeRecordCount: 12, locationCount: 5, needsAttentionCount: 3 });
  const asset = seed.oj_assets[0];
  validateAsset({ ...asset, acquisition_value: '0.00', quantity: '1.25' }, seed, tenantId, asset);
  assert.throws(() => validateAsset({ ...asset, id: 'new', inventory_code: 'ast-001' }, seed, tenantId), errorCode('DUPLICATE_CODE'));
  assert.throws(() => validateAsset({ ...asset, quantity: '-1' }, seed, tenantId), errorCode('INVALID_QUANTITY'));
});

test('permission checks fail closed and links cannot cross tenant boundaries', () => {
  assert.equal(canMutateDemo('read_only'), false);
  assert.throws(() => assertCanMutate({ tenantId, canWrite: false }), errorCode('READ_ONLY'));
  assert.doesNotThrow(() => assertCanMutate({ tenantId, canWrite: true }));
  const foreignFacility = { ...seed.oj_facilities[0], id: 'foreign', tenant_id: 'other' };
  const data = { ...seed, oj_facilities: [...seed.oj_facilities, foreignFacility] };
  assert.throws(() => validateTask({ ...task('501'), facility_id: 'foreign' }, data, tenantId), errorCode('TENANT_MISMATCH'));
  assert.throws(() => validateTransaction({ ...tx('618'), category_id: '404' }, seed, tenantId), errorCode('CATEGORY_DIRECTION'));
  assert.throws(() => validateTransaction({ ...tx('618'), amount: '0.00' }, seed, tenantId), errorCode('INVALID_AMOUNT'));
  assert.throws(() => validateTransaction({ ...tx('618'), amount: '2.00' }, seed, tenantId, tx('618')), errorCode('POSTED_IMMUTABLE'));
  assert.throws(() => validateTransaction({ ...tx('618'), transaction_date: '2026-02-30' }, seed, tenantId), errorCode('INVALID_DATE'));
  assert.throws(() => validateTask({ ...task('509'), status: 'in_progress', completed_at: null }, seed, tenantId, task('509')), errorCode('INVALID_TRANSITION'));
  assert.throws(() => validateAsset({ ...seed.oj_assets[0], id: 'changed' }, seed, tenantId, seed.oj_assets[0]), errorCode('IMMUTABLE_ID'));
});

test('historical locations survive moves, but reopened work must reconcile; inactive vendors are retained only on existing links', () => {
  const old = task('509');
  const movedData = { ...seed, oj_assets: seed.oj_assets.map((asset) => asset.id === old.asset_id ? { ...asset, facility_id: '101' } : asset) };
  validateTask(old, movedData, tenantId, old);
  assert.throws(() => validateTask(transitionTask(old, 'open', now), movedData, tenantId, old), errorCode('FACILITY_CONFLICT'));
  const existing = { ...task('501'), vendor_id: '308' };
  validateTask(existing, seed, tenantId, existing);
  assert.throws(() => validateTask(existing, seed, tenantId), errorCode('INACTIVE_REFERENCE'));
  assert.throws(() => assertFacilityCanDeactivate(seed.oj_facilities[0], seed, tenantId), errorCode('FACILITY_DEPENDENTS'));
});

test('document storage keys are unique and financial evidence remains immutable after void/delete', () => {
  // Independent valid metadata also lets this test run while fixture bytes are being generated.
  const invoice: JourneyDocument = { ...seed.oj_documents.find((row) => row.id === '706')!, size_bytes: 100, sha256: 'a'.repeat(64) };
  validateDocument(invoice, seed, tenantId, invoice);
  assert.throws(() => validateDocument({ ...invoice, id: 'duplicate' }, seed, tenantId), errorCode('DUPLICATE_STORAGE_KEY'));
  assert.throws(() => validateDocument({ ...invoice, transaction_id: null, deleted_at: now }, seed, tenantId, invoice), errorCode('EVIDENCE_IMMUTABLE'));
  assert.throws(() => validateDocument({ ...invoice, task_id: null }, seed, tenantId, invoice), errorCode('EVIDENCE_IMMUTABLE'));
  validateDocument({ ...invoice, deleted_at: now }, seed, tenantId, invoice);
  validateDocument({ ...invoice, id: 'replacement', storage_key: 'test/replacement-unique' }, seed, tenantId);
});
