import { can, ChmsError, demoContext, ROLE_IDS, rows, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { currentPerson, listedMember } from './member-scope'

export const correctionFields = ['firstName','lastName','email','phone','ecclesiasticalName','baptismalName','birthDate','address','photoDataUrl']
export const PROFILE_CHANGED = 'This profile changed. Check the current details before saving.'
export const NO_CORRECTION = 'This correction is no longer available.'
export const profileVersion = (person:ChmsRow):number => person.profileVersion ?? 0

export function checkProfileVersion(person:ChmsRow, payload:Record<string,unknown>) {
  if (Object.hasOwn(payload,'expectedProfileVersion') && payload.expectedProfileVersion !== profileVersion(person))
    throw new ChmsError(409,PROFILE_CHANGED)
}

// The demo clock is fixed. Keep a checkpoint per field so two unrelated
// corrections can be approved independently, even after an edit and undo.
export function recordProfileChanges(state:ChmsState, person:ChmsRow, changes:Record<string,unknown>) {
  const keys = [...correctionFields,'status','householdId'].filter(key => Object.hasOwn(changes,key) && person[key] !== changes[key])
  if (!keys.length) return
  person.profileVersion = profileVersion(person) + 1
  person.profileChanges = {...person.profileChanges,...Object.fromEntries(keys.map(key => [key,person.profileVersion]))}
  if (keys.includes('householdId') || keys.includes('status') && ['inactive','transferred','deceased'].includes(String(changes.status))) {
    retireCorrections(state,person.id)
  }
}

function legacyActor(actorId:unknown) {
  const role = ROLE_IDS.find(value => actorId === 'demo-chms:' + value)
  return role && demoContext(role)
}

// Once the original relationship ends, returning to the same address or
// merging a profile never re-grants access to the former family's note.
export function retireCorrections(state:ChmsState, personId:string) {
  for (const row of rows(state,'corrections')) {
    const requesterId = row.requesterPersonId ?? legacyActor(row.requestedBy)?.personId
    if (row.personId === personId || requesterId === personId) row.accessEnded = true
  }
}

function verifiedPerson(state:ChmsState, personId:string, householdId:string, departed = false) {
  if (!personId || !householdId) return
  const person = state.collections.people.find(p => p.tenantId === state.tenantId && p.id === personId)
  const home = state.collections.households.find(h => h.tenantId === state.tenantId && h.id === householdId)
  if (!person || !home || home.status !== undefined && home.status !== 'active' ||
      !listedMember(person,home) || !(currentPerson(person) || departed && person.status === 'deceased')) return
  return person
}

function verifiedActor(state:ChmsState, context:ChmsContext) {
  const known = legacyActor(context.actorId)
  return state.tenantId === context.tenantId && !!context.actorId &&
    (!known || known.role === context.role && known.personId === context.personId && known.householdId === context.householdId) &&
    !!verifiedPerson(state,context.personId,context.householdId)
}

export function correctionOrigin(state:ChmsState, context:ChmsContext, person:ChmsRow, familyOnly:boolean) {
  if (!verifiedActor(state,context)) throw new ChmsError(403,'Your family identity does not match the parish record.')
  const office = !familyOnly && can(context,'people.manage') && person.householdId !== context.householdId
  if ((!office && person.householdId !== context.householdId) || !verifiedPerson(state,person.id,person.householdId,true))
    throw new ChmsError(403,'This record is outside your permitted family scope.')
  return { requestedBy:context.actorId, requesterPersonId:context.personId, requesterHouseholdId:context.householdId,
    requesterRole:context.role, origin:office ? 'office' : 'family', householdId:person.householdId, personId:person.id }
}

function correctionScope(state:ChmsState, row:ChmsRow) {
  if (row.tenantId !== state.tenantId || row.accessEnded || !row.requestedBy ||
      row.requesterActorId !== undefined && row.requesterActorId !== row.requestedBy) return
  // Earlier rows stored only the actor. Only a pinned demo identity can
  // establish the original requester and household for such a row.
  const known = legacyActor(row.requestedBy)
  const requesterId = row.requesterPersonId ?? known?.personId
  const home = row.requesterHouseholdId ?? known?.householdId
  const role = row.requesterRole ?? known?.role
  if (!known && !state.audit.some(entry => entry.tenantId === state.tenantId && entry.action === 'people.requestCorrection' &&
      entry.recordIds[0] === row.id && entry.actorId === row.requestedBy && entry.role === role)) return
  if (!ROLE_IDS.includes(role) || known && (known.personId !== requesterId || known.householdId !== home || known.role !== role)) return
  const office = row.origin === 'office' || row.origin === undefined && !!known && known.householdId !== row.householdId
  if (office ? !can(demoContext(role),'people.manage') : home !== row.householdId) return
  const subject = verifiedPerson(state,row.personId,row.householdId,true)
  if (!subject || !verifiedPerson(state,requesterId,home)) return
  return { subject, requesterId, home, role, office }
}

function stale(row:ChmsRow, person:ChmsRow) {
  const keys = Object.keys(row.changes ?? {})
  return !keys.length || keys.some(key => !correctionFields.includes(key) || !Object.hasOwn(row.before ?? {},key) ||
    (person[key] ?? '') !== row.before[key] || (person.profileChanges?.[key] ?? 0) > (row.profileVersion ?? 0))
}

// Rebuild every private receipt and each projection from the current roster.
// An ended request keeps a neutral staff-only row for independent closure.
export function correctionView(state:ChmsState, context:ChmsContext, row:ChmsRow):ChmsRow | undefined {
  if (state.tenantId !== context.tenantId || row.tenantId !== context.tenantId || !verifiedActor(state,context)) return
  const scope = correctionScope(state,row)
  const own = !!scope && row.requestedBy === context.actorId && context.personId === scope.requesterId &&
    context.householdId === scope.home && scope.role === context.role
  const personal = own && !scope?.office
  const {id,tenantId,createdAt,updatedAt,status} = row
  const minimal = {id,tenantId,createdAt,updatedAt,status}
  if (can(context,'people.manage')) {
    const reviewer = row.requestedBy !== context.actorId && context.personId !== row.personId &&
      context.personId !== (row.requesterPersonId ?? legacyActor(row.requestedBy)?.personId)
    if (!scope) return {...minimal, restricted:true, reviewer}
    return {...structuredClone(row), personal, reviewer, requesterPersonId:scope.requesterId,
      officeOnly:scope.office, stale:status === 'pending' && stale(row,scope.subject)}
  }
  if (!personal) return
  const view:ChmsRow = {...minimal,personal,personId:row.personId,requestedBy:context.actorId,requesterPersonId:context.personId}
  for (const key of ['changes','reason','reviewReason','reviewedAt','responseUnread']) {
    if (Object.hasOwn(row,key)) view[key] = structuredClone(row[key])
  }
  return view
}

export function personalCorrection(state:ChmsState, context:ChmsContext, row:ChmsRow) {
  const view = correctionView(state,context,row)
  if (!view?.personal) throw new ChmsError(403,NO_CORRECTION)
  return view
}

export function reviewableCorrection(state:ChmsState, context:ChmsContext, row:ChmsRow) {
  const view = correctionView(state,context,row)
  if (!view?.reviewer) throw new ChmsError(403,'A different staff reviewer must decide this correction.')
  return view
}
