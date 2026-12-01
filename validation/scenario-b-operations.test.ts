import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import manifest from '../data/document-files.json' with { type: 'json' }
import { projectRecords } from '../src/auth/access.ts'
import { DemoRepository, type NewAsset } from '../src/data/repository.ts'
import { financialTotals } from '../src/domain/selectors.ts'

function invoiceFixtures(valid = true): typeof fetch {
  return (async (input: string | URL | Request) => {
    const pathname = new URL(String(input), 'https://demo.test').pathname
    if (pathname === '/pass2/November-HVAC-service-invoice.pdf') {
      const bytes = valid
        ? await readFile('public/pass2/November-HVAC-service-invoice.pdf')
        : new Uint8Array(65059)
      return new Response(bytes, { status: 200, headers: { 'content-type': 'application/pdf' } })
    }
    if (pathname === '/pass2/Parish-Hall-projector-warranty.pdf') {
      return new Response(await readFile('public/pass2/Parish-Hall-projector-warranty.pdf'), {
        status: 200, headers: { 'content-type': 'application/pdf' },
      })
    }
    const fixture = manifest.files.find((row) => row.public_url === pathname)
    if (!fixture) return new Response('missing', { status: 404 })
    return new Response(await readFile(`public${fixture.public_url}`), {
      status: 200, headers: { 'content-type': fixture.mime_type },
    })
  }) as typeof fetch
}

async function repository(valid = true) {
  return DemoRepository.create({
    indexedDB: new IDBFactory(),
    databaseName: `scenario-b-${crypto.randomUUID()}`,
    fetch: invoiceFixtures(valid),
  })
}

test('Scenario B completes task, stores exact finance evidence, and posts one linked expense', async () => {
  const repo = await repository()
  const before = repo.snapshot()
  const octoberBefore = financialTotals(before.records.oj_transactions, { tenantId: '1', period: '2026-10', currency: 'USD' })
  const novemberBefore = financialTotals(before.records.oj_transactions, { tenantId: '1', period: '2026-11', currency: 'USD' })
  const transactionCount = before.records.oj_transactions.length
  const documentCount = before.records.oj_documents.length

  const completed = await repo.completeMaintenanceTask('501', '9002')
  assert.equal(completed.status, 'completed')
  assert.equal(completed.completed_at, '2026-11-04T15:00:00Z')
  assert.equal(completed.assigned_to_principal, '9002')
  assert.equal(repo.snapshot().records.oj_transactions.length, transactionCount)

  const invoice = await repo.addNovemberHvacInvoice('demo:treasurer')
  assert.deepEqual({
    title: invoice.title, filename: invoice.original_filename, category: invoice.category,
    mime: invoice.mime_type, size: invoice.size_bytes, digest: invoice.sha256,
    task: invoice.task_id, asset: invoice.asset_id, facility: invoice.facility_id,
    vendor: invoice.vendor_id, transaction: invoice.transaction_id,
  }, {
    title: 'November HVAC service invoice', filename: 'November HVAC service invoice.pdf',
    category: 'Receipt', mime: 'application/pdf', size: 65059,
    digest: '56086455a1e94d78c25ee1f55db4fd4343f1f7ab3766f1949df5351e7840228f',
    task: '501', asset: '206', facility: '102', vendor: '301', transaction: null,
  })
  assert.equal((await repo.getDocumentFile(invoice.id, 'demo:treasurer')).size, 65059)
  assert.equal(repo.snapshot().records.oj_documents.length, documentCount + 1)
  assert.equal(repo.snapshot().records.oj_transactions.length, transactionCount)
  await assert.rejects(repo.postInvoiceExpense(invoice.id, false, 'demo:treasurer'), /Confirm/)

  const expense = await repo.postInvoiceExpense(invoice.id, true, 'demo:treasurer')
  assert.deepEqual({
    direction: expense.direction, date: expense.transaction_date, category: expense.category_id,
    amount: expense.amount, facility: expense.facility_id, vendor: expense.vendor_id,
    reference: expense.reference_number, description: expense.description, status: expense.status,
  }, {
    direction: 'expense', date: '2026-11-04', category: '407', amount: '650.00',
    facility: '102', vendor: '301', reference: 'GS-HVAC-1104',
    description: 'November HVAC filter replacement', status: 'posted',
  })
  assert.equal(Object.hasOwn(expense, 'task_id'), false)
  assert.equal(Object.hasOwn(expense, 'asset_id'), false)
  const posted = await repo.reload()
  assert.equal(posted.records.oj_documents.find((row) => row.id === invoice.id)?.transaction_id, expense.id)
  assert.deepEqual(posted.view.guide.maintenanceExpense, { invoiceId: invoice.id, expenseId: expense.id })
  assert.deepEqual(financialTotals(posted.records.oj_transactions, { tenantId: '1', period: '2026-10', currency: 'USD' }), octoberBefore)
  assert.equal(novemberBefore.incomeCents, 320000)
  assert.equal(novemberBefore.expenseCents, 20000)
  assert.equal(novemberBefore.netCents, 300000)
  assert.equal(novemberBefore.postedCount, 2)
  const novemberAfter = financialTotals(posted.records.oj_transactions, { tenantId: '1', period: '2026-11', currency: 'USD' })
  assert.equal(novemberAfter.incomeCents, 320000)
  assert.equal(novemberAfter.expenseCents, 85000)
  assert.equal(novemberAfter.netCents, 235000)
  assert.equal(novemberAfter.postedCount, 3)
})

