import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import manifest from '../data/document-files.json' with { type: 'json' }
import {
  DemoRepository,
  RepositoryRecoveryError,
  type NewTransaction,
} from '../src/data/repository.ts'

const transaction: NewTransaction = {
  direction: 'expense',
  transaction_date: '2026-10-30',
  category_id: '406',
  amount: '100.00',
  description: 'Repository test utility expense',
  facility_id: '101',
  vendor_id: null,
  reference_number: null,
  payment_method: null,
}

function fixtures(overrides: { wrong?: boolean; gate?: Promise<void> } = {}): typeof fetch {
  return (async (input: string | URL | Request) => {
    await overrides.gate
    const pathname = new URL(String(input), 'https://demo.test').pathname
    const fixture = manifest.files.find((row) => row.public_url === pathname)
    if (!fixture) return new Response('missing', { status: 404 })
    const bytes = overrides.wrong ? Buffer.from('<html>wrong</html>') : await readFile(`public${fixture.public_url}`)
    return new Response(bytes, { status: 200, headers: { 'content-type': fixture.mime_type } })
  }) as typeof fetch
}

function uniqueName(label: string) {
  return `omj-test-${label}-${crypto.randomUUID()}`
}

async function rawState(factory: IDBFactory, name: string) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, 1)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const transaction = database.transaction('state', 'readonly')
  const result = await new Promise<unknown>((resolve, reject) => {
    const request = transaction.objectStore('state').get('current')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  database.close()
  return result as ReturnType<DemoRepository['snapshot']>
}

async function writeRawState(factory: IDBFactory, name: string, state: unknown) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state')
      request.result.createObjectStore('files')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const transaction = database.transaction('state', 'readwrite')
  transaction.objectStore('state').put(state, 'current')
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
}

test('overlapping writes and uploads retain distinct lossless IDs', async () => {
  const factory = new IDBFactory()
  const name = uniqueName('concurrency')
  const first = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
  const second = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
  const [a, b] = await Promise.all([first.addTransaction(transaction, '9001'), second.addTransaction({ ...transaction, description: 'Second write' }, '9001')])
  assert.notEqual(a.id, b.id)
  assert.equal((await first.reload()).records.oj_transactions.length, 33)

  const fileA = new File(['alpha'], 'alpha.txt', { type: 'text/plain' })
  const fileB = new File(['beta'], 'beta.txt', { type: 'text/plain' })
  const [docA, docB] = await Promise.all([
    first.addDocument({ title: 'Alpha', category: 'Receipt', audience: 'parish_operations', facility_id: null, file: fileA }, '9001'),
    second.addDocument({ title: 'Beta', category: 'Receipt', audience: 'parish_operations', facility_id: null, file: fileB }, '9001'),
  ])
  assert.notEqual(docA.id, docB.id)
  assert.equal(await (await first.getDocumentFile(docA.id, '9001')).text(), 'alpha')
  assert.equal(await (await second.getDocumentFile(docB.id, '9001')).text(), 'beta')

  const state = await first.reload()
  const large = { ...state.records.oj_transactions[0], id: '9007199254740992' }
  await writeRawState(factory, name, {
    ...state,
    records: { ...state.records, oj_transactions: [...state.records.oj_transactions, large] },
  })
  await first.reload()
  assert.equal((await first.addTransaction({ ...transaction, description: 'After large ID' }, '9001')).id, '9007199254740993')
})

test('stale repositories merge period and membership changes with committed records', async () => {
  const factory = new IDBFactory()
  const name = uniqueName('stale')
  const first = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
  const second = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
  const created = await first.addTransaction(transaction, '9001')
  await second.setPeriod('2026-11')
  await second.changeMembership('9001', 'demo:viewer', 'operations_coordinator', second.snapshot().authorization.revision)
  const state = await first.reload()
  assert.equal(state.period, '2026-11')
  assert.equal(state.authorization.memberships.find((row) => row.principal_id === 'demo:viewer')?.role, 'operations_coordinator')
  assert.ok(state.records.oj_transactions.some((row) => row.id === created.id))
})

test('delayed initializer rechecks state and never reseeds over a committed entry', async () => {
  const factory = new IDBFactory()
  const name = uniqueName('bootstrap')
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const delayed = DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures({ gate }) })
  const first = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
  const created = await first.addTransaction(transaction, '9001')
  release()
  const second = await delayed
  assert.ok(second.snapshot().records.oj_transactions.some((row) => row.id === created.id))
})

