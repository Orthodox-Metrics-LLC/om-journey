import { hasAuthority, intactLink, opaqueIdentifier, retainedReferences } from '../src/chms/heritage/reference-grant'
import { can, ChmsError, DEMO_DATE, DEMO_TENANT, type ChmsContext, type ChmsRow, type ChmsState } from '../src/chms/core'
import { type RemembranceSource, type RegisterReview, type RemembranceSources, civilDate } from '../src/chms/heritage/remembrance'
import { distinctSources, memorialSubject, scheduledVisits } from '../src/chms/heritage/scheduled-visits'
import { changedVisit, visitItem } from '../src/chms/heritage/visit-review'
import { sectionFor, sampleSections, type Section } from './cemetery-plan'

// Field names follow OM Cemetery's tenant-people projection and OM Records'
// funeral register. These are the minimum fields needed for a visit, never a
// copy of an official record in Journey. Only fictional data belongs here.
type Placement = {
  personId: number
  markerId?: string
  status: string
  sectionCode: string
  rowNo: string
  plotNumber: string
  grave: string
  deathDate: string
}
type Funeral = { id: string; name: string; lastname: string; deceased_date: string; burial_date: string }

export type HeritageData = {
  tenantId: string
  // Explicit, parish-scoped IDs from a reviewed crosswalk. Names, dates,
  // addresses and household membership must never be used for identity joins.
  links: readonly { journeyId: string; cemeteryId?: number; registerId?: string }[]
  placements: readonly Placement[]
  sections?: Section[]
  funerals: readonly Funeral[]
}

const sample: HeritageData = {
  tenantId: DEMO_TENANT,
  links: [
    { journeyId: 'p043', cemeteryId: 301, registerId: 'FICTIONAL-OMR-FUNERAL-24' },
    { journeyId: 'p086', cemeteryId: 184, registerId: 'FICTIONAL-OMR-FUNERAL-12' },
    { journeyId: 'p129', cemeteryId: 279, registerId: 'FICTIONAL-OMR-FUNERAL-19' },
    { journeyId: 'p172', cemeteryId: 281 },
  ],
  sections: sampleSections,
  placements: [
    { personId: 301, markerId: 'sg-26', status: 'interred', sectionCode: 'St. George', rowNo: '4', plotNumber: '18', grave: 'B', deathDate: '2026-10-02' },
    { personId: 184, status: 'interred', sectionCode: 'Holy Cross', rowNo: '2', plotNumber: '11', grave: 'A', deathDate: '2026-10-30' },
    { personId: 279, markerId: 'sg-39', status: 'interred', sectionCode: 'St. George', rowNo: '5', plotNumber: '9', grave: 'A', deathDate: '2026-08-12' },
    { personId: 281, status: 'interred', sectionCode: 'St. Nicholas', rowNo: '1', plotNumber: '7', grave: 'A', deathDate: '2026-08-12' },
  ],
  funerals: [
    { id: 'FICTIONAL-OMR-FUNERAL-24', name: 'Nicholas', lastname: 'Cedar043', deceased_date: '2026-10-02', burial_date: '2026-10-05' },
    { id: 'FICTIONAL-OMR-FUNERAL-12', name: 'Anna', lastname: 'Field086', deceased_date: '2026-10-30', burial_date: '2026-11-02' },
    { id: 'FICTIONAL-OMR-FUNERAL-19', name: 'Irene', lastname: 'Iris009', deceased_date: '2026-08-12', burial_date: '2026-08-15' },
  ],
}

// The link itself reserves the identity, even if the placement is incomplete
// or ambiguous and the office cannot see a grave or register entry.
export function hasHeritageIdentity(tenantId: string, personId: string) {
  return tenantId === sample.tenantId && sample.links.some(link => link.journeyId === personId)
}

function only<T>(values: readonly T[]) {
  return values.length === 1 ? values[0] : undefined
}

function placementFor(source: HeritageData, person: ChmsRow, id?: number): Pick<RemembranceSource, 'grave' | 'placementReview'> {
  if (!id || !only(source.links.filter(link => link.cemeteryId === id))) return { grave: null }
  const row = only(source.placements.filter(item => item.personId === id))
  if (!row || row.status !== 'interred') return { grave: null }
  const review = { grave: null, placementReview: true }
  const label = (value: unknown) => typeof value === 'string' && value.trim().length > 0
  if (row.deathDate !== person.deceasedDate || !label(row.sectionCode) || !label(row.rowNo) ||
      ![row.grave, row.plotNumber].every(field => field == null || typeof field === 'string') ||
      (!label(row.grave) && !label(row.plotNumber))) return review
  try { if (civilDate(row.deathDate) > civilDate(DEMO_DATE)) return review } catch { return review }
  const check = sectionFor(source.tenantId, source.sections ?? [], row)
  if (check.kind === 'conflict') return review
  return { grave: { section: row.sectionCode, row: row.rowNo, plot: row.plotNumber, grave: row.grave,
    ...(check.kind === 'verified' ? { plan: check.plan } : {}) } }
}

