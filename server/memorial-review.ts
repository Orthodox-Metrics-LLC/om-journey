import { createHmac, randomBytes } from 'node:crypto'
import { can, ChmsError, type ChmsContext, type ChmsRow, type ChmsState } from '../src/chms/core'
import { openMemorial, type MemorialConnection } from '../src/chms/heritage/memorial-connection'
import { distinctSources, memorialSubject } from '../src/chms/heritage/scheduled-visits'
import { readRemembrance, type HeritageData } from './heritage'

const changed = () => new ChmsError(409, 'The request, profile or grave location changed. Refresh the request and check the latest family reply before connecting.')
const reviewAgain = () => new ChmsError(409, 'This connection needs a fresh review. Refresh the request before removing it.')
const identity = (row: ChmsRow) => [row.id, row.householdId, row.status, row.firstName, row.lastName, row.name, row.birthDate, row.deceasedDate]

// One comparison key per service lifetime. No saved preview, grave coordinates
// or personal details enter the command body or its receipt fingerprint.
export function createMemorialReview(source?: HeritageData) {
  const secret = randomBytes(32)
  function authorize(context: ChmsContext) {
    if (!['administrator', 'secretary', 'priest'].includes(context.role) ||
      !can(context, 'worship.read') || !can(context, 'people.read')) {
      throw new ChmsError(403, 'Only parish staff and clergy can connect a memorial.')
    }
  }
  function read(view: ChmsState, context: ChmsContext, requestId: unknown, personId: unknown) {
    authorize(context)
    const local = (row: ChmsRow) => row.tenantId === context.tenantId
    const request = view.collections.worshipRequests.find(row => local(row) && row.id === requestId)
    if (!request || request.departedPersonId || request.memorialReviewRequired || !openMemorial(request.status)) throw changed()
    const applicant = view.collections.people.find(row => local(row) && row.id === request.personId)
    const person = memorialSubject(view, context)({ ...request, departedPersonId: personId })
    if (!applicant || !person) throw changed()
    const sources = readRemembrance(view, context, source)
    const entry = distinctSources(sources.entries).get(person.id)
    if (!entry) throw changed()
    // Bind exactly the request and identities under review, including the
    // authoritative placement. An unrelated parish edit need not interrupt.
    const reviewKey = createHmac('sha256', secret).update(JSON.stringify([
      context.tenantId, context.role, context.actorId, context.personId, context.householdId,
      request.id, request.householdId, request.status, request.history?.length ?? 0,
      request.requestedDate, request.scheduleDate, request.names, identity(applicant), identity(person),
      entry.grave, !!entry.placementReview,
    ])).digest('base64url')
    const grave = entry.grave && { section:entry.grave.section, row:entry.grave.row, plot:entry.grave.plot, grave:entry.grave.grave }
    return {
      demo:true, revision:view.revision, entries:[{ personId:person.id, grave }],
      review:{ requestId:request.id, actorId:context.actorId, reviewKey },
    }
  }
  function check(view: ChmsState, context: ChmsContext, payload: Record<string, unknown>) {
    const current = read(view, context, payload.id, payload.departedPersonId)
    if (current.review.reviewKey !== payload.reviewKey) throw changed()
  }
  // Request-only inspection. Never accept the old subject from the browser
  // or return a location, profile key, name or source record to this panel.
  function inspect(view: ChmsState, context: ChmsContext, id: unknown) {
    authorize(context)
    const request = view.collections.worshipRequests.find(row => row.tenantId === context.tenantId && row.id === id)
    if (!view.settings.demo || context.tenantId !== view.tenantId || request?.type !== 'memorial' ||
        !openMemorial(request.status) || !(request.departedPersonId || request.memorialReviewRequired)) throw reviewAgain()
    const person = memorialSubject(view,context)(request)
    const entry = person && distinctSources(readRemembrance(view,context,source).entries).get(person.id)
    const connection: MemorialConnection = !person ? 'check_household' :
      !entry || entry.placementReview ? 'check_placement' : entry.grave ? 'linked' : 'no_placement'
    // A changed roster may hide the departed ID in this projection. Bind the
    // exact parish revision as well as the request and reviewed placement.
    const reviewKey = context.role === 'priest' && can(context,'worship.clergy')
      ? createHmac('sha256',secret).update(JSON.stringify([
          'disconnect',view.revision,context.tenantId,context.role,context.actorId,context.personId,context.householdId,
          request.id,request.householdId,request.personId,request.status,request.history?.length ?? 0,
          request.requestedDate,request.scheduleDate,request.names,connection,person && identity(person),entry?.grave,
        ])).digest('base64url')
      : undefined
    return { demo:true, revision:view.revision, entries:[],
      review:{requestId:request.id, actorId:context.actorId, connection, ...(reviewKey ? {reviewKey} : {})} }
  }
  function authorizeRemoval(context: ChmsContext) {
    if (context.role !== 'priest' || !can(context,'worship.clergy')) throw new ChmsError(403, 'Only a priest can remove this connection.')
  }
  function checkRemoval(view: ChmsState, context: ChmsContext, payload: Record<string, unknown>) {
    authorizeRemoval(context)
    const current = inspect(view,context,payload.id)
    if (!current.review.reviewKey || current.review.reviewKey !== payload.reviewKey ||
        payload.expectedRevision !== current.revision) throw reviewAgain()
  }
  return { authorize, read, check, inspect, authorizeRemoval, checkRemoval }
}
