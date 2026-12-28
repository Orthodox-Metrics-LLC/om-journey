import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useChms } from '../api'
import { usd } from '../core'
import { exactSum } from '../management-report'
import { Button, download, Notice, Panel } from '../ui'
import { dayText, shiftMonth } from '../modules/event-calendar'
import type { monthlyCouncilReport } from '../modules/stewardship'

type Summary = ReturnType<typeof monthlyCouncilReport>
const label = (period:string) => dayText(period+'-01',{month:'long',year:'numeric'})
const variance = (value:number,budget:number,exists:boolean) => !exists ? 'No budget set' :
  value === budget ? 'On budget' : usd(Math.abs(value-budget))+(value > budget ? ' over' : ' under')+' budget'

export function PeriodPicker({period,onMonth,name='Report month'}:{period:string;onMonth:(value:string)=>void;name?:string}) {
  const cycle = (step:number) => onMonth(shiftMonth(period+'-01',step).slice(0,7))
  return <div className="giving-period">
    <Button tone="secondary" size="sm" aria-label="Previous month" disabled={period <= '1000-01'} onClick={() => cycle(-1)}>‹</Button>
    <input aria-label={name} type="month" min="1000-01" max="9999-12" value={period} onChange={e => {
      if (/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(e.target.value)) onMonth(e.target.value)
    }}/>
    <Button tone="secondary" size="sm" aria-label="Next month" disabled={period >= '9999-12'} onClick={() => cycle(1)}>›</Button>
  </div>
}

// The print tree receives only aggregate fields. It never clones the active
// workspace, which can also contain a named request, pledge or receipt.
function CouncilPaper({report,parish}:{report:Summary;parish:string}) {
  return <article className="council-paper">
    <p>{parish} · Fictional parish</p>
    <h2>Council report · {label(report.month)}</h2>
    <div className="deposit-totals">
      <div><small>Income</small><strong>{usd(report.incomeCents)}</strong></div>
      <div><small>Expenses</small><strong>{usd(report.expenseCents)}</strong></div>
      <div><small>Net</small><strong>{usd(report.netCents)}</strong></div>
    </div>
    {report.funds.map(fund => <section key={fund.fundId}>
      <h3>{fund.name}{fund.restricted ? ' · Restricted' : ''}</h3>
      <table>
        <thead><tr><th scope="col">Activity</th><th scope="col">Budget</th><th scope="col">Posted</th><th scope="col">Posted less budget</th></tr></thead>
        <tbody>
          <tr><th scope="row">Income</th><td>{usd(fund.incomeBudgetCents)}</td><td>{usd(fund.actualIncomeCents)}</td><td>{usd(fund.incomeVarianceCents)}</td></tr>
          <tr><th scope="row">Expense</th><td>{usd(fund.expenseBudgetCents)}</td><td>{usd(fund.actualExpenseCents)}</td><td>{usd(-fund.expenseVarianceCents)}</td></tr>
        </tbody>
      </table>
      <p>Monthly net {usd(fund.netCents)} · Management balance {usd(fund.managementBalanceCents)}</p>
    </section>)}
    <footer>Fictional management summary in USD. Includes posted contributions, expenses and reversals. Balances start at zero and include activity through the selected month. Unset budgets count as zero. The report excludes donor records.</footer>
  </article>
}

export function CouncilDownload({period}:{period:string}) {
  const {command,busy} = useChms()
  const save = async () => {
    try {
      const result = await command('finance.councilReport',{month:period})
      if (result.csv) download('council-'+period+'.csv',result.csv)
    } catch { /* The command provider announces failures. */ }
  }
  return <Button tone="secondary" busy={busy} onClick={() => void save()}>Generate council CSV</Button>
}

export default function CouncilReview({report,onMonth}:{report:Summary;onMonth:(value:string)=>void}) {
  const {state} = useChms()
  const [view,select] = useState<'summary'|'paper'>('summary')
  const month = report.month
  const budget = state.collections.budgets.filter(row => row.month === month)
  const totals = (category:'income'|'expense') => exactSum(budget.filter(row => row.category === category).map(row => row.amountCents))
  const paper = <CouncilPaper report={report} parish={state.settings.parishName}/>
  return <>
    <div className="giving-top">
      <PeriodPicker period={month} onMonth={onMonth}/>
      <div className="cashier-buttons">
        <CouncilDownload period={month}/>
        <Button tone="secondary" onClick={() => select(view === 'paper' ? 'summary' : 'paper')}>{view === 'paper' ? 'Back to summary' : 'Print preview'}</Button>
        {view === 'paper' && <Button onClick={() => window.print()}>Print report</Button>}
      </div>
    </div>
    {view === 'paper' ? <Panel>{paper}</Panel> : <>
      <div className="finance-net">
        <div><small>{label(month)} · Net</small><strong>{usd(report.netCents)}</strong><span>Posted activity only</span></div>
        <div><small>Income</small><strong>{usd(report.incomeCents)}</strong><span>{variance(report.incomeCents,totals('income'),budget.some(row => row.category === 'income'))}</span></div>
        <div><small>Expenses</small><strong>{usd(report.expenseCents)}</strong><span>{variance(report.expenseCents,totals('expense'),budget.some(row => row.category === 'expense'))}</span></div>
      </div>
      <Panel title="Fund performance">
        {report.funds.map(row => {
          const actual = [row.actualIncomeCents,row.actualExpenseCents]
          const planned = [row.incomeBudgetCents,row.expenseBudgetCents]
          const upper = Math.max(1,...actual,...planned)
          return <section key={row.fundId} className="finance-fund">
            <div><h3>{row.name}</h3><small>{row.restricted ? 'Restricted' : 'Unrestricted'}</small></div>
            {['income','expense'].map((kind,i) => {
              const set = budget.some(item => item.category === kind && item.fundId === row.fundId)
              return <div key={kind}>
                <span>{i ? 'Expenses' : 'Income'} <strong>{usd(actual[i])}</strong></span>
                <div aria-hidden="true" className="finance-bar">
                  <i style={{width:Math.max(0,100*actual[i]/upper)+'%'}}/>
                  {set && <b style={{left:100*planned[i]/upper+'%'}}/>}
                </div>
                <small>{set && 'Plan '+usd(planned[i])+' · '}{variance(actual[i],planned[i],set)}</small>
              </div>
            })}
            <div><span>Net <strong>{usd(row.netCents)}</strong></span><small>Balance {usd(row.managementBalanceCents)}</small></div>
          </section>
        })}
        <p className="finance-help">Each bar shows posted activity. A vertical mark shows its budget. Balances include previous months.</p>
      </Panel>
      <Notice>For council review only. This fictional report starts at zero and includes posted cash activity. It excludes individual donors and unposted gifts.</Notice>
    </>}
    {createPortal(<div className="council-print" aria-hidden="true">{paper}</div>,document.body)}
  </>
}
