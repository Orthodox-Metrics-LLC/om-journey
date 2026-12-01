import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import manifest from '../data/document-files.json' with { type: 'json' }
import { randomUuid, sha256Blob } from '../src/data/browser-crypto.ts'
import { DemoRepository, RepositoryRecoveryError } from '../src/data/repository.ts'

const nativeCrypto = globalThis.crypto
// This is the browser Crypto surface on an ordinary http://192.168.x.x page:
// secure random values remain available, but subtle and randomUUID do not.
const httpCrypto = { getRandomValues: nativeCrypto.getRandomValues.bind(nativeCrypto) } as Crypto
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function fixtures(tampered = false): typeof fetch {
  return (async (input: string | URL | Request) => {
    const pathname = new URL(String(input), 'https://demo.test').pathname
    const fixture = manifest.files.find((row) => row.public_url === pathname)
    if (!fixture) return new Response('missing', { status: 404 })
    const bytes = await readFile(`public${fixture.public_url}`)
    if (tampered) bytes[bytes.length - 1] ^= 1 // Same MIME type and length; the digest must detect it.
    return new Response(bytes, { headers: { 'content-type': fixture.mime_type } })
  }) as typeof fetch
}

async function withHttpCrypto(run: () => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: httpCrypto })
  try { await run() } finally { Object.defineProperty(globalThis, 'crypto', descriptor) }
}

async function replaceStoredBlob(factory: IDBFactory, name: string, key: string, blob: Blob) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, 1)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    const transaction = database.transaction('files', 'readwrite')
    transaction.objectStore('files').put(blob, key)
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  } finally { database.close() }
}

test('HTTP SHA-256 fallback matches known vectors, native crypto and binary block boundaries', async () => {
  const vectors = [
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
  ]
  for (const [text, expected] of vectors) {
    const blob = new Blob([text])
    assert.equal(await sha256Blob(blob, httpCrypto), expected)
    assert.equal(await sha256Blob(blob, nativeCrypto), expected)
    assert.equal(await sha256Blob(blob, null), expected)
  }
  for (const length of [1, 55, 56, 63, 64, 65, 127, 128, 1024, 65_537]) {
    const bytes = Uint8Array.from({ length }, (_, index) => (index * 37 + 19) % 256)
    assert.equal(await sha256Blob(new Blob([bytes]), httpCrypto), createHash('sha256').update(bytes).digest('hex'))
  }
})

test('available native SHA-256 is used and native digest failures are not silently ignored', async () => {
  let calls = 0
  const available = {
    subtle: { digest: async (algorithm: string, data: ArrayBuffer) => {
      calls++
      return nativeCrypto.subtle.digest(algorithm, data)
    } },
  } as Crypto
  assert.equal(await sha256Blob(new Blob(['abc']), available), createHash('sha256').update('abc').digest('hex'))
  assert.equal(calls, 1)
  const broken = { subtle: { digest: async () => { throw new Error('native digest failed') } } } as unknown as Crypto
  await assert.rejects(sha256Blob(new Blob(['abc']), broken), /native digest failed/)
})

test('HTTP UUID fallback uses secure randomness and preserves UUIDv4 version and variant', () => {
  assert.match(randomUuid(nativeCrypto), uuidPattern)
  const values = Array.from({ length: 1000 }, () => randomUuid(httpCrypto))
  assert.equal(new Set(values).size, values.length)
  for (const value of values) assert.match(value, uuidPattern)
})

test('UUID generation refuses to replace missing secure randomness with Math.random', () => {
  assert.throws(() => randomUuid(null), /Secure random values are unavailable/)
  assert.throws(() => randomUuid({} as Crypto), /Secure random values are unavailable/)
})

test('HTTP-only crypto can seed, upload, retrieve and reopen durable demo documents', async () => {
  await withHttpCrypto(async () => {
    const factory = new IDBFactory()
    const name = `http-crypto-${randomUuid()}`
    const options = { indexedDB: factory, databaseName: name, fetch: fixtures() }
    const repository = await DemoRepository.create(options)
    assert.equal(repository.persistent, true)
    assert.match(repository.snapshot().generation, uuidPattern)
    assert.equal(repository.snapshot().records.oj_documents.length, 12)
    for (const file of manifest.files) {
      assert.equal(await sha256Blob(await repository.getDocumentFile(file.document_id, '9001')), file.sha256)
    }
    const input = { title: 'HTTP local regression', category: 'Receipt', audience: 'parish_operations' as const, facility_id: null }
    const first = await repository.addDocument({ ...input, file: new File(['safe bytes'], 'first.txt', { type: 'text/plain' }) }, '9001')
    const second = await repository.addDocument({ ...input, file: new File(['more bytes'], 'second.txt', { type: 'text/plain' }) }, '9001')
    assert.notEqual(first.storage_key, second.storage_key)
    assert.match(first.storage_key.split('/').at(-1)!, uuidPattern)
    assert.equal(first.sha256, createHash('sha256').update('safe bytes').digest('hex'))
    const reopened = await DemoRepository.create(options)
    assert.equal(reopened.snapshot().records.oj_documents.length, 14)
    assert.equal(await (await reopened.getDocumentFile(first.id, '9001')).text(), 'safe bytes')
    assert.equal(await (await reopened.getDocumentFile(second.id, '9001')).text(), 'more bytes')
  })
})

test('HTTP SHA-256 fallback still rejects same-length modified seed document bytes', async () => {
  await withHttpCrypto(async () => {
    await assert.rejects(
      DemoRepository.create({ indexedDB: new IDBFactory(), databaseName: `http-bad-${randomUuid()}`, fetch: fixtures(true) }),
      RepositoryRecoveryError,
    )
  })
})

test('HTTP SHA-256 fallback still rejects same-length tampering in a stored document', async () => {
  await withHttpCrypto(async () => {
    const factory = new IDBFactory()
    const name = `http-tamper-${randomUuid()}`
    const repository = await DemoRepository.create({ indexedDB: factory, databaseName: name, fetch: fixtures() })
    const created = await repository.addDocument({
      title: 'Integrity regression', category: 'Receipt', audience: 'parish_operations', facility_id: null,
      file: new File(['safe bytes'], 'integrity.txt', { type: 'text/plain' }),
    }, '9001')
    await replaceStoredBlob(factory, name, created.storage_key, new Blob(['evil bytes'], { type: 'text/plain' }))
    await assert.rejects(repository.getDocumentFile(created.id, '9001'), /failed integrity validation/)
  })
})
