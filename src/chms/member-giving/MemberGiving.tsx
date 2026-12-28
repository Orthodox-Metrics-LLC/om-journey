import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { useChms } from '../api'
import { memberFundsResource } from '../member/navigation'
import { can, usd } from '../core'
import { Button, download, Field, Link, nameOf, Notice, StatusBadge } from '../ui'
import { currentYear, filterGifts, giftDate, methodLabel, noFilters, personalGiving, personalHistoryCsv, type Gift, type PersonalGiving } from './giving'
import { GiftDialog } from './GivingDialog'
import { takeFundsReceipt, visibleReceipt, type GiftReceipt } from './receipt-focus'
import { StatementDialog } from './StatementDialog'
import './member-giving.css'

const countGifts = (count: number) => count === 1 ? '1 gift' : count + ' gifts'

function OliveBranch() {
  return <svg className="mg-branch" viewBox="0 0 180 218" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M172 225C165 127 47 121 61 35M127 145q-15-23-5-62M99 121Q65 106 35 117M72 86q18-19 14-34M149 173q-19-20-53-7"/>
    <g fill="currentColor" fillOpacity=".16">
      <path d="M61 48Q42 30 66 3q8 21-5 45ZM65 74Q34 68 26 34q32 12 39 40ZM75 95Q35 96 14 74q38-2 61 21Z"/>
      <path d="M85 67Q77 39 99 19q6 32-14 48ZM88 111Q81 85 110 56q1 33-22 55Z"/>
      <path d="M121 98Q110 69 136 43q5 32-15 55ZM122 132q2-34 37-53-5 37-37 53Z"/>
      <path d="M61 112q-19 25-54 17 22-20 54-17ZM111 133Q90 154 53 140q27-21 58-7Z"/>
      <path d="M122 161Q89 191 54 177q27-19 68-16ZM150 171q-12-28 7-58 8 33-7 58Z"/>
    </g>
    <g fill="currentColor"><ellipse cx="39" cy="109" rx="7" ry="4" transform="rotate(15 39 109)"/>
      <ellipse cx="103" cy="107" rx="5" ry="8" transform="rotate(25 103 107)"/>
      <ellipse cx="120" cy="176" rx="8" ry="5" transform="rotate(-24 120 176)"/></g>
  </svg>
}

function GiftItem({ gift, focusRef }: { gift: Gift; focusRef?: Ref<HTMLDetailsElement> }) {
  return <li><details className="mg-gift" ref={focusRef}>
    <summary>
      <span className="mg-gift-date">{giftDate(gift.date)}</span>
      <span className="mg-gift-fund">{gift.fund}<small>{methodLabel(gift.method)}</small></span>
      <StatusBadge size="sm" value={gift.status} tone={gift.status === 'recorded' ? 'info' : undefined}/>
      <strong>{usd(gift.amountCents)}</strong>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg>
    </summary>
    <dl className="mg-lines">
      <div><dt>Receipt</dt><dd>{gift.receipt || 'Unavailable'}</dd></div>
      {gift.campaign && <div><dt>Campaign</dt><dd>{gift.campaign}</dd></div>}
      {gift.memorialName && <div><dt>Memorial dedication</dt><dd>{gift.memorialName}</dd></div>}
      <div><dt>Annual statement</dt><dd>{gift.status === 'void' ? 'Excluded' : 'Included in ' + gift.date.slice(0, 4)}</dd></div>
    </dl>
  </details></li>
}

