import type { DemoContextValue } from '../../data/DemoContext'
import type { Action, DocumentAudience } from '../../auth/role-policy'
import type { AssetCondition, TaskPriority } from '../../domain/types'
import type { OperatorAction, OperatorResult, Values } from './ProductOperator'
import { ROLE_CATALOG } from '../../auth/role-policy'
import { profileMemberships } from '../../auth/access'
import { accepted, choice, date, field, linked, optional } from './journey-inputs'

// Reuse the Operations browser store, including its permission checks.
export function operationsActions(app: DemoContextValue, attempts: Map<string, Promise<OperatorResult>>) {
  const { state: { records, period }, repository, principalId, can, role } = app
  const actions: OperatorAction[] = []
  if (!role || !principalId || !app.profile) return actions
  const facility = linked('facility_id', 'Facility', records.oj_facilities.filter(r => r.status === 'active'), false)
  const asset = linked('asset_id', 'Asset', records.oj_assets.filter(r => r.status === 'active'), false)
  const vendor = linked('vendor_id', 'Vendor', records.oj_vendors.filter(r => r.status === 'active'), false)
  const title = field('title', 'Title')
  function receipt(module: string, record: {id: string; tenant_id: string}) {
    if (!record?.id || record.tenant_id !== app.profile?.tenant_id) throw Error('Check the save in the workspace before continuing.')
    app.refresh()
    return {
      message: 'Record ' + record.id + (repository.persistent ? ' saved in this browser.' : ' saved for this session.'),
      href: '/' + module + '/' + encodeURIComponent(record.id), linkLabel: 'Open record',
    }
  }
  function add(grants: Action[], spec: Omit<OperatorAction, 'run'>,
    execute: (input: Values, file?: File) => Promise<OperatorResult>) {
    if (!grants.every(can)) return
    actions.push({ ...spec, async run(values, id, file) {
      if (app.interaction.busy || !grants.every(can)) throw Error('Check the active Journey workspace.')
      const key = spec.id + '/' + id
      const existing = attempts.get(key)
      if (existing) return existing
      const input = accepted(spec.fields, values)
      const saving = execute(input, file)
      attempts.set(key, saving)
      try { return await saving } catch (e) { attempts.delete(key); throw e }
    } })
  }
  add(['assets.create'], {
    id: 'operations.asset', label: 'Add asset',
    fields: [field('name', 'Asset name'), optional('inventory_code', 'Inventory code'),
      field('category', 'Category'), facility, field('quantity', 'Quantity'), field('unit', 'Unit of measure'),
      choice('condition', 'Condition', ['good', 'fair', 'poor', 'needs_repair']),
      choice('status', 'Status', ['active', 'retired', 'disposed']), date('purchase_date', 'Purchase date', false),
      optional('value', 'Acquisition value (USD)'), optional('notes', 'Notes')],
    initial: { quantity: '1', unit: 'each', status: 'active' },
  }, async v => receipt('assets', await repository.createAsset({
    name: v.name, inventory_code: v.inventory_code || null, category: v.category,
    facility_id: v.facility_id || null, quantity: v.quantity, unit_of_measure: v.unit,
    condition: v.condition as AssetCondition, status: v.status as 'active' | 'retired' | 'disposed',
    purchase_date: v.purchase_date || null, acquisition_value: v.value || null, notes: v.notes || null,
  }, principalId)))
  if (can('maintenance.assign')) {
    const people = profileMemberships(app.authorization).filter(row => row.membership?.status === 'active')
      .map(row => ({ id: row.principal_id, name: row.display_name }))
    add(['maintenance.create', 'maintenance.assign'], {
      id: 'operations.maintenance', label: 'Create maintenance task',
      fields: [title, optional('description', 'Description'), facility, asset, vendor,
        linked('assignee', 'Assigned person', people), choice('priority', 'Priority', ['normal', 'high', 'low']),
        date('due_date', 'Due date', false)], initial: { priority: 'normal' },
    }, async v => receipt('maintenance', await repository.createMaintenanceTask({
      title: v.title, description: v.description || null, facility_id: v.facility_id || null,
      asset_id: v.asset_id || null, vendor_id: v.vendor_id || null, assigned_to_principal: v.assignee,
      priority: v.priority as TaskPriority, due_date: v.due_date || null,
    }, principalId)))
  }
  const tasks = records.oj_maintenance_tasks.map(row => ({ id: row.id, name: row.title }))
  add(['maintenance.work'], {
    id: 'operations.note', label: 'Add maintenance work note',
    fields: [linked('task', 'Maintenance task', tasks), field('note', 'Work note', true, 'textarea')],
  }, async v => receipt('maintenance', await repository.updateAssignedTask(v.task, { note: v.note }, principalId)))
  for (const direction of ['income', 'expense'] as const) {
    const categories = records.oj_financial_categories.filter(row => row.is_active && row.direction === direction)
    add(['transactions.create'], {
      id: 'operations.' + direction, label: direction === 'income' ? 'Record income' : 'Record paid expense',
      submitLabel: direction === 'income' ? 'Record income' : 'I confirm this is paid · Record expense',
      fields: [date('date', 'Transaction date'), field('amount', 'Amount (USD)'),
        linked('category', 'Category', categories), field('description', 'Description'), facility, vendor,
        optional('reference', 'Reference number'), optional('method', 'Payment method')],
    }, async v => receipt('income-expenses', await repository.addTransaction({
      direction, category_id: v.category, transaction_date: v.date, amount: v.amount, description: v.description,
      facility_id: v.facility_id || null, vendor_id: v.vendor_id || null, payment_method: v.method || null,
      reference_number: v.reference || null,
    }, principalId)))
  }
  add(['documents.upload'], {
    id: 'operations.document', label: 'Upload document',
    fields: [title, field('category', 'Category'), choice('audience', 'Audience', ROLE_CATALOG[role].documentWriteAudiences),
      facility, asset, vendor, linked('task', 'Task', tasks, false),
      ...(can('transactions.read') ? [optional('transaction', 'Transaction ID')] : [])],
    file: { label: 'Document up to 5 MB', accept: '.pdf,.png,.jpeg,.jpg,.txt,.csv' },
  }, async (v, file) => {
    if (!file?.size) throw Error('Select a document.')
    return receipt('documents', await repository.addDocument({
      title: v.title, category: v.category, audience: v.audience as DocumentAudience, file,
      facility_id: v.facility_id || null, asset_id: v.asset_id || null, vendor_id: v.vendor_id || null,
      task_id: v.task || null, transaction_id: v.transaction || null,
    }, principalId))
  })
  add(['reports.financial.export'], {
    id: 'operations.report', label: 'Create monthly financial CSV',
    fields: [field('period', 'Financial month', true, 'month')], initial: { period }, submitLabel: 'Download CSV',
  }, async v => {
    const result = await repository.exportFinancialCsv({ period: v.period }, principalId)
    if (result.receipt.actorPrincipalId !== principalId || result.blob.size !== result.receipt.byteLength) {
      throw Error('Journey could not verify the report.')
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(result.blob)
    link.download = result.receipt.filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    app.refresh()
    return { message: 'Started CSV download for ' + result.receipt.rowCount + ' entries.' }
  })
  return actions
}
