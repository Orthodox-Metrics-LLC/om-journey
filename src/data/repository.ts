import seedJson from '../../data/seed.json' with { type: 'json' }
import fileManifest from '../../data/document-files.json' with { type: 'json' }
import type {
  Asset,
  AssetCondition,
  Direction,
  DomainRecords,
  FinancialFilters,
  JourneyDocument,
  MaintenanceTask,
  TaskPriority,
  Transaction,
  YearMonth,
} from '../domain/types.ts'
import { decimalToCents } from '../domain/money.ts'
import { buildFinancialReport, financialReportCsv, normalizeFinancialFilters } from '../domain/financial-report.ts'
import { validateAsset, validateDocument, validateTask, validateTransaction } from '../domain/rules.ts'
import {
  seedAuthorization,
  validateAuthorization,
  policyState,
  activeSubject,
  hasReviewedNarrative,
  validReviewedTaskNote,
  formatWorkNote,
  type ReviewedTaskNote,
  type DemoAuthorizationState,
  type AccessChangeEvent,
} from '../auth/access.ts'
import {
  ACCESS_POLICY_VERSION,
  requireCapability,
  requireCreateAccess,
  requireDocumentMutation,
  requireDocumentRead,
  requireMaintenanceWork,
  requireMembershipChange,
  requireRecordAccess,
  type DocumentAudience,
  type RoleId,
} from '../auth/role-policy.ts'
import { randomUuid, sha256Blob as sha256 } from './browser-crypto.ts'

export const DEMO_CONTEXT = {
  tenantId: '1',
  currency: 'USD',
  principal: '9001',
  businessDate: '2026-11-04',
  now: '2026-11-04T15:00:00Z',
  timezone: 'America/New_York',
} as const
export const DEMO_DATE = DEMO_CONTEXT.businessDate
export const DEMO_NOW = DEMO_CONTEXT.now
const DB_NAME = 'om-journey-demo-v1'
const DB_VERSION = 1
const STATE_KEY = 'current'
const STATE_SCHEMA = 3
const COLLECTIONS = [
  'oj_tenants', 'oj_facilities', 'oj_assets', 'oj_vendors',
  'oj_financial_categories', 'oj_maintenance_tasks', 'oj_transactions', 'oj_documents',
] as const

export interface StoredFinancialFilters {
  search: string
  direction: Direction | ''
  categoryId: string
  facilityId: string
  vendorId: string
  status: 'posted' | 'void' | 'all'
}

export interface FinancialExportReceipt {
  filename: string
  byteLength: number
  rowIds: string[]
  rowCount: number
  period: string
  filters: FinancialFilters
  totalsCents: { incomeCents: number; expenseCents: number; netCents: number }
  domainRevision: number
  downloadInitiatedAt: string
  actorPrincipalId: string
}

export interface FinancialPrintReceipt {
  rowIds: string[]
  rowCount: number
  period: string
  filters: FinancialFilters
  totalsCents: { incomeCents: number; expenseCents: number; netCents: number }
  domainRevision: number
  renderedAt: string
  actorPrincipalId: string
}

export interface FinancialCsvResult {
  blob: Blob
  receipt: FinancialExportReceipt
}

export interface DemoViewState {
  financeByPrincipal: Record<string, StoredFinancialFilters>
  reportByPrincipal: Record<string, StoredFinancialFilters>
  guide: {
    mariaOctoberUtilitiesCompleted: boolean
    mariaProofVersion?: 2
    operations?: { assetId?: string; warrantyId?: string; taskId?: string }
    maintenanceExpense?: { invoiceId?: string; expenseId?: string }
    monthlyActivity?: { csv?: FinancialExportReceipt; print?: FinancialPrintReceipt }
  }
  reviewedTaskNotes?: ReviewedTaskNote[]
  legacyPrincipal?: string
}

export interface DemoState {
  schemaVersion: number
  generation: string
  records: DomainRecords
  period: YearMonth
  authorization: DemoAuthorizationState
  revision: number
  view: DemoViewState
}

export interface NewTransaction {
  direction: Direction
  transaction_date: string
  category_id: string
  amount: string
  description: string
  facility_id: string | null
  vendor_id: string | null
  reference_number: string | null
  payment_method: string | null
}

export interface NewDocument {
  title: string
  category: string
  facility_id: string | null
  asset_id?: string | null
  vendor_id?: string | null
  task_id?: string | null
  transaction_id?: string | null
  audience: DocumentAudience
  file: File
}

export interface NewAsset {
  name: string
  inventory_code: string | null
  category: string
  facility_id: string | null
  quantity: string
  unit_of_measure: string
  condition: AssetCondition
  status: 'active' | 'retired' | 'disposed'
  purchase_date: string | null
  acquisition_value: string | null
  notes: string | null
}

export interface NewMaintenanceTask {
  title: string
  description: string | null
  facility_id: string | null
  asset_id: string | null
  vendor_id: string | null
  assigned_to_principal: string
  priority: TaskPriority
  due_date: string | null
}

export interface RepositoryTestHooks {
  beforeHash?: () => Promise<void>
  afterStatePut?: (transaction: IDBTransaction) => void
  afterFilePut?: (transaction: IDBTransaction) => void
  beforeResetWrites?: (transaction: IDBTransaction) => void
}

export interface RepositoryOptions {
  indexedDB?: IDBFactory | null
  fetch?: typeof fetch
  databaseName?: string
  baseUrl?: string
  hooks?: RepositoryTestHooks
}

export class RepositoryRecoveryError extends Error {
  readonly recoverable = true
  constructor(message: string, readonly cause?: unknown) {
    super(message)
    this.name = 'RepositoryRecoveryError'
  }
}

const clone = <T,>(value: T): T => structuredClone(value)

function seedState(generation = randomUuid()): DemoState {
  return {
    schemaVersion: STATE_SCHEMA,
    generation,
    records: clone(seedJson as unknown as DomainRecords),
    period: '2026-10',
    authorization: seedAuthorization(),
    revision: 1,
    view: { financeByPrincipal: {}, reportByPrincipal: {}, guide: { mariaOctoberUtilitiesCompleted: false } },
  }
}

function isYearMonth(value: unknown): value is YearMonth {
  return typeof value === 'string' && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)
}

function storedFilters(value: unknown): StoredFinancialFilters {
  const input = value && typeof value === 'object' ? value as Partial<StoredFinancialFilters> : {}
  return {
    search: typeof input.search === 'string' ? input.search : '',
    direction: input.direction === 'income' || input.direction === 'expense' ? input.direction : '',
    categoryId: typeof input.categoryId === 'string' ? input.categoryId : '',
    facilityId: typeof input.facilityId === 'string' ? input.facilityId : '',
    vendorId: typeof input.vendorId === 'string' ? input.vendorId : '',
    status: input.status === 'void' || input.status === 'all' ? input.status : 'posted',
  }
}

