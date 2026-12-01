import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import manifest from '../data/document-files.json' with { type: 'json' }
import seed from '../data/seed.json' with { type: 'json' }
import { projectRecords, seedAuthorization } from '../src/auth/access.ts'
import { ROLE_CATALOG, type RoleId } from '../src/auth/role-policy.ts'
import { DemoRepository, type NewTransaction } from '../src/data/repository.ts'
import { financialTotals } from '../src/domain/selectors.ts'
import type { DomainRecords } from '../src/domain/types.ts'

const records = seed as unknown as DomainRecords
const authorization = seedAuthorization()
const principals: Record<RoleId, string> = {
  parish_administrator: '9001',
  operations_coordinator: '9002',
  maintenance_team: '9003',
  parish_leadership: 'demo:leadership',
  treasurer: 'demo:treasurer',
  parish_viewer: 'demo:viewer',
}

function fixtures(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const pathname = new URL(String(input), 'https://demo.test').pathname
    const fixture = manifest.files.find((row) => row.public_url === pathname)
    if (!fixture) return new Response('missing', { status: 404 })
    return new Response(await readFile(`public${fixture.public_url}`), {
      status: 200, headers: { 'content-type': fixture.mime_type },
    })
  }) as typeof fetch
}

const expense: NewTransaction = {
  direction: 'expense', transaction_date: '2026-10-30', category_id: '406',
  amount: '100.00', description: 'Role access test utility expense',
  facility_id: '101', vendor_id: null, reference_number: null, payment_method: null,
}

test('all six projections expose the expected navigation and reviewed document counts', () => {
  const expected: Record<RoleId, number> = {
    parish_administrator: 12, parish_leadership: 12, treasurer: 12,
    operations_coordinator: 7, maintenance_team: 1, parish_viewer: 6,
  }
  for (const role of Object.keys(principals) as RoleId[]) {
    const projection = projectRecords(records, authorization, principals[role])
    assert.equal(projection.role, role)
    assert.equal(projection.records.oj_documents.length, expected[role], role)
    assert.deepEqual(ROLE_CATALOG[role].navigation.includes('income-expenses'), ['parish_administrator', 'parish_leadership', 'treasurer'].includes(role))
  }
})

test('Sam receives only assigned tasks and direct context without acquisition values', () => {
  const projection = projectRecords(records, authorization, '9003')
  assert.deepEqual(projection.records.oj_maintenance_tasks.map((row) => row.id).sort(), ['502', '506', '511'])
  assert.equal(projection.records.oj_maintenance_tasks.filter((row) => ['open', 'in_progress'].includes(row.status)).length, 2)
  assert.ok(projection.records.oj_assets.every((asset) => !Object.hasOwn(asset, 'acquisition_value')))
  assert.deepEqual(projection.records.oj_documents.map((row) => row.id), ['709'])
  assert.ok(projection.records.oj_documents.every((row) => !Object.hasOwn(row, 'storage_key') && !Object.hasOwn(row, 'sha256')))
  assert.equal(projection.records.oj_transactions.length, 0)
})

test('screen projections drop unexpected source fields instead of cloning them through', () => {
  const injected = {
    ...records,
    oj_assets: records.oj_assets.map((row, index) => index ? row : { ...row, unexpected_secret: 'do not project' }),
  } as DomainRecords
  const projected = projectRecords(injected, authorization, 'demo:viewer')
  assert.equal(Object.hasOwn(projected.records.oj_assets[0]!, 'unexpected_secret'), false)
  assert.equal(Object.hasOwn(projected.records.oj_assets[0]!, 'acquisition_value'), false)
})

