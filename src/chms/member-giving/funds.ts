import { businessDate, decimal, DEMO_DATE, moneyCents, rows, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { personalGiving } from './giving'

export function memberFunds(state: ChmsState, context: ChmsContext) {
  const profile = personalGiving(state, context)
  const funds = profile.funds.filter(row => row.status === 'active')
  const campaigns = rows(state, 'campaigns', context)
  const available = campaigns.filter(campaign => campaign.status === 'active' &&
    campaign.startDate <= DEMO_DATE && campaign.endDate >= DEMO_DATE &&
    funds.some(fund => fund.id === campaign.fundId))
  const own = (row: ChmsRow) => row.personId ? row.personId === profile.person.id : row.householdId === context.householdId
  const pledges = rows(state, 'pledges', context).filter(own)
  const personal = (campaign: ChmsRow) => pledges.find(row =>
    row.personId === profile.person.id && row.status === 'active' && row.campaignId === campaign.id)
  // Lead with a current personal pledge. A household pledge is separate and
  // must never suggest that an individual gift changes its received total.
  const current = available.map(campaign => ({ campaign, pledge: personal(campaign) }))
    .sort((a, b) => Number(!!b.pledge) - Number(!!a.pledge) || a.campaign.endDate.localeCompare(b.campaign.endDate))
  const other = pledges.filter(row => !current.some(item => item.pledge?.id === row.id))
  const plans = rows(state, 'recurringGifts', context).filter(own)
  return { profile, funds, campaigns, current, other, plans }
}
export type MemberFundsView = ReturnType<typeof memberFunds>

export type Action = { kind: 'pledge'; campaignId: string } | { kind: 'plan' } |
  { kind: 'installment' | 'cancel'; planId: string }
export type Details = {
  amount: string; fundId: string; campaignId: string; startDate: string; endDate: string
  frequency: string; memo: string; date: string
}

// If the current month or seven-day period already has an installment,
// allow the member to review only dates in an earlier period.
export function installmentWindow(plan: ChmsRow, view: MemberFundsView) {
  if (plan.status !== 'active' || !plan.simulated || !view.funds.some(fund => fund.id === plan.fundId)) return
  const campaign = view.campaigns.find(row => row.id === plan.campaignId && row.fundId === plan.fundId)
  if (plan.campaignId && campaign?.status !== 'active') return
  const min = campaign && campaign.startDate > plan.startDate ? campaign.startDate : plan.startDate
  let max = [DEMO_DATE, plan.endDate, campaign?.endDate].filter(Boolean).sort()[0]
  if (plan.currentPeriodRecorded) {
    const now = Date.parse(DEMO_DATE)
    const periodStart = plan.frequency === 'monthly' ? Date.parse(DEMO_DATE.slice(0, 7) + '-01') :
      now - ((now - Date.parse(plan.startDate)) % (7 * 86400000))
    const previous = new Date(periodStart - 86400000).toISOString().slice(0, 10)
    if (previous < max) max = previous
  }
  if (min <= max) return { min, max }
}

export function prepareChange(view: MemberFundsView, action: Action, draft: Details, key: string) {
  const { profile, plans, funds, current } = view
  if (!profile.canSimulate) throw new Error('This profile cannot record simulated giving.')
  if ('planId' in action) {
    const plan = plans.find(row => row.id === action.planId && row.status === 'active' && row.simulated)
    if (!plan) throw new Error('This plan is no longer active.')
    if (action.kind === 'cancel') return { action: 'giving.cancelRecurring', payload: { id: plan.id } }
    const date = businessDate(draft.date), period = installmentWindow(plan, view)
    if (!period || date < period.min || date > period.max) throw new Error('Choose a date in an available plan period.')
    return { action: 'giving.simulatePayment', payload: { recurringGiftId: plan.id, date, paymentKey: key } }
  }
  const amount = decimal(moneyCents(draft.amount.trim().replace(/^\./, '0.')))
  const fund = funds.find(row => row.id === draft.fundId)
  if (!fund) throw new Error('Choose a fund that accepts gifts.')
  const offering = current.find(row => row.campaign.id === draft.campaignId && row.campaign.fundId === fund.id)
  if (draft.campaignId && !offering) throw new Error('Choose a current campaign for this fund.')
  const startDate = businessDate(draft.startDate), endDate = draft.endDate ? businessDate(draft.endDate) : ''
  if (endDate && endDate < startDate) throw new Error('Choose an end date on or after the start date.')
  if (offering && (startDate < offering.campaign.startDate || !endDate || endDate > offering.campaign.endDate))
    throw new Error('Choose dates within the campaign period.')
  const common = { personId: profile.person.id, householdId: profile.person.householdId, amount,
    fundId: fund.id, campaignId: draft.campaignId, startDate, endDate }
  if (action.kind === 'pledge') {
    if (!offering || action.campaignId !== offering.campaign.id) throw new Error('This campaign is no longer available.')
    if (offering.pledge) throw new Error('You already have a pledge for this campaign.')
    return { action: 'giving.pledge', payload: common }
  }
  if (fund.id === 'f003' && !draft.memo.trim()) throw new Error('Enter a memorial dedication for this plan.')
  return { action: 'giving.recurring', payload: { ...common, memo: draft.memo.trim(), frequency: draft.frequency } }
}