function migrateFilterMap(value: unknown): Record<string, StoredFinancialFilters> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).map(([principalId, filters]) => [principalId, storedFilters(filters)]))
}

function migrateAndValidateState(value: unknown): DemoState {
  if (!value || typeof value !== 'object') throw new RepositoryRecoveryError('Stored demo state is not readable.')
  const input = value as Partial<DemoState>
  if (input.schemaVersion !== undefined && ![1, 2, STATE_SCHEMA].includes(input.schemaVersion)) {
    throw new RepositoryRecoveryError('Stored demo schema is newer than this application.')
  }
  if (!input.records || typeof input.records !== 'object') throw new RepositoryRecoveryError('Stored demo records are missing.')
  for (const name of COLLECTIONS) {
    if (!Array.isArray((input.records as unknown as Record<string, unknown>)[name])) {
      throw new RepositoryRecoveryError(`Stored collection ${name} is missing or invalid.`)
    }
  }
  if (!isYearMonth(input.period)) throw new RepositoryRecoveryError('Stored financial month is invalid.')
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1) {
    throw new RepositoryRecoveryError('Stored revision is invalid.')
  }
  const records = input.records as DomainRecords
  if (records.oj_tenants.length !== 1 || records.oj_tenants[0]?.tenant_id !== DEMO_CONTEXT.tenantId) {
    throw new RepositoryRecoveryError('Stored parish identity is incompatible with this demo.')
  }
  const tenantIds = new Set(records.oj_tenants.map((row) => row.tenant_id))
  const ownedCollections: Array<[string, readonly { id: string; tenant_id: string }[]]> = [
    ['oj_facilities', records.oj_facilities], ['oj_assets', records.oj_assets],
    ['oj_vendors', records.oj_vendors], ['oj_financial_categories', records.oj_financial_categories],
    ['oj_maintenance_tasks', records.oj_maintenance_tasks], ['oj_transactions', records.oj_transactions],
    ['oj_documents', records.oj_documents],
  ]
  for (const [name, rows] of ownedCollections) {
    if (rows.some((row) => typeof row.id !== 'string' || !row.id || !tenantIds.has(row.tenant_id))) {
      throw new RepositoryRecoveryError(`Stored ${name} contains an invalid parish reference.`)
    }
  }
  const ids = <T extends { id: string }>(rows: readonly T[]) => new Set(rows.map((row) => row.id))
  const facilityIds = ids(records.oj_facilities)
  const assetIds = ids(records.oj_assets)
  const vendorIds = ids(records.oj_vendors)
  const categoryIds = ids(records.oj_financial_categories)
  const taskIds = ids(records.oj_maintenance_tasks)
  const transactionIds = ids(records.oj_transactions)
  const linked = (value: string | null, set: Set<string>) => value === null || set.has(value)
  if (records.oj_assets.some((row) => !linked(row.facility_id, facilityIds)) ||
      records.oj_maintenance_tasks.some((row) => !linked(row.facility_id, facilityIds) || !linked(row.asset_id, assetIds) || !linked(row.vendor_id, vendorIds)) ||
      records.oj_transactions.some((row) => !categoryIds.has(row.category_id) || !linked(row.facility_id, facilityIds) || !linked(row.vendor_id, vendorIds)) ||
      records.oj_documents.some((row) => !linked(row.facility_id, facilityIds) || !linked(row.asset_id, assetIds) || !linked(row.vendor_id, vendorIds) || !linked(row.task_id, taskIds) || !linked(row.transaction_id, transactionIds))) {
    throw new RepositoryRecoveryError('Stored records contain incompatible linked IDs.')
  }
  const generation = typeof input.generation === 'string' && input.generation
    ? input.generation
    : `migrated-${input.revision}`
  let authorization: DemoAuthorizationState
  try {
    if (input.authorization) authorization = validateAuthorization(input.authorization)
    else if (input.schemaVersion !== STATE_SCHEMA) authorization = seedAuthorization()
    else throw new Error('Stored role access state is missing.')
  } catch (error) {
    throw new RepositoryRecoveryError('Stored role access state is invalid.', error)
  }
  const reviewedTaskNotes = input.view?.reviewedTaskNotes ?? []
  if (!Array.isArray(reviewedTaskNotes) || !reviewedTaskNotes.every(validReviewedTaskNote)) {
    throw new RepositoryRecoveryError('Stored operational note history is invalid.')
  }
  return {
    schemaVersion: STATE_SCHEMA,
    generation,
    records,
    period: input.period,
    authorization,
    revision: input.revision!,
    view: {
      legacyPrincipal: (input as unknown as { access?: string }).access === 'read_only' ? 'demo:viewer' : undefined,
      reviewedTaskNotes: clone(reviewedTaskNotes),
      guide: {
        // Earlier booleans could be set by a different void actor. They do not prove this guide step.
        mariaOctoberUtilitiesCompleted: input.view?.guide?.mariaProofVersion === 2 &&
          input.view.guide.mariaOctoberUtilitiesCompleted === true,
        mariaProofVersion: 2,
        operations: {
          assetId: typeof input.view?.guide?.operations?.assetId === 'string' ? input.view.guide.operations.assetId : undefined,
          warrantyId: typeof input.view?.guide?.operations?.warrantyId === 'string' ? input.view.guide.operations.warrantyId : undefined,
          taskId: typeof input.view?.guide?.operations?.taskId === 'string' ? input.view.guide.operations.taskId : undefined,
        },
        maintenanceExpense: {
          invoiceId: typeof input.view?.guide?.maintenanceExpense?.invoiceId === 'string' ? input.view.guide.maintenanceExpense.invoiceId : undefined,
          expenseId: typeof input.view?.guide?.maintenanceExpense?.expenseId === 'string' ? input.view.guide.maintenanceExpense.expenseId : undefined,
        },
        monthlyActivity: input.view?.guide?.monthlyActivity
          ? clone(input.view.guide.monthlyActivity)
          : undefined,
      },
      financeByPrincipal: input.view?.financeByPrincipal && typeof input.view.financeByPrincipal === 'object'
        ? migrateFilterMap(input.view.financeByPrincipal)
        : (() => {
          const legacy = (input.view as unknown as { finance?: { search?: unknown; direction?: unknown } } | undefined)?.finance
          if (!legacy) return {} as Record<string, StoredFinancialFilters>
          return {
            '9001': storedFilters({
              search: typeof legacy.search === 'string' ? legacy.search : '',
              direction: legacy.direction === 'income' || legacy.direction === 'expense' ? legacy.direction : '',
            }),
          }
        })(),
      reportByPrincipal: migrateFilterMap(input.view?.reportByPrincipal),
    },
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Browser storage request failed.'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('Browser storage transaction was cancelled.'))
    transaction.onerror = () => reject(transaction.error ?? new Error('Browser storage transaction failed.'))
  })
}