test('role assignments do not alter business records or October totals', async () => {
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `role-totals-${crypto.randomUUID()}`, fetch: fixtures(),
  })
  const before = financialTotals(repository.snapshot().records.oj_transactions, { tenantId: '1', period: '2026-10' })
  await repository.changeMembership('9001', 'demo:viewer', 'operations_coordinator', repository.snapshot().authorization.revision)
  const after = financialTotals(repository.snapshot().records.oj_transactions, { tenantId: '1', period: '2026-10' })
  assert.deepEqual([after.incomeCents, after.expenseCents, after.netCents], [before.incomeCents, before.expenseCents, before.netCents])
  assert.deepEqual([after.incomeCents, after.expenseCents, after.netCents], [3_241_000, 1_873_500, 1_367_500])
})

test('direct finance commands and application file reads enforce current role scope', async () => {
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `role-commands-${crypto.randomUUID()}`, fetch: fixtures(),
  })
  await assert.rejects(repository.addTransaction(expense, '9002'))
  await assert.rejects(repository.addTransaction(expense, 'demo:viewer'))
  const created = await repository.addTransaction(expense, 'demo:treasurer')
  assert.equal(created.amount, '100.00')
  assert.equal((await repository.getDocumentFile('709', '9003')).size, 66130)
  await assert.rejects(repository.getDocumentFile('704', '9003'))
  assert.equal((await repository.getDocumentFile('711', '9002')).size, 66103)
  await assert.rejects(repository.getDocumentFile('701', '9002'))
})

test('maintenance work command is assigned-only and protects task fields', async () => {
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `role-work-${crypto.randomUUID()}`, fetch: fixtures(),
  })
  const started = await repository.updateAssignedTask('502', { status: 'in_progress', note: 'Inspected the mower before clearing walkways.' }, '9003')
  assert.equal(started.status, 'in_progress')
  assert.match(started.description ?? '', /November 4, 2026 · 9003/)
  assert.equal(started.priority, 'normal')
  await assert.rejects(repository.updateAssignedTask('501', { status: 'completed' }, '9003'))
  await assert.rejects(repository.updateAssignedTask('506', { priority: 'low' } as never, '9003'))
})

test('concurrent demotions preserve an active administrator and reject a stale revision', async () => {
  const factory = new IDBFactory()
  const databaseName = `role-admin-${crypto.randomUUID()}`
  const first = await DemoRepository.create({ indexedDB: factory, databaseName, fetch: fixtures() })
  await first.changeMembership('9001', 'demo:viewer', 'parish_administrator', first.snapshot().authorization.revision)
  const second = await DemoRepository.create({ indexedDB: factory, databaseName, fetch: fixtures() })
  const revision = first.snapshot().authorization.revision
  const results = await Promise.allSettled([
    first.changeMembership('9001', '9001', 'parish_viewer', revision),
    second.changeMembership('9001', 'demo:viewer', 'parish_viewer', revision),
  ])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1)
  const state = await first.reload()
  assert.equal(state.authorization.memberships.filter((row) => row.status === 'active' && row.role === 'parish_administrator').length, 1)
})

test('guide completion binds the October Utilities post and void to Maria and the same entry', async () => {
  const repository = await DemoRepository.create({
    indexedDB: new IDBFactory(), databaseName: `role-guide-${crypto.randomUUID()}`, fetch: fixtures(),
  })
  const alexEntry = await repository.addTransaction({
    ...expense, transaction_date: '2026-11-04', description: 'Wrong actor and month',
  }, '9001')
  await repository.voidTransaction(alexEntry.id, 'Acceptance counterexample', '9001')
  assert.equal(repository.snapshot().view.guide.mariaOctoberUtilitiesCompleted, false)

  const mariaEntry = await repository.addTransaction(expense, 'demo:treasurer')
  await repository.voidTransaction(mariaEntry.id, 'Duplicate acceptance exercise', 'demo:treasurer')
  assert.equal(repository.snapshot().view.guide.mariaOctoberUtilitiesCompleted, true)
  await repository.reset()
  assert.equal(repository.snapshot().view.guide.mariaOctoberUtilitiesCompleted, false)
})

