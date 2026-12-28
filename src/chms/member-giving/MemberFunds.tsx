import { useRef, useState } from 'react'
import { useChms } from '../api'
import { DEMO_DATE, usd, type ChmsRow } from '../core'
import { MemberResource } from '../member/MemberResource'
import { memberFundsResource } from '../member/navigation'
import { Button, Link, Notice } from '../ui'
import { CommitmentDialog } from './CommitmentDialog'
import { GiftDialog } from './GivingDialog'
import { openHistoryFromFunds } from './receipt-focus'
import { giftDate } from './giving'
import { installmentWindow, memberFunds, type Action, type MemberFundsView } from './funds'
import './member-giving.css'
import './member-funds.css'

type Selection = Action | { kind: 'gift'; fundId: string; campaignId: string }
type Campaign = MemberFundsView['current'][number]

function Chapel() {
  return <svg className="mfund-chapel" viewBox="0 0 186 202" preserveAspectRatio="xMaxYMax meet" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M111 4v25m-9-17h18m-14-6h10m-10 13 10 4M77 74c-7-25 27-28 34-47 7 19 41 22 34 47ZM111 28c-3 13-19 21-17 46m17-46c3 13 19 21 17 46"/>
    <path d="M73 74h76v5H73zM80 79v32m62-32v32M87 108V91a4 4 0 0 1 8 0v13m12-7v-6a4 4 0 0 1 8 0v6m12 7V91a4 4 0 0 1 8 0v17"/>
    <path d="M46 145c15-25 46-26 65-48 19 22 50 23 65 48ZM50 146v56m122-56v56M66 202v-53c0-20 30-23 45-43 15 20 45 23 45 43v53"/>
    <path d="M83 202v-34a28 28 0 0 1 56 0v34m-46 0v-32a18 18 0 0 1 36 0v32m-18-50v50m-6-75h12m-6-7v15M47 159H19c-6-16 10-21 16-30 6 9 14 11 14 17m-14-31v15m-6-10h12m-20 41v41m9-21v-8a4 4 0 0 1 8 0v8Z"/>
  </svg>
}

function CampaignTotals({ campaign }: { campaign: ChmsRow }) {
  return <details className="mfund-totals"><summary>Parish campaign totals</summary>
    <dl className="mg-lines">
      <div><dt>Goal</dt><dd>{usd(campaign.goalCents)}</dd></div>
      <div><dt>Pledged</dt><dd>{usd(campaign.pledgedCents)}</dd></div>
      <div><dt>Received</dt><dd>{usd(campaign.receivedCents)}</dd></div>
    </dl>
    <p>Received includes recorded and posted gifts. It excludes voids.</p>
  </details>
}

