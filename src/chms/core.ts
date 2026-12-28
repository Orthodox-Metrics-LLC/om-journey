import { carryAudienceReviews } from './communications/reviewed-audience'
import { currentLeader } from './modules/ministry-scope'
import { importFingerprint } from './family/import-receipts'
import { privateIntake } from './intake/privacy'
import { formatUsdCents, centsToDecimal } from '../domain/money'
// Local demo service contract. Production identity must come from Keycloak/OM,
// never from the role-preview controls used by this fictional demonstration.
export const DEMO_TENANT = '1'
export const DEMO_NOW = '2026-11-04T15:00:00Z'
export const DEMO_DATE = '2026-11-04'
export const ROLE_IDS = ['priest', 'administrator', 'secretary', 'treasurer', 'council', 'ministry_leader', 'operations', 'maintenance', 'parishioner'] as const
export type ChmsRole = typeof ROLE_IDS[number]
export const ROLE_LABELS: Record<ChmsRole, string> = { priest: 'Priest', administrator: 'Parish administrator', secretary: 'Parish secretary', treasurer: 'Treasurer', council: 'Parish council', ministry_leader: 'Ministry leader', operations: 'Operations coordinator', maintenance: 'Maintenance volunteer', parishioner: 'Parishioner' }
export const COLLECTION_NAMES = ['people', 'households', 'relationships', 'memberships', 'corrections', 'transfers', 'contributions', 'givingBatches', 'campaigns', 'pledges', 'funds', 'recurringGifts', 'financialEntries', 'budgets', 'financialRequests', 'ministries', 'volunteers', 'assignments', 'ministryApplications', 'events', 'registrations', 'reservations', 'attendance', 'messages', 'templates', 'deliveries', 'notifications', 'worshipRequests', 'sacramentalReferences', 'councilMembers', 'forms', 'submissions', 'workflowRuns'] as const
export type CollectionName = typeof COLLECTION_NAMES[number]
// Individual modules define and validate their explicit fields. This shared
// JSON envelope carries extensible/custom fields without inventing SQL columns.
export interface ChmsRow { id: string; tenantId: string; createdAt: string; updatedAt: string; [field: string]: any }
export type Collections = Record<CollectionName, ChmsRow[]>
export interface ChmsContext { tenantId: string; actorId: string; role: ChmsRole; personId: string; householdId: string; ministryId: string }
export interface ChmsAudit { id: string; tenantId: string; actorId: string; role: ChmsRole; action: string; recordIds: string[]; at: string; summary: string }
export interface CommandResult { message: string; record?: ChmsRow; ids?: string[]; [key: string]: any }
export interface ChmsState { schemaVersion: 1; tenantId: string; revision: number; collections: Collections; audit: ChmsAudit[]; receipts: Record<string, { actorId: string; action: string; fingerprint: string; result: CommandResult }>; settings: { parishName: string; jurisdiction: string; calendar: 'new' | 'old'; timezone: string; demo: true; [key: string]: any } }
export interface CommandDefinition {
  capability: string
  run: (state: ChmsState, context: ChmsContext, payload: Record<string, any>) => CommandResult
  // Revalidate a private receipt without applying a second write.
  replay?: (state: ChmsState, context: ChmsContext, payload: Record<string, any>, previous: CommandResult) => CommandResult
}
export interface DomainModule { id: string; collections: CollectionName[]; seed: () => Partial<Collections>; commands: Record<string, CommandDefinition>; project: (state: ChmsState, context: ChmsContext) => Partial<Collections> }
export class ChmsError extends Error { constructor(public status: number, message: string) { super(message); this.name = 'ChmsError' } }
const grants: Record<ChmsRole, string[]> = {
  administrator: ['*'],
  priest: ['people.read', 'people.manage', 'people.directory', 'giving.read', 'finance.read', 'finance.approve', 'ministries.read', 'ministries.manage', 'events.read', 'events.manage', 'communications.read', 'communications.manage', 'worship.read', 'worship.clergy', 'forms.read', 'forms.manage', 'portal.self'],
  secretary: ['people.read', 'people.manage', 'people.directory', 'ministries.read', 'events.read', 'events.manage', 'communications.read', 'communications.manage', 'worship.read', 'forms.read', 'forms.manage', 'portal.self'],
  treasurer: ['people.directory', 'giving.read', 'giving.manage', 'giving.self', 'finance.read', 'finance.manage', 'ministries.read', 'events.read', 'communications.read', 'forms.read', 'portal.self'],
  council: ['people.directory', 'finance.summary', 'finance.approve', 'ministries.read', 'events.read', 'communications.read', 'worship.read', 'forms.read', 'portal.self'],
  ministry_leader: ['people.directory', 'ministries.read', 'ministries.manage', 'events.read', 'communications.read', 'communications.manage', 'worship.read', 'forms.self', 'portal.self'],
  operations: ['people.directory', 'ministries.read', 'events.read', 'events.manage', 'communications.read', 'worship.read', 'forms.read', 'forms.manage', 'operations.read', 'operations.manage', 'portal.self'],
  maintenance: ['ministries.read', 'events.read', 'communications.read', 'worship.read', 'forms.self', 'portal.self', 'operations.assigned'],
  parishioner: ['people.directory', 'giving.self', 'ministries.read', 'events.read', 'communications.read', 'worship.read', 'forms.self', 'portal.self'],
}
export function can(context: ChmsContext, capability: string): boolean { return grants[context.role]?.includes('*') || grants[context.role]?.includes(capability) || false }
export function requireCapability(context: ChmsContext, capability: string) { if (!can(context, capability)) throw new ChmsError(403, 'This action is not available for your parish role.') }
export function demoContext(role: ChmsRole = 'administrator'): ChmsContext {
  if (!ROLE_IDS.includes(role)) throw new ChmsError(401, 'Choose a valid fictional demo role.')
  const index = ROLE_IDS.indexOf(role) + 1
  return { tenantId: DEMO_TENANT, actorId: `demo-chms:${role}`, role, personId: `p${String(index).padStart(3, '0')}`, householdId: `h${String(Math.min(index, 120)).padStart(3, '0')}`, ministryId: 'm001' }
}
export function emptyCollections(): Collections { return Object.fromEntries(COLLECTION_NAMES.map(name => [name, []])) as unknown as Collections }
export function createState(modules: DomainModule[]): ChmsState {
  const collections = emptyCollections()
  for (const module of modules) {
    const seed = module.seed()
    for (const name of module.collections) collections[name] = seed[name] ?? []
  }
  return { schemaVersion: 1, tenantId: DEMO_TENANT, revision: 1, collections, audit: [], receipts: {}, settings: { parishName: 'St. Mark Orthodox Parish', jurisdiction: 'Fictional demonstration — configure for the real parish', calendar: 'new', timezone: 'America/New_York', demo: true } }
}
export function makeRow(id: string, fields: Record<string, any>): ChmsRow { return { ...fields, id, tenantId: DEMO_TENANT, createdAt: DEMO_NOW, updatedAt: DEMO_NOW } }
export function rows(state: ChmsState, name: CollectionName, context?: ChmsContext): ChmsRow[] { return state.collections[name].filter(row => row.tenantId === (context?.tenantId ?? state.tenantId)) }
export function findRow(state: ChmsState, name: CollectionName, id: string, context?: ChmsContext): ChmsRow { const row = rows(state, name, context).find(row => row.id === id); if (!row) throw new ChmsError(404, 'This parish record is unavailable.'); return row }
export function newId(state: ChmsState, name: CollectionName, prefix = name.slice(0, 2)): string {
  const current = rows(state, name)
  const used = new Set(current.map(row => row.id))
  // Successful merges record [removed, retained]. Unlike an individual
  // profile's history this survives another merge of the retained profile.
  if (name === 'people') for (const entry of state.audit) {
    if (entry.tenantId === state.tenantId && entry.action === 'people.merge') used.add(entry.recordIds[0])
  }
  let n = current.length + 1
  while (used.has(`${prefix}${String(n).padStart(4, '0')}`)) n++
  return `${prefix}${String(n).padStart(4, '0')}`
}
export function addRow(state: ChmsState, name: CollectionName, fields: Record<string, any>, prefix?: string): ChmsRow { const row = makeRow(newId(state, name, prefix), fields); state.collections[name].push(row); return row }
export function updateRow(state: ChmsState, name: CollectionName, id: string, fields: Record<string, any>, context?: ChmsContext): ChmsRow { const row = findRow(state, name, id, context); const protectedFields = ['id', 'tenantId', 'createdAt']; if (protectedFields.some(key => key in fields && fields[key] !== row[key])) throw new ChmsError(400, 'Record identity and parish scope cannot be changed.'); Object.assign(row, fields, { updatedAt: DEMO_NOW }); return row }
export function text(value: unknown, label = 'Value', required = false, max = 2000): string { const result = String(value ?? '').trim(); if (required && !result) throw new ChmsError(400, `${label} is required.`); if (result.length > max) throw new ChmsError(400, `${label} is too long.`); return result }
export function businessDate(value: unknown, label = 'Date'): string { const v = text(value, label, true, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v + 'T12:00:00Z')) || new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) !== v) throw new ChmsError(400, `${label} must be a valid calendar date.`); return v }
export function moneyCents(value: unknown, allowZero = false): number { const v = text(value, 'Amount', true); if (!/^\d+(?:\.\d{1,2})?$/.test(v)) throw new ChmsError(400, 'Enter a nonnegative amount with at most two decimal places.'); const [whole, fraction = ''] = v.split('.'); const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')); if (cents > BigInt(Number.MAX_SAFE_INTEGER) || (!allowZero && cents === 0n)) throw new ChmsError(400, 'Amount must be positive and within the supported exact-money range.'); return Number(cents) }
export function decimal(cents: number): string { if (!Number.isSafeInteger(cents)) throw new ChmsError(400, 'Money total is outside the exact range.'); const sign = cents < 0 ? '-' : ''; const n = Math.abs(cents); return `${sign}${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}` }
export function usd(cents: number): string { return formatUsdCents(cents) }
export function safeCsv(rows: unknown[][]): string { return rows.map(row => row.map(value => { let v = String(value ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replaceAll('"', '""') + '"' }).join(',')).join('\r\n') + '\r\n' }
export function reference(state: ChmsState, name: CollectionName, id: unknown, context: ChmsContext, optional = false): ChmsRow | undefined { if (!id && optional) return undefined; return findRow(state, name, text(id, 'Related record', true), context) }
export function assertOwn(context: ChmsContext, personId: string, householdId?: string) { if (can(context, 'people.manage') || context.personId === personId || (householdId && context.householdId === householdId)) return; throw new ChmsError(403, 'This record is outside your permitted family scope.') }
const assignmentActions = new Set(['ministries.assign', 'ministries.respond', 'ministries.attendance'])
export function applyCommand(source: ChmsState, modules: DomainModule[], context: ChmsContext, action: string, payload: Record<string, any>, commandId: string): { state: ChmsState; result: CommandResult } {
  if (context.tenantId !== source.tenantId) throw new ChmsError(403, 'Parish scope does not match.')
  const definition = modules.map(module => Object.hasOwn(module.commands, action) ? module.commands[action] : undefined).find(Boolean)
  if (!definition) throw new ChmsError(404, 'This parish action is not implemented.')
  requireCapability(context, definition.capability)
  if (!commandId || commandId.length > 180) throw new ChmsError(400, 'A valid command identifier is required.')
  // An audience review is transient. Lost confirmations still replay the
  // original campaign or queue result using its actor and command identifier.
  const sending = action === 'communications.send' || action === 'communications.deliverDue'
  const fingerprint = action === 'people.import' ? importFingerprint(payload) :
    JSON.stringify(sending ? { ...payload, reviewId:undefined } : payload)
  const prior = source.receipts[commandId]
  if (prior && (prior.actorId !== context.actorId || prior.action !== action || prior.fingerprint !== fingerprint)) {
    throw new ChmsError(409, 'This command identifier was already used for another action.')
  }
  if (action === 'people.import' && payload.reviewOnly === true) {
    // Recompute suggestions from today's directory. Never persist a preview.
    return { state: source, result: definition.run(source, context, payload) }
  }
  if (prior) {
    if (definition.replay) return { state: source, result: definition.replay(source, context, payload, prior.result) }
    // A saved response may predate a household transfer or a staff reassignment.
    // Recheck private workflow receipts against the current role projection.
    if (action.startsWith('workflows.')) {
      const saved = prior.result.record
      const id = action === 'workflows.submit' ? saved?.id ?? prior.result.ids?.[0] : payload.id
      const original = source.collections.submissions.find(row => row.id === id)
      if (original && privateIntake(original) || saved && privateIntake(saved)) {
        const workflow = modules.find(module => module.collections.includes('submissions'))
        const visible = workflow?.project(source, context).submissions?.find(row => row.id === id)
        if (!visible) throw new ChmsError(403, 'This request is no longer available.')
        return { state: source, result: { message:'This request was already saved.', ids:[visible.id, visible.workflowRunId],
          ...(saved ? { record:structuredClone(visible) } : {}) } }
      }
    }
    // Saved assignment receipts can contain the previous or next volunteer's
    // identity. Rebuild them with current ministry and event permissions.
    if (assignmentActions.has(action)) {
      const owner = modules.find(module => module.collections.includes('assignments'))
      const visible = owner?.project(source, context).assignments ?? []
      const id = action === 'ministries.assign' ? prior.result.record?.id : payload.id ?? payload.assignmentId
      const record = visible.find(row => row.id === id)
      if (!record) throw new ChmsError(403, 'This assignment is no longer available.')
      const permitted = new Set(visible.filter(row => row.ministryId === record.ministryId && row.eventId === record.eventId).map(row => row.id))
      const ids = prior.result.ids?.filter(id => permitted.has(id))
      return { state: source, result: { message: 'This assignment was already saved.', record, ...(ids ? { ids } : {}) } }
    }
    // A ministry leader may have changed since a team note or volunteer
    // application was saved. Never replay the original private snapshot.
    if (action.startsWith('ministries.') && prior.result.record) {
      const owner = modules.find(module => module.collections.includes('ministries'))
      const view = owner?.project(source, context)
      const records = [...(view?.ministries ?? []), ...(view?.volunteers ?? []), ...(view?.ministryApplications ?? [])]
      const record = records.find(row => row.id === prior.result.record!.id)
      if (!record) throw new ChmsError(403, 'This ministry record is no longer available.')
      const allowed = new Set([...records, ...(view?.assignments ?? [])].map(row => row.id))
      const ids = prior.result.ids?.filter(id => allowed.has(id))
      const openingId = prior.result.openingId
      if (openingId && !record.openings?.some((row: { id:string }) => row.id === openingId)) {
        throw new ChmsError(403, 'This opening is no longer available.')
      }
      return { state: source, result: { message:prior.result.message, record, ...(ids ? { ids } : {}), ...(openingId ? { openingId } : {}) } }
    }
    return { state: source, result: structuredClone(prior.result) }
  }
  const state = structuredClone(source)
  carryAudienceReviews(source, state)
  const result = definition.run(state, context, payload)
  for (const name of COLLECTION_NAMES) {
    const ids = new Set<string>()
    for (const row of state.collections[name]) { if (!row.id || row.tenantId !== source.tenantId || ids.has(row.id)) throw new ChmsError(400, 'Record identity or parish validation failed.'); ids.add(row.id) }
  }
  state.revision++
  const preview = action === 'communications.preview' || action === 'communications.previewDue'
  state.receipts[commandId] = { actorId: context.actorId, action, fingerprint,
    result: preview ? {message:result.message} : structuredClone(result) }
  state.audit.push({ id: `audit-${state.revision}`, tenantId: state.tenantId, actorId: context.actorId, role: context.role, action, recordIds: result.ids ?? (result.record ? [result.record.id] : []), at: DEMO_NOW, summary: result.message })
  return { state, result }
}
export function projectState(state: ChmsState, modules: DomainModule[], context: ChmsContext): ChmsState {
  if (context.tenantId !== state.tenantId) throw new ChmsError(403, 'Parish scope does not match.')
  const clergyReferenceIds = new Set(state.collections.sacramentalReferences.map(row => row.id))
  const result = { ...state, collections: emptyCollections(), receipts: {}, audit: state.audit.filter(row => !(context.role !== 'priest' && (row.action === 'orthodox.linkReference' || row.action === 'orthodox.revokeReference' || row.recordIds.some(id => clergyReferenceIds.has(id))))).filter(row => row.actorId === context.actorId || context.role === 'administrator' || (row.action.startsWith('people.') && can(context, 'people.read')) || (row.action.startsWith('giving.') && can(context, 'giving.read')) || (row.action.startsWith('finance.') && can(context, 'finance.read')) || (row.action.startsWith('orthodox.') && context.role === 'priest')) }
  for (const module of modules) { const projection = module.project(state, context); for (const name of module.collections) result.collections[name] = (projection[name] ?? []).filter(row => row.tenantId === context.tenantId) }
  // A submission or reply made before a transfer can outlive the family's
  // access to that request. Keep staff history and the stored audit intact.
  const hiddenRequests = new Set(state.collections.worshipRequests.map(row => row.id))
  for (const request of result.collections.worshipRequests) hiddenRequests.delete(request.id)
  const assignments = new Set(result.collections.assignments.map(row => row.id))
  const offers = new Set(result.collections.ministryApplications.map(row => row.id))
  const volunteers = new Set(result.collections.volunteers.map(row => row.id))
  const givingIds = can(context, 'giving.read') ? null :
    new Set([...result.collections.pledges, ...result.collections.recurringGifts, ...result.collections.contributions].map(row => row.id))
  const leader = context.role === 'ministry_leader' && currentLeader(state, context)
  const campaigns = leader ? new Set([
    ...result.collections.messages.filter(row => row.ownerActorId === context.actorId),
    ...result.collections.templates,
  ].map(row => row.id)) : null
  result.audit = result.audit.flatMap(entry => {
    // A personal copy of a past message confers no access to its campaign.
    if (context.role === 'ministry_leader' && entry.action.startsWith('communications.')) {
      if (entry.action === 'communications.markRead') {
        return entry.recordIds.every(id => result.collections.notifications.some(row => row.id === id)) ? [entry] : []
      }
      if (!campaigns || entry.recordIds.some(id => !campaigns.has(id))) return []
    }
    if (entry.action.startsWith('orthodox.') && entry.recordIds.some(id => hiddenRequests.has(id))) return []
    if (givingIds && entry.action.startsWith('giving.')) {
      // Older statement activity summaries can include other donors' amounts and IDs.
      if (!can(context, 'giving.self') || !entry.recordIds.length || entry.recordIds.some(id => !givingIds.has(id))) return []
      return [{ ...entry, summary: 'Giving activity updated.' }]
    }
    if (['people.requestCorrection','people.reviewCorrection','people.readCorrection'].includes(entry.action)) {
      const request = result.collections.corrections.find(row => row.id === entry.recordIds[0])
      if (!request) return []
      if (request.restricted) return [{...entry,recordIds:[request.id],summary:'Correction history updated.'}]
    }
    // A former family member may still appear as a directory or donor contact.
    // That is insufficient to expose their private preference activity.
    if (entry.action === 'people.preferences' && !can(context, 'people.read') &&
        !result.collections.people.some(person => person.projection === 'family' && person.id === entry.recordIds[0])) return []
    if (entry.action === 'ministries.apply' || entry.action === 'ministries.reviewApplication') {
      // Approval can now link an application to both a roster entry and
      // a pending duty. A later change of leadership or event visibility
      // must remove references to records that are no longer accessible.
      if (!offers.has(entry.recordIds[0])) return []
      return [{ ...entry, recordIds: entry.recordIds.filter(id => offers.has(id) || volunteers.has(id) || assignments.has(id)) }]
    }
    if (!assignmentActions.has(entry.action)) return [entry]
    if (!assignments.has(entry.recordIds[0])) return []
    const recordIds = entry.recordIds.filter(id => assignments.has(id))
    const full = can(context, 'ministries.manage') && recordIds.length === entry.recordIds.length
    return [{ ...entry, recordIds, summary: full ? entry.summary : 'Volunteer assignment updated.' }]
  })
  // Legacy free text must not reappear in activity logs or downloaded reports.
  // Retain the durable audit itself. Only its projected copy is filtered.
  const restricted = new Set(state.collections.submissions.filter(privateIntake).flatMap(row => [row.id, row.workflowRunId]))
  if (restricted.size) {
    const visible = new Set(result.collections.submissions.flatMap(row => [row.id, row.workflowRunId]))
    result.audit = result.audit.flatMap(entry => {
      if (!entry.action.startsWith('workflows.') || !entry.recordIds.some(id => restricted.has(id))) return [entry]
      if (entry.recordIds.some(id => restricted.has(id) && !visible.has(id))) return []
      return [{ ...entry, summary:'Private parish request updated.' }]
    })
  }
  return structuredClone(result)
}