test('the guide does not credit Maria if Alex voids her October Utilities entry', async () => {
  const options = { indexedDB: new IDBFactory(), databaseName: crypto.randomUUID(), fetch: fixtures() }
  const repository = await DemoRepository.create(options)
  const entry = await repository.addTransaction(expense, 'demo:treasurer')
  await repository.voidTransaction(entry.id, 'Duplicate sample charge', '9001')
  const reloaded = (await DemoRepository.create(options)).snapshot()
  assert.equal(reloaded.records.oj_transactions.find(row => row.id === entry.id)?.status, 'void')
  assert.equal(reloaded.view.guide.mariaOctoberUtilitiesCompleted, false)
})

test('maintainer sees approved task instructions and attributed operational notes after saving and reopening', async () => {
  const options = { indexedDB: new IDBFactory(), databaseName: crypto.randomUUID(), fetch: fixtures() }
  const repository = await DemoRepository.create(options)
  await repository.changeMembership('9001', '9002', 'maintenance_team', repository.snapshot().authorization.revision)
  const notes = ['Checked both filter frames.', 'Returned the replacement filter to its shelf.']
  for (const note of notes) await repository.updateAssignedTask('501', { note }, '9002')
  const s = (await DemoRepository.create(options)).snapshot()
  const read = (id: string) => projectRecords(s.records, s.authorization, id, s.view.reviewedTaskNotes)
    .records.oj_maintenance_tasks.find(task => task.id === '501')
  const ownText = read('9002')?.description ?? ''
  assert.match(ownText, /Replace the Parish Hall HVAC filters/)
  assert.match(ownText, /November 4, 2026 · 9002/)
  for (const note of notes) assert.ok(ownText.includes(note))
  assert.doesNotMatch(ownText, /paid October 22 HVAC service/)
  assert.ok(read('demo:viewer')?.description?.includes(notes[1]!))
  assert.equal(read('9003'), undefined) // Another Maintenance Team member cannot read this task or its notes.
  assert.match(read('demo:treasurer')?.description ?? '', /paid October 22 HVAC service/)
  assert.equal(s.view.reviewedTaskNotes?.length, notes.length)
})

test('unreviewed mixed text is omitted while separately committed work notes remain visible', async () => {
  const repository = await DemoRepository.create({ indexedDB: new IDBFactory(), databaseName: crypto.randomUUID(), fetch: fixtures() })
  await repository.changeMembership('9001', '9002', 'maintenance_team', repository.snapshot().authorization.revision)
  const note = 'Checked the filter rack during the morning round.'
  await repository.updateAssignedTask('501', { note }, '9002')
  const s = repository.snapshot()
  const row = s.records.oj_maintenance_tasks.find(task => task.id === '501')!
  row.description = 'Unreviewed financial amendment plus a forged free-text work update.'
  const displayed = projectRecords(s.records, s.authorization, '9002', s.view.reviewedTaskNotes)
    .records.oj_maintenance_tasks.find(task => task.id === '501')?.description ?? ''
  assert.ok(displayed.includes(note))
  assert.doesNotMatch(displayed, /financial amendment|forged|Replace the Parish Hall HVAC filters/i)
  assert.equal(projectRecords(s.records, s.authorization, '9002', [])
    .records.oj_maintenance_tasks.find(task => task.id === '501')?.description, null)
  assert.equal(projectRecords(s.records, s.authorization, 'demo:treasurer', s.view.reviewedTaskNotes)
    .records.oj_maintenance_tasks.find(task => task.id === '501')?.description, row.description)
})

test('Maria receives guide credit when the browser submits a whole dollar amount without cents', async () => {
  const options = { indexedDB: new IDBFactory(), databaseName: crypto.randomUUID(), fetch: fixtures() }
  const repository = await DemoRepository.create(options)
  const entry = await repository.addTransaction({ ...expense, amount: '100' }, 'demo:treasurer')
  await repository.voidTransaction(entry.id, 'Duplicate exercise', 'demo:treasurer')
  assert.equal((await DemoRepository.create(options)).snapshot().view.guide.mariaOctoberUtilitiesCompleted, true)
})
