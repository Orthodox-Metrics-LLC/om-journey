/**
 * OMJ-RBAC-001 release regressions. Run from the exported project:
 * pnpm exec tsx --test validation/rbac-release-regressions.test.ts
 * Uses only the project's existing test dependencies and isolated in-memory databases.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import fixtures from '../data/document-files.json' with { type: 'json' }
import seed from '../data/seed.json' with { type: 'json' }
import { projectRecords, roleFor, seedAuthorization } from '../src/auth/access.ts'
import { DemoRepository } from '../src/data/repository.ts'
import type { DomainRecords } from '../src/domain/types.ts'

async function isolatedRepository() {
  const factory = new IDBFactory()
  const name = `omj-regression-${crypto.randomUUID()}`
  const fixtureFetch: typeof fetch = async input => {
    const path = new URL(String(input), 'https://demo.test').pathname
    const entry = fixtures.files.find(item => item.public_url === path)
    if (!entry) return new Response(null, { status: 404 })
    return new Response(await readFile(new URL(`../public${entry.public_url}`, import.meta.url)), {
      headers: { 'content-type': entry.mime_type },
    })
  }
  const open = () => DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtureFetch })
  const repository = await open()
  async function replaceStoredValue(store: 'state' | 'files', key: string, value: unknown) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(name)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = tx.onerror = () => reject(tx.error)
        tx.objectStore(store).put(value, key)
      })
    } finally { db.close() }
  }
  return { open, repository, replaceStoredValue }
}

test('guarded download denies changed bytes even when length, MIME and metadata still match', async () => {
  const { repository, replaceStoredValue } = await isolatedRepository()
  const document = repository.snapshot().records.oj_documents.find(item => item.id === '709')!
  const original = await repository.getDocumentFile(document.id, '9003')
  const bytes = new Uint8Array(await original.arrayBuffer())
  assert.ok(bytes.length > 0)
  bytes[0] = bytes[0]! ^ 1
  const substituted = new Blob([bytes], { type: original.type })
  assert.equal(substituted.size, document.size_bytes)
  await replaceStoredValue('files', document.storage_key, substituted)
  await assert.rejects(repository.getDocumentFile(document.id, '9003'),
    'Sam must not download different bytes under the original reviewed classification')
})

test('missing authorization in a current-schema database never restores seeded role grants', async () => {
  const { open, repository, replaceStoredValue } = await isolatedRepository()
  await repository.changeMembership('9001', '9002', 'parish_viewer', repository.snapshot().authorization.revision)
  const before = repository.snapshot()
  assert.equal(roleFor(before.records, before.authorization, '9002'), 'parish_viewer')
  const { authorization: _removed, ...damagedCurrentState } = before
  // Preserve the current schema id, all records, revision and view data. This is not a legacy migration.
  await replaceStoredValue('state', 'current', damagedCurrentState)
  let recovered: DemoRepository
  try { recovered = await open() } catch { return } // Explicit recovery refusal is a valid fail-closed outcome.
  const after = recovered.snapshot()
  assert.equal(roleFor(after.records, after.authorization, '9002'), null,
    'If opened, the damaged store must give no access until explicitly recovered')
})

test('a transaction-backed upload cannot persist a broader audience than its enforced Finance scope', async () => {
  const { repository } = await isolatedRepository()
  const originalCount = repository.snapshot().records.oj_documents.length
  let stored
  try {
    stored = await repository.addDocument({
      title: 'Reviewed fixture receipt', category: 'Receipt', facility_id: null,
      transaction_id: '617', audience: 'parish_operations',
      file: new File(['fixture evidence'], 'receipt.txt', { type: 'text/plain' }),
    }, 'demo:treasurer')
  } catch {
    // Rejecting an incompatible request is also valid. A rejected upload must not create a document.
    assert.equal((await repository.reload()).records.oj_documents.length, originalCount)
    return
  }
  const snapshot = await repository.reload()
  const policy = snapshot.authorization.documentPolicies.find(item => item.document_id === stored.id)
  assert.equal(policy?.audience, 'finance',
    'An accepted upload must persist its effective Finance audience, so labels and future reads agree')
  await assert.rejects(repository.getDocumentFile(stored.id, 'demo:viewer'))
})

test('non-finance projections of reviewed tasks preserve the task without exposing actual payment history', () => {
  const records = seed as unknown as DomainRecords
  const auth = seedAuthorization()
  // These are exact known mixed-content fixtures, not a proposal for keyword-based redaction.
  const cases = [
    { person: 'demo:viewer', id: '501', forbidden: 'paid October 22 HVAC service' },
    { person: '9003', id: '511', forbidden: 'No paid expense has been recorded for this task' },
  ]
  const exposed: string[] = []
  for (const item of cases) {
    const tasks = projectRecords(records, auth, item.person).records.oj_maintenance_tasks
    const task = tasks.find(row => row.id === item.id)
    assert.ok(task, `Permitted task ${item.id} must remain available to ${item.person}`)
    if (task.description?.includes(item.forbidden)) exposed.push(`${item.person}: task ${item.id}`)
  }
  assert.deepEqual(exposed, [], 'Serve approved operational text or omit unapproved narratives')
})