function registerFor(source: HeritageData, person: ChmsRow, references: ReturnType<typeof retainedReferences>, id?: string): RegisterReview {
  if (!opaqueIdentifier(id) || !only(source.links.filter(link => link.registerId === id))) return { status: 'unavailable' }
  const row = only(source.funerals.filter(item => item.id === id))
  if (!row) return { status: 'unavailable' }
  // A revocation must also suppress the review preview. A merged or reassigned
  // profile needs independent reconciliation at the source.
  const ref = references.get(id)
  if (ref === null || ref && (ref.personId !== person.id || ref.type !== 'burial' ||
      !intactLink(ref, references) || !hasAuthority(ref))) return { status: 'unavailable' }
  try {
    if (!row.name || !row.lastname || row.deceased_date !== person.deceasedDate ||
      civilDate(row.burial_date) < civilDate(row.deceased_date) || row.burial_date > DEMO_DATE) return { status: 'conflict' }
  } catch { return { status: 'conflict' } }
  const name = [row.name, row.lastname].join(' ')
  return ref
    ? { status: 'linked', name, repose: row.deceased_date, burial: row.burial_date }
    : { status: 'review', name, repose: row.deceased_date, externalId: row.id }
}

// Read from the caller's projected state only. The local role adapter is NOT
// suitable for live sources. No network or customer credentials are used.
export function readRemembrance(view: ChmsState, context: ChmsContext, source = sample): RemembranceSources {
  if (!view.settings.demo || view.tenantId !== DEMO_TENANT || source.tenantId !== view.tenantId ||
      context.tenantId !== view.tenantId || !can(context, 'people.read') || !can(context, 'worship.read') ||
      !['administrator', 'secretary', 'priest'].includes(context.role)) {
    throw new ChmsError(403, 'Remembrance is available to parish office staff and clergy.')
  }
  const references = retainedReferences(view.collections.sacramentalReferences, context.tenantId)
  const entries = view.collections.people
    .filter(person => person.tenantId === view.tenantId && person.status === 'deceased')
    .map(person => {
      const link = only(source.links.filter(item => item.journeyId === person.id))
      return {
        personId: person.id,
        ...placementFor(source, person, link?.cemeteryId),
        ...(context.role === 'priest' ? {
          register: registerFor(source, person, references, link?.registerId),
        } : {}),
      }
    })
  return { demo: true, entries, revision: view.revision }
}

// Rebuild the exact selection from a fresh role projection, never from
// browser-supplied names, dates of repose, record data or locations.
export function readVisit(view:ChmsState, context:ChmsContext, header:unknown, source = sample) {
  const current = readRemembrance(view,context,source)
  let selection
  try { selection = typeof header === 'string' && JSON.parse(header) }
  catch { throw new ChmsError(400,'Select names for the visit again.') }
  const {people,day,revision} = selection || {}
  if (!selection || Object.keys(selection).some(key => !['revision','people','day'].includes(key)) ||
      !Array.isArray(people) || !people.length || !people.every(id => typeof id === 'string' && !!id) ||
      new Set(people).size !== people.length || !Number.isSafeInteger(revision) || revision < 0 ||
      day !== undefined && (typeof day !== 'string' || civilDate(day).getUTCDay() !== 0)) {
    throw new ChmsError(400,'Select names for the visit again.')
  }
  if (current.revision !== revision) throw new ChmsError(409,changedVisit)
  const sources = distinctSources(current.entries)
  const departed = new Map(view.collections.people.filter(row => row.status === 'deceased' && row.tenantId === context.tenantId)
    .map(row => [row.id,row]))
  const subject = memorialSubject(view,context)
  const stops = day ? scheduledVisits(view,context,day,current.entries).stops : undefined
  const items = people.map(id => {
    const person = departed.get(id)
    const source = sources.get(id)
    const stop = stops?.find(item => item.person.id === id)
    if (!person || !source || (day && !stop)) throw new ChmsError(409,changedVisit)
    const requests = stop?.requests ?? view.collections.worshipRequests.filter(row =>
      row.status === 'scheduled' && row.departedPersonId === id && subject(row)?.id === id)
    if (requests.some(row => !row.approvedBy)) throw new ChmsError(409,changedVisit)
    return visitItem({person,source,requests})
  })
  return {tenantId:context.tenantId,role:context.role,actorId:context.actorId,day,revision,items}
}

// The generic reference editor also accepts opaque IDs. A known sample
// register ID must have the same constraints there as in the guided review.
export function checkSampleBurialLink(state: ChmsState, context: ChmsContext, payload: Record<string, unknown>) {
  if (context.role !== 'priest') return // The command boundary denies non-clergy.
  const externalId = String(payload.externalId ?? '').trim()
  if (!sample.funerals.some(row => row.id === externalId)) return
  const entry = readRemembrance(state, context).entries.find(row => row.personId === payload.personId)
  if (payload.type !== 'burial' || payload.visibleToFamily !== false ||
      entry?.register?.status !== 'review' || entry.register.externalId !== externalId) {
    throw new ChmsError(409, 'This burial reference requires a matching profile and a clergy-only review in Remembrance.')
  }
}
