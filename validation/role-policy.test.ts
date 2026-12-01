import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_ACTIONS, ROLE_CATALOG, ROLE_IDS, AccessDeniedError, currentRole, decideCapability,
  requireCapability, requireRecordAccess, requireCreateAccess, requireDocumentRead,
  requireDocumentMutation, requireMaintenanceWork, requireMembershipChange,
  type PolicyState, type Subject, type RoleId, type DocumentRef,
} from '../src/auth/role-policy.ts';
import { DEMO_MEMBERSHIPS, DEMO_PROFILES, DEMO_DOCUMENT_POLICIES, SAFE_OPERATIONAL_TASK_TEXT } from '../src/auth/demo-access.seed.ts';

const sha = 'a'.repeat(64);
const subject = (role: RoleId): Subject => ({ tenantId: '1', principalId: role });
const doc = (id: string, fields: Partial<DocumentRef> = {}): DocumentRef => ({ id, tenant_id: '1', sha256: sha, facility_id: 'f1', asset_id: 'a1', vendor_id: 'v1', task_id: 't1', transaction_id: null, deleted_at: null, ...fields });
function fresh(): PolicyState {
  return {
    schemaVersion: 1, policyVersion: 'omj-rbac-1', revision: 1, tenant: { tenant_id: '1', status: 'active' },
    memberships: ROLE_IDS.map(role => ({ tenant_id: '1', principal_id: role, role, status: 'active' })),
    assets: [{ id: 'a1', tenant_id: '1' }, { id: 'a2', tenant_id: '1' }],
    facilities: [{ id: 'f1', tenant_id: '1' }, { id: 'f2', tenant_id: '1' }],
    vendors: [{ id: 'v1', tenant_id: '1' }, { id: 'v2', tenant_id: '1' }],
    tasks: [
      { id: 't1', tenant_id: '1', assigned_to_principal: 'maintenance_team', status: 'open', facility_id: 'f1', asset_id: 'a1', vendor_id: 'v1' },
      { id: 't2', tenant_id: '1', assigned_to_principal: 'operations_coordinator', status: 'in_progress', facility_id: 'f2', asset_id: 'a2', vendor_id: 'v2' },
      { id: 't3', tenant_id: '1', assigned_to_principal: 'maintenance_team', status: 'completed', facility_id: 'f1', asset_id: 'a1', vendor_id: 'v1' },
      { id: 't4', tenant_id: '1', assigned_to_principal: 'maintenance_team', status: 'cancelled', facility_id: 'f1', asset_id: 'a1', vendor_id: 'v1' },
      { id: 't5', tenant_id: '1', assigned_to_principal: null, status: 'open', facility_id: 'f1', asset_id: 'a1', vendor_id: 'v1' },
    ],
    transactions: [{ id: 'paid1', tenant_id: '1' }],
    financialCategories: [{ id: 'cat1', tenant_id: '1' }],
    documents: [doc('operations'), doc('cost'), doc('linked-finance', { transaction_id: 'paid1' }), doc('unlinked-finance', { transaction_id: null }), doc('private'), doc('unclassified'), doc('other-task', { task_id: 't2', facility_id: 'f2', asset_id: 'a2', vendor_id: 'v2' }), doc('unlinked', { task_id: null })],
    documentPolicies: [
      ['operations', 'parish_operations'], ['cost', 'operations_management'], ['linked-finance', 'parish_operations'],
      ['unlinked-finance', 'finance'], ['private', 'administrators'], ['other-task', 'parish_operations'], ['unlinked', 'parish_operations'],
    ].map(([document_id, audience]) => ({ tenant_id: '1', document_id: document_id!, sha256: sha, audience: audience!, source_version: 'test-fixture-1' })),
  };
}
const rejected = (fn: () => unknown, code?: string) => assert.throws(fn, (error: unknown) => error instanceof AccessDeniedError && (!code || error.code === code));

