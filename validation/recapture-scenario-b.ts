import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import manifest from '../data/document-files.json' with { type: 'json' }
import { IDBFactory } from 'fake-indexeddb'
import { DemoRepository, type DemoState } from '../src/data/repository.ts'

const output = 'validation/checkpoints/scenario-b-recapture'

function fixtureFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const pathname = new URL(String(input), 'https://demo.test').pathname
    if (pathname === '/pass2/November-HVAC-service-invoice.pdf' ||
        pathname === '/pass2/Parish-Hall-projector-warranty.pdf') {
      return new Response(await readFile(`public${pathname}`), {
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

async function savePhase(name: string, state: DemoState) {
  const capture = { records: state.records, authorization: state.authorization }
  await writeFile(`${output}/${name}.json`, `${JSON.stringify(capture, null, 2)}\n`)
}

await mkdir(output, { recursive: true })
const distIndex = await readFile('dist/index.html')
const buildDigest = createHash('sha256').update(distIndex).digest('hex')
const repo = await DemoRepository.create({
  indexedDB: new IDBFactory(),
  databaseName: `scenario-b-recapture-${crypto.randomUUID()}`,
  fetch: fixtureFetch(),
})

await savePhase('before', repo.snapshot())
await repo.completeMaintenanceTask('501', '9002')
await savePhase('completed', repo.snapshot())
const invoice = await repo.addNovemberHvacInvoice('demo:treasurer')
await savePhase('attached', repo.snapshot())
const expense = await repo.postInvoiceExpense(invoice.id, true, 'demo:treasurer')
await savePhase('posted', repo.snapshot())
const retry = await repo.postInvoiceExpense(invoice.id, true, 'demo:treasurer')
await savePhase('retried', repo.snapshot())

const evidence = {
  before: 'before.json',
  completed: 'completed.json',
  attached: 'attached.json',
  posted: 'posted.json',
  retried: 'retried.json',
  invoiceId: invoice.id,
  expenseId: expense.id,
  retryExpenseId: retry.id,
}
await writeFile(`${output}/evidence.json`, `${JSON.stringify(evidence, null, 2)}\n`)
await writeFile(`${output}/capture-info.json`, `${JSON.stringify({
  classification: 'Fresh repository integration recapture using real commands and one disposable IndexedDB instance; not a browser-phase capture.',
  sourceBaseRevision: 'cd94551',
  buildIndexSha256: buildDigest,
  capturedAt: new Date().toISOString(),
  canonicalInvoiceBytes: 65059,
  actualReturnedIds: { invoiceId: invoice.id, expenseId: expense.id, retryExpenseId: retry.id },
  phases: ['before', 'completed', 'attached', 'posted', 'retried'],
}, null, 2)}\n`)
console.log(JSON.stringify({ output, invoiceId: invoice.id, expenseId: expense.id, retryExpenseId: retry.id, buildDigest }, null, 2))