async function settleAborted(transaction: IDBTransaction, done: Promise<void>) {
  try { transaction.abort() } catch { /* already settled */ }
  try { await done } catch { /* preserve the original enqueue error */ }
}

async function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, DB_VERSION)
    let settled = false
    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      reject(error)
    }
    request.onblocked = () => fail(new Error('Browser storage upgrade is blocked by another open tab. Close it and retry.'))
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('state')) database.createObjectStore('state')
      if (!database.objectStoreNames.contains('files')) database.createObjectStore('files')
    }
    request.onsuccess = () => {
      if (settled) { request.result.close(); return }
      settled = true
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => fail(request.error ?? new Error('IndexedDB is unavailable.'))
  })
}

function appBaseUrl(explicit?: string) {
  const environment = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env
  return explicit ?? environment?.BASE_URL ?? '/'
}

function fixtureUrl(path: string, base: string) {
  const cleanBase = base.endsWith('/') ? base : `${base}/`
  return `${cleanBase}${path.replace(/^\//, '')}`
}

async function fixtureBlobs(fetcher: typeof fetch, baseUrl: string): Promise<Map<string, Blob>> {
  const blobs = new Map<string, Blob>()
  await Promise.all(fileManifest.files.map(async (fixture) => {
    const response = await fetcher(fixtureUrl(fixture.public_url, baseUrl))
    if (!response.ok) throw new RepositoryRecoveryError(`Could not load sample file ${fixture.original_filename}.`)
    const blob = await response.blob()
    const type = blob.type.split(';')[0]
    if (blob.size !== fixture.size_bytes || (type && type !== fixture.mime_type) || await sha256(blob) !== fixture.sha256) {
      throw new RepositoryRecoveryError(`Sample file ${fixture.original_filename} failed byte validation.`)
    }
    blobs.set(fixture.storage_key, new Blob([blob], { type: fixture.mime_type }))
  }))
  return blobs
}

function nextId(rows: readonly { id: string }[]): string {
  let maximum = 0n
  for (const row of rows) {
    if (!/^\d+$/.test(row.id)) continue
    const value = BigInt(row.id)
    if (value > maximum) maximum = value
  }
  return String(maximum + 1n)
}

interface SessionNamespace {
  state: DemoState
  files: Map<string, Blob>
  queue: Promise<void>
}
const sessions = new Map<string, SessionNamespace>()

export interface JourneyRepository {
  readonly persistent: boolean
  snapshot(): DemoState
  reload(): Promise<DemoState>
  setPeriod(period: YearMonth): Promise<void>
  setFinanceFilters(filters: FinancialFilters, principalId: string): Promise<void>
  setReportFilters(filters: FinancialFilters, principalId: string): Promise<void>
  exportFinancialCsv(query: { period: YearMonth; filters?: FinancialFilters }, principalId: string): Promise<FinancialCsvResult>
  recordFinancialPrint(query: { period: YearMonth; filters?: FinancialFilters }, principalId: string): Promise<FinancialPrintReceipt>
  addTransaction(input: NewTransaction, principalId: string): Promise<Transaction>
  voidTransaction(id: string, reason: string, principalId: string): Promise<Transaction>
  addDocument(input: NewDocument, principalId: string): Promise<JourneyDocument>
  createAsset(input: NewAsset, principalId: string): Promise<Asset>
  updateAssetCondition(id: string, condition: AssetCondition, principalId: string): Promise<Asset>
  createMaintenanceTask(input: NewMaintenanceTask, principalId: string): Promise<MaintenanceTask>
  addProjectorWarranty(assetId: string, principalId: string): Promise<JourneyDocument>
  completeMaintenanceTask(taskId: string, principalId: string): Promise<MaintenanceTask>
  addNovemberHvacInvoice(principalId: string): Promise<JourneyDocument>
  postInvoiceExpense(invoiceId: string, confirmedPaid: boolean, principalId: string): Promise<Transaction>
  changeMembership(actorPrincipalId: string, targetPrincipalId: string, newRole: RoleId, expectedRevision: number): Promise<AccessChangeEvent>
  updateAssignedTask(taskId: string, patch: { status?: 'in_progress' | 'completed'; note?: string }, principalId: string): Promise<DomainRecords['oj_maintenance_tasks'][number]>
  getDocumentFile(documentId: string, principalId: string): Promise<Blob>
  reset(): Promise<void>
}

export class DemoRepository implements JourneyRepository {
  private constructor(
    private state: DemoState,
    private readonly database: IDBDatabase | null,
    readonly persistent: boolean,
    private readonly namespace: string,
    private readonly fetcher: typeof fetch,
    private readonly baseUrl: string,
    private readonly hooks?: RepositoryTestHooks,
  ) {}

  static async create(options: RepositoryOptions = {}): Promise<DemoRepository> {
    const namespace = options.databaseName ?? DB_NAME
    const factory = options.indexedDB === undefined ? globalThis.indexedDB : options.indexedDB
    const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
    const baseUrl = appBaseUrl(options.baseUrl)
    if (!factory) {
      let session = sessions.get(namespace)
      if (!session) {
        const files = await fixtureBlobs(fetcher, baseUrl)
        session = { state: seedState(), files, queue: Promise.resolve() }
        sessions.set(namespace, session)
      }
      return new DemoRepository(clone(session.state), null, false, namespace, fetcher, baseUrl, options.hooks)
    }
    let database: IDBDatabase
    try {
      database = await openDatabase(factory, namespace)
    } catch (error) {
      if (error instanceof Error && error.message.includes('blocked')) {
        throw new RepositoryRecoveryError(error.message, error)
      }
      const files = await fixtureBlobs(fetcher, baseUrl)
      let session = sessions.get(namespace)
      if (!session) {
        session = { state: seedState(), files, queue: Promise.resolve() }
        sessions.set(namespace, session)
      }
      return new DemoRepository(clone(session.state), null, false, namespace, fetcher, baseUrl, options.hooks)
    }
    const read = database.transaction('state', 'readonly')
    const stored = await requestResult<unknown>(read.objectStore('state').get(STATE_KEY))
    await transactionDone(read)
    if (stored !== undefined) {
      try {
        return new DemoRepository(migrateAndValidateState(stored), database, true, namespace, fetcher, baseUrl, options.hooks)
      } catch (error) {
        database.close()
        throw error
      }
    }
    const files = await fixtureBlobs(fetcher, baseUrl)
    const seed = seedState()
    const transaction = database.transaction(['state', 'files'], 'readwrite')
    const done = transactionDone(transaction)
    const existing = await requestResult<unknown>(transaction.objectStore('state').get(STATE_KEY))
    let state: DemoState
    if (existing !== undefined) {
      state = migrateAndValidateState(existing)
    } else {
      try {
        transaction.objectStore('state').put(seed, STATE_KEY)
        for (const [key, blob] of files) transaction.objectStore('files').put(blob, key)
      } catch (error) {
        await settleAborted(transaction, done)
        database.close()
        throw new RepositoryRecoveryError('Sample data could not be initialized.', error)
      }
      state = seed
    }
    await done
    return new DemoRepository(state, database, true, namespace, fetcher, baseUrl, options.hooks)
  }

