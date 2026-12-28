import { formatParishDate } from '../../domain/dates'
import { DEMO_NOW, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { AUDIENCE_KINDS, COMMUNICATION_CHANNELS } from '../modules/communications'

export interface Audience { channel: string; audienceKind: string; audienceId: string }
export interface Draft extends Audience { title: string; body: string; sendAt: string }
export type Start = { type:'ministry'; ministryId:string } | { type: 'bulletin'; issue?: Pick<Draft, 'title' | 'body'> } | { type: 'template' | 'copy'; row: ChmsRow }
export type Source = Pick<Draft, 'title' | 'body' | 'channel'>
export const channels: Record<string, string> = {
  announcement: 'Parish announcement', ministry_announcement: 'Ministry announcement',
  email: 'Email', sms: 'Text message', direct: 'Direct message', group: 'Group message',
  newsletter: 'Newsletter', bulletin: 'Parish bulletin',
}
export const audiences: Record<string, string> = {
  all: 'Whole parish', person: 'One person', household: 'Household', tag: 'Directory tag',
  status: 'Membership status', ministry: 'Ministry roster',
}
export const channelOptions = COMMUNICATION_CHANNELS.map(value => ({
  value, label: channels[value] + (value === 'sms' ? ' · SMS' : value === 'newsletter' ? ' · email' : value === 'email' ? '' : ' · in-app'),
}))
export function audienceOptions(channel: string, leader: boolean) {
  return AUDIENCE_KINDS.filter(value => {
    if (channel === 'direct') return value === 'person'
    if (channel === 'ministry_announcement') return value === 'ministry'
    return !leader || ['person', 'ministry'].includes(value)
  }).map(value => ({ value, label: audiences[value] }))
}

export function changeChannel(draft: Draft, channel: string, context: ChmsContext): Draft {
  const leader = context.role === 'ministry_leader'
  const options = audienceOptions(channel, leader)
  if (options.some(option => option.value === draft.audienceKind)) return { ...draft, channel }
  const audienceKind = options[0].value
  return { ...draft, channel, audienceKind, audienceId: leader && audienceKind === 'ministry' ? context.ministryId : '' }
}

export function startDraft(context: ChmsContext, start?: Start): Draft {
  const leader = context.role === 'ministry_leader'
  const draft = {
    title: '', body: '', sendAt: '', channel: leader ? 'ministry_announcement' : 'announcement',
    audienceKind: leader ? 'ministry' : 'all', audienceId: leader ? context.ministryId : '',
  }
  if (!start) return draft
  if (start.type === 'ministry') return {...draft,channel:'ministry_announcement',audienceKind:'ministry',audienceId:start.ministryId}
  if (start.type === 'bulletin') return {
    ...draft, channel: 'bulletin', title: start.issue?.title ?? '', body: start.issue?.body ?? '',
  }
  const { row } = start
  const message = { ...draft, title: row.title, body: row.body }
  // A copy never inherits a scheduled time or the original message's identity.
  if (start.type === 'copy') return { ...message, channel: row.channel, audienceKind: row.audienceKind, audienceId: row.audienceId }
  const template = changeChannel(message, row.channel, context)
  // A ministry template needs a deliberate audience, even for a parish administrator.
  if (row.ministryId && row.channel !== 'direct') return { ...template, audienceKind: 'ministry', audienceId: row.ministryId }
  return template
}

export const isFuture = (row: ChmsRow) => !!row.sendAt && Date.parse(row.sendAt) > Date.parse(DEMO_NOW)
export function eligibleRule(channel: string) {
  if (channel === 'email' || channel === 'newsletter') return 'Email opt-in and a valid email address are required.'
  if (channel === 'sms') return 'Text opt-in and a valid phone number are required.'
  return 'In-app notices do not use email or text consent.'
}
export const isPublicPost = (value: Audience) => value.audienceKind === 'all' && ['announcement', 'bulletin'].includes(value.channel)
export function audienceOf(row: ChmsRow | Draft): Audience {
  return { channel: row.channel, audienceKind: row.audienceKind, audienceId: row.audienceId }
}
export function personName(row: ChmsRow) { return [row.firstName, row.lastName].filter(Boolean).join(' ') || row.id }
export function audienceLabel(state: ChmsState, row: ChmsRow | Draft) {
  const kind = row.audienceKind
  const label = audiences[kind] || 'Audience unavailable'
  if (!row.audienceId) return label
  const { people, ministries, households } = state.collections
  const list = kind === 'person' ? people : kind === 'ministry' ? ministries : kind === 'household' ? households : []
  const found = list.find(record => record.id === row.audienceId)
  const name = found ? (kind === 'person' ? personName(found) : found.name) : row.audienceId
  return label + ' · ' + name
}

export function references(state: ChmsState, context: ChmsContext, kind: string) {
  const { people, ministries, volunteers, households } = state.collections
  const leader = context.role === 'ministry_leader'
  const active = (row: ChmsRow) => row.status === 'active'
  const statuses = ['active', 'visitor', 'catechumen']
  if (kind === 'person') {
    const names = new Map(people.map(row => [row.id, personName(row)]))
    const ids = leader
      ? [...new Set<string>(volunteers.filter(row => active(row) && row.ministryId === context.ministryId).map(row => row.personId))]
      : people.filter(row => statuses.includes(row.status)).map(row => row.id)
    return ids.map(value => ({ value, label: (names.get(value) || 'Protected roster identity') + ' · ' + value }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }
  if (kind === 'ministry') return ministries.filter(row => active(row) && (!leader || row.id === context.ministryId)).map(row => ({ value: row.id, label: String(row.name) }))
  if (leader) return []
  if (kind === 'household') return households.filter(active).map(row => ({ value: row.id, label: String(row.name) }))
  if (kind === 'tag') return [...new Set<string>(people.flatMap(row => Array.isArray(row.tags) ? row.tags : []))].sort().map(value => ({ value, label: value }))
  if (kind === 'status') return statuses.map(value => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }))
  return []
}

/** Only copy the public calendar title and parish time, never registration or staff information. */
export function publicDates(state: ChmsState) {
  return state.collections.events
    .filter(event => event.tenantId === state.tenantId && event.status === 'published' && event.visibility === 'public' && Date.parse(event.start) >= Date.parse(DEMO_NOW))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .map(event => ({ value: event.id, label: event.title + ' · ' + formatParishDate(event.start, state.settings.timezone) }))
}