test('Scenario B upload and post commands are idempotent under concurrent retry', async () => {
  const indexedDB = new IDBFactory()
  const databaseName = `scenario-b-tabs-${crypto.randomUUID()}`
  const repo = await DemoRepository.create({ indexedDB, databaseName, fetch: invoiceFixtures() })
  const secondTab = await DemoRepository.create({ indexedDB, databaseName, fetch: invoiceFixtures() })
  await repo.completeMaintenanceTask('501', '9002')
  const [firstInvoice, secondInvoice] = await Promise.all([
    repo.addNovemberHvacInvoice('demo:treasurer'),
    repo.addNovemberHvacInvoice('demo:treasurer'),
  ])
  assert.equal(secondInvoice.id, firstInvoice.id)
  const [firstExpense, secondExpense] = await Promise.all([
    repo.postInvoiceExpense(firstInvoice.id, true, 'demo:treasurer'),
    secondTab.postInvoiceExpense(firstInvoice.id, true, 'demo:treasurer'),
  ])
  assert.equal(secondExpense.id, firstExpense.id)
  assert.equal((await repo.postInvoiceExpense(firstInvoice.id, true, 'demo:treasurer')).id, firstExpense.id)
  const state = repo.snapshot()
  assert.equal(state.records.oj_documents.filter((row) => row.id === firstInvoice.id).length, 1)
  assert.equal(state.records.oj_transactions.filter((row) => row.id === firstExpense.id).length, 1)
})

test('finance evidence and posting remain unavailable to Jordan, Sam, and Viewer', async () => {
  const repo = await repository()
  await repo.completeMaintenanceTask('501', '9002')
  await assert.rejects(repo.addNovemberHvacInvoice('9002'))
  await assert.rejects(repo.addNovemberHvacInvoice('9003'))
  await assert.rejects(repo.addNovemberHvacInvoice('demo:viewer'))
  const invoice = await repo.addNovemberHvacInvoice('demo:treasurer')
  for (const principal of ['9002', '9003', 'demo:viewer']) {
    await assert.rejects(repo.getDocumentFile(invoice.id, principal))
    await assert.rejects(repo.postInvoiceExpense(invoice.id, true, principal))
    const projection = projectRecords(repo.snapshot().records, repo.snapshot().authorization, principal)
    assert.ok(!projection.records.oj_documents.some((row) => row.id === invoice.id))
  }
  assert.ok(!projectRecords(repo.snapshot().records, repo.snapshot().authorization, '9003')
    .records.oj_maintenance_tasks.some((row) => row.id === '501'))
})

test('invalid invoice bytes roll back metadata, policy, and workflow receipt', async () => {
  const repo = await repository(false)
  await repo.completeMaintenanceTask('501', '9002')
  const before = repo.snapshot()
  await assert.rejects(repo.addNovemberHvacInvoice('demo:treasurer'), /byte validation/)
  const after = repo.snapshot()
  assert.equal(after.records.oj_documents.length, before.records.oj_documents.length)
  assert.equal(after.authorization.documentPolicies.length, before.authorization.documentPolicies.length)
  assert.equal(after.view.guide.maintenanceExpense?.invoiceId, undefined)
})

