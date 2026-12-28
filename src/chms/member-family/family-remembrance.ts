import { DEMO_DATE, type ChmsRow } from '../core'
import { observances } from '../heritage/remembrance'

export function prayerNames(person: ChmsRow) {
  const options:{name:string; label:string}[] = []
  for (const [label,raw] of [['First name',person.firstName],['Church name',person.ecclesiasticalName],['Baptismal name',person.baptismalName]]) {
    if (typeof raw !== 'string') continue
    const name = raw.trim()
    if (name && name.length <= 120 && !/[,;\r\n\u2028\u2029]/u.test(name) &&
        !options.some(option => option.name.toLowerCase() === name.toLowerCase())) options.push({name,label})
  }
  return options
}

// Use only facts already available on the selected family profile.
// An editable prayer name and proposed date are never a register match.
export function familyRemembrance(person: ChmsRow, today = DEMO_DATE) {
  if (person.status !== 'deceased') return
  const options = prayerNames(person)
  try {
    const dates = observances(person.deceasedDate,today)
    const next = dates.find(item => !item.adjusted)
    return {options, date:next?.date || '', label:next?.label || '', needsReview:!next}
  } catch {
    return {options, date:'', label:'', needsReview:true}
  }
}