test('metadata and blob writes roll back on synchronous and asynchronous aborts', async () => {
  for (const mode of ['sync', 'async'] as const) {
    const factory = new IDBFactory()
    const name = uniqueName(`rollback-${mode}`)
    const repository = await DemoRepository.create({
      indexedDB: factory,
      databaseName: name,
      fetch: fixtures(),
      hooks: mode === 'sync'
        ? { afterStatePut: () => { throw new Error('sync enqueue failure') } }
        : { afterFilePut: (transaction) => transaction.abort() },
    })
    await assert.rejects(repository.addDocument({
      title: 'Rollback', category: 'Receipt', facility_id: null,
      audience: 'parish_operations', file: new File(['rollback'], 'rollback.txt', { type: 'text/plain' }),
    }, '9001'))
    assert.equal((await rawState(factory, name)).records.oj_documents.length, 12)
  }
})

test('reset preparation failure preserves prior state and successful reset preserves other databases', async () => {
  const factory = new IDBFactory()
  const name = uniqueName('reset')
  let fail = false
  const repository = await DemoRepository.create({
    indexedDB: factory, databaseName: name,
    fetch: ((input, init) => fail ? fixtures({ wrong: true })(input, init) : fixtures()(input, init)) as typeof fetch,
  })
  const created = await repository.addTransaction(transaction, '9001')
  fail = true
  await assert.rejects(repository.reset())
  assert.ok((await repository.reload()).records.oj_transactions.some((row) => row.id === created.id))
  fail = false
  await writeRawState(factory, `${name}-unrelated`, { preserved: true })
  await repository.reset()
  assert.equal(repository.snapshot().records.oj_transactions.length, 31)
  assert.deepEqual(await rawState(factory, `${name}-unrelated`), { preserved: true })
})

test('session fallback retains fixture and uploaded bytes and reports non-persistence', async () => {
  const repository = await DemoRepository.create({ indexedDB: null, databaseName: uniqueName('session'), fetch: fixtures() })
  assert.equal(repository.persistent, false)
  const fixture = repository.snapshot().records.oj_documents[0]
  assert.equal((await repository.getDocumentFile(fixture.id, '9001')).size, fixture.size_bytes)
  const uploaded = await repository.addDocument({
    title: 'Session file', category: 'Receipt', facility_id: null,
    audience: 'parish_operations', file: new File(['session bytes'], 'session.txt', { type: 'text/plain' }),
  }, '9001')
  assert.equal(await (await repository.getDocumentFile(uploaded.id, '9001')).text(), 'session bytes')
})

test('wrong fixture bytes and incompatible state fail without destructive reseeding', async () => {
  const factory = new IDBFactory()
  await assert.rejects(
    DemoRepository.create({ indexedDB: factory, databaseName: uniqueName('bad-fixture'), fetch: fixtures({ wrong: true }) }),
    RepositoryRecoveryError,
  )
  const name = uniqueName('bad-state')
  await writeRawState(factory, name, { schemaVersion: 999, records: {} })
  await assert.rejects(DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() }), RepositoryRecoveryError)
  assert.deepEqual(await rawState(factory, name), { schemaVersion: 999, records: {} })
})

test('viewer, foreign links, and membership changes during hashing reject without side effects', async () => {
  const factory = new IDBFactory()
  const name = uniqueName('permission')
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const first = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures(), hooks: { beforeHash: () => gate } })
  const second = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
  await assert.rejects(first.addTransaction({ ...transaction, facility_id: 'foreign' }, '9001'))
  const pending = first.addDocument({
    title: 'Pending', category: 'Receipt', facility_id: null,
    audience: 'finance', file: new File(['pending'], 'pending.txt', { type: 'text/plain' }),
  }, 'demo:treasurer')
  await second.changeMembership('9001', 'demo:treasurer', 'parish_viewer', second.snapshot().authorization.revision)
  release()
  await assert.rejects(pending)
  await assert.rejects(first.addTransaction(transaction, 'demo:viewer'))
  assert.equal((await first.reload()).records.oj_documents.length, 12)
  assert.equal(first.snapshot().records.oj_transactions.length, 31)
})
