/**
 * Frontend projections for OMJ-DB-001, not literal SQL rows.
 * Apply data/database-field-map.json at the future service boundary.
 * IDs and decimal amounts remain strings in records.
 */
export type Id = string;
export type DecimalString = string;
export type BusinessDate = string; // YYYY-MM-DD; never a local JavaScript Date.
export type YearMonth = string; // YYYY-MM
export type UtcTimestamp = string; // ISO 8601 UTC, ending in Z.
export type Direction = 'income' | 'expense';
export type ActiveStatus = 'active' | 'inactive';
export type TenantStatus = 'active' | 'suspended';
export type AssetCondition = 'good' | 'fair' | 'poor' | 'needs_repair';
export type AssetStatus = 'active' | 'retired' | 'disposed';
export type TaskStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';
export type TaskPriority = 'low' | 'normal' | 'high';
export type TransactionStatus = 'posted' | 'void';
export type DemoAccessView = 'administrator' | 'read_only';

export interface AuditFields {
  created_at: UtcTimestamp;
  updated_at: UtcTimestamp;
}
export interface TenantOwned extends AuditFields {
  id: Id;
  tenant_id: Id;
}
export interface Tenant extends AuditFields {
  tenant_id: Id;
  external_church_id: string;
  name: string;
  currency: string;
  timezone: string;
  status: TenantStatus;
}
export interface Facility extends TenantOwned {
  name: string;
  type: 'church' | 'hall' | 'rectory' | 'grounds' | 'cemetery' | 'other';
  status: ActiveStatus;
  description?: string | null;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
}
export interface Asset extends TenantOwned {
  name: string;
  inventory_code: string | null;
  category: string;
  facility_id: Id | null;
  quantity: DecimalString;
  unit_of_measure: string;
  condition: AssetCondition;
  status: AssetStatus;
  purchase_date: BusinessDate | null;
  acquisition_value: DecimalString | null;
  notes?: string | null;
}
export interface Vendor extends TenantOwned {
  name: string;
  service_category: string | null;
  status: ActiveStatus;
  contact_name?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  notes?: string | null;
}
export interface FinancialCategory extends TenantOwned {
  name: string;
  direction: Direction;
  is_active: boolean;
}
export interface MaintenanceTask extends TenantOwned {
  title: string;
  description: string | null;
  facility_id: Id | null;
  asset_id: Id | null;
  vendor_id: Id | null;
  assigned_to_principal?: string | null;
  created_by_principal?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: BusinessDate | null;
  completed_at: UtcTimestamp | null;
}
export interface Transaction extends TenantOwned {
  direction: Direction;
  transaction_date: BusinessDate;
  category_id: Id;
  amount: DecimalString;
  currency: string;
  description: string;
  facility_id: Id | null;
  vendor_id: Id | null;
  reference_number?: string | null;
  payment_method?: string | null;
  notes?: string | null;
  status: TransactionStatus;
  voided_at: UtcTimestamp | null;
  void_reason: string | null;
  recorded_by_principal?: string | null;
  // Deliberately no task_id or asset_id: documents provide the evidence bridge.
}
export interface JourneyDocument extends TenantOwned {
  title: string;
  category: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  storage_key: string;
  facility_id: Id | null;
  asset_id: Id | null;
  vendor_id: Id | null;
  task_id: Id | null;
  transaction_id: Id | null;
  deleted_at: UtcTimestamp | null;
  uploaded_by_principal?: string | null;
}
export interface DomainRecords {
  oj_tenants: readonly Tenant[];
  oj_facilities: readonly Facility[];
  oj_assets: readonly Asset[];
  oj_vendors: readonly Vendor[];
  oj_financial_categories: readonly FinancialCategory[];
  oj_maintenance_tasks: readonly MaintenanceTask[];
  oj_transactions: readonly Transaction[];
  oj_documents: readonly JourneyDocument[];
}
export interface CommandContext {
  tenantId: Id;
  canWrite: boolean;
}
export interface FinancialFilters {
  direction?: Direction;
  categoryId?: Id;
  facilityId?: Id | null;
  vendorId?: Id | null;
  status?: TransactionStatus | 'all';
  search?: string;
}
export interface FinancialQuery {
  tenantId: Id;
  period: YearMonth;
  currency?: string;
  filters?: FinancialFilters;
}
