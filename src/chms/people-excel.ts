import type { Cell, CellValue } from 'exceljs'
import type { ChmsRow } from './core'
export interface DirectorySheet { name: string; rows: Record<string, string>[] }
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const fields = ['id', 'firstName', 'lastName', 'ecclesiasticalName', 'email', 'phone', 'householdId', 'status', 'birthDate', 'address', 'tags', 'directoryVisible', 'emailConsent', 'smsConsent']

// XLSX is a ZIP container. Check declared expansion before the document parser
// allocates XML/worksheet objects. This demo does not accept ZIP64 or encryption.
export function checkWorksheetArchive(data: ArrayBuffer): void {
  if (data.byteLength > 2_000_000) throw new Error('Excel workbook must be at most 2 MB.')
  const view = new DataView(data)
  let end = -1
  for (let i = data.byteLength - 22; i >= Math.max(0, data.byteLength - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw new Error('Use an unencrypted .xlsx workbook, not legacy .xls or a split archive.')
  const count = view.getUint16(end + 10, true), offset = view.getUint32(end + 16, true)
  if (count > 2000 || count === 0xffff || offset === 0xffffffff) throw new Error('Workbook contains too many ZIP entries or unsupported ZIP64 data.')
  let cursor = offset, expanded = 0
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Workbook ZIP directory is invalid.')
    if (view.getUint16(cursor + 8, true) & 1) throw new Error('Encrypted Excel workbooks are not supported.')
    const size = view.getUint32(cursor + 24, true)
    expanded += size
    if (size > 10_000_000 || expanded > 15_000_000) throw new Error('Workbook expands beyond the safe 15 MB directory import limit.')
    const nameLength = view.getUint16(cursor + 28, true)
    const name = new TextDecoder().decode(new Uint8Array(data, cursor + 46, nameLength)).toLowerCase()
    if (name.includes('vbaproject') || name.includes('activex/')) throw new Error('Macro-enabled workbooks are not accepted; save a values-only .xlsx file.')
    cursor += 46 + nameLength + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true)
  }
}
function cellText(cell: Cell): string {
  const value: CellValue = cell.value
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') return String(value)
  if ('formula' in value || 'sharedFormula' in value) throw new Error(`Formula cell ${cell.address} is not accepted. Paste values before importing.`)
  if ('error' in value) throw new Error(`Excel error in ${cell.address}; correct it before importing.`)
  if ('richText' in value) return value.richText.map(part => part.text).join('')
  if ('text' in value) return String(value.text)
  return cell.text
}
export async function readDirectoryWorkbook(data: ArrayBuffer): Promise<DirectorySheet[]> {
  checkWorksheetArchive(data)
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(data)
  if (workbook.worksheets.length > 20) throw new Error('Use a workbook with at most 20 worksheets.')
  const sheets: DirectorySheet[] = []
  for (const sheet of workbook.worksheets) {
    if (sheet.state !== 'visible' || sheet.actualRowCount < 2) continue
    if (sheet.rowCount > 501 || sheet.columnCount > 80) throw new Error(`Worksheet ${sheet.name} exceeds 500 people or 80 columns. Split the import into batches.`)
    const header = sheet.getRow(1)
    const headers = Array.from({ length: sheet.columnCount }, (_, i) => cellText(header.getCell(i + 1)).replace(/^\uFEFF/, '').trim())
    while (headers.length && !headers.at(-1)) headers.pop()
    if (!headers.length || headers.some(value => !value) || new Set(headers).size !== headers.length) throw new Error(`Worksheet ${sheet.name} needs unique, nonempty headers in row 1.`)
    const rows: Record<string, string>[] = []
    for (let n = 2; n <= sheet.rowCount; n++) {
      const row = sheet.getRow(n)
      const values = headers.map((_, i) => cellText(row.getCell(i + 1)))
      if (values.some(value => value.trim())) rows.push(Object.fromEntries(headers.map((key, i) => [key, values[i]])))
    }
    if (rows.length) sheets.push({ name: sheet.name, rows })
  }
  if (!sheets.length) throw new Error('Workbook has no visible worksheet with headers and people rows.')
  return sheets
}
export async function exportDirectoryWorkbook(people: ChmsRow[]): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'OM Journey — fictional local parish'
  const sheet = workbook.addWorksheet('Permitted people', { views: [{ state: 'frozen', ySplit: 1 }] })
  const keys = fields.filter(key => people.some(person => Object.hasOwn(person, key)) || ['id', 'firstName', 'lastName'].includes(key))
  sheet.columns = keys.map(key => ({ header: key, key, width: key === 'address' ? 36 : 24 }))
  for (const person of people) sheet.addRow(Object.fromEntries(keys.map(key => [key, Array.isArray(person[key]) ? person[key].join('; ') : String(person[key] ?? '')])))
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF172B45' } }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: keys.length } }
  const bytes = await workbook.xlsx.writeBuffer()
  return new Blob([Uint8Array.from(new Uint8Array(bytes))], { type: XLSX_MIME })
}
