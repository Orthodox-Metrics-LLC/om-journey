import seedJson from '../../data/seed.json' with { type: 'json' }
import type {
  Asset,
  DomainRecords,
  Facility,
  FinancialCategory,
  JourneyDocument,
  MaintenanceTask,
  Tenant,
  Transaction,
  Vendor,
} from '../domain/types.ts'
import {
  ACCESS_POLICY_VERSION,
  ACCESS_SCHEMA_VERSION,
  AccessDeniedError,
  ROLE_CATALOG,
  currentRole,
  decideCapability,
  requireDocumentRead,
  type Action,
  type DocumentAudience,
  type DocumentPolicy,
  type Membership,
  type PolicyState,
  type RoleId,
  type Subject,
} from './role-policy.ts'
import {
  DEMO_ACCESS_META,
  DEMO_DOCUMENT_POLICIES,
  DEMO_MEMBERSHIPS,
  DEMO_PROFILES,
  SAFE_OPERATIONAL_TASK_TEXT,
} from './demo-access.seed.ts'

export interface AccessChangeEvent {
  sequence: number
  tenant_id: string
  actor_principal_id: string
  target_principal_id: string
  old_role: RoleId
  new_role: RoleId
  changed_at: string
  membership_revision: number
  policy_version: string
}

export interface DemoAuthorizationState {
  schemaVersion: number
  policyVersion: string
  revision: number
  sourceSeedVersion: string
  memberships: Membership[]
  documentPolicies: DocumentPolicy[]
  events: AccessChangeEvent[]
}

export const ACCESS_PERSON_STORAGE_KEY = 'omj-demo-preview-principal-v1'

export function seedAuthorization(): DemoAuthorizationState {
  return {
    schemaVersion: ACCESS_SCHEMA_VERSION,
    policyVersion: ACCESS_POLICY_VERSION,
    revision: DEMO_ACCESS_META.revision,
    sourceSeedVersion: DEMO_ACCESS_META.source_seed_version,
    memberships: structuredClone(DEMO_MEMBERSHIPS) as Membership[],
    documentPolicies: structuredClone(DEMO_DOCUMENT_POLICIES) as DocumentPolicy[],
    events: [],
  }
}

export function validateAuthorization(value: unknown): DemoAuthorizationState {
  if (!value || typeof value !== 'object') throw new Error('Stored role access state is missing.')
  const state = value as Partial<DemoAuthorizationState>
  if (state.schemaVersion !== ACCESS_SCHEMA_VERSION || state.policyVersion !== ACCESS_POLICY_VERSION ||
      !Number.isSafeInteger(state.revision) || Number(state.revision) < 1 ||
      !Array.isArray(state.memberships) || !Array.isArray(state.documentPolicies) || !Array.isArray(state.events)) {
    throw new Error('Stored role access state is incompatible with this policy version.')
  }
  return state as DemoAuthorizationState
}

export function policyState(records: DomainRecords, authorization: DemoAuthorizationState): PolicyState {
  const tenant = records.oj_tenants[0]
  return {
    schemaVersion: authorization.schemaVersion,
    policyVersion: authorization.policyVersion,
    revision: authorization.revision,
    tenant: { tenant_id: tenant?.tenant_id ?? '', status: tenant?.status ?? 'suspended' },
    memberships: authorization.memberships,
    assets: records.oj_assets,
    facilities: records.oj_facilities,
    vendors: records.oj_vendors,
    tasks: records.oj_maintenance_tasks,
    transactions: records.oj_transactions,
    financialCategories: records.oj_financial_categories,
    documents: records.oj_documents,
    documentPolicies: authorization.documentPolicies,
  }
}

export function activeSubject(principalId: string): Subject {
  return { tenantId: '1', principalId }
}

export function roleFor(records: DomainRecords, authorization: DemoAuthorizationState, principalId: string): RoleId | null {
  return currentRole(activeSubject(principalId), policyState(records, authorization))
}

export function can(records: DomainRecords, authorization: DemoAuthorizationState, principalId: string, action: Action): boolean {
  return decideCapability(activeSubject(principalId), policyState(records, authorization), action).allowed
}

export function profileFor(principalId: string) {
  return DEMO_PROFILES.find((profile) => profile.principal_id === principalId) ?? null
}

export function profileMemberships(authorization: DemoAuthorizationState) {
  return DEMO_PROFILES.map((profile) => ({
    ...profile,
    membership: authorization.memberships.find((membership) =>
      membership.tenant_id === profile.tenant_id && membership.principal_id === profile.principal_id) ?? null,
  }))
}

