import { createPortal, flushSync } from 'react-dom'
import { useLayoutEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { usd } from '../core'
import { Button, download, Field, nameOf, Notice } from '../ui'
import { personalStatement } from '../modules/portal'
import { currentYear, giftDate, type PersonalGiving } from './giving'
import { GivingDialog } from './GivingDialog'

// An office correction can arrive while a member reviews the previous receipt.
// Each action needs its own check for this person, screen and statement year.
export function useGivingCopy(selection: string, inStatement = false) {
  const { busy, checkWork, context, role } = useChms()
  const [checking, wait] = useState(false)
  const [error, explain] = useState('')
  const pending = useRef<AbortController | null>(null)
  const path = location.pathname
  useLayoutEffect(() => {
    wait(false)
    explain('')
    const cancel = () => pending.current?.abort()
    const hide = () => { if (document.hidden) cancel() }
    window.addEventListener('pagehide', cancel)
    window.addEventListener('offline', cancel)
    document.addEventListener('visibilitychange', hide)
    return () => {
      cancel()
      pending.current = null
      window.removeEventListener('pagehide', cancel)
      window.removeEventListener('offline', cancel)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [selection, path, role, context.role, context.personId, context.actorId, context.tenantId])

  async function verify(makeCopy: () => void) {
    if (busy || pending.current || document.hidden || context.role !== role) return
    const controller = new AbortController()
    const modal = document.querySelector('dialog[open]')
    if (inStatement ? !modal?.matches('.mg-dialog') : !!modal) return
    const ready = () => pending.current === controller && !document.hidden &&
      path === location.pathname && modal === document.querySelector('dialog[open]')
    pending.current = controller
    wait(true)
    explain('')
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    try {
      const status = await checkWork(controller.signal, false, ready)
      if (pending.current !== controller) return
      if (controller.signal.aborted) throw new Error()
      if (status !== 'current' || !ready()) {
        explain('The parish view changed. Review your giving and try again.')
        return
      }
      try { makeCopy() }
      catch { explain('Could not create this copy. Check your browser settings and try again.') }
    } catch {
      if (pending.current === controller) explain('Could not check your latest gifts. Reconnect and try again.')
    } finally {
      window.clearTimeout(timeout)
      if (pending.current === controller) {
        pending.current = null
        wait(false)
      }
    }
  }
  return { checking, error, verify }
}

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
  const { checking, error, verify } = useGivingCopy(year, true)
  const [sheet, prepare] = useState<typeof state>()
  const page = useRef<HTMLDivElement>(null)
  const [saved, setSaved] = useState('')
  let statement, problem = ''
  try { statement = personalStatement(state, context, year) }
  catch (reason) {
    problem = !/^\d{4}$/.test(year) || year < '1900' || year > currentYear
      ? 'Choose a year from 1900 through ' + currentYear + '.'
      : reason instanceof Error ? reason.message : 'Statement unavailable.'
  }

  function save() {
    setSaved('')
    void verify(() => {
      download('personal-statement-' + year + '.csv', personalStatement(state, context, year).csv)
      setSaved('Your ' + year + ' statement download has started.')
    })
  }
  function print() {
    setSaved('')
    void verify(() => {
      const clear = () => flushSync(() => prepare(undefined))
      const hide = () => { if (document.hidden) clear() }
      window.addEventListener('afterprint', clear)
      window.addEventListener('pagehide', clear)
      document.addEventListener('visibilitychange', hide)
      try {
        flushSync(() => prepare(state))
        if (!page.current?.isConnected || document.hidden) throw new Error()
        window.print()
      } finally {
        window.removeEventListener('afterprint', clear)
        window.removeEventListener('pagehide', clear)
        document.removeEventListener('visibilitychange', hide)
        clear()
      }
    })
  }
  const paper = statement && <Acknowledgment statement={statement} profile={profile}/>
  return <GivingDialog title="Personal annual statement" onClose={onClose}>
    <div className="mg-dialog-body">
      <Field label="Statement year" type="number" inputMode="numeric" min={1900} max={currentYear} step="1" value={year}
        onChange={event => { setYear(event.target.value); setSaved('') }}
        error={problem}/>
      {paper}
      <footer className="mg-actions">
        {checking && <p role="status" className="mg-muted mg-copy-feedback">Checking your latest gifts…</p>}
        {error && <div className="mg-copy-feedback"><Notice tone="danger">{error}</Notice></div>}
        {saved && <p role="status" className="mg-muted mg-copy-feedback">{saved}</p>}
        <Button disabled={!paper || busy || checking} tone="secondary" onClick={print}>Print</Button>
        <Button disabled={!paper || busy || checking} onClick={save}>Download my annual statement</Button>
      </footer>
    </div>
    {createPortal(<div className="mg-print" aria-hidden="true">
      {sheet === state && paper ? <div ref={page}>{paper}</div> : <p>Choose Print in the annual statement to check your latest gifts.</p>}
    </div>, document.body)}
  </GivingDialog>
}
