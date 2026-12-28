import type { ChmsRow } from '../core'
import { moneyCents } from '../core'
import { exactSum } from '../management-report'
import { eventSpan } from '../modules/event-calendar'

export function serviceOnDate(event: ChmsRow, day:string, zone:string) {
  if (event.status !== 'published' || !Number.isFinite(Date.parse(event.start)) ||
    !Number.isFinite(Date.parse(event.end)) || Date.parse(event.start) >= Date.parse(event.end)) return false
  const {first,last} = eventSpan(event,zone)
  return first <= day && day <= last
}

export const openForGifts = (batch:ChmsRow) => batch.canAdd !== false && ['open','discrepancy'].includes(batch.status)
export function depositProgress(batch:ChmsRow, rows:ChmsRow[]) {
  const gifts = rows.filter(row => row.tenantId === batch.tenantId && row.batchId === batch.id && row.status !== 'void')
  const received = exactSum(gifts.map(gift => gift.amountCents))
  const posted = gifts.filter(gift => gift.status === 'posted')
  const remaining = gifts.filter(gift => gift.status === 'recorded')
  const balanced = batch.status === 'reconciled' && batch.expectedAmountCents === received &&
    batch.reconciledAmountCents === received && batch.actualAmountCents === received
  return {
    received, posted:exactSum(posted.map(gift => gift.amountCents)), remaining:remaining.length,
    count:gifts.length, balanced, done:balanced && posted.length === gifts.length,
    difference:batch.expectedAmountCents == null ? null : exactSum([received,-batch.expectedAmountCents])
  }
}
export function differenceFromCount(recorded:number, input:string) {
  if (!input.trim()) return null
  try { return exactSum([recorded,-moneyCents(input.trim(),true)]) }
  catch { return null }
}
export function designationOptions(campaigns:ChmsRow[], fundId:string, date:string) {
  return campaigns.filter(row => row.status === 'active' && row.fundId === fundId &&
    row.startDate <= date && date <= row.endDate)
}

// Posting, voiding and merging identities can change the consequences of a
// correction. Compare the exact receipt reviewed, independent of other gifts.
export const giftReview = (gift:ChmsRow) => ({
  id:gift.id, status:gift.status, amountCents:gift.amountCents, fundId:gift.fundId,
  personId:gift.personId || '', householdId:gift.householdId || '', postedEntryId:gift.postedEntryId || ''
})
export const giftChanged = 'This gift changed. Review the latest receipt before trying again.'