  snapshot(): DemoState { return clone(this.state) }

  async reload(): Promise<DemoState> {
    if (!this.database) {
      this.state = clone(sessions.get(this.namespace)!.state)
      return this.snapshot()
    }
    const transaction = this.database.transaction('state', 'readonly')
    const stored = await requestResult<unknown>(transaction.objectStore('state').get(STATE_KEY))
    await transactionDone(transaction)
    this.state = migrateAndValidateState(stored)
    return this.snapshot()
  }

  private async commit(
    stores: ('state' | 'files')[],
    change: (current: DemoState, files?: IDBObjectStore, transaction?: IDBTransaction) => DemoState,
  ): Promise<DemoState> {
    if (!this.database) {
      const session = sessions.get(this.namespace)!
      let release!: () => void
      const previous = session.queue
      session.queue = new Promise<void>((resolve) => { release = resolve })
      await previous
      try {
        const next = change(clone(session.state))
        session.state = clone(next)
        this.state = clone(next)
        return this.snapshot()
      } finally { release() }
    }
    const transaction = this.database.transaction(stores, 'readwrite')
    const done = transactionDone(transaction)
    try {
      const current = migrateAndValidateState(await requestResult<unknown>(transaction.objectStore('state').get(STATE_KEY)))
      const next = change(current, stores.includes('files') ? transaction.objectStore('files') : undefined, transaction)
      transaction.objectStore('state').put(next, STATE_KEY)
      this.hooks?.afterStatePut?.(transaction)
      await done
      this.state = clone(next)
      return this.snapshot()
    } catch (error) {
      await settleAborted(transaction, done)
      throw error
    }
  }

  async setPeriod(period: YearMonth): Promise<void> {
    if (!isYearMonth(period)) throw new Error('Choose a valid financial month.')
    await this.commit(['state'], (current) => ({ ...current, period, revision: current.revision + 1 }))
  }

  async setFinanceFilters(filters: FinancialFilters, principalId: string): Promise<void> {
    await this.commit(['state'], (current) => ({
      ...current,
      revision: current.revision + 1,
      view: {
        ...current.view,
        financeByPrincipal: {
          ...current.view.financeByPrincipal,
          [principalId]: storedFilters(filters),
        },
      },
    }))
  }

  async setReportFilters(filters: FinancialFilters, principalId: string): Promise<void> {
    await this.commit(['state'], (current) => ({
      ...current,
      revision: current.revision + 1,
      view: {
        ...current.view,
        reportByPrincipal: {
          ...current.view.reportByPrincipal,
          [principalId]: storedFilters(filters),
        },
      },
    }))
  }

  async exportFinancialCsv(
    query: { period: YearMonth; filters?: FinancialFilters },
    principalId: string,
  ): Promise<FinancialCsvResult> {
    let result!: FinancialCsvResult
    await this.commit(['state'], (current) => {
      requireCapability(activeSubject(principalId), policyState(current.records, current.authorization), 'reports.financial.export')
      if (!isYearMonth(query.period)) throw new Error('Choose a valid financial month.')
      const model = buildFinancialReport(current.records, {
        tenantId: DEMO_CONTEXT.tenantId,
        period: query.period,
        currency: DEMO_CONTEXT.currency,
        filters: normalizeFinancialFilters(query.filters),
      })
      const bytes = new TextEncoder().encode(financialReportCsv(model))
      const receipt: FinancialExportReceipt = {
        filename: `omj-financial-${query.period}.csv`,
        byteLength: bytes.byteLength,
        rowIds: model.rowIds,
        rowCount: model.rowCount,
        period: query.period,
        filters: model.filters,
        totalsCents: {
          incomeCents: model.incomeCents,
          expenseCents: model.expenseCents,
          netCents: model.netCents,
        },
        domainRevision: current.revision + 1,
        downloadInitiatedAt: DEMO_NOW,
        actorPrincipalId: principalId,
      }
      result = { blob: new Blob([bytes], { type: 'text/csv;charset=utf-8' }), receipt }
      return {
        ...current,
        revision: current.revision + 1,
        view: {
          ...current.view,
          guide: { ...current.view.guide, monthlyActivity: { ...current.view.guide.monthlyActivity, csv: receipt } },
        },
      }
    })
    return result
  }

  async recordFinancialPrint(
    query: { period: YearMonth; filters?: FinancialFilters },
    principalId: string,
  ): Promise<FinancialPrintReceipt> {
    let receipt!: FinancialPrintReceipt
    await this.commit(['state'], (current) => {
      requireCapability(activeSubject(principalId), policyState(current.records, current.authorization), 'reports.financial.export')
      if (!isYearMonth(query.period)) throw new Error('Choose a valid financial month.')
      const model = buildFinancialReport(current.records, {
        tenantId: DEMO_CONTEXT.tenantId,
        period: query.period,
        currency: DEMO_CONTEXT.currency,
        filters: normalizeFinancialFilters(query.filters),
      })
      receipt = {
        rowIds: model.rowIds,
        rowCount: model.rowCount,
        period: query.period,
        filters: model.filters,
        totalsCents: {
          incomeCents: model.incomeCents,
          expenseCents: model.expenseCents,
          netCents: model.netCents,
        },
        domainRevision: current.revision + 1,
        renderedAt: DEMO_NOW,
        actorPrincipalId: principalId,
      }
      return {
        ...current,
        revision: current.revision + 1,
        view: {
          ...current.view,
          guide: { ...current.view.guide, monthlyActivity: { ...current.view.guide.monthlyActivity, print: receipt } },
        },
      }
    })
    return receipt
  }