test('invoice storage rolls back on forced atomic failure and rechecks a stale membership', async () => {
  const indexedDB = new IDBFactory()
  const databaseName = `scenario-b-rollback-${crypto.randomUUID()}`
  const fetcher = invoiceFixtures()
  const failing = await DemoRepository.create({
    indexedDB, databaseName, fetch: fetcher,
    hooks: { afterFilePut: (transaction) => transaction.abort() },
  })
  await failing.completeMaintenanceTask('501', '9002')
  await assert.rejects(failing.addNovemberHvacInvoice('demo:treasurer'))
  const afterFailure = await failing.reload()
  assert.equal(afterFailure.records.oj_documents.length, 12)
  assert.equal(afterFailure.view.guide.maintenanceExpense?.invoiceId, undefined)

  const writer = await DemoRepository.create({ indexedDB, databaseName, fetch: fetcher })
  const admin = await DemoRepository.create({ indexedDB, databaseName, fetch: fetcher })
  let release!: () => void
  let markHashing!: () => void
  const waiting = new Promise<void>((resolve) => { release = resolve })
  const hashing = new Promise<void>((resolve) => { markHashing = resolve })
  const staleWriter = await DemoRepository.create({
    indexedDB, databaseName, fetch: fetcher,
    hooks: { beforeHash: async () => { markHashing(); await waiting } },
  })
  const pending = staleWriter.addNovemberHvacInvoice('demo:treasurer')
  await hashing
  const revision = admin.snapshot().authorization.revision
  await admin.changeMembership('9001', 'demo:treasurer', 'parish_viewer', revision)
  release()
  await assert.rejects(pending)
  const afterDemotion = await writer.reload()
  assert.equal(afterDemotion.records.oj_documents.length, 12)
  assert.equal(afterDemotion.view.guide.maintenanceExpense?.invoiceId, undefined)
})

test('Scenario B composes after Scenario A without replacing its returned records', async () => {
  const repo = await repository()
  const projector: NewAsset = {
    name: 'Parish Hall projector', inventory_code: 'ELE-020', category: 'Electronics',
    facility_id: '102', quantity: '1.00', unit_of_measure: 'each', condition: 'good',
    status: 'active', purchase_date: null, acquisition_value: null, notes: 'Scenario A projector.',
  }
  const asset = await repo.createAsset(projector, '9002')
  const warranty = await repo.addProjectorWarranty(asset.id, '9002')
  await repo.updateAssetCondition(asset.id, 'needs_repair', '9002')
  const repair = await repo.createMaintenanceTask({
    title: 'Repair Parish Hall projector', description: 'Inspect and repair the projector.',
    facility_id: '102', asset_id: asset.id, vendor_id: null, assigned_to_principal: '9003',
    priority: 'normal', due_date: '2026-11-08',
  }, '9002')
  await repo.updateAssignedTask(repair.id, { status: 'completed', note: 'Repair complete.' }, '9003')
  const afterA = repo.snapshot()
  assert.equal(afterA.records.oj_documents.length, 13)
  assert.equal(afterA.records.oj_maintenance_tasks.filter((row) => row.status === 'completed' && row.completed_at?.startsWith('2026-11')).length, 2)

  await repo.completeMaintenanceTask('501', '9002')
  const invoice = await repo.addNovemberHvacInvoice('demo:treasurer')
  const expense = await repo.postInvoiceExpense(invoice.id, true, 'demo:treasurer')
  const afterB = repo.snapshot()
  assert.deepEqual(afterB.view.guide.operations, { assetId: asset.id, warrantyId: warranty.id, taskId: repair.id })
  assert.deepEqual(afterB.view.guide.maintenanceExpense, { invoiceId: invoice.id, expenseId: expense.id })
  assert.equal(afterB.records.oj_assets.find((row) => row.id === asset.id)?.condition, 'needs_repair')
  assert.equal(afterB.records.oj_documents.length, 14)
  assert.equal(afterB.records.oj_maintenance_tasks.filter((row) => row.status === 'completed' && row.completed_at?.startsWith('2026-11')).length, 3)
  const totals = financialTotals(afterB.records.oj_transactions, { tenantId: '1', period: '2026-11', currency: 'USD' })
  assert.equal(totals.expenseCents, 85000)
  assert.equal(afterB.records.oj_transactions.length, 32)
})