const seedTasks = (seedJson as unknown as DomainRecords).oj_maintenance_tasks
const reviewedTasks = new Map<string, (typeof SAFE_OPERATIONAL_TASK_TEXT)[number]>(
  SAFE_OPERATIONAL_TASK_TEXT.map(item => [item.task_id, item]),
)
const originalDescriptions = new Map(seedTasks.map(task => [task.id, task.description]))

/** Internal receipts written atomically by the assigned-work command; never parse work notes out of mixed raw text. */
export interface ReviewedTaskNote {
  tenant_id: string
  task_id: string
  actor_principal_id: string
  recorded_at: string
  text: string
}
export function hasReviewedNarrative(task: MaintenanceTask): boolean {
  return reviewedTasks.get(task.id)?.tenant_id === task.tenant_id
}
const parishNoteDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric',
})
export function formatWorkNote(note: ReviewedTaskNote): string {
  return `Work update · ${parishNoteDate.format(new Date(note.recorded_at))} · ${note.actor_principal_id}\n${note.text}`
}
export function validReviewedTaskNote(value: unknown): value is ReviewedTaskNote {
  if (!value || typeof value !== 'object') return false
  const n = value as Partial<ReviewedTaskNote>
  return typeof n.task_id === 'string' && typeof n.tenant_id === 'string' &&
    reviewedTasks.get(n.task_id)?.tenant_id === n.tenant_id &&
    typeof n.recorded_at === 'string' && Number.isFinite(Date.parse(n.recorded_at)) &&
    typeof n.actor_principal_id === 'string' && Boolean(n.actor_principal_id.trim()) &&
    typeof n.text === 'string' && Boolean(n.text.trim()) && n.text.length <= 2000
}
function safeTasks(
  tasks: readonly MaintenanceTask[], financialAccess: boolean, sourceVersion: string, notes: readonly ReviewedTaskNote[],
): MaintenanceTask[] {
  return tasks.map(task => {
    const review = reviewedTasks.get(task.id)
    if (financialAccess || !review) return task
    if (task.tenant_id !== review.tenant_id) return { ...task, description: null }
    const appends = notes.filter(n => n.tenant_id === task.tenant_id && n.task_id === task.id).map(formatWorkNote)
    const expectedRaw = [originalDescriptions.get(task.id), ...appends].filter(Boolean).join('\n\n')
    // A changed/unreviewed base remains hidden. Independently recorded operational notes stay usable.
    const base = sourceVersion === review.source_version && task.description === expectedRaw ? review.description : null
    return { ...task, description: [base, ...appends].filter(Boolean).join('\n\n') || null }
  })
}

function hideAssetValues(assets: readonly Asset[]): Asset[] {
  return assets.map((asset) => {
    const { acquisition_value: _hidden, ...visible } = assetView(asset)
    return visible as Asset
  })
}

const audit = <T extends { created_at: string; updated_at: string }>(row: T) => ({
  created_at: row.created_at,
  updated_at: row.updated_at,
})
const tenantView = (row: Tenant): Tenant => ({
  tenant_id: row.tenant_id, external_church_id: row.external_church_id, name: row.name,
  currency: row.currency, timezone: row.timezone, status: row.status, ...audit(row),
})
const facilityView = (row: Facility): Facility => ({
  id: row.id, tenant_id: row.tenant_id, name: row.name, type: row.type, status: row.status,
  description: row.description ?? null, address_line1: row.address_line1 ?? null,
  address_line2: row.address_line2 ?? null, city: row.city ?? null, state: row.state ?? null,
  postal_code: row.postal_code ?? null, country: row.country ?? null, ...audit(row),
})
const assetView = (row: Asset): Asset => ({
  id: row.id, tenant_id: row.tenant_id, name: row.name, inventory_code: row.inventory_code,
  category: row.category, facility_id: row.facility_id, quantity: row.quantity,
  unit_of_measure: row.unit_of_measure, condition: row.condition, status: row.status,
  purchase_date: row.purchase_date, acquisition_value: row.acquisition_value,
  notes: row.notes ?? null, ...audit(row),
})
const vendorView = (row: Vendor): Vendor => ({
  id: row.id, tenant_id: row.tenant_id, name: row.name, service_category: row.service_category,
  status: row.status, contact_name: row.contact_name ?? null, phone: row.phone ?? null,
  email: row.email ?? null, website: row.website ?? null, notes: row.notes ?? null, ...audit(row),
})
const categoryView = (row: FinancialCategory): FinancialCategory => ({
  id: row.id, tenant_id: row.tenant_id, name: row.name, direction: row.direction,
  is_active: row.is_active, ...audit(row),
})
const taskView = (row: MaintenanceTask): MaintenanceTask => ({
  id: row.id, tenant_id: row.tenant_id, title: row.title, description: row.description,
  facility_id: row.facility_id, asset_id: row.asset_id, vendor_id: row.vendor_id,
  assigned_to_principal: row.assigned_to_principal ?? null,
  created_by_principal: row.created_by_principal ?? null, status: row.status,
  priority: row.priority, due_date: row.due_date, completed_at: row.completed_at, ...audit(row),
})
const transactionView = (row: Transaction): Transaction => ({
  id: row.id, tenant_id: row.tenant_id, direction: row.direction,
  transaction_date: row.transaction_date, category_id: row.category_id, amount: row.amount,
  currency: row.currency, description: row.description, facility_id: row.facility_id,
  vendor_id: row.vendor_id, reference_number: row.reference_number ?? null,
  payment_method: row.payment_method ?? null, notes: row.notes ?? null, status: row.status,
  voided_at: row.voided_at, void_reason: row.void_reason,
  recorded_by_principal: row.recorded_by_principal ?? null, ...audit(row),
})
const documentView = (row: JourneyDocument): JourneyDocument => ({
  id: row.id, tenant_id: row.tenant_id, title: row.title, category: row.category,
  original_filename: row.original_filename, mime_type: row.mime_type, size_bytes: row.size_bytes,
  facility_id: row.facility_id, asset_id: row.asset_id, vendor_id: row.vendor_id,
  task_id: row.task_id, transaction_id: row.transaction_id, deleted_at: row.deleted_at,
  uploaded_by_principal: row.uploaded_by_principal ?? null, ...audit(row),
  // Storage locators and digests remain inside the repository boundary.
} as JourneyDocument)

