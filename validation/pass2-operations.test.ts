import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import manifest from '../data/document-files.json' with { type: 'json' }
import { projectRecords } from '../src/auth/access.ts'
import { DemoRepository, type NewAsset, type NewMaintenanceTask } from '../src/data/repository.ts'
import { financialTotals } from '../src/domain/selectors.ts'

function fixtures(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const pathname = new URL(String(input), 'https://demo.test').pathname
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

const projector: NewAsset = {
  name: 'Parish Hall projector',
  inventory_code: 'ELE-020',
  category: 'Electronics',
  facility_id: '102',
  quantity: '1.00',
  unit_of_measure: 'each',
  condition: 'good',
  status: 'active',
  purchase_date: null,
  acquisition_value: null,
  notes: 'Portable projector for Parish Hall presentations and parish programs.',
}

test('projector workflow persists exact linked records, real bytes and no financial activity', async () => {
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `pass2-${crypto.randomUUID()}`, fetch: fixtures(),
  })
  const before = repository.snapshot()
  const totals = financialTotals(before.records.oj_transactions, { tenantId: '1', period: '2026-10' })
  const originalTasks = new Map(before.records.oj_maintenance_tasks.filter((row) => ['502', '506'].includes(row.id)).map((row) => [row.id, structuredClone(row)]))

  const asset = await repository.createAsset(projector, '9002')
  assert.equal((await repository.createAsset(projector, '9002')).id, asset.id)
  await assert.rejects(repository.createAsset({ ...projector, name: 'Unrelated duplicate' }, '9002'))
  const [warranty, duplicateWarranty] = await Promise.all([
    repository.addProjectorWarranty(asset.id, '9002'),
    repository.addProjectorWarranty(asset.id, '9002'),
  ])
  assert.equal(duplicateWarranty.id, warranty.id)
  assert.equal((await repository.addProjectorWarranty(asset.id, '9002')).id, warranty.id)
  assert.equal(warranty.original_filename, 'Parish Hall projector warranty.pdf')
  assert.equal(warranty.sha256, '28d3b2e077a064e13c4d420c77227b021b1fcbc75a72f666b13d72dfc1982eb5')
  assert.equal((await repository.getDocumentFile(warranty.id, '9002')).size, 64937)

  await repository.updateAssetCondition(asset.id, 'needs_repair', '9002')
  const taskInput: NewMaintenanceTask = {
    title: 'Repair Parish Hall projector',
    description: 'Inspect and repair the Parish Hall projector, then document the completed work.',
    facility_id: '102',
    asset_id: asset.id,
    vendor_id: null,
    assigned_to_principal: '9003',
    priority: 'normal',
    due_date: '2026-11-08',
  }
  const task = await repository.createMaintenanceTask(taskInput, '9002')
  assert.equal((await repository.createMaintenanceTask(taskInput, '9002')).id, task.id)

  let state = repository.snapshot()
  assert.equal(state.records.oj_assets.filter((row) => row.status === 'active').length, 13)
  assert.equal(state.records.oj_assets.filter((row) => ['poor', 'needs_repair'].includes(row.condition)).length, 4)
  assert.equal(state.records.oj_maintenance_tasks.filter((row) => ['open', 'in_progress'].includes(row.status)).length, 9)
  assert.equal(state.records.oj_documents.filter((row) => !row.deleted_at).length, 13)
  assert.equal(state.records.oj_transactions.length, before.records.oj_transactions.length)
  assert.deepEqual(state.view.guide.operations, { assetId: asset.id, warrantyId: warranty.id, taskId: task.id })

  const sam = projectRecords(state.records, state.authorization, '9003', state.view.reviewedTaskNotes)
  assert.ok(sam.records.oj_maintenance_tasks.some((row) => row.id === task.id))
  assert.ok(sam.records.oj_assets.some((row) => row.id === asset.id && !Object.hasOwn(row, 'acquisition_value')))
  assert.ok(!sam.records.oj_documents.some((row) => row.id === warranty.id))
  await repository.updateAssignedTask(task.id, { status: 'in_progress', note: 'Checked the projector power and image.' }, '9003')
  await repository.updateAssignedTask(task.id, { status: 'completed', note: 'Repair completed and projector tested.' }, '9003')

  state = await repository.reload()
  const finished = state.records.oj_maintenance_tasks.find((row) => row.id === task.id)!
  assert.equal(finished.status, 'completed')
  assert.equal(finished.completed_at, '2026-11-04T15:00:00Z')
  assert.equal(state.records.oj_assets.find((row) => row.id === asset.id)?.condition, 'needs_repair')
  assert.deepEqual(state.records.oj_maintenance_tasks.find((row) => row.id === '502'), originalTasks.get('502'))
  assert.deepEqual(state.records.oj_maintenance_tasks.find((row) => row.id === '506'), originalTasks.get('506'))
  assert.equal(state.records.oj_maintenance_tasks.filter((row) => ['open', 'in_progress'].includes(row.status)).length, 8)
  assert.equal(projectRecords(state.records, state.authorization, '9003', state.view.reviewedTaskNotes)
    .records.oj_maintenance_tasks.filter((row) => row.status === 'completed').length, 2)
  assert.deepEqual(financialTotals(state.records.oj_transactions, { tenantId: '1', period: '2026-10' }), totals)
})

test('Viewer and Maintenance cannot invoke operational management commands directly', async () => {
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `pass2-deny-${crypto.randomUUID()}`, fetch: fixtures(),
  })
  await assert.rejects(repository.createAsset(projector, 'demo:viewer'))
  await assert.rejects(repository.createAsset(projector, '9003'))
  const asset = await repository.createAsset(projector, '9002')
  await assert.rejects(repository.updateAssetCondition(asset.id, 'needs_repair', 'demo:viewer'))
  await assert.rejects(repository.createMaintenanceTask({
    title: 'Unauthorized task', description: null, facility_id: '102', asset_id: asset.id,
    vendor_id: null, assigned_to_principal: '9003', priority: 'normal', due_date: null,
  }, '9003'))
})

test('invalid sample warranty bytes roll back without metadata or workflow receipt', async () => {
  const badFetch: typeof fetch = (async (input: string | URL | Request) => {
    const pathname = new URL(String(input), 'https://demo.test').pathname
    if (pathname === '/pass2/Parish-Hall-projector-warranty.pdf') {
      return new Response(new Uint8Array(64937), { status: 200, headers: { 'content-type': 'application/pdf' } })
    }
    return fixtures()(input)
  }) as typeof fetch
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `pass2-bytes-${crypto.randomUUID()}`, fetch: badFetch,
  })
  const asset = await repository.createAsset(projector, '9002')
  const before = repository.snapshot().records.oj_documents.length
  await assert.rejects(repository.addProjectorWarranty(asset.id, '9002'), /byte validation/)
  const after = repository.snapshot()
  assert.equal(after.records.oj_documents.length, before)
  assert.equal(after.view.guide.operations?.warrantyId, undefined)
})