test('six defaults expose role-specific capabilities with no leadership/viewer mutation', () => {
  const state = fresh();
  const permitted: [RoleId, string][] = [
    ['parish_leadership', 'transactions.read'], ['treasurer', 'transactions.create'], ['operations_coordinator', 'assets.update'],
    ['maintenance_team', 'maintenance.work'], ['parish_viewer', 'reports.operational.export'],
  ];
  for (const [role, action] of permitted) assert.equal(decideCapability(subject(role), state, action).allowed, true);
  const forbidden: [RoleId, string][] = [
    ['parish_leadership', 'transactions.void'], ['parish_leadership', 'access.manage'], ['treasurer', 'vendors.update'],
    ['treasurer', 'assets.update'], ['operations_coordinator', 'transactions.read'], ['operations_coordinator', 'reports.financial.export'],
    ['maintenance_team', 'maintenance.assign'], ['maintenance_team', 'maintenance.update'], ['parish_viewer', 'documents.upload'],
    ['parish_viewer', 'assets.value.read'], ['maintenance_team', 'assets.value.read'],
  ];
  for (const [role, action] of forbidden) assert.equal(decideCapability(subject(role), state, action).allowed, false, `${role}: ${action}`);
  for (const action of ALL_ACTIONS) assert.equal(decideCapability(subject('parish_administrator'), state, action).allowed, true);
  assert.deepEqual(ROLE_CATALOG.maintenance_team.navigation, ['overview', 'maintenance', 'documents']);
});
test('unknown action, unknown role, revoked membership and duplicate membership deny', () => {
  const state = fresh(), actor = subject('parish_administrator');
  assert.deepEqual(decideCapability(actor, state, '__proto__'), { allowed: false, code: 'UNKNOWN_ACTION' });
  assert.equal(decideCapability(actor, state, 'reset.everything').allowed, false);
  for (const replacement of [{ ...state.memberships[0]!, role: 'superadmin' }, { ...state.memberships[0]!, status: 'revoked' as const }]) {
    assert.equal(currentRole(actor, { ...state, memberships: [replacement, ...state.memberships.slice(1)] }), null);
  }
  assert.equal(currentRole(actor, { ...state, memberships: [...state.memberships, state.memberships[0]!] }), null);
});
test('suspended parish and tenant mismatch deny even administrator', () => {
  const state = fresh(), actor = subject('parish_administrator');
  rejected(() => requireCapability(actor, { ...state, tenant: { tenant_id: '1', status: 'suspended' } }, 'access.manage'));
  rejected(() => requireCapability({ ...actor, tenantId: '2' }, state, 'access.manage'));
  rejected(() => requireCreateAccess(actor, state, 'assets.create', 'asset', { id: 'new', tenant_id: '2' }));
  rejected(() => requireRecordAccess(actor, { ...state, assets: [{ id: 'foreign', tenant_id: '2' }] }, 'assets.read', 'asset', 'foreign'));
});
test('unsupported policy/schema versions and malformed revisions fail closed', () => {
  const state = fresh(), actor = subject('parish_administrator');
  for (const changed of [{ ...state, schemaVersion: 2 }, { ...state, policyVersion: 'unknown' }, ...[0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1].map(revision => ({ ...state, revision }))]) {
    assert.equal(currentRole(actor, changed), null);
    rejected(() => requireCapability(actor, changed, 'access.manage'));
  }
});
test('financial categories are managed by finance writers and only read by leadership', () => {
  const state = fresh();
  for (const role of ['parish_administrator', 'treasurer'] as const) {
    assert.equal(requireRecordAccess(subject(role), state, 'financial_categories.update', 'financial_category', 'cat1').id, 'cat1');
    requireCreateAccess(subject(role), state, 'financial_categories.create', 'financial_category', { id: 'new-category', tenant_id: '1' });
  }
  requireRecordAccess(subject('parish_leadership'), state, 'financial_categories.read', 'financial_category', 'cat1');
  rejected(() => requireRecordAccess(subject('parish_leadership'), state, 'financial_categories.deactivate', 'financial_category', 'cat1'));
  for (const role of ['operations_coordinator', 'maintenance_team', 'parish_viewer'] as const) rejected(() => requireRecordAccess(subject(role), state, 'financial_categories.read', 'financial_category', 'cat1'));
});
test('maintenance reads its assigned history and direct context without facility-wide expansion', () => {
  const state = fresh(), actor = subject('maintenance_team');
  for (const id of ['t1', 't3', 't4']) assert.equal(requireRecordAccess(actor, state, 'maintenance.read', 'task', id).id, id);
  for (const id of ['t2', 't5']) rejected(() => requireRecordAccess(actor, state, 'maintenance.read', 'task', id));
  assert.equal(requireRecordAccess(actor, state, 'assets.read', 'asset', 'a1').id, 'a1');
  rejected(() => requireRecordAccess(actor, state, 'assets.read', 'asset', 'a2'));
  rejected(() => requireRecordAccess(actor, state, 'transactions.read', 'transaction', 'paid1'));
});
test('task reassignment is evaluated from the current state on every call', () => {
  const state = fresh(), actor = subject('maintenance_team');
  requireRecordAccess(actor, state, 'maintenance.read', 'task', 't1');
  const changed = { ...state, tasks: state.tasks.map(t => t.id === 't1' ? { ...t, assigned_to_principal: 'operations_coordinator' } : t) };
  rejected(() => requireRecordAccess(actor, changed, 'maintenance.read', 'task', 't1'));
});
test('guards return identity references without passing through hidden raw fields', () => {
  const state = fresh();
  const rawAsset = { id: 'a1', tenant_id: '1', acquisition_value: '320.00', private_notes: 'Do not return raw graph data.' };
  state.assets = [rawAsset];
  assert.deepEqual(requireRecordAccess(subject('parish_viewer'), state, 'assets.read', 'asset', 'a1'), { id: 'a1', tenant_id: '1' });
  const rawDocument = { ...doc('operations'), storage_key: 'private-internal-key', private_notes: 'Use a safe DTO after authorization.' };
  state.documents = [rawDocument];
  assert.deepEqual(requireDocumentRead(subject('parish_viewer'), state, 'operations'), { id: 'operations', tenant_id: '1' });
});
test('documents with a transaction link remain financial despite an operational label', () => {
  const state = fresh();
  for (const role of ['operations_coordinator', 'maintenance_team', 'parish_viewer'] as const) rejected(() => requireDocumentRead(subject(role), state, 'linked-finance'));
  for (const role of ['parish_administrator', 'parish_leadership', 'treasurer'] as const) assert.equal(requireDocumentRead(subject(role), state, 'linked-finance').id, 'linked-finance');
});
test('explicit audiences protect unlinked financial and cost-bearing operational documents', () => {
  const state = fresh();
  rejected(() => requireDocumentRead(subject('operations_coordinator'), state, 'unlinked-finance'));
  assert.equal(requireDocumentRead(subject('operations_coordinator'), state, 'cost').id, 'cost');
  for (const role of ['maintenance_team', 'parish_viewer'] as const) rejected(() => requireDocumentRead(subject(role), state, 'cost'));
  rejected(() => requireDocumentRead(subject('parish_leadership'), state, 'private'));
  assert.equal(requireDocumentRead(subject('parish_administrator'), state, 'private').id, 'private');
});
test('missing, unknown, duplicated or changed-byte classification denies every normal reader', () => {
  const state = fresh();
  for (const role of ROLE_IDS) rejected(() => requireDocumentRead(subject(role), state, 'unclassified'), 'UNCLASSIFIED_DOCUMENT');
  for (const policies of [
    state.documentPolicies.map(p => p.document_id === 'operations' ? { ...p, audience: 'public-anyone' } : p),
    state.documentPolicies.map(p => p.document_id === 'operations' ? { ...p, sha256: 'b'.repeat(64) } : p),
    [...state.documentPolicies, state.documentPolicies[0]!],
  ]) rejected(() => requireDocumentRead(subject('parish_administrator'), { ...state, documentPolicies: policies }, 'operations'), 'UNCLASSIFIED_DOCUMENT');
});
test('every document parent must exist and remain within the same bounded task context', () => {
  const state = fresh(), actor = subject('maintenance_team');
  requireDocumentRead(actor, state, 'operations');
  rejected(() => requireDocumentRead(actor, state, 'other-task'));
  rejected(() => requireDocumentRead(actor, state, 'unlinked'));
  const secondAssignment = { ...state, tasks: state.tasks.map(t => t.id === 't2' ? { ...t, assigned_to_principal: actor.principalId } : t) };
  rejected(() => requireDocumentMutation(actor, secondAssignment, 'documents.upload', doc('new', { asset_id: 'a2' }), 'parish_operations'));
  rejected(() => requireDocumentMutation(subject('parish_administrator'), state, 'documents.upload', doc('new', { vendor_id: 'missing' }), 'parish_operations'));
  const foreign = { ...state, vendors: [{ id: 'v1', tenant_id: '2' }] };
  rejected(() => requireDocumentRead(subject('parish_administrator'), foreign, 'operations'));
});
test('document edits authorize before and after scopes and cannot declassify silently', () => {
  const state = fresh(), ops = subject('operations_coordinator');
  rejected(() => requireDocumentMutation(ops, state, 'documents.update', doc('linked-finance'), 'parish_operations'));
  rejected(() => requireDocumentMutation(ops, state, 'documents.update', doc('operations', { transaction_id: 'paid1' }), 'parish_operations'));
  rejected(() => requireDocumentMutation(subject('treasurer'), state, 'documents.update', doc('linked-finance'), 'parish_operations'));
  assert.equal(requireDocumentMutation(subject('parish_administrator'), state, 'documents.update', doc('operations'), 'administrators'), 'administrators');
});
test('Treasurer writes finance documents only and cannot take over operational evidence', () => {
  const state = fresh(), actor = subject('treasurer');
  assert.equal(requireDocumentMutation(actor, state, 'documents.upload', doc('new-finance'), 'finance'), 'finance');
  assert.equal(requireDocumentMutation(actor, state, 'documents.update', doc('unlinked-finance'), 'finance'), 'finance');
  for (const audience of ['parish_operations', 'operations_management', 'administrators']) rejected(() => requireDocumentMutation(actor, state, 'documents.upload', doc('new'), audience));
  for (const action of ['documents.update', 'documents.remove'] as const) {
    rejected(() => requireDocumentMutation(actor, state, action, doc('operations'), 'parish_operations'));
    rejected(() => requireDocumentMutation(actor, state, action, doc('operations'), 'finance'));
  }
});
test('new assigned operational evidence is allowed after completion but never for cancelled or unrelated work', () => {
  const state = fresh(), actor = subject('maintenance_team');
  for (const task_id of ['t1', 't3']) assert.equal(requireDocumentMutation(actor, state, 'documents.upload', doc('new', { task_id }), 'parish_operations'), 'parish_operations');
  for (const task_id of ['t2', 't4', null]) rejected(() => requireDocumentMutation(actor, state, 'documents.upload', doc('new', { task_id }), 'parish_operations'));
  rejected(() => requireDocumentMutation(actor, state, 'documents.update', doc('operations'), 'parish_operations'));
  rejected(() => requireDocumentMutation(actor, state, 'documents.remove', doc('operations'), 'parish_operations'));
  const malformed = { ...state, tasks: state.tasks.map(t => t.id === 't1' ? { ...t, status: 'unknown_state' as typeof t.status } : t) };
  rejected(() => requireDocumentMutation(actor, malformed, 'documents.upload', doc('new'), 'parish_operations'));
});
test('mutation guards reject a read-action substitution and duplicate upload identifier', () => {
  const state = fresh();
  rejected(() => requireDocumentMutation(subject('parish_viewer'), state, 'documents.read' as 'documents.upload', doc('operations'), 'parish_operations'));
  rejected(() => requireDocumentMutation(subject('parish_administrator'), state, 'documents.upload', doc('operations'), 'parish_operations'));
  rejected(() => requireRecordAccess(subject('parish_administrator'), state, 'assets.read', 'task', 't1'));
});
test('deleted evidence is excluded from normal lists but remains guarded in finance history', () => {
  const state = fresh();
  state.documents = state.documents.map(d => d.id === 'linked-finance' ? { ...d, deleted_at: '2026-11-04T15:00:00Z' } : d);
  rejected(() => requireDocumentRead(subject('treasurer'), state, 'linked-finance'));
  assert.equal(requireDocumentRead(subject('treasurer'), state, 'linked-finance', true).id, 'linked-finance');
  rejected(() => requireDocumentRead(subject('operations_coordinator'), state, 'linked-finance', true));
});
test('maintenance work permits narrow progress and append-note payloads', () => {
  const state = fresh(), actor = subject('maintenance_team');
  assert.deepEqual(requireMaintenanceWork(actor, state, 't1', { status: 'completed', note: '  Filter replaced.  ' }), { nextStatus: 'completed', appendNote: 'Filter replaced.' });
  assert.deepEqual(requireMaintenanceWork(actor, state, 't1', { note: 'Inspection begun.' }), { nextStatus: 'open', appendNote: 'Inspection begun.' });
  for (const patch of [{ assigned_to_principal: 'me' }, { priority: 'high' }, { tenant_id: '2' }, { completed_at: 'today' }, { description: 'replace original' }, { status: 'cancelled' }, { status: 'open' }, { note: '  ' }, { note: 'x'.repeat(2001) }]) rejected(() => requireMaintenanceWork(actor, state, 't1', patch));
  for (const id of ['t2', 't3', 't4']) rejected(() => requireMaintenanceWork(actor, state, id, { note: 'Change' }));
});
test('last active administrator cannot be removed or demoted', () => {
  const state = fresh(), admin = subject('parish_administrator');
  rejected(() => requireMembershipChange(admin, state, admin.principalId, 'parish_viewer', 'active'), 'LAST_ADMINISTRATOR');
  rejected(() => requireMembershipChange(admin, state, admin.principalId, 'parish_administrator', 'revoked'), 'LAST_ADMINISTRATOR');
  rejected(() => requireMembershipChange(subject('treasurer'), state, 'parish_viewer', 'parish_administrator', 'active'));
  rejected(() => requireMembershipChange(admin, state, 'missing', 'parish_viewer', 'active'));
});
test('sequential fresh membership commits prevent two administrators from removing the final one', () => {
  const state = fresh(), admin = subject('parish_administrator');
  const promoted = { ...state, memberships: requireMembershipChange(admin, state, 'operations_coordinator', 'parish_administrator', 'active') };
  const demoted = { ...promoted, memberships: requireMembershipChange(admin, promoted, admin.principalId, 'parish_viewer', 'active') };
  rejected(() => requireMembershipChange(subject('operations_coordinator'), demoted, 'operations_coordinator', 'parish_viewer', 'active'), 'LAST_ADMINISTRATOR');
  rejected(() => requireCapability(admin, demoted, 'access.manage'));
});
test('blank principal memberships cannot be counted as remaining administrators', () => {
  const state = fresh(), admin = subject('parish_administrator');
  for (const principal_id of ['', ' ']) {
    const malformed = { ...state, memberships: [...state.memberships, { tenant_id: '1', principal_id, role: 'parish_administrator', status: 'active' as const }] };
    rejected(() => requireMembershipChange(admin, malformed, admin.principalId, 'parish_viewer', 'active'), 'INVALID_MEMBERSHIPS');
    rejected(() => requireMembershipChange(admin, malformed, principal_id, 'parish_viewer', 'revoked'));
  }
});
test('permissions revoked during preparation must be rechecked against the changed snapshot', () => {
  const state = fresh(), actor = subject('treasurer');
  requireCreateAccess(actor, state, 'transactions.create', 'transaction', { id: 'new', tenant_id: '1' });
  const changed = { ...state, memberships: state.memberships.map(m => m.principal_id === actor.principalId ? { ...m, status: 'revoked' as const } : m) };
  rejected(() => requireCreateAccess(actor, changed, 'transactions.create', 'transaction', { id: 'new', tenant_id: '1' }));
});
test('demo sidecar preserves existing identities and reviewed content classifications', () => {
  assert.equal(DEMO_PROFILES.length, 6);
  assert.equal(DEMO_MEMBERSHIPS.find(m => m.principal_id === '9002')?.role, 'operations_coordinator');
  assert.equal(DEMO_MEMBERSHIPS.find(m => m.principal_id === '9003')?.role, 'maintenance_team');
  assert.equal(DEMO_DOCUMENT_POLICIES.length, 12);
  assert.equal(DEMO_DOCUMENT_POLICIES.find(p => p.document_id === '704')?.audience, 'finance');
  assert.equal(DEMO_DOCUMENT_POLICIES.find(p => p.document_id === '711')?.audience, 'operations_management');
  for (const p of DEMO_DOCUMENT_POLICIES) assert.match(p.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(SAFE_OPERATIONAL_TASK_TEXT.map(item => item.task_id), ['501', '509', '510', '511']);
  for (const item of SAFE_OPERATIONAL_TASK_TEXT) {
    assert.match(item.source_description_sha256, /^[a-f0-9]{64}$/);
    assert.equal(item.description.includes('$650'), false);
  }
});
