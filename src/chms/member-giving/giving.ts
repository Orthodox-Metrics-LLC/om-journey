import { can, ChmsError, decimal, DEMO_DATE, moneyCents, requireCapability, rows, safeCsv, usd } from '../core'
import type { ChmsContext, ChmsRow, ChmsState } from '../core'
import type { ChmsApi } from '../api'
import { exactTotal, personalStatement, portalIdentity, portalPaymentPayload, portalSummary } from '../modules/portal'

export const currentYear = DEMO_DATE.slice(0, 4)
const dates = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
export const giftDate = (day: string) => dates.format(new Date(day + 'T12:00Z'))
export const methodLabel = (method: string) =>
  method === 'simulated_online' ? 'Simulated online' : method === 'check' ? 'Check' : method === 'cash' ? 'Cash' : 'Other'

export interface GiftFilter { year: string; fundId: string; status: string; query: string }
export const noFilters: GiftFilter = { year: '', fundId: '', status: '', query: '' }
export type GiftDraft = { amount: string; fundId: string; campaignId: string; memorialName: string }

// Staff projections can contain the entire parish. Keep the personal workspace
// and its exports on the portal's own-person view, even for a giving manager.
export function personalGiving(state: ChmsState, context: ChmsContext) {
  requireCapability(context, can(context, 'giving.self') ? 'giving.self' : 'giving.read')
  const summary = portalSummary(state, context)
  const statement = personalStatement(state, context, currentYear)
  const recorded = statement.gifts.filter(gift => gift.status === 'recorded')
  const funds = rows(state, 'funds', context)
  const campaigns = rows(state, 'campaigns', context)
  const fundNames = new Map(funds.map(fund => [fund.id, String(fund.name)]))
  const campaignNames = new Map(campaigns.map(campaign => [campaign.id, String(campaign.name)]))
  const history = summary.contributions.slice().reverse().sort((a, b) => b.date.localeCompare(a.date)).map(gift => ({
    id: gift.id, date: String(gift.date), fundId: String(gift.fundId), amountCents: Number(gift.amountCents),
    status: String(gift.status), method: String(gift.method), receipt: String(gift.receiptNumber ?? ''),
    memorialName: String(gift.memorialName ?? ''), fund: fundNames.get(gift.fundId) || 'Fund unavailable',
    campaign: campaignNames.get(gift.campaignId) || '',
  }))
  return {
    person: summary.person, posted: summary.annualTotalCents, postedCount: summary.annualGifts.length,
    recorded: exactTotal(recorded), recordedCount: recorded.length, acknowledged: statement.totalCents,
    history, funds, fundNames,
    years: [...new Set(history.map(gift => gift.date.slice(0, 4)))],
    statuses: [...new Set(history.map(gift => gift.status))],
    canSimulate: can(context, 'giving.self') && state.settings.demo === true && summary.person.status !== 'deceased',
  }
}

export type PersonalGiving = ReturnType<typeof personalGiving>
export type Gift = PersonalGiving['history'][number]
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('en-US').trim()

export function filterGifts(history: Gift[], filters: GiftFilter) {
  const { year, status, fundId } = filters
  const terms = normalize(filters.query).split(/\s+/)
  return history.filter(gift => {
    if (year && !gift.date.startsWith(year + '-')) return false
    if (fundId && fundId !== gift.fundId || status && status !== gift.status) return false
    const text = normalize([gift.date, giftDate(gift.date), gift.fund, gift.campaign, gift.memorialName,
      gift.receipt, methodLabel(gift.method), decimal(gift.amountCents), usd(gift.amountCents)].join(' '))
    return terms.every(term => text.includes(term))
  })
}

export function personalHistoryCsv(state: ChmsState, context: ChmsContext) {
  const { history } = personalGiving(state, context)
  return safeCsv([['Contribution', 'Date', 'Fund', 'Amount USD', 'Status', 'Method'],
    ...history.map(gift => [gift.id, gift.date, gift.fund, decimal(gift.amountCents), gift.status, gift.method])])
}

export function availableCampaigns(state: ChmsState, context: ChmsContext, fundId: string) {
  return rows(state, 'campaigns', context).filter(row => row.fundId === fundId && row.status === 'active' &&
    row.startDate <= DEMO_DATE && row.endDate >= DEMO_DATE)
}