  async createAsset(input: NewAsset, principalId: string): Promise<Asset> {
    let created!: Asset
    await this.commit(['state'], (current) => {
      const receiptId = current.view.guide.operations?.assetId
      if (receiptId) {
        const existing = current.records.oj_assets.find((row) => row.id === receiptId)
        if (existing && existing.name === input.name && existing.inventory_code === input.inventory_code &&
            existing.category === input.category && existing.facility_id === input.facility_id &&
            existing.quantity === input.quantity && existing.unit_of_measure === input.unit_of_measure) {
          created = existing
          return current
        }
      }
      created = {
        ...input,
        id: nextId(current.records.oj_assets),
        tenant_id: DEMO_CONTEXT.tenantId,
        created_at: DEMO_CONTEXT.now,
        updated_at: DEMO_CONTEXT.now,
      }
      requireCreateAccess(activeSubject(principalId), policyState(current.records, current.authorization), 'assets.create', 'asset', created)
      validateAsset(created, current.records, DEMO_CONTEXT.tenantId)
      const projector = input.name.trim() === 'Parish Hall projector' &&
        input.inventory_code?.trim().toUpperCase() === 'ELE-020' && input.facility_id === '102'
      return {
        ...current,
        revision: current.revision + 1,
        view: projector ? {
          ...current.view,
          guide: { ...current.view.guide, operations: { ...current.view.guide.operations, assetId: created.id } },
        } : current.view,
        records: { ...current.records, oj_assets: [...current.records.oj_assets, created] },
      }
    })
    return clone(created)
  }

  async updateAssetCondition(id: string, condition: AssetCondition, principalId: string): Promise<Asset> {
    let updated!: Asset
    await this.commit(['state'], (current) => {
      const previous = current.records.oj_assets.find((row) => row.id === id)
      if (!previous) throw new Error('This record is unavailable.')
      requireRecordAccess(activeSubject(principalId), policyState(current.records, current.authorization), 'assets.update', 'asset', id)
      updated = { ...previous, condition, updated_at: DEMO_CONTEXT.now }
      validateAsset(updated, current.records, DEMO_CONTEXT.tenantId, previous)
      return {
        ...current,
        revision: current.revision + 1,
        records: { ...current.records, oj_assets: current.records.oj_assets.map((row) => row.id === id ? updated : row) },
      }
    })
    return clone(updated)
  }

  async createMaintenanceTask(input: NewMaintenanceTask, principalId: string): Promise<MaintenanceTask> {
    let created!: MaintenanceTask
    await this.commit(['state'], (current) => {
      const receiptId = current.view.guide.operations?.taskId
      if (receiptId) {
        const existing = current.records.oj_maintenance_tasks.find((row) => row.id === receiptId)
        if (existing && existing.title === input.title && existing.asset_id === input.asset_id &&
            existing.facility_id === input.facility_id &&
            existing.assigned_to_principal === input.assigned_to_principal) {
          created = existing
          return current
        }
      }
      const assignee = current.authorization.memberships.find((membership) =>
        membership.tenant_id === DEMO_CONTEXT.tenantId &&
        membership.principal_id === input.assigned_to_principal && membership.status === 'active')
      if (!assignee) throw new Error('Choose an active parish person.')
      created = {
        ...input,
        id: nextId(current.records.oj_maintenance_tasks),
        tenant_id: DEMO_CONTEXT.tenantId,
        status: 'open',
        completed_at: null,
        created_by_principal: principalId,
        created_at: DEMO_CONTEXT.now,
        updated_at: DEMO_CONTEXT.now,
      }
      requireCreateAccess(activeSubject(principalId), policyState(current.records, current.authorization), 'maintenance.create', 'task', created)
      requireCapability(activeSubject(principalId), policyState(current.records, current.authorization), 'maintenance.assign')
      validateTask(created, current.records, DEMO_CONTEXT.tenantId)
      const projector = input.title.trim() === 'Repair Parish Hall projector' &&
        input.asset_id === current.view.guide.operations?.assetId &&
        input.facility_id === '102' && input.assigned_to_principal === '9003'
      return {
        ...current,
        revision: current.revision + 1,
        view: projector ? {
          ...current.view,
          guide: { ...current.view.guide, operations: { ...current.view.guide.operations, taskId: created.id } },
        } : current.view,
        records: { ...current.records, oj_maintenance_tasks: [...current.records.oj_maintenance_tasks, created] },
      }
    })
    return clone(created)
  }

  async addTransaction(input: NewTransaction, principalId: string): Promise<Transaction> {
    let created!: Transaction
    await this.commit(['state'], (current) => {
      requireCapability(activeSubject(principalId), policyState(current.records, current.authorization), 'transactions.create')
      created = {
        ...input,
        id: nextId(current.records.oj_transactions),
        tenant_id: DEMO_CONTEXT.tenantId,
        currency: DEMO_CONTEXT.currency,
        status: 'posted',
        voided_at: null,
        void_reason: null,
        notes: null,
        recorded_by_principal: principalId,
        created_at: DEMO_CONTEXT.now,
        updated_at: DEMO_CONTEXT.now,
      }
      validateTransaction(created, current.records, DEMO_CONTEXT.tenantId)
      return {
        ...current,
        revision: current.revision + 1,
        records: { ...current.records, oj_transactions: [...current.records.oj_transactions, created] },
      }
    })
    return clone(created)
  }

  async voidTransaction(id: string, reason: string, principalId: string): Promise<Transaction> {
    let updated!: Transaction
    await this.commit(['state'], (current) => {
      const previous = current.records.oj_transactions.find((row) => row.id === id)
      if (!previous) throw new Error('Financial entry not found.')
      requireRecordAccess(activeSubject(principalId), policyState(current.records, current.authorization), 'transactions.void', 'transaction', id)
      updated = { ...previous, status: 'void', void_reason: reason, voided_at: DEMO_CONTEXT.now, updated_at: DEMO_CONTEXT.now }
      validateTransaction(updated, current.records, DEMO_CONTEXT.tenantId, previous)
      return {
        ...current,
        revision: current.revision + 1,
        view: {
          ...current.view,
          guide: {
            ...current.view.guide,
            mariaProofVersion: 2,
            mariaOctoberUtilitiesCompleted: current.view.guide.mariaOctoberUtilitiesCompleted ||
              (principalId === 'demo:treasurer' && previous.recorded_by_principal === principalId &&
                previous.transaction_date.startsWith('2026-10') &&
                previous.direction === 'expense' && decimalToCents(previous.amount) === 10_000 && previous.category_id === '406' &&
                Boolean(reason.trim())),
          },
        },
        records: { ...current.records, oj_transactions: current.records.oj_transactions.map((row) => row.id === id ? updated : row) },
      }
    })
    return clone(updated)
  }

