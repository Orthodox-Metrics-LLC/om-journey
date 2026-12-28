import { createPortal } from 'react-dom'
import { useState } from 'react'
import { useChms } from '../api'
import { usd } from '../core'
import { Button, download, Field, nameOf, Notice } from '../ui'
import { personalStatement } from '../modules/portal'
import { currentYear, giftDate, type PersonalGiving } from './giving'
import { GivingDialog } from './GivingDialog'

function Acknowledgment({ profile, statement }: { profile: PersonalGiving; statement: ReturnType<typeof personalStatement> }) {
  const { state } = useChms()
  return <div className="mg-paper">
    <p className="mg-eyebrow">{state.settings.parishName} · Fictional parish</p>
    <h3>{statement.year} personal acknowledgment</h3>
    <p>{nameOf(profile.person)} · Private copy</p>
    <p className="mg-muted">This demonstration statement has no tax or payment value.</p>
    {statement.gifts.length === 0 && <p>No personal gifts to acknowledge for this year.</p>}
    <ol>
      {statement.gifts.slice().sort((a, b) => a.date.localeCompare(b.date)).map(gift => <li key={gift.id}>
        <span><strong>{giftDate(gift.date)}</strong> · {profile.fundNames.get(gift.fundId) ?? 'Fund unavailable'}
          <small>{gift.receiptNumber} · {gift.status === 'posted' ? 'Posted' : 'Recorded'}</small>
        </span>
        <strong>{usd(gift.amountCents)}</strong>
      </li>)}
    </ol>
    <div className="mg-total"><strong>Total in USD</strong><strong>{statement.formattedTotal}</strong></div>
    <p className="mg-muted">Includes personal gifts recorded or posted during {statement.year}. Excludes voids and gifts credited to the household or other members.</p>
  </div>
}

export function StatementDialog({ profile, onClose }: { profile: PersonalGiving; onClose: () => void }) {
  const { state, context, busy } = useChms()
  const [year, setYear] = useState(currentYear)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  let statement, problem = ''
  try { statement = personalStatement(state, context, year) }
  catch (reason) {
    problem = !/^\d{4}$/.test(year) || year < '1900' || year > currentYear
      ? 'Choose a year from 1900 through ' + currentYear + '.'
      : reason instanceof Error ? reason.message : 'Statement unavailable.'
  }

  function save() {
    try {
      const annual = personalStatement(state, context, year)
      download('personal-statement-' + year + '.csv', annual.csv)
      setError(''); setSaved('Your ' + year + ' statement download has started.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to download the statement.') }
  }
  const paper = statement && <Acknowledgment statement={statement} profile={profile}/>
  return <GivingDialog title="Personal annual statement" onClose={onClose}>
    <div className="mg-dialog-body">
      <Field label="Statement year" type="number" inputMode="numeric" min={1900} max={currentYear} step="1" value={year}
        onChange={event => { setYear(event.target.value); setSaved(''); setError('') }}
        error={problem}/>
      {paper}
      {error && <Notice tone="danger">{error}</Notice>}
      {saved && <p role="status" className="mg-muted">{saved}</p>}
      <footer className="mg-actions">
        <Button disabled={!paper || busy} tone="secondary" onClick={() => window.print()}>Print</Button>
        <Button disabled={!paper || busy} onClick={save}>Download my annual statement</Button>
      </footer>
    </div>
    {paper && createPortal(<div className="mg-print" aria-hidden="true">{paper}</div>, document.body)}
  </GivingDialog>
}
