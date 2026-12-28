import { businessDate, DEMO_DATE, type ChmsRow, type ChmsState } from '../core'
import { currentPerson, listedMember } from '../modules/member-scope'

export type PlanRect = { x: number; y: number; w: number; h: number; rotation: number }
export type GravePlan = {
  width: number; height: number; gate: number
  paths: PlanRect[]; outlines: PlanRect[]; focus: number
}
export type GraveLocation = {
  section: string
  row: string
  plot: string
  grave: string
  plan?: GravePlan
}

export type RegisterReview =
  | { status: 'review'; externalId: string; name: string; repose: string }
  | { status: 'linked'; name: string; repose: string; burial: string }
  | { status: 'conflict' | 'unavailable' }

export interface RemembranceSource {
  personId: string
  grave: GraveLocation | null
  placementReview?: boolean
  // Never present outside the priest's view.
  register?: RegisterReview
}

export type RemembranceSources = { demo: true; revision: number; entries: RemembranceSource[] }

export function civilDate(value: string) {
  return new Date(businessDate(value) + 'T12:00:00Z')
}

export function addDays(value: string, days: number) {
  const date = civilDate(value)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function readableDate(value: string, style: 'long' | 'short' | 'full' = 'long') {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: style }).format(civilDate(value))
}

// Civil planning aids only. The parish selects a date, the priest confirms it.
export function observances(repose: string, today = DEMO_DATE) {
  const death = civilDate(repose)
  const current = civilDate(today)
  if (death > current) throw new Error('Check the date of repose before preparing a memorial.')
  const dates = [
    { date: addDays(repose, 2), label: '3rd day', adjusted: false },
    { date: addDays(repose, 8), label: '9th day', adjusted: false },
    { date: addDays(repose, 39), label: '40th day', adjusted: false },
  ]
  let year = Math.max(death.getUTCFullYear() + 1, current.getUTCFullYear())
  // A Feb 29 anniversary in a common year needs parish review. Never silently
  // let JavaScript roll the date forward to March 1.
  while (year <= 9999) {
    const month = death.getUTCMonth()
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    const day = Math.min(death.getUTCDate(), last)
    const date = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
    if (date >= today) {
      dates.push({
        date,
        label: year === death.getUTCFullYear() + 1 ? 'First anniversary' : 'Anniversary',
        adjusted: day !== death.getUTCDate(),
      })
      break
    }
    year++
  }
  if (year > 9999) throw new Error('Anniversary is outside the supported date range.')
  return dates.filter(item => item.date >= today)
}

export function eligibleApplicant(person: ChmsRow, departed: ChmsRow) {
  if (person.id === departed.id || !person.householdId || person.householdId !== departed.householdId ||
    person.tenantId !== departed.tenantId || !currentPerson(person) ||
    !person.birthDate) return false
  const cutoff = civilDate(DEMO_DATE)
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 18)
  try { return civilDate(person.birthDate) <= cutoff } catch { return false }
}

export function memorialApplicants(state: ChmsState, departed: ChmsRow) {
  if (departed.status !== 'deceased' || departed.tenantId !== state.tenantId) return []
  const home = state.collections.households.find(row => row.tenantId === state.tenantId && row.id === departed.householdId)
  if (home?.status !== 'active' || !listedMember(departed, home)) return []
  return state.collections.people.filter(person => listedMember(person, home) && eligibleApplicant(person, departed))
}

export function memorialOnDate(requests: ChmsRow[], departedId: string, date: string, excludeId?: string) {
  return requests.find(request =>
    request.type === 'memorial' && request.id !== excludeId && request.departedPersonId === departedId &&
    !['cancelled', 'rejected'].includes(request.status) &&
    (request.scheduleDate || request.requestedDate) === date
  )
}

export function placementKey(id: string, location: GraveLocation) {
  const { section, row, plot, grave, plan } = location
  const marker = plan?.outlines[plan.focus]
  return JSON.stringify([id, section, row, plot, grave, marker &&
    [marker.x, marker.y, marker.w, marker.h, marker.rotation]])
}

export function graveLabel(location: GraveLocation) {
  return [
    location.section && 'Section ' + location.section,
    location.row && 'Row ' + location.row,
    location.plot && 'Plot ' + location.plot,
    location.grave && 'Grave ' + location.grave,
  ].filter(Boolean).join(' · ')
}
