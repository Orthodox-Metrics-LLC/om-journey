import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import seed from '../data/seed.json' with { type: 'json' }
import manifest from '../data/document-files.json' with { type: 'json' }
import { DemoRepository } from '../src/data/repository.ts'
import {
  buildFinancialReport,
  financialReportCsv,
  spreadsheetSafeText,
} from '../src/domain/financial-report.ts'
import type { DomainRecords, Transaction } from '../src/domain/types.ts'

const records = seed as unknown as DomainRecords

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

test('Scenario C full October and Maintenance models use exact totals, rows, and deterministic order', () => {
  const full = buildFinancialReport(records, { tenantId: '1', period: '2026-10', currency: 'USD' })
  assert.deepEqual(full.rowIds, [
    '609', '618', '608', '617', '607', '616', '606', '615', '614',
    '605', '613', '612', '604', '611', '603', '610', '602', '601',
  ])
  assert.deepEqual(
    { rows: full.rowCount, posted: full.postedCount, income: full.incomeCents, expenses: full.expenseCents, net: full.netCents },
    { rows: 18, posted: 18, income: 3241000, expenses: 1873500, net: 1367500 },
  )
  assert.deepEqual(Object.fromEntries(full.expenseCategoryTotals.map((row) => [row.category, row.cents])), {
    Maintenance: 625000,
    Utilities: 490000,
    'Parish programs': 384000,
    Other: 374500,
  })

  const maintenance = buildFinancialReport(records, {
    tenantId: '1', period: '2026-10', currency: 'USD',
    filters: { direction: 'expense', categoryId: '407' },
  })
  assert.deepEqual(maintenance.rowIds, ['617', '614', '613'])
  assert.deepEqual(
    { rows: maintenance.rowCount, income: maintenance.incomeCents, expenses: maintenance.expenseCents, net: maintenance.netCents },
    { rows: 3, income: 0, expenses: 625000, net: -625000 },
  )

  const voidOnly = buildFinancialReport(records, {
    tenantId: '1', period: '2026-10', currency: 'USD', filters: { status: 'void' },
  })
  assert.deepEqual(voidOnly.rowIds, ['631'])
  assert.deepEqual(
    { income: voidOnly.incomeCents, expenses: voidOnly.expenseCents, net: voidOnly.netCents, posted: voidOnly.postedCount },
    { income: 0, expenses: 0, net: 0, posted: 0 },
  )
})

test('Scenario C CSV follows the live schema, quotes content, neutralizes formulas, and preserves large IDs', () => {
  const hostile: Transaction = {
    ...structuredClone(records.oj_transactions[0]),
    id: '9007199254740993',
    transaction_date: '2026-10-31',
    description: ' \t=SUM(A1:A2), "quoted"\nnext line',
    reference_number: '@external',
  }
  const synthetic = {
    ...records,
    oj_transactions: [...records.oj_transactions, hostile],
  }
  const model = buildFinancialReport(synthetic, { tenantId: '1', period: '2026-10', currency: 'USD' })
  assert.equal(model.rowIds[0], '9007199254740993')
  const csv = financialReportCsv(model)
  assert.ok(csv.startsWith('Transaction ID,Date,Direction,Category,Description,Facility,Vendor,Reference,Amount,Currency,Status\r\n'))
  assert.ok(csv.includes(`9007199254740993,2026-10-31`))
  assert.ok(csv.includes(`"' \t=SUM(A1:A2), ""quoted""\nnext line"`))
  assert.ok(csv.includes(`'@external`))
  assert.equal(spreadsheetSafeText('ordinary text'), 'ordinary text')
  assert.equal(spreadsheetSafeText('  ＋1'), "'  ＋1")
})

test('Scenario C exports and print receipts recheck roles and never mutate parish business records', async () => {
  const repo = await DemoRepository.create({
    indexedDB: new IDBFactory(),
    databaseName: `scenario-c-${crypto.randomUUID()}`,
    fetch: fixtureFetch(),
  })
  const before = structuredClone(repo.snapshot().records)
  await repo.setPeriod('2026-10')
  await repo.setReportFilters({}, 'demo:treasurer')
  const result = await repo.exportFinancialCsv({ period: '2026-10' }, 'demo:treasurer')
  assert.equal(result.receipt.filename, 'omj-financial-2026-10.csv')
  assert.equal(result.receipt.rowCount, 18)
  assert.deepEqual(result.receipt.rowIds.slice(0, 4), ['609', '618', '608', '617'])
  assert.deepEqual(result.receipt.totalsCents, {
    incomeCents: 3241000, expenseCents: 1873500, netCents: 1367500,
  })
  assert.equal((await result.blob.text()).split(/\r?\n/).filter(Boolean).length, 19)
  const print = await repo.recordFinancialPrint({ period: '2026-10' }, 'demo:leadership')
  assert.equal(print.rowCount, 18)
  assert.deepEqual(repo.snapshot().records, before)
  assert.equal(repo.snapshot().view.guide.monthlyActivity?.csv?.actorPrincipalId, 'demo:treasurer')
  assert.equal(repo.snapshot().view.guide.monthlyActivity?.print?.actorPrincipalId, 'demo:leadership')

  for (const principal of ['9002', '9003', 'demo:viewer']) {
    await assert.rejects(repo.exportFinancialCsv({ period: '2026-10' }, principal))
    await assert.rejects(repo.recordFinancialPrint({ period: '2026-10' }, principal))
  }
  assert.deepEqual(repo.snapshot().records, before)
})
