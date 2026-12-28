import { can, safeCsv, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { currentPerson, listedMember } from '../modules/member-scope'
import { confirmedAdult } from '../modules/people'
import { XLSX_MIME } from '../people-excel'
import { familyIndex, familyQuery, familySearch } from './welcome'

export type Listing = {
  id:string; first:string; last:string; name:string; church:string; email:string; phone:string
  hint:string; household:boolean
}
const text = (value:unknown) => typeof value === 'string' ? value.trim() : ''
const names = new Intl.Collator('en',{sensitivity:'base',numeric:true})

// Work with the projection already available to this member. A full family
// profile needs fresh directory consent before appearing in the parish list.
export function directoryListings(state:ChmsState, context:ChmsContext, household:boolean) {
  if (context.role !== 'parishioner' || state.tenantId !== context.tenantId || !can(context,'people.directory')) return []
  const {people,households} = state.collections
  const home = households.find(row => row.id === context.householdId && row.tenantId === context.tenantId)
  const actor = people.find(row => row.id === context.personId && row.tenantId === context.tenantId && row.projection === 'family')
  if (!home || (home.status !== undefined && home.status !== 'active') || !listedMember(actor,home) || !currentPerson(actor)) return []
  const listings = new Map<string,Listing>()
  const family = new Set(people.filter(row => row.tenantId === context.tenantId && row.projection === 'family').map(row => row.id))
  for (const row of people) {
    if (row.tenantId !== context.tenantId || !row.id || listings.has(row.id)) continue
    const relative = row.projection === 'family' && listedMember(row,home)
    const departed = row.status === 'deceased'
    if (household) {
      if (!relative || (!currentPerson(row) && !departed)) continue
    } else {
      if (row.deceasedDate || row.status !== undefined && row.status !== 'active') continue
      if (family.has(row.id)) {
        if (!relative || row.status !== 'active' || row.directoryVisible !== true || !confirmedAdult(row)) continue
      } else if (row.projection !== 'directory' || row.directoryVisible === false || row.birthDate && !confirmedAdult(row)) continue
    }
    const first = text(row.firstName), last = text(row.lastName)
    if (!first && !last) continue
    const name = [first,last].filter(Boolean).join(' ')
    // Directory rows already omit unshared contact fields. Never substitute a
    // household address, a donor contact or a private profile detail.
    const contacts = !household && (relative ? row.directoryContactVisible === true : row.directoryContactVisible !== false)
    const email = contacts ? text(row.email) : ''
    const phone = contacts ? text(row.phone) : ''
    listings.set(row.id,{
      id:row.id,first,last,name,church:text(row.ecclesiasticalName),email,phone,household,
      hint:row.id === context.personId ? 'You' : departed ? 'Departed' : '',
    })
  }

  const entries = [...listings.values()]
  const byName = new Map<string,Listing[]>()
  for (const entry of entries) {
    const key = familySearch(entry.name)
    const group = byName.get(key) ?? []
    group.push(entry)
    byName.set(key,group)
  }
  // Distinguish people before searching, filtering or changing pages. A name
  // alone never merges records or establishes a family relationship.
  for (const group of byName.values()) {
    if (group.length < 2) continue
    group.sort((a,b) => a.id.localeCompare(b.id))
    const hints = group.map(entry => entry.hint || (household ? 'Family member' : 'Listing'))
    group.forEach((entry,index) => {
      const hint = hints[index]
      entry.hint = hints.indexOf(hint) === hints.lastIndexOf(hint) ? hint : hint + ' ' + (index+1) + ' of ' + group.length
    })
  }
  return entries
}

export function filterListings(rows:Listing[], query:string, contact:string, order:string) {
  const matches = familyQuery(query)
  const key = (row:Listing) => order === 'first' ? row.first : order === 'church' ? row.church : row.last
  return rows.filter(row => {
    if (contact === 'email' && !row.email || contact === 'phone' && !row.phone ||
        contact === 'shared' && !row.email && !row.phone) return false
    return !query || matches(familyIndex([row.first,row.last,row.church,row.email,row.phone]))
  }).sort((a,b) => Number(!key(a)) - Number(!key(b)) || names.compare(key(a),key(b)) ||
    names.compare(a.last,b.last) || names.compare(a.first,b.first) || a.id.localeCompare(b.id))
}

// Non-office views can contain both a personal household and parish contacts.
// A family projection never grants permission to bulk-export that profile.
export function contactColumns(rows:ChmsRow[], context:ChmsContext) {
  if (!can(context,'people.directory') || context.role === 'parishioner') return []
  return sharedColumns(rows.flatMap(row => {
    if (row.tenantId !== context.tenantId) return []
    const donor = context.role === 'treasurer' && row.projection === 'donor_contact'
    const listed = row.projection === 'directory' && row.directoryVisible !== false
    if (!donor && !listed) return []
    const contact = donor || row.directoryContactVisible !== false
    return [{
      household:false, first:text(row.firstName), last:text(row.lastName),
      church:listed ? text(row.ecclesiasticalName) : '',
      email:contact ? text(row.email) : '', phone:contact ? text(row.phone) : '',
    }]
  }))
}

export function sharedColumns(entries:Pick<Listing,'first'|'last'|'church'|'email'|'phone'|'household'>[]) {
  if (!entries.length || entries.some(row => row.household)) return []
  const columns: [string, keyof Pick<Listing,'first'|'last'|'church'|'email'|'phone'>][] = [
    ['First name','first'],['Last name','last'],['Church name','church'],['Email','email'],['Phone','phone'],
  ]
  const fields = columns.filter(([,key]) => entries.some(row => row[key]))
  return [fields.map(([heading]) => heading), ...entries.map(row => fields.map(([,key]) => row[key]))]
}

export async function directoryFile(grid:string[][], format:'csv'|'xlsx') {
  if (grid.length < 2) throw new Error('No shared listings to download.')
  if (format === 'csv') return safeCsv(grid)
  const ExcelJS = (await import('exceljs')).default
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Parish directory',{views:[{state:'frozen',ySplit:1}]})
  sheet.addRows(grid)
  sheet.columns.forEach(col => { col.width = 32 })
  sheet.getRow(1).font = {bold:true,color:{argb:'FFFFFFFF'}}
  sheet.getRow(1).fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF172B45'}}
  return new Blob([Uint8Array.from(new Uint8Array(await book.xlsx.writeBuffer()))],{type:XLSX_MIME})
}
