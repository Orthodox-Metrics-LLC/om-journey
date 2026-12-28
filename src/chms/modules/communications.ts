import { addRow, assertOwn, businessDate, can, ChmsError, DEMO_NOW, findRow, makeRow, reference, requireCapability, rows, safeCsv, text } from '../core'
import type { ChmsContext, ChmsRow, ChmsState, Collections, CommandResult, DomainModule } from '../core'
import { currentPerson } from './member-scope'
import { currentLeader } from './ministry-scope'
import { takeReview, rememberReview, reviewedAudience, targetKey } from '../communications/reviewed-audience'

export const COMMUNICATION_CHANNELS = ['announcement', 'ministry_announcement', 'email', 'sms', 'direct', 'group', 'newsletter', 'bulletin'] as const
export const AUDIENCE_KINDS = ['all', 'person', 'household', 'tag', 'status', 'ministry'] as const
const owned: DomainModule['collections'] = ['messages', 'templates', 'deliveries', 'notifications']
const contactableStatuses = ['active', 'visitor', 'catechumen']
const identityFields = ['id', 'tenantId', 'createdAt', 'updatedAt']
const messageFields = ['title', 'body', 'channel', 'audienceKind', 'audienceId', 'sendAt', 'sentAt', 'status', 'ownerActorId', 'ownerRole', 'ministryId', 'mode', 'recipientCount', 'excludedCount', 'reviewedCount', 'adapter']
const templateFields = ['name', 'title', 'body', 'channel', 'scope', 'ministryId', 'ownerActorId', 'status']
const deliveryFields = ['messageId', 'personId', 'channel', 'status', 'mode', 'deliveredAt', 'readAt', 'adapter']
const notificationFields = ['personId', 'messageId', 'deliveryId', 'title', 'body', 'kind', 'status', 'readAt', 'mode']
function fail(message: string, status = 400): never { throw new ChmsError(status, message) }
function scope(state: ChmsState, context: ChmsContext, capability: string) {
  if (state.tenantId !== context.tenantId) fail('Parish scope does not match.', 403)
  requireCapability(context, capability)
}
function pick(row: ChmsRow, fields: string[]): ChmsRow {
  return structuredClone(Object.fromEntries([...identityFields, ...fields].filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]))) as ChmsRow
}
function enumValue(value: unknown, choices: readonly string[], label: string) {
  const result = text(value, label, true, 60)
  if (!choices.includes(result)) fail(`Choose a supported ${label.toLowerCase()}.`)
  return result
}
function touch(row: ChmsRow) { row.updatedAt = DEMO_NOW }
function self(state: ChmsState, context: ChmsContext) {
  const person = reference(state, 'people', context.personId, context)!
  if (context.role === 'ministry_leader' && !currentPerson(person)) fail('This inbox is no longer available.', 403)
  if (person.householdId !== context.householdId) fail('Your family identity does not match the parish record.', 403)
  assertOwn(context, person.id)
  return person
}
function leaderScope(state: ChmsState, context: ChmsContext) {
  if (context.role !== 'ministry_leader') return
  if (context.ministryId !== 'm001') fail('The fictional ministry leader is restricted to ministry m001.', 403)
  if (reference(state, 'ministries', 'm001', context)!.status !== 'active') fail('This ministry is not active.', 409)
  if (!currentLeader(state, context)) fail('This ministry is outside your current leadership scope.', 403)
}
/** Reads the shared ministry/volunteer roster; it never creates a private address book. */
function rosterIds(state: ChmsState, context: ChmsContext, ministryId: string, currentOnly = false): Set<string> {
  const ministry = rows(state, 'ministries', context).find(row => row.id === ministryId && row.status === 'active')
  if (!ministry) return new Set()
  const people = new Set(rows(state, 'people', context).filter(person => !currentOnly || currentPerson(person)).map(person => person.id))
  return new Set(rows(state, 'volunteers', context).filter(volunteer => volunteer.status === 'active' && volunteer.ministryId === ministryId && people.has(volunteer.personId)).map(volunteer => volunteer.personId))
}
function leaderCanAddress(state: ChmsState, context: ChmsContext, kind: string, id: string): boolean {
  return currentLeader(state, context) && (kind === 'ministry' && id === context.ministryId ||
    kind === 'person' && rosterIds(state, context, context.ministryId, true).has(id))
}
function manageable(state: ChmsState, context: ChmsContext, message: ChmsRow): boolean {
  return can(context, 'communications.manage') && (context.role !== 'ministry_leader' || message.ownerActorId === context.actorId && leaderCanAddress(state, context, message.audienceKind, message.audienceId))
}
function assertManage(state: ChmsState, context: ChmsContext, message: ChmsRow) {
  scope(state, context, 'communications.manage'); leaderScope(state, context)
  if (!manageable(state, context, message)) fail('This campaign is outside your permitted communications scope.', 403)
}
function scheduledTimestamp(value: unknown): string {
  const input = text(value, 'Scheduled time', false, 40)
  if (!input) return ''
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(input)
  if (!match) fail('Scheduled time must be an ISO timestamp with an explicit timezone.')
  businessDate(match[1], 'Scheduled date')
  if (Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] ?? 0) > 59 || !Number.isFinite(Date.parse(input))) fail('Scheduled time is invalid.')
  if (match[5] !== 'Z' && (Number(match[5].slice(1, 3)) > 23 || Number(match[5].slice(4)) > 59)) fail('Scheduled timezone is invalid.')
  return new Date(input).toISOString()
}
interface Segment { channel: string; audienceKind: string; audienceId: string; candidates: ChmsRow[]; recipients: ChmsRow[]; excludedCount: number }
function segment(state: ChmsState, context: ChmsContext, payload: Record<string, any>): Segment {
  scope(state, context, 'communications.manage'); leaderScope(state, context)
  const channel = enumValue(payload.channel, COMMUNICATION_CHANNELS, 'Channel')
  const audienceKind = enumValue(payload.audienceKind, AUDIENCE_KINDS, 'Audience kind')
  const audienceId = text(payload.audienceId, 'Audience reference', audienceKind !== 'all', 160)
  if (audienceKind === 'all' && audienceId) fail('An all-parish audience does not take an audience reference.')
  if (channel === 'direct' && audienceKind !== 'person') fail('A direct message requires one permitted person reference.')
  if (channel === 'ministry_announcement' && audienceKind !== 'ministry') fail('A ministry announcement requires a ministry audience.')
  if (context.role === 'ministry_leader' && !leaderCanAddress(state, context, audienceKind, audienceId)) fail('Ministry leaders can address only their own m001 roster or one person on that roster.', 403)
  let candidates = rows(state, 'people', context)
  if (audienceKind === 'person') candidates = [reference(state, 'people', audienceId, context)!]
  if (audienceKind === 'household') {
    const household = reference(state, 'households', audienceId, context)!
    if (household.status !== 'active') fail('This household is not active.', 409)
    candidates = candidates.filter(person => person.householdId === household.id)
  }
  if (audienceKind === 'ministry') {
    const ministry = reference(state, 'ministries', audienceId, context)!
    if (ministry.status !== 'active') fail('This ministry is not active.', 409)
    const ids = rosterIds(state, context, ministry.id)
    candidates = candidates.filter(person => ids.has(person.id))
  }
  if (audienceKind === 'tag') {
    if (!candidates.some(person => Array.isArray(person.tags) && person.tags.includes(audienceId))) fail('This tag is not present in the parish directory.', 404)
    candidates = candidates.filter(person => Array.isArray(person.tags) && person.tags.includes(audienceId))
  }
  if (audienceKind === 'status') {
    enumValue(audienceId, contactableStatuses, 'Contactable membership status')
    candidates = candidates.filter(person => person.status === audienceId)
  }
  if (audienceKind === 'person' && !contactableStatuses.includes(candidates[0].status)) fail('Inactive, transferred, or deceased people cannot receive new communications.', 409)
  const recipients = candidates.filter(person => {
    if (!contactableStatuses.includes(person.status)) return false
    if (channel === 'email' || channel === 'newsletter') return person.emailConsent === true && typeof person.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)
    if (channel === 'sms') return person.smsConsent === true && typeof person.phone === 'string' && /^[\d+().\-\s]{5,40}$/.test(person.phone)
    return true
  })
  return { channel, audienceKind, audienceId, candidates, recipients, excludedCount: candidates.length - recipients.length }
}
/** Explicit OM-service integration boundary. No endpoint, SDK, fetch, email, or SMS is connected. */
export const omCommunicationServiceAdapter = Object.freeze({
  name: 'OM Communications — disconnected simulation adapter',
  connected: false,
  mode: 'SIMULATED' as const,
  simulateDelivery() { return { status: 'simulated', mode: 'SIMULATED', adapter: 'om-communications-disconnected', deliveredAt: DEMO_NOW } },
})
function sendMessage(state: ChmsState, context: ChmsContext, message: ChmsRow, reviewed?: ReturnType<typeof reviewedAudience>) {
  assertManage(state, context, message)
  if (message.status === 'sent') return { message: 'SIMULATED: this message was already sent; no duplicate deliveries created.', record: pick(message, messageFields), ids: [message.id], deliveredCount: 0 }
  if (!['draft', 'scheduled'].includes(message.status)) fail('Only draft or scheduled messages can be sent.', 409)
  const time = scheduledTimestamp(message.sendAt)
  if (time && Date.parse(time) > Date.parse(DEMO_NOW)) fail('This message is scheduled in the future. The demo clock has not reached its send time.', 409)
  const audience = segment(state, context, message)
  if (!reviewed || reviewed.target !== targetKey(audience)) fail('Preview this audience again before confirming the simulation.',409)
  if (audience.recipients.some(person => !reviewed.people.has(person.id))) {
    fail('The audience now includes someone outside your preview. Preview the audience again to review the change.',409)
  }
  if (!audience.recipients.length) fail('No eligible recipients remain after current status, contact, and consent checks.', 409)
  const reviewedCount = reviewed.people.size
  const removed = reviewedCount - audience.recipients.length
  let deliveredCount = 0
  for (const person of audience.recipients) {
    const prior = rows(state, 'deliveries', context).find(row => row.messageId === message.id && row.personId === person.id && row.channel === message.channel)
    if (prior) continue
    const delivery = addRow(state, 'deliveries', { messageId: message.id, personId: person.id, channel: message.channel, ...omCommunicationServiceAdapter.simulateDelivery(), readAt: '' }, 'del')
    addRow(state, 'notifications', { personId: person.id, messageId: message.id, deliveryId: delivery.id, title: message.title, body: message.body, kind: 'communication', status: 'unread', readAt: '', mode: 'SIMULATED' }, 'not')
    deliveredCount++
  }
  Object.assign(message, { status: 'sent', sentAt: DEMO_NOW, mode: 'SIMULATED', adapter: 'om-communications-disconnected', reviewedCount, recipientCount: audience.recipients.length, excludedCount: audience.excludedCount }); touch(message)
  const change = removed ? ` ${removed} fewer eligible than in your preview.` : ''
  return { message: `SIMULATED: ${deliveredCount} new deliveries recorded, ${audience.excludedCount} excluded by status, missing contact, or consent.${change} No real email or SMS was sent.`, record: pick(message, messageFields), ids: [message.id], deliveredCount }
}
function publicMessage(message: ChmsRow) {
  return message.status === 'sent' && ['announcement', 'bulletin'].includes(message.channel) && message.audienceKind === 'all'
}
function addressed(state: ChmsState, context: ChmsContext, message: ChmsRow) {
  return message.status === 'sent' && rows(state, 'deliveries', context).some(delivery => delivery.messageId === message.id && delivery.personId === context.personId)
}
function templatePermitted(state: ChmsState, context: ChmsContext, template: ChmsRow) {
  return context.role !== 'ministry_leader' || leaderCanAddress(state, context, 'ministry', 'm001') && (template.scope === 'parish' || template.scope === 'ministry' && template.ministryId === 'm001' && template.ownerActorId === context.actorId)
}
function seed(): Partial<Collections> {
  const announcement = makeRow('msg001', { title: 'Welcome to the parish communication center', body: 'Fictional parish notices, newsletters, and delivery history are available here. All communication delivery is SIMULATED.', channel: 'announcement', audienceKind: 'all', audienceId: '', status: 'sent', sendAt: '', sentAt: DEMO_NOW, ownerActorId: 'demo-chms:secretary', ownerRole: 'secretary', ministryId: '', mode: 'SIMULATED', adapter: 'om-communications-disconnected', recipientCount: 0, excludedCount: 0 })
  const direct = makeRow('msg002', { title: 'Welcome, Peter', body: 'This is a fictional direct message for person p009 only. No real message has been sent.', channel: 'direct', audienceKind: 'person', audienceId: 'p009', status: 'sent', sendAt: '', sentAt: DEMO_NOW, ownerActorId: 'demo-chms:secretary', ownerRole: 'secretary', ministryId: '', mode: 'SIMULATED', adapter: 'om-communications-disconnected', recipientCount: 1, excludedCount: 0 })
  return {
    messages: [announcement, direct,
      makeRow('msg003', { title: 'Due parish newsletter', body: 'Fictional November parish news. This queued item will recheck email consent when Process due queue is selected.', channel: 'newsletter', audienceKind: 'all', audienceId: '', status: 'scheduled', sendAt: '2026-11-04T14:00:00.000Z', sentAt: '', ownerActorId: 'demo-chms:secretary', ownerRole: 'secretary', ministryId: '', mode: 'SIMULATED' }),
      makeRow('msg004', { title: 'Upcoming parish bulletin', body: 'Fictional upcoming worship and parish activities.', channel: 'bulletin', audienceKind: 'all', audienceId: '', status: 'scheduled', sendAt: '2026-11-05T15:00:00.000Z', sentAt: '', ownerActorId: 'demo-chms:secretary', ownerRole: 'secretary', ministryId: '', mode: 'SIMULATED' })],
    templates: [makeRow('tpl001', { name: 'Parish announcement', title: 'Parish announcement', body: 'Dear parish family,\n\nAdd the approved parish announcement here.\n\nSt. Mark Orthodox Parish', channel: 'announcement', scope: 'parish', ministryId: '', ownerActorId: 'demo-chms:secretary', status: 'active' }), makeRow('tpl002', { name: 'Monthly newsletter', title: 'Monthly parish newsletter', body: 'Parish news\n\nWorship schedule\n\nMinistry updates\n\nAll delivery is SIMULATED.', channel: 'newsletter', scope: 'parish', ministryId: '', ownerActorId: 'demo-chms:secretary', status: 'active' }), makeRow('tpl003', { name: 'Choir ministry announcement', title: 'Choir rehearsal update', body: 'Choir members,\n\nPlease review this fictional rehearsal update.', channel: 'ministry_announcement', scope: 'ministry', ministryId: 'm001', ownerActorId: 'demo-chms:ministry_leader', status: 'active' })],
    deliveries: [makeRow('del001', { messageId: direct.id, personId: 'p009', channel: 'direct', ...omCommunicationServiceAdapter.simulateDelivery(), readAt: '' })],
    notifications: [makeRow('not001', { messageId: direct.id, deliveryId: 'del001', personId: 'p009', title: direct.title, body: direct.body, kind: 'communication', status: 'unread', readAt: '', mode: 'SIMULATED' })],
  }
}
export function communicationsHistoryCsv(deliveries: ChmsRow[]): string {
  return safeCsv([['Delivery ID', 'Source message ID', 'Person ID', 'Channel', 'Mode', 'Status', 'Delivered at', 'Read at'], ...deliveries.map(row => [row.id, row.messageId, row.personId, row.channel, row.mode, row.status, row.deliveredAt, row.readAt])])
}
function preview(state: ChmsState, context: ChmsContext, payload: Record<string, any>, replay = false) {
  const audience = segment(state, context, payload)
  return {
    message: `SIMULATED preview: ${audience.recipients.length} eligible; ${audience.excludedCount} excluded. Consent is checked again at send time.`,
    reviewId: rememberReview(state,context,false,new Map([['',reviewedAudience(audience,audience.recipients)]])),
    reviewRevision: replay ? state.revision : state.revision + 1,
    eligibleCount: audience.recipients.length, excludedCount: audience.excludedCount, candidateCount: audience.candidates.length,
    recipients: audience.recipients.map(person => ({ personId: person.id, name: [person.firstName, person.lastName].filter(Boolean).join(' ') || person.id })),
    mode: 'SIMULATED',
  }
}

