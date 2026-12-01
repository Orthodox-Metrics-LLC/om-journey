/** OM Journey demo policy reference. Trusted adapters must load fresh state and apply safe DTO projections. */
export const ROLE_IDS = ['parish_administrator', 'parish_leadership', 'treasurer', 'operations_coordinator', 'maintenance_team', 'parish_viewer'] as const;
export type RoleId = typeof ROLE_IDS[number];
export const ACCESS_SCHEMA_VERSION = 1;
export const ACCESS_POLICY_VERSION = 'omj-rbac-1';
export type EntityKind = 'asset' | 'facility' | 'vendor' | 'task' | 'transaction' | 'financial_category';
export const ACTION_CATALOG = {
  'overview.read': null, 'access.self.read': null, 'access.read': null, 'access.manage': null,
  'assets.read': 'asset', 'assets.value.read': 'asset', 'assets.create': 'asset', 'assets.update': 'asset', 'assets.lifecycle': 'asset', 'assets.move': 'asset',
  'facilities.read': 'facility', 'facilities.create': 'facility', 'facilities.update': 'facility', 'facilities.deactivate': 'facility',
  'vendors.read': 'vendor', 'vendors.create': 'vendor', 'vendors.update': 'vendor', 'vendors.deactivate': 'vendor',
  'maintenance.read': 'task', 'maintenance.create': 'task', 'maintenance.update': 'task', 'maintenance.assign': 'task', 'maintenance.transition': 'task', 'maintenance.work': 'task',
  'transactions.read': 'transaction', 'transactions.create': 'transaction', 'transactions.void': 'transaction', 'transactions.correct': 'transaction',
  'financial_categories.read': 'financial_category', 'financial_categories.create': 'financial_category', 'financial_categories.update': 'financial_category', 'financial_categories.deactivate': 'financial_category',
  'reports.operational.read': null, 'reports.operational.export': null, 'reports.financial.read': null, 'reports.financial.export': null,
  'documents.read': null, 'documents.history.read': null, 'documents.upload': null, 'documents.update': null, 'documents.remove': null, 'documents.classify': null,
} as const satisfies Record<string, EntityKind | null>;
export type Action = keyof typeof ACTION_CATALOG;
export const ALL_ACTIONS = Object.keys(ACTION_CATALOG) as Action[];
export type ModuleId = 'overview' | 'assets' | 'income-expenses' | 'facilities' | 'maintenance' | 'vendors' | 'reports' | 'documents';
export const MODULES: readonly ModuleId[] = ['overview', 'assets', 'income-expenses', 'facilities', 'maintenance', 'vendors', 'reports', 'documents'];
const common: Action[] = ['overview.read', 'access.self.read'];
const operationalRead: Action[] = ['assets.read', 'facilities.read', 'vendors.read', 'maintenance.read', 'documents.read', 'reports.operational.read', 'reports.operational.export'];
const financialRead: Action[] = ['transactions.read', 'financial_categories.read', 'reports.financial.read', 'reports.financial.export', 'documents.history.read', 'assets.value.read'];
const documentWrite: Action[] = ['documents.upload', 'documents.update', 'documents.remove'];
const operationsWrite: Action[] = ['assets.create', 'assets.update', 'assets.lifecycle', 'assets.move', 'facilities.create', 'facilities.update', 'facilities.deactivate', 'vendors.create', 'vendors.update', 'vendors.deactivate', 'maintenance.create', 'maintenance.update', 'maintenance.assign', 'maintenance.transition', 'maintenance.work'];
export const AUDIENCES = ['parish_operations', 'operations_management', 'finance', 'administrators'] as const;
export type DocumentAudience = typeof AUDIENCES[number];
export interface RoleDefinition { label: string; summary: string; capabilities: readonly Action[]; navigation: readonly ModuleId[]; taskScope: 'parish' | 'assigned'; documentWriteAudiences: readonly DocumentAudience[]; }
export const ROLE_CATALOG: Readonly<Record<RoleId, RoleDefinition>> = {
  parish_administrator: { label: 'Parish Administrator', summary: 'Manage parish records and Journey access.', capabilities: ALL_ACTIONS, navigation: MODULES, taskScope: 'parish', documentWriteAudiences: AUDIENCES },
  parish_leadership: { label: 'Parish Leadership', summary: 'Review parish operations and finances without editing records.', capabilities: [...common, ...operationalRead, ...financialRead], navigation: MODULES, taskScope: 'parish', documentWriteAudiences: [] },
  treasurer: { label: 'Treasurer', summary: 'Record and review finances with operational context.', capabilities: [...common, ...operationalRead, ...financialRead, ...documentWrite, 'transactions.create', 'transactions.void', 'transactions.correct', 'financial_categories.create', 'financial_categories.update', 'financial_categories.deactivate'], navigation: MODULES, taskScope: 'parish', documentWriteAudiences: ['finance'] },
  operations_coordinator: { label: 'Operations Coordinator', summary: 'Manage facilities, assets, vendors and maintenance without ledger access.', capabilities: [...common, ...operationalRead, ...operationsWrite, ...documentWrite, 'assets.value.read'], navigation: MODULES.filter(m => m !== 'income-expenses'), taskScope: 'parish', documentWriteAudiences: ['parish_operations', 'operations_management'] },
  maintenance_team: { label: 'Maintenance Team', summary: 'Carry out assigned work and add its operational evidence.', capabilities: [...common, 'maintenance.read', 'maintenance.work', 'assets.read', 'facilities.read', 'vendors.read', 'documents.read', 'documents.upload'], navigation: ['overview', 'maintenance', 'documents'], taskScope: 'assigned', documentWriteAudiences: ['parish_operations'] },
  parish_viewer: { label: 'Read-only Viewer', summary: 'Read operational records and permitted documents without financial details.', capabilities: [...common, ...operationalRead], navigation: MODULES.filter(m => m !== 'income-expenses'), taskScope: 'parish', documentWriteAudiences: [] },
};
export interface Subject { tenantId: string; principalId: string; }
export interface OwnedRef { id: string; tenant_id: string; }
export interface Membership { tenant_id: string; principal_id: string; role: string; status: 'active' | 'revoked'; }
export interface TaskRef extends OwnedRef {
  assigned_to_principal?: string | null; status: 'open' | 'in_progress' | 'completed' | 'cancelled';
  facility_id: string | null; asset_id: string | null; vendor_id: string | null;
}
export interface DocumentRef extends OwnedRef {
  sha256: string; facility_id: string | null; asset_id: string | null; vendor_id: string | null;
  task_id: string | null; transaction_id: string | null; deleted_at?: string | null;
}
export interface DocumentPolicy { tenant_id: string; document_id: string; sha256: string; audience: string; source_version: string; }
export interface PolicyState {
  schemaVersion: number; policyVersion: string; revision: number;
  tenant: { tenant_id: string; status: string }; memberships: readonly Membership[];
  assets: readonly OwnedRef[]; facilities: readonly OwnedRef[]; vendors: readonly OwnedRef[];
  tasks: readonly TaskRef[]; transactions: readonly OwnedRef[]; financialCategories: readonly OwnedRef[]; documents: readonly DocumentRef[];
  documentPolicies: readonly DocumentPolicy[];
}
export type Decision = { allowed: true; role: RoleId } | { allowed: false; code: 'UNKNOWN_ACTION' | 'NO_ACCESS' | 'NOT_ALLOWED' };
export class AccessDeniedError extends Error {
  readonly code: string;
  constructor(code = 'NOT_ALLOWED') { super('This action is not available for the current parish access.'); this.name = 'AccessDeniedError'; this.code = code; }
}
function deny(code?: string): never { throw new AccessDeniedError(code); }
const isRole = (value: string): value is RoleId => (ROLE_IDS as readonly string[]).includes(value);
const isAudience = (value: string): value is DocumentAudience => (AUDIENCES as readonly string[]).includes(value);
const isAction = (value: string): value is Action => Object.hasOwn(ACTION_CATALOG, value);
const validId = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
export function currentRole(subject: Subject, state: PolicyState): RoleId | null {
  if (state.schemaVersion !== ACCESS_SCHEMA_VERSION || state.policyVersion !== ACCESS_POLICY_VERSION || !Number.isSafeInteger(state.revision) || state.revision < 1) return null;
  if (!validId(subject.tenantId) || !validId(subject.principalId) || state.tenant.tenant_id !== subject.tenantId || state.tenant.status !== 'active') return null;
  const found = state.memberships.filter(m => m.tenant_id === subject.tenantId && m.principal_id === subject.principalId);
  if (found.length !== 1) return null;
  const member = found[0]!;
  return member.status === 'active' && isRole(member.role) ? member.role : null;
}
/** Capability only: suitable for UI availability. It does not authorize a particular record. */
export function decideCapability(subject: Subject, state: PolicyState, action: string): Decision {
  if (!isAction(action)) return { allowed: false, code: 'UNKNOWN_ACTION' };
  const role = currentRole(subject, state);
  if (!role) return { allowed: false, code: 'NO_ACCESS' };
  return ROLE_CATALOG[role].capabilities.includes(action) ? { allowed: true, role } : { allowed: false, code: 'NOT_ALLOWED' };
}
export function requireCapability(subject: Subject, state: PolicyState, action: string): RoleId {
  const result = decideCapability(subject, state, action);
  return result.allowed ? result.role : deny(result.code);
}
function unique<T extends OwnedRef>(rows: readonly T[], id: string, tenantId: string): T {
  const found = rows.filter(r => r.id === id && r.tenant_id === tenantId);
  return validId(id) && found.length === 1 ? found[0]! : deny();
}
function rows(state: PolicyState, kind: EntityKind): readonly OwnedRef[] {
  return ({ asset: state.assets, facility: state.facilities, vendor: state.vendors, task: state.tasks, transaction: state.transactions, financial_category: state.financialCategories })[kind];
}
const taskLinks = [['facility_id', 'facility'], ['asset_id', 'asset'], ['vendor_id', 'vendor']] as const;
function validateTaskLinks(subject: Subject, state: PolicyState, task: TaskRef): void {
  for (const [field, kind] of taskLinks) {
    const id = task[field];
    if (id !== null) unique(rows(state, kind), id, subject.tenantId);
  }
}
function assigned(subject: Subject, state: PolicyState, task: TaskRef): boolean {
  if (task.tenant_id !== subject.tenantId || task.assigned_to_principal !== subject.principalId) return false;
  validateTaskLinks(subject, state, task);
  return true;
}
/** Load resource metadata from the current trusted graph, never from the submitted form. */
export function requireRecordAccess(subject: Subject, state: PolicyState, action: string, kind: EntityKind, id: string): OwnedRef {
  const role = requireCapability(subject, state, action);
  if (!isAction(action) || ACTION_CATALOG[action] !== kind || action.endsWith('.create')) deny();
  const record = unique(rows(state, kind), id, subject.tenantId);
  if (kind === 'task') validateTaskLinks(subject, state, record as TaskRef);
  if (role === 'maintenance_team') {
    if (kind === 'task') { if (!assigned(subject, state, record as TaskRef)) deny(); }
    else {
      const field = taskLinks.find(([, k]) => k === kind)?.[0];
      if (!field || !state.tasks.some(t => t[field] === id && assigned(subject, state, t))) deny();
    }
  }
  return { id: record.id, tenant_id: record.tenant_id };
}
/** Also run the existing domain validator on a proposed record and all its references. */
export function requireCreateAccess(subject: Subject, state: PolicyState, action: string, kind: EntityKind, proposed: OwnedRef): void {
  requireCapability(subject, state, action);
  if (!isAction(action) || !action.endsWith('.create') || ACTION_CATALOG[action] !== kind || proposed.tenant_id !== subject.tenantId || !validId(proposed.id)) deny();
}
function effectiveAudience(document: DocumentRef, audience: string): DocumentAudience {
  if (!isAudience(audience)) return deny('UNCLASSIFIED_DOCUMENT');
  return document.transaction_id !== null && audience !== 'administrators' ? 'finance' : audience;
}
function storedAudience(state: PolicyState, document: DocumentRef): DocumentAudience {
  const matching = state.documentPolicies.filter(p => p.tenant_id === document.tenant_id && p.document_id === document.id);
  const policy = matching.length === 1 ? matching[0] : undefined;
  if (!policy || !/^[a-f0-9]{64}$/i.test(document.sha256) || policy.sha256 !== document.sha256 || !validId(policy.source_version)) deny('UNCLASSIFIED_DOCUMENT');
  return effectiveAudience(document, policy.audience);
}
function audienceAllowed(role: RoleId, audience: DocumentAudience): boolean {
  if (audience === 'administrators') return role === 'parish_administrator';
  if (audience === 'finance') return ROLE_CATALOG[role].capabilities.includes('transactions.read');
  if (audience === 'operations_management') return ROLE_CATALOG[role].capabilities.includes('assets.value.read');
  return true;
}
const documentLinks = [...taskLinks, ['task_id', 'task'], ['transaction_id', 'transaction']] as const;
const readAction: Record<EntityKind, Action> = { asset: 'assets.read', facility: 'facilities.read', vendor: 'vendors.read', task: 'maintenance.read', transaction: 'transactions.read', financial_category: 'financial_categories.read' };
function requireDocumentScope(subject: Subject, state: PolicyState, document: DocumentRef, audience: DocumentAudience, role: RoleId): void {
  if (document.tenant_id !== subject.tenantId || !validId(document.id) || !audienceAllowed(role, audience)) deny();
  for (const [field, kind] of documentLinks) {
    const id = document[field];
    if (id !== null) requireRecordAccess(subject, state, readAction[kind], kind, id);
  }
  if (role === 'maintenance_team') {
    if (!document.task_id) deny();
    const task = unique(state.tasks, document.task_id, subject.tenantId);
    for (const [field] of taskLinks) if (document[field] !== null && document[field] !== task[field]) deny();
  }
}
/** UI, related lists, previews, bytes/downloads and exports must all call the scoped read boundary. */
export function requireDocumentRead(subject: Subject, state: PolicyState, id: string, history = false): OwnedRef {
  const role = requireCapability(subject, state, history ? 'documents.history.read' : 'documents.read');
  const document = unique(state.documents, id, subject.tenantId);
  if (document.deleted_at && !history) deny();
  requireDocumentScope(subject, state, document, storedAudience(state, document), role);
  return { id: document.id, tenant_id: document.tenant_id };
}
/** Pass the authoritative previous record via state and validate BOTH existing and proposed scopes. */
export function requireDocumentMutation(subject: Subject, state: PolicyState, action: 'documents.upload' | 'documents.update' | 'documents.remove', proposed: DocumentRef, requestedAudience: string): DocumentAudience {
  if (!['documents.upload', 'documents.update', 'documents.remove'].includes(action)) deny('UNKNOWN_ACTION');
  const role = requireCapability(subject, state, action);
  if (!/^[a-f0-9]{64}$/i.test(proposed.sha256)) deny('UNCLASSIFIED_DOCUMENT');
  const after = effectiveAudience(proposed, requestedAudience);
  if (!ROLE_CATALOG[role].documentWriteAudiences.includes(after)) deny();
  if (action !== 'documents.upload') {
    requireDocumentRead(subject, state, proposed.id);
    const previous = unique(state.documents, proposed.id, subject.tenantId);
    const before = storedAudience(state, previous);
    if (!ROLE_CATALOG[role].documentWriteAudiences.includes(before)) deny();
    if (before !== after) requireCapability(subject, state, 'documents.classify');
  } else if (state.documents.some(d => d.id === proposed.id && d.tenant_id === subject.tenantId)) deny();
  requireDocumentScope(subject, state, proposed, after, role);
  if (role === 'maintenance_team' && !['open', 'in_progress', 'completed'].includes(unique(state.tasks, proposed.task_id!, subject.tenantId).status)) deny();
  return after; // Commit the validated classification alongside metadata and bytes.
}
export interface MaintenanceWorkResult { nextStatus: TaskRef['status']; appendNote: string | null; }
/** This is a narrow command, not permission to PATCH arbitrary task fields. Server/repository sets timestamps. */
export function requireMaintenanceWork(subject: Subject, state: PolicyState, taskId: string, patch: Readonly<Record<string, unknown>>): MaintenanceWorkResult {
  requireRecordAccess(subject, state, 'maintenance.work', 'task', taskId);
  const task = unique(state.tasks, taskId, subject.tenantId);
  if (!patch || Array.isArray(patch) || typeof patch !== 'object' || Object.keys(patch).some(k => k !== 'status' && k !== 'note')) deny();
  if (task.status !== 'open' && task.status !== 'in_progress') deny();
  const next = patch.status ?? task.status;
  const allowed = task.status === 'open' ? ['open', 'in_progress', 'completed'] : ['in_progress', 'completed'];
  if (typeof next !== 'string' || !allowed.includes(next)) deny();
  if (patch.note !== undefined && (typeof patch.note !== 'string' || !patch.note.trim() || patch.note.length > 2000)) deny();
  const note = typeof patch.note === 'string' ? patch.note.trim() : null;
  if (next === task.status && note === null) deny();
  return { nextStatus: next as TaskRef['status'], appendNote: note };
}
/** Execute inside the same serialized commit as the membership update, reading the latest membership set. */
export function requireMembershipChange(subject: Subject, state: PolicyState, targetPrincipalId: string, newRole: string, newStatus: string): readonly Membership[] {
  requireCapability(subject, state, 'access.manage');
  if (!validId(targetPrincipalId) || !isRole(newRole) || !['active', 'revoked'].includes(newStatus)) deny();
  const current = state.memberships.filter(m => m.tenant_id === subject.tenantId);
  if (new Set(current.map(m => m.principal_id)).size !== current.length || current.some(m => !validId(m.principal_id) || !isRole(m.role) || !['active', 'revoked'].includes(m.status))) deny('INVALID_MEMBERSHIPS');
  if (current.filter(m => m.principal_id === targetPrincipalId).length !== 1) deny();
  const next = state.memberships.map(m => m.tenant_id === subject.tenantId && m.principal_id === targetPrincipalId ? { ...m, role: newRole, status: newStatus as Membership['status'] } : { ...m });
  if (!next.some(m => m.tenant_id === subject.tenantId && m.status === 'active' && m.role === 'parish_administrator')) deny('LAST_ADMINISTRATOR');
  return next;
}

