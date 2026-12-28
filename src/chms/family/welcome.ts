import { businessDate, ChmsError, DEMO_DATE, DEMO_NOW, reference, requireCapability, rows, updateRow } from '../core'
import type { ChmsContext, ChmsRole, ChmsRow, ChmsState } from '../core'

export const WELCOME_ROLES = ['secretary', 'priest', 'administrator'] as const satisfies readonly ChmsRole[]
export const WELCOME_TASKS = ['Plan a personal welcome', 'Arrange a parish tour', 'Introduce the ministry team', 'Check in after the first visit'] as const
export type WelcomePlan = { title: typeof WELCOME_TASKS[number]; dueDate: string; assigneeRole: typeof WELCOME_ROLES[number] }
export type WelcomeTask = WelcomePlan & { personId: string; version: number; status: 'open' | 'completed' | 'cancelled' }

export function daysAfter(date: string, days: number) {
  const next = new Date(date + 'T12:00:00Z')
  next.setUTCDate(next.getUTCDate() + days)
  return next.toISOString().slice(0, 10)
}
export function familySearch(value: unknown) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US')
}
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')

// Callers supply only the fields in their role's projection. Normalize once per
// record, keeping each number separate so a match cannot straddle two fields.
export function familyIndex(fields: unknown[]) {
  const numbers = fields.map(digits).filter(value => value.length >= 3)
  return familySearch([...fields, ...numbers].join(' '))
}

export function familyQuery(value: string) {
  const query = familySearch(value)
  const number = digits(query)
  const words = number.length >= 3 && /^[+()\d.\s-]+$/.test(query) ? [number] : query.split(' ')
  return (index: string) => words.every(word => index.includes(word))
}

type Identity = Record<string, unknown>

// A hit always requires a human decision. No contact, consent or household is copied by matching.
export function possibleMatches(people: ChmsRow[], input: Identity) {
  const email = familySearch(input.email), phone = digits(input.phone)
  const first = familySearch(input.firstName), last = familySearch(input.lastName)
  return people.flatMap(person => {
    const by = []
    if (first && last && familySearch(person.firstName) === first && familySearch(person.lastName) === last) by.push('name')
    if (email && email === familySearch(person.email)) by.push('email')
    if (phone.length >= 7 && phone === digits(person.phone)) by.push('phone')
    return by.length ? [{ person, by }] : []
  })
}
export function checkReview(state: ChmsState, context: ChmsContext, added: Identity[], reviewed: unknown = []) {
  const people = rows(state, 'people', context)
  const matches = new Set<string>(), draftNames = new Set<string>()
  for (const entry of added) {
    const key = JSON.stringify([familySearch(entry.firstName), familySearch(entry.lastName), entry.birthDate || ''])
    if (draftNames.has(key)) throw new ChmsError(409, 'Two entries have the same name. Check for a repeat or enter distinct birth dates.')
    draftNames.add(key)
    for (const match of possibleMatches(people, entry)) matches.add(match.person.id)
  }
  if (!Array.isArray(reviewed) || reviewed.length !== matches.size || new Set(reviewed).size !== matches.size || reviewed.some(id => !matches.has(id))) {
    throw new ChmsError(409, 'Review the possible matches before saving. If the directory changed, refresh and check again.')
  }
}
export function checkFields(value: Record<string, any>, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new ChmsError(400, 'Unexpected fields in the family welcome.')
  }
}
function plan(value: Record<string, any>): WelcomePlan {
  checkFields(value, ['title', 'assigneeRole', 'dueDate'])
  if (!WELCOME_ROLES.includes(value.assigneeRole) || !WELCOME_TASKS.includes(value.title)) {
    throw new ChmsError(400, 'Choose a welcome task and a parish staff role.')
  }
  const dueDate = businessDate(value.dueDate, 'Follow-up date')
  if (dueDate < DEMO_DATE) throw new ChmsError(400, 'Choose today or a later date for the follow-up.')
  return { dueDate, title: value.title, assigneeRole: value.assigneeRole }
}
export function checkContact(person: ChmsRow, household: ChmsRow) {
  if (person.householdId !== household.id || !household.memberIds?.includes(person.id) || household.status !== 'active') {
    throw new ChmsError(409, 'This household has changed. Check the family record before continuing.')
  }
  if (['deceased', 'transferred', 'inactive'].includes(person.status)) throw new ChmsError(409, 'Choose a current parish contact.')
}
function writeTask(state: ChmsState, context: ChmsContext, household: ChmsRow, value: WelcomeTask) {
  const welcomeTask = { ...value, changedAt: DEMO_NOW, changedBy: context.actorId }
  updateRow(state, 'households', household.id, { welcomeTask }, context)
}
export function addWelcomeTask(state: ChmsState, context: ChmsContext, household: ChmsRow, person: ChmsRow, value: Record<string, any>) {
  checkContact(person, household)
  if (household.welcomeTask?.status === 'open') throw new ChmsError(409, 'This household already has a welcome task. Open the profile to change it.')
  writeTask(state, context, household, { ...plan(value), status: 'open', personId: person.id, version: (household.welcomeTask?.version ?? 0) + 1 })
}
// A move, transfer or death must never leave staff with an obsolete suggestion to make contact.
export function retireWelcomeTask(state: ChmsState, context: ChmsContext, household: ChmsRow, personId: string) {
  const task: WelcomeTask | undefined = household.welcomeTask
  if (task?.status === 'open' && task.personId === personId) writeTask(state, context, household, { ...task, version: task.version + 1, status: 'cancelled' })
}
export function updateWelcomeTask(state: ChmsState, context: ChmsContext, payload: Record<string, any>) {
  requireCapability(context, 'people.manage')
  if (state.tenantId !== context.tenantId) throw new ChmsError(403, 'Parish scope does not match.')
  checkFields(payload, ['householdId', 'version', 'action', 'plan'])
  const household = reference(state, 'households', payload.householdId, context)!
  const task: WelcomeTask | undefined = household.welcomeTask
  if (!task || task.version !== payload.version || task.status === 'cancelled') throw new ChmsError(409, 'The welcome task changed. Refresh the household to see the latest update.')
  const person = reference(state, 'people', task.personId, context)!
  checkContact(person, household)
  if (!['complete', 'reopen', 'reschedule'].includes(payload.action) || (payload.action === 'reopen') !== (task.status === 'completed')) {
    throw new ChmsError(409, 'Choose an available action for this welcome task.')
  }
  const done = payload.action === 'complete'
  const changes = payload.action === 'reschedule' ? plan(payload.plan) : {}
  writeTask(state, context, household, { ...task, ...changes, status: done ? 'completed' : 'open', version: task.version + 1 })
  return { message: done ? 'Welcome task completed.' : payload.action === 'reopen' ? 'Welcome task reopened.' : 'Welcome task updated.', ids: [household.id, person.id] }
}