function FundsView({ view }: { view: MemberFundsView }) {
  const session = useChms()
  const { profile, funds, current, campaigns, other, plans } = view
  const [selection, setSelection] = useState<Selection>()
  const heading = useRef<HTMLElement | null>(null)
  function choose(next: Selection) {
    heading.current = document.activeElement?.closest('section')?.querySelector('h2') ?? null
    setSelection(next)
  }
  function close() {
    setSelection(undefined)
    // A successful pledge or cancellation can remove the opening button.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) heading.current?.focus()
    })
  }
  const [lead, ...remaining] = current
  const active = plans.filter(row => row.status === 'active')
  const past = plans.filter(row => row.status !== 'active')
  const title = (row: ChmsRow) => profile.fundNames.get(row.fundId) || 'Fund no longer available'
  const campaignName = (row: ChmsRow) => campaigns.find(item => item.id === row.campaignId)?.name
  const eligible = (row: ChmsRow) => row.startDate <= DEMO_DATE && row.endDate >= DEMO_DATE
  const actions = ({ campaign, pledge }: Campaign) => profile.canSimulate &&
    <div className="mg-tools">
      {!pledge && <Button onClick={() => choose({ kind: 'pledge', campaignId: campaign.id })}>Make a pledge</Button>}
      <Button tone={pledge ? 'primary' : 'secondary'} onClick={() => choose({ kind: 'gift', fundId: campaign.fundId, campaignId: campaign.id })}>
        Simulate a gift
      </Button>
    </div>
  const received = (pledge: ChmsRow) => <p className="mfund-received"><strong>{usd(pledge.fulfilledCents)}</strong> received toward your pledge.
    {!eligible(pledge) && (pledge.endDate < DEMO_DATE ? ' Your pledge period has ended.' : ' Your pledge period has not started.')}</p>

  return <div className="member-giving mfund">
    <section className="mg-summary" aria-label={lead?.pledge ? 'Your pledge' : 'Parish giving'}>
      <div className="mg-hero">
        <Chapel/>
        <span className="mg-eyebrow">{lead?.pledge ? 'Your pledge' : lead ? 'Open campaign' : 'Parish giving'}</span>
        {lead?.pledge ? <>
          <strong>{usd(lead.pledge.amountCents)}</strong>
          <span>{giftDate(lead.pledge.startDate)} – {giftDate(lead.pledge.endDate)}</span>
        </> : <h2>{lead?.campaign.name || 'Parish funds'}</h2>}
        {lead && <CampaignTotals campaign={lead.campaign}/>}
      </div>
      <div className="mg-summary-detail">
        {lead ? <>
          <h2 tabIndex={-1}>{lead.pledge ? lead.campaign.name : title(lead.campaign)}</h2>
          {lead.pledge ? received(lead.pledge) : <p className="mg-muted">Open through {giftDate(lead.campaign.endDate)}</p>}
          {lead.pledge && <p className="mg-muted">Only your gifts to this campaign during the pledge period count.</p>}
          {actions(lead)}
        </> : <p>No campaigns are open. You can still view your giving history.</p>}
        <p className="mg-muted">Fictional parish · No money is charged.</p>
      </div>
    </section>
    {remaining.length > 0 && <section className="mg-history" aria-label="More campaigns">
      <h2 tabIndex={-1}>More campaigns</h2>
      {remaining.map(item => <article key={item.campaign.id} className="mfund-row" aria-label={item.campaign.name}>
        <div><h3>{item.campaign.name}</h3>
          {item.pledge ? <><p>{usd(item.pledge.amountCents)} pledged through {giftDate(item.pledge.endDate)}</p>{received(item.pledge)}</> :
            <p className="mg-muted">{title(item.campaign)} · Through {giftDate(item.campaign.endDate)}</p>}
          <CampaignTotals campaign={item.campaign}/>
        </div>
        {actions(item)}
      </article>)}
    </section>}
    {other.length > 0 && <section className="mg-history">
      <h2>Other pledges</h2>
      {other.map(row => <article key={row.id} className="mfund-row"><div>
        <h3>{campaignName(row) || title(row)}</h3>
        <p className="mg-muted">{row.personId ? 'Personal' : 'Household'} · {giftDate(row.startDate)} – {giftDate(row.endDate)}</p>
        <p>{usd(row.amountCents)} pledged · {usd(row.fulfilledCents)} received</p>
        {!row.personId && <p className="mg-muted">Only gifts in your household’s name count toward this pledge.</p>}
      </div></article>)}
    </section>}
    <div className="mfund-columns">
      <section className="mg-history" aria-label="Simulated plans">
        <div className="mg-title"><h2 tabIndex={-1}>Simulated plans</h2>
          {profile.canSimulate && funds.length > 0 && <Button tone="secondary" size="sm" onClick={() => choose({ kind: 'plan' })}>Create plan</Button>}
        </div>
        <p className="mg-muted">Each installment is a separate choice. Nothing runs automatically.</p>
        {!active.length && <p className="mfund-empty">No active plans.</p>}
        {active.map(row => {
          const period = installmentWindow(row, view)
          return <article key={row.id} className="mfund-plan" aria-label={title(row) + ' · ' + usd(row.amountCents) + ' ' + row.frequency}>
            <h3>{title(row)}</h3>
            {campaignName(row) && <p className="mg-muted">{campaignName(row)}</p>}
            <p className="mfund-rate">{usd(row.amountCents)} <span>{row.frequency}{!row.personId && ' · Household'}</span></p>
            <p className="mg-muted">{row.startDate > DEMO_DATE ? 'Starts ' : 'From '}{giftDate(row.startDate)}{row.endDate && ' through ' + giftDate(row.endDate)}</p>
            {row.currentPeriodRecorded && <p className="mfund-recorded" role="status">
              {row.frequency === 'monthly' ? 'This month’s' : 'This week’s'} installment recorded.
            </p>}
            {profile.canSimulate && row.simulated && <div className="mg-tools">
              {period && <Button tone="secondary" onClick={() => choose({ kind: 'installment', planId: row.id })}>
                {row.currentPeriodRecorded ? 'Earlier installment' : 'Simulate installment'}
              </Button>}
              <Button tone="quiet" onClick={() => choose({ kind: 'cancel', planId: row.id })}>Cancel plan</Button>
            </div>}
          </article>
        })}
        {past.length > 0 && <details className="mfund-past"><summary>Past plans ({past.length})</summary>
          {past.map(row => <div key={row.id}><strong>{title(row)}</strong>
            <p className="mg-muted">{usd(row.amountCents)} {row.frequency} · {row.status === 'cancelled' ? 'Cancelled' : 'Ended'}</p>
          </div>)}
        </details>}
        <Link href="/my-parish/giving" className="mfund-link">My giving history</Link>
      </section>
      <section className="mg-history" aria-label="Parish funds">
        <h2>Parish funds</h2>
        <p className="mg-muted">Choose where a simulated gift goes.</p>
        {funds.map(row => <article key={row.id} className="mfund-row">
          <div><h3>{row.name}</h3><p className="mg-muted">{row.restricted && 'Restricted · '}{row.restriction}</p></div>
          {profile.canSimulate && <Button tone="quiet" aria-label={'Simulate gift to ' + row.name} onClick={() => choose({ kind: 'gift', fundId: row.id, campaignId: '' })}>Simulate gift</Button>}
        </article>)}
        {!funds.length && <p className="mfund-empty">No funds are open for gifts.</p>}
      </section>
    </div>
    {selection?.kind === 'gift' ? <GiftDialog profile={profile} destination={selection} onClose={close}
      onHistory={target => openHistoryFromFunds(session, profile, target)}/> :
      selection && <CommitmentDialog action={selection} view={view} onClose={close}/>}
  </div>
}

function VerifiedFunds() {
  const { state, context } = useChms()
  try {
    const view = memberFunds(state, context)
    return <FundsView view={view} key={context.personId}/>
  } catch (error) {
    return <Notice tone="danger">{error instanceof Error ? error.message : 'Giving is unavailable for this profile.'}</Notice>
  }
}

export default function MemberFunds() {
  return <MemberResource title={memberFundsResource.label}><VerifiedFunds/></MemberResource>
}
