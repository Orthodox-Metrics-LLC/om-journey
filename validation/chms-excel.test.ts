import assert from 'node:assert/strict'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { checkWorksheetArchive, exportDirectoryWorkbook, readDirectoryWorkbook } from '../src/chms/people-excel'
import { createState, demoContext, projectState, makeRow } from '../src/chms/core'
import { peopleModule, parsePeopleCsv, exportPeople } from '../src/chms/modules/people'
const buffer = async (workbook: ExcelJS.Workbook) => Uint8Array.from(new Uint8Array(await workbook.xlsx.writeBuffer())).buffer

test('real Excel export/import round trip preserves visible fields and all 300 seed people', async () => {
  const people = createState([peopleModule]).collections.people
  const blob = await exportDirectoryWorkbook(people)
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  const sheets = await readDirectoryWorkbook(await blob.arrayBuffer())
  assert.equal(sheets[0].rows.length, 300)
  assert.equal(sheets[0].rows[0].id, 'p001')
  assert.equal(sheets[0].rows[0].firstName, people[0].firstName)
  assert.equal(sheets[0].rows[0].email, people[0].email)
})
test('Excel supports selectable worksheets, Unicode, dates and text phone numbers', async () => {
  const workbook = new ExcelJS.Workbook()
  workbook.addWorksheet('Empty')
  const sheet = workbook.addWorksheet('Families')
  sheet.addRow(['firstName', 'lastName', 'birthDate', 'phone'])
  sheet.addRow(['Мария', 'Example', new Date('1990-01-02T12:00:00Z'), '+12025550199'])
  const other = workbook.addWorksheet('Visitors'); other.addRow(['firstName', 'lastName']); other.addRow(['Anna', 'Visitor'])
  const result = await readDirectoryWorkbook(await buffer(workbook))
  assert.deepEqual(result.map(sheet => sheet.name), ['Families', 'Visitors'])
  assert.equal(result[0].rows[0].birthDate, '1990-01-02')
  assert.equal(result[0].rows[0].phone, '+12025550199')
  assert.equal(result[0].rows[0].firstName, 'Мария')
})
test('Excel rejects formula cells even with a cached result', async () => {
  const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet('People')
  sheet.addRow(['firstName', 'lastName']); sheet.addRow([{ formula: '1+1', result: 2 }, 'Example'])
  await assert.rejects(readDirectoryWorkbook(await buffer(workbook)), /Formula cell/)
})
test('Excel export writes dangerous-looking strings as text, never formulas', async () => {
  const blob = await exportDirectoryWorkbook([makeRow('demo', { firstName: '=HYPERLINK("https://example.invalid")', lastName: '+Example', phone: '+12025550199' })])
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await blob.arrayBuffer())
  assert.equal(workbook.worksheets[0].getCell('B2').type, ExcelJS.ValueType.String)
  assert.equal(workbook.worksheets[0].getCell('B2').value, '=HYPERLINK("https://example.invalid")')
})
test('Excel export cannot recover private fields excluded by role projection', async () => {
  const state = createState([peopleModule]), member = demoContext('parishioner')
  const visible = projectState(state, [peopleModule], member).collections.people
  const sheets = await readDirectoryWorkbook(await (await exportDirectoryWorkbook(visible)).arrayBuffer())
  assert.ok(sheets[0].rows.length < 300)
  assert.ok(sheets[0].rows.every(row => !('staffNotes' in row)))
  const outside = sheets[0].rows.find(row => row.id !== member.personId && !state.collections.households.find(h => h.id === member.householdId)?.memberIds.includes(row.id))
  assert.ok(outside); assert.equal(outside.birthDate ?? '', '')
})
test('Excel rejects malformed archives, oversized input and declared expansion bombs', async () => {
  assert.throws(() => checkWorksheetArchive(new ArrayBuffer(5)), /unencrypted/)
  assert.throws(() => checkWorksheetArchive(new ArrayBuffer(2_000_001)), /2 MB/)
  const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet('People'); sheet.addRow(['firstName']); sheet.addRow(['Anna'])
  const data = await buffer(workbook), view = new DataView(data)
  for (let i = 0; i < data.byteLength - 46; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 16_000_000, true); break }
  await assert.rejects(readDirectoryWorkbook(data), /safe 15 MB/)
})
test('Excel validates unique header names and enforces 500-person batches', async () => {
  const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet('People'); sheet.addRow(['firstName', 'firstName']); sheet.addRow(['Anna', 'Example'])
  await assert.rejects(readDirectoryWorkbook(await buffer(workbook)), /unique, nonempty headers/)
  sheet.getCell('B1').value = 'lastName'
  for (let n = 0; n < 500; n++) sheet.addRow(['Fictional', 'Example'])
  await assert.rejects(readDirectoryWorkbook(await buffer(workbook)), /500 people/)
})
test('CSV formula protection remains intact alongside XLSX support', () => {
  const value = exportPeople([makeRow('demo', { firstName: '=Family', lastName: '+Name', email: '@example' })])
  const rows = parsePeopleCsv(value)
  assert.equal(rows[0].firstName, "'=Family"); assert.equal(rows[0].lastName, "'+Name")
})