export function reviewGift(state: ChmsState, context: ChmsContext, draft: GiftDraft, key: string) {
  const { person } = portalIdentity(state, context)
  if (!state.settings.demo || person.status === 'deceased') throw new ChmsError(403, 'Gift simulation is unavailable for this profile.')
  const amount = draft.amount.trim().replace(/^\./, '0.')
  const payload = portalPaymentPayload(state, context, { ...draft, amount }, key)
  const fund = rows(state, 'funds', context).find(row => row.id === payload.fundId && row.status === 'active')
  if (!fund) throw new ChmsError(400, 'Choose a fund that accepts gifts.')
  if (fund.id === 'f003' && !payload.memorialName) throw new ChmsError(400, 'Enter a memorial dedication for this fund.')
  const campaign = availableCampaigns(state, context, fund.id).find(row => row.id === payload.campaignId)
  if (payload.campaignId && !campaign) throw new ChmsError(400, 'Choose a current campaign for this fund.')
  const amountCents = moneyCents(payload.amount)
  const statement = personalStatement(state, context, currentYear)
  if (!Number.isSafeInteger(statement.totalCents + amountCents)) throw new ChmsError(400, 'This gift would exceed the supported annual total.')
  const matching = statement.gifts.find((gift: ChmsRow) => gift.date === payload.date &&
    gift.method === 'simulated_online' && gift.fundId === fund.id && gift.amountCents === amountCents &&
    (gift.campaignId || '') === payload.campaignId && normalize(gift.memorialName || '') === normalize(payload.memorialName))
  return { payload, amountCents, fundName: String(fund.name), campaignName: String(campaign?.name ?? ''), matching }
}

// Both entry points share the role provider's lifetime. Only unresolved confirmations
// survive closing a dialog. Never put gifts, dedications or keys in browser storage.
type GiftSession = ChmsApi['refresh']
type GiftPayload = ReturnType<typeof portalPaymentPayload>
const attempts = new WeakMap<GiftSession, Map<string, GiftPayload>>()

export function reviewGiftAttempt(state: ChmsState, context: ChmsContext, session: GiftSession, draft: GiftDraft, key: string) {
  const next = reviewGift(state, context, draft, key)
  const { personId, householdId, date, fundId, campaignId, memorialName } = next.payload
  const signature = JSON.stringify([context.tenantId, context.role, context.actorId, personId, householdId,
    date, fundId, campaignId, next.amountCents, normalize(memorialName)])
  const previous = attempts.get(session)?.get(signature)
  // Display and revalidate the exact original spelling before a replay. A matching
  // amount in the statement alone cannot tell us which request created a receipt.
  const gift = previous ? reviewGift(state, context, previous, previous.paymentKey) : next
  return { ...gift, signature, retry: !!previous, revision: state.revision }
}

export type GiftAttempt = ReturnType<typeof reviewGiftAttempt>

export function rememberGiftAttempt(session: GiftSession, gift: GiftAttempt) {
  const pending = attempts.get(session) ?? new Map<string, GiftPayload>()
  pending.set(gift.signature, gift.payload)
  attempts.set(session, pending)
}

export function finishGiftAttempt(session: GiftSession, gift: GiftAttempt) {
  const pending = attempts.get(session)
  if (pending?.get(gift.signature)?.paymentKey === gift.payload.paymentKey) pending.delete(gift.signature)
}

export function confirmedGiftReceipt(profile: PersonalGiving, gift: GiftAttempt, record?: ChmsRow) {
  const { payload } = gift
  if (!record?.receiptNumber || record.personId !== profile.person.id || record.personId !== payload.personId ||
      record.householdId !== payload.householdId || record.method !== 'simulated_online' ||
      record.date !== payload.date || record.amountCents !== gift.amountCents || record.fundId !== payload.fundId ||
      (record.campaignId || '') !== payload.campaignId || (record.memorialName || '') !== payload.memorialName) return
  return profile.history.find(item => item.id === record.id && item.receipt === record.receiptNumber &&
    (item.status === 'recorded' || item.status === 'posted'))?.receipt
}
