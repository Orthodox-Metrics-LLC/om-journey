import { IMPORT_FIELDS, mapImportRows, type ImportField, type ImportRow } from '../import'
import { parsePeopleCsv } from '../../modules/people'
import { familySearch } from '../welcome'

export type Mapping = Partial<Record<ImportField, string>>
export type Sheet = {name: string; rows: Record<string, string>[]}
export type Entry = {index: number; values: ImportRow}

export const captions: Record<ImportField,string> = {
  firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone',
  householdName: 'Household name', ecclesiasticalName: 'Ecclesiastical name',
  baptismalName: 'Baptismal name', birthDate: 'Birth date', status: 'Membership status',
  deceasedDate: 'Date of death', transferParish: 'Transfer parish', address: 'Postal address', tags: 'Tags',
}

const aliases: Partial<Record<ImportField,string[]>> = {
  firstName: ['Given','Given name','Forename'], lastName: ['Surname','Family name'],
  email: ['Email address','E-mail','Mail'], phone: ['Mobile','Phone number','Cell phone'],
  birthDate: ['DOB','Date of birth'], deceasedDate: ['Deceased date'], householdName: ['Household'],
}
const key = (value:string) => familySearch(value).replace(/[\s_-]/g,'')
const headings = new Map(IMPORT_FIELDS.map(field => [field, new Set([field,captions[field],...aliases[field] ?? []].map(key))]))

// A guess must identify exactly one column. "Name", "Family" and grouping keys
// require a deliberate choice because they mean different things across parishes.
export function suggestMapping(headers:string[]) {
  const mapping:Mapping = {}
  for (const [field,choices] of headings) {
    const matches = headers.filter(header => choices.has(key(header)))
    if (matches.length === 1) mapping[field] = matches[0]
  }
  return mapping
}

export function validateMapping(mapping:Mapping) {
  if (!mapping.firstName || !mapping.lastName) return 'Match both first and last name to continue.'
  const selected = Object.values(mapping).filter(Boolean)
  if (new Set(selected).size !== selected.length) return 'Use each column once. Check the fields that share a column.'
  return ''
}

export function csvSheet(input:string, name:string):Sheet {
  const rows = parsePeopleCsv(input)
  if (!rows.length) throw new Error('Include at least one person below the headers.')
  if (rows.length > 500 || Object.keys(rows[0]).length > 80)
    throw new Error('Split the file into batches of up to 500 people and 80 columns.')
  return {name, rows}
}

export function prepareRows(sheet:Sheet, mapping:Mapping, group:string, skipped:ReadonlySet<number>):Entry[] {
  const values = mapImportRows(sheet.rows,mapping,group)
  return values.flatMap((values,index) => skipped.has(index) ? [] : [{index, values}])
}

export function homeGroups(entries:Entry[]) {
  const homes = new Map<string,Entry[]>()
  for (const item of entries) {
    const group = item.values.group || 'row-' + item.index
    const home = homes.get(group)
    if (home) home.push(item)
    else homes.set(group,[item])
  }
  return Array.from(homes.values())
}

export function fullName(row:ImportRow) {
  return [row.firstName,row.lastName].filter(Boolean).join(' ') || 'Missing name'
}

export function people(count:number) {
  return count === 1 ? '1 person' : count + ' people'
}
export function homes(count:number) {
  return count === 1 ? '1 new household' : count + ' new households'
}