function GivingView({ profile }: { profile: PersonalGiving }) {
  const session = useChms()
  const { state, context, busy } = session
  const [dialog, show] = useState<'gift' | 'statement' | ''>('')
  const [filters, set] = useState(noFilters)
  const [limit, setLimit] = useState(12)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const history = useRef<HTMLHeadingElement>(null)
  const detail = useRef<HTMLDetailsElement>(null)
  const [target, setTarget] = useState<GiftReceipt | null>()
  const selected = target && visibleReceipt(session, profile, target)
  const filtered = useMemo(() => filterGifts(profile.history, filters), [profile.history, filters])
  const activeFilters = Object.values(filters).some(Boolean)
  const update = (changes: Partial<typeof noFilters>) => { set({ ...filters, ...changes }); setLimit(12); setSaved('') }
  function save() {
    setError(''); setSaved('')
    try {
      download('my-giving-history.csv', personalHistoryCsv(state, context))
      setSaved('Your complete personal history download has started.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to download your history.') }
  }
  useEffect(() => {
    const receipt = takeFundsReceipt(session)
    if (receipt) setTarget(receipt)
  }, [session])
  useEffect(() => {
    if (target === undefined) return
    if (selected) {
      const index = filtered.indexOf(selected)
      if (index === -1) {
        set(noFilters)
        setLimit(12)
        setSaved('We cleared the filters to show this gift.')
        return
      }
      if (index >= limit) { setLimit(index + 1); return }
    }
    const frame = requestAnimationFrame(() => {
      const item = detail.current
      if (item) {
        item.open = true
        item.querySelector('summary')?.focus({ preventScroll: true })
        item.scrollIntoView({ block: 'center' })
      } else history.current?.focus()
      setTarget(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, selected, filtered, limit])
  return <div className="member-giving">
    <section className="mg-summary" aria-label="Personal giving this year">
      <div className="mg-hero">
        <OliveBranch/>
        <span className="mg-eyebrow">{currentYear} · Posted personal gifts</span>
        <strong>{usd(profile.posted)}</strong>
        <span>{countGifts(profile.postedCount)} · {nameOf(profile.person)}</span>
        <details><summary>How this is calculated</summary>
          <p>The posted total counts gifts that giving staff have entered in the ledger for you this year. The statement also includes recorded gifts waiting to be posted.</p>
          <p>Both totals exclude voids, household gifts and gifts under another person’s name.</p>
        </details>
      </div>
      <div className="mg-summary-detail">
        <div className="mg-total"><h2>Annual statement</h2><strong>{usd(profile.acknowledged)}</strong></div>
        <p className="mg-muted">{profile.recordedCount
          ? 'Includes ' + usd(profile.recorded) + ' in ' + countGifts(profile.recordedCount) + ' awaiting posting.'
          : profile.postedCount ? 'All gifts for ' + currentYear + ' have been posted.' : 'No personal gifts for ' + currentYear + '.'}</p>
        <div className="mg-tools">
          <Button onClick={() => show('statement')}>View statement</Button>
          {profile.canSimulate && <Button tone="secondary" onClick={() => show('gift')}>Simulate a gift</Button>}
        </div>
        <div className="mg-footnote">
          <p className="mg-muted">{profile.canSimulate ? 'Fictional parish data. No money is charged.' : 'View only. Gift simulation is unavailable for this profile.'}</p>
          {context.role === 'parishioner' && can(context, 'giving.self') && <Link href={memberFundsResource.path}>View funds &amp; pledges</Link>}
        </div>
      </div>
    </section>
    <section className="mg-history" aria-label="Personal giving history">
      <div className="mg-title">
        <h2 tabIndex={-1} ref={history}>My giving history</h2>
        <Button tone="quiet" size="sm" onClick={save} disabled={busy || !profile.history.length}
          icon={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9M6 8l4 4 4-4M3 13v4h14v-4"/></svg>}>Download history</Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {saved && <p className="mg-muted" role="status">{saved}</p>}
      {profile.history.length > 0 && <>
        <div className="mg-filters">
          <Field label="Search my giving" type="search" autoComplete="off" value={filters.query} placeholder="Amount, date or dedication"
            onChange={event => update({ query: event.target.value })}/>
          <Field label="Giving year" kind="select" value={filters.year} placeholder="All years" onChange={e => update({ year: e.target.value })}
            options={profile.years.map(year => ({ value: year, label: year }))}/>
          <Field label="Giving status" kind="select" value={filters.status} placeholder="All statuses" onChange={e => update({ status: e.target.value })}
            options={profile.statuses.map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))}/>
          <Field label="Filter by fund" kind="select" value={filters.fundId} placeholder="All funds" onChange={e => update({ fundId: e.target.value })}
            options={profile.funds.map(fund => ({ value: fund.id, label: fund.name }))}/>
        </div>
        <div className="mg-count">
          <span role="status">{filtered.length} of {countGifts(profile.history.length)}</span>
          {activeFilters && <><span>The CSV includes your full history.</span>
            <Button tone="quiet" size="sm" onClick={() => update(noFilters)}>Clear giving filters</Button></>}
        </div>
      </>}
      {filtered.length ? <ul className="mg-list">{filtered.slice(0, limit).map(gift =>
        <GiftItem key={gift.id} gift={gift} focusRef={gift === selected ? detail : undefined}/>)}</ul>
        : <p className="mg-empty">{profile.history.length ? 'No personal gifts match these filters.' : 'There are no personal gifts in your history.'}</p>}
      {filtered.length > limit && <Button tone="secondary" onClick={() => setLimit(limit + 12)}>Show more gifts</Button>}
    </section>
    {dialog === 'gift' && profile.canSimulate && <GiftDialog profile={profile} onClose={() => show('')}
      onHistory={receipt => { show(''); setTarget(receipt ?? null) }}/>}
    {dialog === 'statement' && <StatementDialog profile={profile} onClose={() => show('')}/>}
  </div>
}

export default function MemberGiving() {
  const { state, context, role } = useChms()
  const allowed = context.role === role && (can(context, 'giving.self') || can(context, 'giving.read'))
  const result = useMemo(() => {
    if (!allowed) return
    try { return personalGiving(state, context) }
    catch (error) { return error instanceof Error ? error.message : 'Giving history is unavailable.' }
  }, [allowed, state, context])
  if (!result) return <Notice>Your current role has no giving permission. No gift action or personal statement is available.</Notice>
  if (typeof result === 'string') return <Notice tone="danger">{result}</Notice>
  return <GivingView key={[context.tenantId, context.actorId, context.personId].join('/')} profile={result}/>
}