export interface AccessProjection {
  role: RoleId | null
  records: DomainRecords
  visibleDocumentCount: number
  scopeLabel: string
}

/** Allowlisted records for a single rendered access context; screens never receive the unrestricted graph. */
export function projectRecords(
  records: DomainRecords,
  authorization: DemoAuthorizationState,
  principalId: string,
  reviewedTaskNotes: readonly ReviewedTaskNote[] = [],
): AccessProjection {
  const state = policyState(records, authorization)
  const subject = activeSubject(principalId)
  const role = currentRole(subject, state)
  if (!role) {
    return {
      role: null,
      records: { oj_tenants: records.oj_tenants.map(tenantView), oj_assets: [], oj_facilities: [], oj_vendors: [], oj_financial_categories: [], oj_maintenance_tasks: [], oj_transactions: [], oj_documents: [] },
      visibleDocumentCount: 0,
      scopeLabel: 'No active parish access',
    }
  }
  const financial = ROLE_CATALOG[role].capabilities.includes('transactions.read')
  let tasks = [...records.oj_maintenance_tasks]
  let assets = [...records.oj_assets]
  let facilities = [...records.oj_facilities]
  let vendors = [...records.oj_vendors]
  if (role === 'maintenance_team') {
    tasks = tasks.filter((task) => task.assigned_to_principal === principalId)
    const assetIds = new Set(tasks.map((task) => task.asset_id).filter(Boolean))
    const facilityIds = new Set(tasks.map((task) => task.facility_id).filter(Boolean))
    const vendorIds = new Set(tasks.map((task) => task.vendor_id).filter(Boolean))
    assets = assets.filter((row) => assetIds.has(row.id))
    facilities = facilities.filter((row) => facilityIds.has(row.id))
    vendors = vendors.filter((row) => vendorIds.has(row.id))
  }
  assets = ROLE_CATALOG[role].capabilities.includes('assets.value.read')
    ? assets.map(assetView)
    : hideAssetValues(assets)
  const documents = records.oj_documents.filter((document) => {
    try { requireDocumentRead(subject, state, document.id); return true }
    catch (error) { if (error instanceof AccessDeniedError) return false; throw error }
  })
  return {
    role,
    records: {
      oj_tenants: records.oj_tenants.map(tenantView),
      oj_facilities: facilities.map(facilityView),
      oj_assets: assets,
      oj_vendors: vendors.map(vendorView),
      oj_financial_categories: financial ? records.oj_financial_categories.map(categoryView) : [],
      oj_maintenance_tasks: safeTasks(tasks, financial, authorization.sourceSeedVersion, reviewedTaskNotes).map(taskView),
      oj_transactions: financial ? records.oj_transactions.map(transactionView) : [],
      oj_documents: documents.map(documentView),
    },
    visibleDocumentCount: documents.length,
    scopeLabel: role === 'maintenance_team' ? 'Your assigned work' : role === 'operations_coordinator' ? 'Parish operations' : 'Parish records',
  }
}

export function readableAudience(audience: DocumentAudience): string {
  return ({
    parish_operations: 'Parish operations',
    operations_management: 'Operations management',
    finance: 'Finance and leadership',
    administrators: 'Parish administrators',
  })[audience]
}