  async addDocument(input: NewDocument, principalId: string): Promise<JourneyDocument> {
    return this.storeDocument(input, principalId)
  }

  private async storeDocument(
    input: NewDocument,
    principalId: string,
    workflowBinding?: 'projectorWarranty' | 'novemberHvacInvoice',
  ): Promise<JourneyDocument> {
    const allowed = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'text/csv'])
    if (!allowed.has(input.file.type)) throw new Error('Choose a PDF, PNG, JPEG, TXT, or CSV file.')
    if (input.file.size > 5 * 1024 * 1024) throw new Error('Choose a file no larger than 5 MB.')
    await this.hooks?.beforeHash?.()
    const checksum = await sha256(input.file)
    let created!: JourneyDocument
    if (!this.database) {
      const session = sessions.get(this.namespace)!
      let release!: () => void
      const previous = session.queue
      session.queue = new Promise<void>((resolve) => { release = resolve })
      await previous
      try {
        const current = clone(session.state)
        const existingBindingId = workflowBinding === 'projectorWarranty'
          ? current.view.guide.operations?.warrantyId
          : workflowBinding === 'novemberHvacInvoice' ? current.view.guide.maintenanceExpense?.invoiceId : undefined
        if (existingBindingId) {
          const existing = current.records.oj_documents.find((row) => row.id === existingBindingId)
          if (existing) { created = existing; return clone(created) }
        }
        created = this.buildDocument(current, input, checksum, principalId)
        validateDocument(created, current.records, DEMO_CONTEXT.tenantId)
        const effectiveAudience = requireDocumentMutation(activeSubject(principalId), policyState(current.records, current.authorization), 'documents.upload', created, input.audience)
        const next = this.withDocument(current, created, effectiveAudience, workflowBinding)
        session.files.set(created.storage_key, input.file)
        session.state = clone(next)
        this.state = clone(next)
      } finally { release() }
      return clone(created)
    }
    await this.commit(['state', 'files'], (current, files, transaction) => {
      const existingBindingId = workflowBinding === 'projectorWarranty'
        ? current.view.guide.operations?.warrantyId
        : workflowBinding === 'novemberHvacInvoice' ? current.view.guide.maintenanceExpense?.invoiceId : undefined
      if (existingBindingId) {
        const existing = current.records.oj_documents.find((row) => row.id === existingBindingId)
        if (existing) { created = existing; return current }
      }
      created = this.buildDocument(current, input, checksum, principalId)
      validateDocument(created, current.records, DEMO_CONTEXT.tenantId)
      const effectiveAudience = requireDocumentMutation(activeSubject(principalId), policyState(current.records, current.authorization), 'documents.upload', created, input.audience)
      try {
        files!.put(input.file, created.storage_key)
        this.hooks?.afterFilePut?.(transaction!)
      } catch (error) {
        try { transaction!.abort() } catch { /* settled by outer boundary */ }
        throw error
      }
      return this.withDocument(current, created, effectiveAudience, workflowBinding)
    })
    return clone(created)
  }

  private buildDocument(current: DemoState, input: NewDocument, checksum: string, principalId: string): JourneyDocument {
    const id = nextId(current.records.oj_documents)
    return {
      id,
      tenant_id: DEMO_CONTEXT.tenantId,
      title: input.title.trim(),
      category: input.category,
      original_filename: input.file.name,
      mime_type: input.file.type,
      size_bytes: input.file.size,
      sha256: checksum,
      storage_key: `omj/demo/v1/${DEMO_CONTEXT.tenantId}/${id}/${randomUuid()}`,
      facility_id: input.facility_id,
      asset_id: input.asset_id ?? null, vendor_id: input.vendor_id ?? null,
      task_id: input.task_id ?? null, transaction_id: input.transaction_id ?? null, deleted_at: null,
      uploaded_by_principal: principalId,
      created_at: DEMO_CONTEXT.now, updated_at: DEMO_CONTEXT.now,
    }
  }

  private withDocument(
    current: DemoState,
    document: JourneyDocument,
    audience: DocumentAudience,
    workflowBinding?: 'projectorWarranty' | 'novemberHvacInvoice',
  ): DemoState {
    return {
      ...current,
      revision: current.revision + 1,
      authorization: {
        ...current.authorization,
        revision: current.authorization.revision + 1,
        documentPolicies: [...current.authorization.documentPolicies, {
          tenant_id: DEMO_CONTEXT.tenantId,
          document_id: document.id,
          sha256: document.sha256,
          audience,
          source_version: `demo-${current.revision + 1}`,
        }],
      },
      view: workflowBinding ? {
        ...current.view,
        guide: {
          ...current.view.guide,
          ...(workflowBinding === 'projectorWarranty'
            ? { operations: { ...current.view.guide.operations, warrantyId: document.id } }
            : { maintenanceExpense: { ...current.view.guide.maintenanceExpense, invoiceId: document.id } }),
        },
      } : current.view,
      records: { ...current.records, oj_documents: [...current.records.oj_documents, document] },
    }
  }

  async addProjectorWarranty(assetId: string, principalId: string): Promise<JourneyDocument> {
    const latest = await this.reload()
    const existingId = latest.view.guide.operations?.warrantyId
    if (existingId) {
      const existing = latest.records.oj_documents.find((row) => row.id === existingId)
      if (existing?.asset_id === assetId) return clone(existing)
    }
    if (latest.view.guide.operations?.assetId !== assetId) {
      throw new Error('Create this workflow’s projector before adding its warranty.')
    }
    const asset = latest.records.oj_assets.find((row) => row.id === assetId)
    if (!asset || asset.facility_id !== '102') throw new Error('The projector is no longer linked to Parish Hall.')
    const response = await this.fetcher(fixtureUrl('/pass2/Parish-Hall-projector-warranty.pdf', this.baseUrl))
    if (!response.ok) throw new Error('The sample projector warranty could not be loaded.')
    const blob = await response.blob()
    if (blob.size !== 64937 || await sha256(blob) !== '28d3b2e077a064e13c4d420c77227b021b1fcbc75a72f666b13d72dfc1982eb5') {
      throw new Error('The sample projector warranty failed byte validation.')
    }
    const file = new File([blob], 'Parish Hall projector warranty.pdf', { type: 'application/pdf' })
    return this.storeDocument({
      title: 'Parish Hall projector warranty',
      category: 'Warranty',
      facility_id: '102',
      asset_id: assetId,
      audience: 'parish_operations',
      file,
    }, principalId, 'projectorWarranty')
  }

  async completeMaintenanceTask(taskId: string, principalId: string): Promise<MaintenanceTask> {
    let updated!: MaintenanceTask
    await this.commit(['state'], (current) => {
      const previous = current.records.oj_maintenance_tasks.find((row) => row.id === taskId)
      if (!previous) throw new Error('This record is unavailable.')
      requireRecordAccess(activeSubject(principalId), policyState(current.records, current.authorization), 'maintenance.transition', 'task', taskId)
      if (previous.status === 'completed') { updated = previous; return current }
      updated = { ...previous, status: 'completed', completed_at: DEMO_CONTEXT.now, updated_at: DEMO_CONTEXT.now }
      validateTask(updated, current.records, DEMO_CONTEXT.tenantId, previous)
      return {
        ...current,
        revision: current.revision + 1,
        records: {
          ...current.records,
          oj_maintenance_tasks: current.records.oj_maintenance_tasks.map((row) => row.id === taskId ? updated : row),
        },
      }
    })
    return clone(updated)
  }

  async addNovemberHvacInvoice(principalId: string): Promise<JourneyDocument> {
    const latest = await this.reload()
    const existingId = latest.view.guide.maintenanceExpense?.invoiceId
    if (existingId) {
      const existing = latest.records.oj_documents.find((row) => row.id === existingId)
      if (existing) {
        requireDocumentRead(activeSubject(principalId), policyState(latest.records, latest.authorization), existing.id)
        return clone(existing)
      }
    }
    const task = latest.records.oj_maintenance_tasks.find((row) => row.id === '501')
    if (!task || task.status !== 'completed' || task.completed_at !== DEMO_CONTEXT.now ||
        task.asset_id !== '206' || task.facility_id !== '102' || task.vendor_id !== '301') {
      throw new Error('Complete the November HVAC task before attaching its invoice.')
    }
    const response = await this.fetcher(fixtureUrl('/pass2/November-HVAC-service-invoice.pdf', this.baseUrl))
    if (!response.ok) throw new Error('The sample November HVAC invoice could not be loaded.')
    const blob = await response.blob()
    if (blob.size !== 65059 || await sha256(blob) !== '56086455a1e94d78c25ee1f55db4fd4343f1f7ab3766f1949df5351e7840228f') {
      throw new Error('The sample November HVAC invoice failed byte validation.')
    }
    const file = new File([blob], 'November HVAC service invoice.pdf', { type: 'application/pdf' })
    return this.storeDocument({
      title: 'November HVAC service invoice',
      category: 'Receipt',
      facility_id: '102',
      asset_id: '206',
      vendor_id: '301',
      task_id: '501',
      transaction_id: null,
      audience: 'finance',
      file,
    }, principalId, 'novemberHvacInvoice')
  }

  async postInvoiceExpense(invoiceId: string, confirmedPaid: boolean, principalId: string): Promise<Transaction> {
    if (!confirmedPaid) throw new Error('Confirm that this payment was already made.')
    let created!: Transaction
    await this.commit(['state'], (current) => {
      requireCapability(activeSubject(principalId), policyState(current.records, current.authorization), 'transactions.create')
      const document = current.records.oj_documents.find((row) => row.id === invoiceId)
      if (!document || current.view.guide.maintenanceExpense?.invoiceId !== invoiceId) {
        throw new Error('This invoice is unavailable for posting.')
      }
      requireDocumentRead(activeSubject(principalId), policyState(current.records, current.authorization), invoiceId)
      if (document.deleted_at) throw new Error('Deleted evidence cannot be posted again.')
      if (document.transaction_id) {
        requireRecordAccess(activeSubject(principalId), policyState(current.records, current.authorization), 'transactions.read', 'transaction', document.transaction_id)
        const existing = current.records.oj_transactions.find((row) => row.id === document.transaction_id)
        if (!existing) throw new Error('The recorded expense is unavailable.')
        if (existing.status !== 'posted') throw new Error('The linked expense is no longer posted and cannot be posted again.')
        created = existing
        return current
      }
      if (document.task_id !== '501' || document.asset_id !== '206' ||
          document.facility_id !== '102' || document.vendor_id !== '301') {
        throw new Error('The invoice context changed. Review it before posting.')
      }
      created = {
        id: nextId(current.records.oj_transactions),
        tenant_id: DEMO_CONTEXT.tenantId,
        direction: 'expense',
        transaction_date: DEMO_CONTEXT.businessDate,
        category_id: '407',
        amount: '650.00',
        currency: DEMO_CONTEXT.currency,
        description: 'November HVAC filter replacement',
        facility_id: '102',
        vendor_id: '301',
        reference_number: 'GS-HVAC-1104',
        payment_method: null,
        notes: null,
        status: 'posted',
        voided_at: null,
        void_reason: null,
        recorded_by_principal: principalId,
        created_at: DEMO_CONTEXT.now,
        updated_at: DEMO_CONTEXT.now,
      }
      validateTransaction(created, current.records, DEMO_CONTEXT.tenantId)
      const linked = { ...document, transaction_id: created.id, updated_at: DEMO_CONTEXT.now }
      const recordsWithTransaction = {
        ...current.records,
        oj_transactions: [...current.records.oj_transactions, created],
      }
      validateDocument(linked, recordsWithTransaction, DEMO_CONTEXT.tenantId, document)
      requireDocumentMutation(activeSubject(principalId), policyState(recordsWithTransaction, current.authorization), 'documents.update', linked, 'finance')
      return {
        ...current,
        revision: current.revision + 1,
        view: {
          ...current.view,
          guide: {
            ...current.view.guide,
            maintenanceExpense: { ...current.view.guide.maintenanceExpense, invoiceId, expenseId: created.id },
          },
        },
        records: {
          ...current.records,
          oj_transactions: [...current.records.oj_transactions, created],
          oj_documents: current.records.oj_documents.map((row) => row.id === invoiceId ? linked : row),
        },
      }
    })
    return clone(created)
  }

  async changeMembership(
    actorPrincipalId: string,
    targetPrincipalId: string,
    newRole: RoleId,
    expectedRevision: number,
  ): Promise<AccessChangeEvent> {
    let event!: AccessChangeEvent
    await this.commit(['state'], (current) => {
      if (current.authorization.revision !== expectedRevision) {
        throw new Error('This role changed elsewhere. Refresh the current assignment and try again.')
      }
      const state = policyState(current.records, current.authorization)
      const previous = current.authorization.memberships.find((membership) =>
        membership.tenant_id === DEMO_CONTEXT.tenantId && membership.principal_id === targetPrincipalId)
      if (!previous) throw new Error('This sample member is unavailable.')
      if (previous.status === 'active' && previous.role === newRole) {
        throw new Error('Choose a different role before saving.')
      }
      const memberships = requireMembershipChange(
        activeSubject(actorPrincipalId), state, targetPrincipalId, newRole, 'active',
      )
      event = {
        sequence: current.authorization.events.length + 1,
        tenant_id: DEMO_CONTEXT.tenantId,
        actor_principal_id: actorPrincipalId,
        target_principal_id: targetPrincipalId,
        old_role: previous.role as RoleId,
        new_role: newRole,
        changed_at: DEMO_CONTEXT.now,
        membership_revision: current.authorization.revision + 1,
        policy_version: ACCESS_POLICY_VERSION,
      }
      return {
        ...current,
        revision: current.revision + 1,
        authorization: {
          ...current.authorization,
          revision: current.authorization.revision + 1,
          memberships: [...memberships],
          events: [...current.authorization.events, event],
        },
      }
    })
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('omj-demo-access')
      channel.postMessage({ type: 'membership-change', revision: event.membership_revision })
      channel.close()
    }
    return clone(event)
  }

  async updateAssignedTask(
    taskId: string,
    patch: { status?: 'in_progress' | 'completed'; note?: string },
    principalId: string,
  ) {
    let updated!: DomainRecords['oj_maintenance_tasks'][number]
    await this.commit(['state'], (current) => {
      const currentTask = current.records.oj_maintenance_tasks.find((task) => task.id === taskId)
      if (!currentTask) throw new Error('This record is unavailable.')
      const result = requireMaintenanceWork(
        activeSubject(principalId), policyState(current.records, current.authorization), taskId, patch,
      )
      const note: ReviewedTaskNote | null = result.appendNote ? {
        tenant_id: currentTask.tenant_id, task_id: taskId, actor_principal_id: principalId,
        recorded_at: DEMO_CONTEXT.now, text: result.appendNote,
      } : null
      updated = {
        ...currentTask,
        status: result.nextStatus,
        description: note ? [currentTask.description, formatWorkNote(note)].filter(Boolean).join('\n\n') : currentTask.description,
        completed_at: result.nextStatus === 'completed' ? DEMO_CONTEXT.now : null,
        updated_at: DEMO_CONTEXT.now,
      }
      validateTask(updated, current.records, DEMO_CONTEXT.tenantId, currentTask)
      return {
        ...current,
        revision: current.revision + 1,
        view: note && hasReviewedNarrative(currentTask)
          ? { ...current.view, reviewedTaskNotes: [...(current.view.reviewedTaskNotes ?? []), note] }
          : current.view,
        records: {
          ...current.records,
          oj_maintenance_tasks: current.records.oj_maintenance_tasks.map((task) => task.id === taskId ? updated : task),
        },
      }
    })
    return clone(updated)
  }

  async getDocumentFile(documentId: string, principalId: string): Promise<Blob> {
    if (!this.database) {
      const session = sessions.get(this.namespace)!
      requireDocumentRead(activeSubject(principalId), policyState(session.state.records, session.state.authorization), documentId)
      const document = session.state.records.oj_documents.find((row) => row.id === documentId)!
      const blob = session.files.get(document.storage_key)
      if (!blob || blob.size !== document.size_bytes) throw new Error('The stored file bytes are unavailable or incomplete.')
      if (await sha256(blob) !== document.sha256) throw new Error('The stored file failed integrity validation.')
      const current = sessions.get(this.namespace)!.state
      requireDocumentRead(activeSubject(principalId), policyState(current.records, current.authorization), documentId)
      const currentDocument = current.records.oj_documents.find((row) => row.id === documentId)
      if (!currentDocument || currentDocument.sha256 !== document.sha256 || currentDocument.storage_key !== document.storage_key) {
        throw new Error('The file access context changed. Try again.')
      }
      return blob
    }
    const transaction = this.database.transaction(['state', 'files'], 'readonly')
    const done = transactionDone(transaction)
    const current = migrateAndValidateState(await requestResult<unknown>(transaction.objectStore('state').get(STATE_KEY)))
    requireDocumentRead(activeSubject(principalId), policyState(current.records, current.authorization), documentId)
    const document = current.records.oj_documents.find((row) => row.id === documentId)!
    const blob = await requestResult<Blob | undefined>(transaction.objectStore('files').get(document.storage_key))
    await done
    if (!blob || blob.size !== document.size_bytes) throw new Error('The stored file bytes are unavailable or incomplete.')
    if (await sha256(blob) !== document.sha256) throw new Error('The stored file failed integrity validation.')
    const latest = await this.reload()
    requireDocumentRead(activeSubject(principalId), policyState(latest.records, latest.authorization), documentId)
    const latestDocument = latest.records.oj_documents.find((row) => row.id === documentId)
    if (!latestDocument || latestDocument.sha256 !== document.sha256 || latestDocument.storage_key !== document.storage_key) {
      throw new Error('The file access context changed. Try again.')
    }
    return blob
  }

  async reset(): Promise<void> {
    const replacementFiles = await fixtureBlobs(this.fetcher, this.baseUrl)
    const replacement = seedState()
    if (!this.database) {
      const session = sessions.get(this.namespace)!
      session.state = clone(replacement)
      session.files = replacementFiles
      this.state = clone(replacement)
      this.broadcast({ type: 'reset', generation: replacement.generation })
      return
    }
    const transaction = this.database.transaction(['state', 'files'], 'readwrite')
    const done = transactionDone(transaction)
    try {
      this.hooks?.beforeResetWrites?.(transaction)
      transaction.objectStore('state').clear()
      transaction.objectStore('files').clear()
      transaction.objectStore('state').put(replacement, STATE_KEY)
      for (const [key, blob] of replacementFiles) transaction.objectStore('files').put(blob, key)
      await done
      this.state = replacement
      this.broadcast({ type: 'reset', generation: replacement.generation })
    } catch (error) {
      await settleAborted(transaction, done)
      throw error
    }
  }

  private broadcast(message: { type: 'reset'; generation: string }) {
    if (!this.persistent || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('omj-demo-access')
    channel.postMessage(message)
    channel.close()
  }
}