function dueMessages(state:ChmsState, context:ChmsContext) {
  scope(state, context, 'communications.manage'); leaderScope(state, context)
  return rows(state,'messages',context).filter(message => message.status === 'scheduled' && manageable(state, context, message) &&
    message.sendAt && Date.parse(message.sendAt) <= Date.parse(DEMO_NOW))
}
function previewDue(state:ChmsState, context:ChmsContext, replay = false) {
  const reviewed = new Map<string,ReturnType<typeof reviewedAudience>>()
  const items = dueMessages(state,context).map(row => {
    try {
      const audience = segment(state,context,row)
      reviewed.set(row.id,reviewedAudience(row,audience.recipients))
      return { id:row.id, eligibleCount:audience.recipients.length, excludedCount:audience.excludedCount }
    } catch (error) {
      if (!(error instanceof ChmsError)) throw error
      reviewed.set(row.id,reviewedAudience(row,[]))
      return { id:row.id, reason:error.message }
    }
  })
  return { message:`Reviewed ${items.length} due messages. Nothing was sent.`, items,
    reviewId:rememberReview(state,context,true,reviewed), reviewRevision:replay ? state.revision : state.revision + 1 }
}

// A retry may arrive after a roster or leadership change. Check the original
// records, never run a delivery again or disclose a former recipient list.
function replayCampaign(state: ChmsState, context: ChmsContext, _payload: unknown, saved: CommandResult): CommandResult {
  const row = reference(state, 'messages', saved.record?.id, context)!
  assertManage(state, context, row)
  return { ...structuredClone(saved), record: pick(row, messageFields) }
}
function replayQueue(state: ChmsState, context: ChmsContext, _payload: unknown, saved: CommandResult) {
  scope(state, context, 'communications.manage'); leaderScope(state, context)
  for (const id of [...(saved.ids ?? []), ...(saved.failures ?? []).map((item: { id: string }) => item.id)]) {
    assertManage(state, context, reference(state, 'messages', id, context)!)
  }
  return structuredClone(saved)
}
function replayTemplate(state: ChmsState, context: ChmsContext, _payload: unknown, saved: CommandResult) {
  scope(state, context, 'communications.manage'); leaderScope(state, context)
  const template = reference(state, 'templates', saved.record?.id, context)!
  if (template.status !== 'active' || !templatePermitted(state, context, template)) fail('This template is no longer available.', 403)
  return { message: saved.message, record: pick(template, templateFields) }
}
export const communicationsModule: DomainModule = {
  id: 'communications', collections: owned, seed,
  commands: {
    'communications.preview': { capability: 'communications.manage', run: preview, replay:(state,context,payload) => preview(state,context,payload,true) },
    'communications.previewDue': { capability:'communications.manage', run:(state,context) => previewDue(state,context), replay:(state,context) => previewDue(state,context,true) },
    'communications.compose': { capability: 'communications.manage', replay: replayCampaign, run(state, context, payload) {
      scope(state, context, 'communications.manage'); leaderScope(state, context)
      const title = text(payload.title, 'Title', true, 180), body = text(payload.body, 'Body', true, 12000)
      const audience = segment(state, context, payload), sendAt = scheduledTimestamp(payload.sendAt)
      if (sendAt && Date.parse(sendAt) < Date.parse(DEMO_NOW)) fail('New scheduled messages cannot be before the fictional demo clock.')
      const record = addRow(state, 'messages', { title, body, channel: audience.channel, audienceKind: audience.audienceKind, audienceId: audience.audienceId, sendAt, sentAt: '', status: sendAt ? 'scheduled' : 'draft', ownerActorId: context.actorId, ownerRole: context.role, ministryId: audience.audienceKind === 'ministry' ? audience.audienceId : context.role === 'ministry_leader' ? 'm001' : '', mode: 'SIMULATED' }, 'msg')
      return { message: `SIMULATED ${record.status} saved. Nothing has been delivered.`, record: pick(record, messageFields) }
    } },
    'communications.send': { capability: 'communications.manage', replay: replayCampaign, run(state, context, payload) {
      scope(state, context, 'communications.manage')
      return sendMessage(state, context, findRow(state, 'messages', text(payload.id, 'Message', true), context),
        takeReview(state,context,false,payload.reviewId)?.get(''))
    } },
    'communications.deliverDue': { capability: 'communications.manage', replay: replayQueue, run(state, context, payload) {
      const due = dueMessages(state,context)
      const reviews = takeReview(state,context,true,payload.reviewId)
      if (!reviews || reviews.size !== due.length || due.some(row => !reviews.has(row.id))) {
        fail('Review the current due queue again before confirming the simulation.',409)
      }
      const ids: string[] = [], failures: { id: string; reason: string }[] = []
      let deliveredCount = 0
      for (const message of due) {
        try { const result = sendMessage(state, context, message,reviews.get(message.id)); deliveredCount += result.deliveredCount; ids.push(message.id) }
        catch (error) { if (!(error instanceof ChmsError)) throw error; failures.push({ id: message.id, reason: error.message }) }
      }
      return { message: `SIMULATED due queue: ${ids.length} messages processed, ${deliveredCount} new deliveries, ${failures.length} blocked. No real messages sent.`, ids, deliveredCount, failures, mode: 'SIMULATED' }
    } },
    'communications.cancel': { capability: 'communications.manage', replay: replayCampaign, run(state, context, payload) {
      scope(state, context, 'communications.manage'); leaderScope(state, context)
      const record = reference(state, 'messages', payload.id, context)!; assertManage(state, context, record)
      if (record.status === 'cancelled') return { message: 'SIMULATED campaign is already cancelled.', record: pick(record, messageFields) }
      if (!['draft', 'scheduled'].includes(record.status)) fail('Sent messages cannot be cancelled or recalled.', 409)
      record.status = 'cancelled'; touch(record)
      return { message: 'SIMULATED campaign cancelled. No delivery was performed.', record: pick(record, messageFields) }
    } },
    'communications.saveTemplate': { capability: 'communications.manage', replay: replayTemplate, run(state, context, payload) {
      scope(state, context, 'communications.manage'); leaderScope(state, context)
      if (context.role === 'ministry_leader' && reference(state, 'ministries', 'm001', context)!.status !== 'active') fail('This ministry is not active.', 409)
      const name = text(payload.name, 'Template name', true, 120), title = text(payload.title, 'Title', true, 180), body = text(payload.body, 'Body', true, 12000), channel = enumValue(payload.channel, COMMUNICATION_CHANNELS, 'Channel')
      const id = text(payload.id, 'Template ID', false, 100)
      const fields = { name, title, body, channel, scope: context.role === 'ministry_leader' ? 'ministry' : 'parish', ministryId: context.role === 'ministry_leader' ? 'm001' : '', status: 'active' }
      let record: ChmsRow
      if (id) {
        record = reference(state, 'templates', id, context)!
        if (context.role === 'ministry_leader' && (record.scope !== 'ministry' || record.ministryId !== 'm001' || record.ownerActorId !== context.actorId)) fail('Only your own ministry template can be changed.', 403)
        if (record.status !== 'active') fail('Only active templates can be edited.', 409)
        Object.assign(record, { name, title, body, channel }); touch(record)
      } else record = addRow(state, 'templates', { ...fields, ownerActorId: context.actorId }, 'tpl')
      return { message: 'Communication template saved. Using it creates a separate draft; nothing is sent.', record: pick(record, templateFields) }
    } },
    'communications.markRead': { capability: 'communications.read', replay(state, context, _payload, previous) {
      scope(state, context, 'communications.read'); self(state, context)
      const mine = new Set(rows(state, 'notifications', context).filter(row => row.personId === context.personId).map(row => row.id))
      if (previous.ids?.some(id => !mine.has(id))) fail('This notification is no longer available.',403)
      return structuredClone(previous)
    }, run(state, context, payload) {
      scope(state, context, 'communications.read'); self(state, context)
      const id = text(payload.id, 'Notification, delivery, or message ID', true, 100)
      const notification = rows(state, 'notifications', context).find(row => row.id === id)
      const delivery = rows(state, 'deliveries', context).find(row => row.id === id)
      const message = rows(state, 'messages', context).find(row => row.id === id)
      if (!notification && !delivery && !message) fail('This communication is unavailable.', 404)
      if (notification && notification.personId !== context.personId || delivery && delivery.personId !== context.personId) fail('Only your own notification or delivery can be marked read.', 403)
      const sourceMessage = message ?? rows(state, 'messages', context).find(row => row.id === (notification?.messageId ?? delivery?.messageId))
      if (sourceMessage && !(publicMessage(sourceMessage) || addressed(state, context, sourceMessage))) fail('This communication is outside your permitted inbox.', 403)
      if (message && !sourceMessage) fail('This communication is unavailable.', 404)
      let notices = notification ? [notification] : rows(state, 'notifications', context).filter(row => row.personId === context.personId && (delivery ? row.deliveryId === delivery.id : row.messageId === message!.id))
      if (!notices.length && message) notices = [addRow(state, 'notifications', { personId: context.personId, messageId: message.id, deliveryId: '', title: message.title, body: message.body, kind: 'communication', status: 'unread', readAt: '', mode: 'SIMULATED' }, 'not')]
      for (const notice of notices) {
        if (!['unread', 'read'].includes(notice.status)) fail('This notification cannot be marked read.', 409)
        notice.status = 'read'; notice.readAt ||= DEMO_NOW; touch(notice)
      }
      const matchingDeliveries = delivery ? [delivery] : rows(state, 'deliveries', context).filter(row => row.personId === context.personId && (message ? row.messageId === message.id : row.id === notification!.deliveryId))
      for (const item of matchingDeliveries) { item.readAt ||= DEMO_NOW; touch(item) }
      return { message: 'Your communication was marked read.', ids: notices.map(row => row.id) }
    } },
  },
  project(state, context) {
    if (state.tenantId !== context.tenantId || !can(context, 'communications.read')) return { messages: [], templates: [], deliveries: [], notifications: [] }
    const actor = rows(state, 'people', context).find(person => person.id === context.personId)
    const personal = context.role !== 'ministry_leader' || currentPerson(actor) && actor?.householdId === context.householdId
    const messages = rows(state, 'messages', context)
    const managementIds = new Set(messages.filter(message => manageable(state, context, message)).map(message => message.id))
    const visible = messages.filter(message => managementIds.has(message.id) || publicMessage(message) || personal && addressed(state, context, message))
    const visibleIds = new Set(visible.map(message => message.id))
    const ministryPeople = context.role === 'ministry_leader' ? rosterIds(state, context, context.ministryId, true) : undefined
    return {
      messages: visible.map(message => ({
        ...pick(message, managementIds.has(message.id) ? messageFields : ['title', 'body', 'channel', 'status', 'sendAt', 'sentAt', 'mode']),
        publicPost: publicMessage(message),
      })),
      templates: can(context, 'communications.manage') ? rows(state, 'templates', context).filter(template => template.status === 'active' && templatePermitted(state, context, template)).map(template => pick(template, templateFields)) : [],
      deliveries: rows(state, 'deliveries', context).filter(delivery => personal && delivery.personId === context.personId || managementIds.has(delivery.messageId) && (!ministryPeople || ministryPeople.has(delivery.personId))).filter(delivery => visibleIds.has(delivery.messageId)).map(delivery => pick(delivery, deliveryFields)),
      notifications: personal ? rows(state, 'notifications', context).filter(notification => notification.personId === context.personId && (!notification.messageId || visibleIds.has(notification.messageId))).map(notification => pick(notification, notificationFields)) : [],
    }
  },
}
