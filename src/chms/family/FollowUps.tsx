import { useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, ROLE_LABELS, type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel } from '../ui'
import { daysAfter, WELCOME_ROLES, WELCOME_TASKS, type WelcomePlan, type WelcomeTask } from './welcome'
import './family.css'

const dateFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
export function displayDay(day: string) {
  return day ? dateFormat.format(new Date(day + 'T12:00:00Z')) : 'Choose a date'
}
export function PlanFields({ plan, change }: { plan: WelcomePlan; change: (next: WelcomePlan) => void }) {
  return <div className="welcome-plan">
    <Field label="Next step" kind="select" value={plan.title} options={WELCOME_TASKS.map(value => ({ value, label: value }))}
      onChange={e => change({ ...plan, title: e.target.value as WelcomePlan['title'] })} />
    <Field label="Assigned to" kind="select" value={plan.assigneeRole} options={WELCOME_ROLES.map(value => ({ value, label: ROLE_LABELS[value] }))}
      onChange={e => change({ ...plan, assigneeRole: e.target.value as WelcomePlan['assigneeRole'] })} />
    <Field label="Follow-up date" type="date" min={DEMO_DATE} required value={plan.dueDate} onChange={e => change({ ...plan, dueDate: e.target.value })} />
    <div className="welcome-days" role="group" aria-label="Choose a follow-up date">
      {['Today', 'Tomorrow', 'In a week'].map((caption, index) => {
        const date = daysAfter(DEMO_DATE, [0, 1, 7][index])
        return <button key={date} type="button" aria-pressed={plan.dueDate === date} onClick={() => change({ ...plan, dueDate: date })}>{caption}</button>
      })}
    </div>
  </div>
}
export function FollowUp({ household }: { household: ChmsRow }) {
  const { context, state, busy, command } = useChms()
  const task = household.welcomeTask as WelcomeTask
  const [edit, setEdit] = useState<WelcomePlan>()
  const [error, setError] = useState('')
  if (!can(context, 'people.manage') || !task || task.status === 'cancelled') return null
  const person = state.collections.people.find(row => row.id === task.personId && row.householdId === household.id)
  if (!person) return null
  const open = task.status === 'open'
  async function update(action: 'complete' | 'reopen' | 'reschedule') {
    try {
      setError('')
      await command('people.updateWelcomeTask', { action, householdId: household.id, version: task.version, plan: edit })
      setEdit(undefined)
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to update the follow-up.') }
  }
  return <section className="family-followup" aria-label={`Welcome task for ${nameOf(person)}`}>
    <div className="welcome-row">
      <div>
        <span className="family-eyebrow">{open ? (task.dueDate < DEMO_DATE ? 'Overdue' : task.dueDate === DEMO_DATE ? 'Due today' : 'Family welcome') : 'Completed'}</span>
        <strong>{task.title}</strong>
        <p><Link href={`/people/${person.id}`}>{nameOf(person)}</Link> · {ROLE_LABELS[task.assigneeRole]} · {displayDay(task.dueDate)}</p>
      </div>
      {!edit && <div className="welcome-buttons">
        {open && <Button tone="quiet" size="sm" disabled={busy} onClick={() => setEdit({ title: task.title, dueDate: task.dueDate, assigneeRole: task.assigneeRole })}>Reschedule or reassign</Button>}
        <Button tone="secondary" size="sm" disabled={busy} onClick={() => void update(open ? 'complete' : 'reopen')}>{open ? 'Mark done' : 'Reopen'}</Button>
      </div>}
    </div>
    {edit && <form onSubmit={event => { event.preventDefault(); void update('reschedule') }}>
      <PlanFields plan={edit} change={setEdit} />
      <div className="welcome-buttons">
        <Button tone="quiet" disabled={busy} onClick={() => { setEdit(undefined); setError('') }}>Cancel</Button>
        <Button type="submit" busy={busy}>Save follow-up</Button>
      </div>
    </form>}
    {error && <Notice tone="danger">{error}</Notice>}
  </section>
}
export function FollowUpList() {
  const { state, context } = useChms()
  const [view, setView] = useState('open')
  const [mine, setMine] = useState(false)
  if (!can(context, 'people.manage')) return null
  const tasks = state.collections.households.filter(row => ['open', 'completed'].includes(row.welcomeTask?.status) && (!mine || row.welcomeTask.assigneeRole === context.role))
  const visible = tasks.filter(household => household.welcomeTask.status === view).sort((a, b) => a.welcomeTask.dueDate.localeCompare(b.welcomeTask.dueDate))
  return <Panel title="Welcome follow-ups" action={<Link href="/people/welcome">Welcome a family →</Link>}>
    <div className="welcome-row">
      <div className="welcome-days" role="group" aria-label="Welcome task status">
        {['open', 'completed'].map(status => <button key={status} type="button" aria-pressed={view === status} onClick={() => setView(status)}>
          {status === 'open' ? 'Open' : 'Completed'} · {tasks.filter(row => row.welcomeTask.status === status).length}
        </button>)}
      </div>
      <label className="welcome-check"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} />Assigned to my role</label>
    </div>
    {visible.map(household => <FollowUp key={household.id} household={household} />)}
    {!visible.length && <div className="chms-empty-state"><strong>No {view} welcome tasks {mine ? 'for your role' : 'yet'}.</strong>
      <p>{mine ? 'Clear the role filter to see all staff assignments.' : 'Schedule a first visit or an introduction when you welcome a household.'}</p>
    </div>}
  </Panel>
}
