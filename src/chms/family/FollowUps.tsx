import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, ROLE_LABELS, type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel } from '../ui'
import { checkContact, daysAfter, WELCOME_ROLES, WELCOME_TASKS, type WelcomePlan, type WelcomeTask } from './welcome'
import { mergePlan, samePlan, useFollowUpEditor, type FollowUpEditor } from './useFollowUpEditor'
import './family.css'
import './follow-ups.css'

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

type OpenProfile = (id: string, source: HTMLAnchorElement) => void

function TaskContact({ person, select, self }: { person: ChmsRow; select?: OpenProfile; self?: string }) {
  const href = '/people/' + person.id
  if (person.id === self) return <>{nameOf(person)}</>
  if (!select) return <Link href={href}>{nameOf(person)}</Link>
  return <a href={href} onClick={event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    select(person.id, event.currentTarget)
  }}>{nameOf(person)}</a>
}

function Problem({ editor }: { editor: FollowUpEditor }) {
  if (!editor.problem) return null
  return <Notice tone="warning" action={editor.problem.needsRefresh &&
    <Button tone="secondary" size="sm" disabled={editor.pending} onClick={() => void editor.checkAgain()}>Check latest task</Button>}>
    {editor.problem.message}
  </Notice>
}

function ReviewChanges({ editor, current }: { editor: FollowUpEditor; current?: WelcomeTask }) {
  const draft = editor.draft!
  const open = current?.status === 'open'
  const plan = open ? mergePlan(draft.original, draft.plan, current) : draft.plan
  const same = open && samePlan(current, plan)
  const collisions = (['title', 'assigneeRole', 'dueDate'] as const).filter(key => open &&
    draft.original[key] !== draft.plan[key] && current[key] !== draft.original[key] && current[key] !== draft.plan[key])
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus()
  }, [])
  return <div className="follow-review">
    <h3 ref={heading} tabIndex={-1}>{!current ? 'This follow-up is no longer available' :
      !open ? 'This follow-up was completed' : same ? 'Your edits match the latest plan' : 'The follow-up changed'}</h3>
    <p>{!current ? 'The contact or household changed. This draft cannot be applied to another task.' :
      !open ? 'Your draft is still here for reference. Check with the team before reopening the task.' :
      same ? 'The latest plan already includes your changes. No further save is needed.' :
      collisions.length ? 'You both edited the same fields. Compare the saved plan above with your proposed changes below.' :
      'The plan below keeps your edits and uses the latest values for everything else. Review before saving.'}</p>
    {!same && <div className="follow-proposal">
      <span className="family-eyebrow">{open ? 'Proposed plan' : 'Your unsaved draft'}</span>
      <strong>{plan.title}</strong>
      <p>{ROLE_LABELS[plan.assigneeRole]} · {displayDay(plan.dueDate)}</p>
    </div>}
    <div className="welcome-buttons">
      {open && !same && <Button disabled={editor.blocked} onClick={() => editor.resume(current)}>Continue editing</Button>}
      <Button disabled={editor.pending} tone="secondary" onClick={same ? editor.acceptLatest : editor.release}>
        {same ? 'Close draft' : 'Discard draft'}
      </Button>
    </div>
  </div>
}

type FollowUpProps = {
  household?: ChmsRow
  editor: FollowUpEditor
  position?: number
  select?: OpenProfile
  self?: string
  pinned?: boolean
}
export function FollowUp({ household, editor, position = 0, select, self, pinned }: FollowUpProps) {
  const { context, state } = useChms()
  const draft = !select || editor.draft?.householdId === household?.id || !household ? editor.draft : undefined
  const task = household?.welcomeTask as WelcomeTask | undefined
  const person = task && state.collections.people.find(row => row.id === task.personId && row.tenantId === context.tenantId)
  const form = useRef<HTMLFormElement>(null)
  const section = useRef<HTMLElement>(null)
  const editing = !!draft
  const available = !!household && !!task && !!person && task.status !== 'cancelled' &&
    (!draft || (draft.householdId === household.id && draft.original.personId === task.personId)) && currentContact(person, household)
  const stale = !!draft && (!available || task.version !== draft.original.version || task.status !== 'open')
  useEffect(() => {
    if (editing && !stale) form.current?.querySelector('select')?.focus()
  }, [editing, stale])
  if (!can(context, 'people.manage')) return null
  if (!available) return draft ? <section className="family-followup" aria-label="Welcome follow-up draft">
    <ReviewChanges editor={editor}/>
  </section> : null
  const open = task.status === 'open'
  const problem = editor.problem?.householdId === household.id
  const controls = editor.blocked || !!editor.draft
  return <section ref={section} className="family-followup" aria-label={`Welcome task for ${nameOf(person)}`}>
    {pinned && <p className="follow-moved" role="status">This task moved outside your filters.</p>}
    <div className="welcome-row">
      <div>
        <span className="family-eyebrow">{open ? (task.dueDate < DEMO_DATE ? 'Overdue' : task.dueDate === DEMO_DATE ? 'Due today' : 'Family welcome') : 'Completed'}</span>
        <span className="follow-name"><TaskContact person={person} select={select} self={self}/></span>
        <strong>{task.title}</strong>
        <p>{ROLE_LABELS[task.assigneeRole]} · {displayDay(task.dueDate)}</p>
      </div>
      {!editing && <div className="welcome-buttons">
        {open && <Button tone="quiet" size="sm" disabled={editor.blocked} onClick={() => editor.edit(household.id, task, position)}>Reschedule or reassign</Button>}
        <Button tone="secondary" size="sm" disabled={controls} onClick={() => void editor.update(open ? 'complete' : 'reopen', household.id, task)}>{open ? 'Mark done' : 'Reopen'}</Button>
      </div>}
    </div>
    {problem && (!stale || editor.problem?.needsRefresh) && <Problem editor={editor}/>}
    {stale ? <ReviewChanges editor={editor} current={task}/> : draft &&
      <form ref={form} onSubmit={event => { event.preventDefault(); void editor.update('reschedule', household.id, task) }}>
        {draft.reviewed && <p className="follow-moved" role="status">Review the updated plan. Your edits have not been saved yet.</p>}
        <fieldset disabled={editor.pending}>
          <PlanFields plan={draft.plan} change={editor.change}/>
        </fieldset>
        <div className="welcome-buttons">
          <Button tone="quiet" disabled={editor.pending} onClick={() => {
            if (editor.release()) requestAnimationFrame(() => section.current?.querySelector('button')?.focus())
          }}>Cancel</Button>
          <Button type="submit" busy={editor.pending} disabled={editor.blocked || !editor.dirty}>Save follow-up</Button>
        </div>
      </form>}
  </section>
}

function currentContact(person: ChmsRow, household: ChmsRow) {
  try { checkContact(person, household); return true } catch { return false }
}

export function FollowUpList({ select, active }: { select: OpenProfile; active: boolean }) {
  const { state, context } = useChms()
  const [view, setView] = useState('open')
  const [mine, setMine] = useState(false)
  const editor = useFollowUpEditor(active)
  const focused = useRef<{ node: HTMLElement; card: Element | null } | null>(null)
  useEffect(() => {
    // A refresh can remove the focused row even after profile restoration.
    // Keep a keyboard user in the queue, without focusing another action.
    if (!active) focused.current = null
    const previous = focused.current
    if (!previous || previous.node.isConnected) return
    focused.current = null
    if (!editor.draft && document.activeElement === document.body) {
      const target = previous.card?.isConnected ? previous.card.querySelector('a') : null
      const status = document.querySelector<HTMLButtonElement>('.welcome-queue button[aria-pressed="true"]')
      const next = target ?? status
      next?.focus()
    }
  })
  if (!can(context, 'people.manage')) return null
  const households = state.collections.households.filter(row => row.tenantId === context.tenantId)
  const contacts = new Map(state.collections.people.filter(row => row.tenantId === context.tenantId).map(row => [row.id, row]))
  const tasks = households.filter(row => {
    const contact = contacts.get(row.welcomeTask?.personId)
    return contact && ['open', 'completed'].includes(row.welcomeTask?.status) &&
      (!mine || row.welcomeTask.assigneeRole === context.role) && currentContact(contact, row)
  })
  const visible = tasks.filter(household => household.welcomeTask.status === view).sort((a, b) => a.welcomeTask.dueDate.localeCompare(b.welcomeTask.dueDate))
  // Preserve the draft's row even when an assignment, order or status
  // changes during a background refresh. Never count it in a stale filter.
  const draft = editor.draft
  const pinned = draft && !visible.some(row => row.id === draft.householdId)
  const rows: (ChmsRow | undefined)[] = visible.filter(row => row.id !== draft?.householdId)
  if (draft) rows.splice(draft.position, 0, households.find(row => row.id === draft.householdId))
  return <Panel title="Welcome follow-ups" className="welcome-queue" action={<Link href="/people/welcome">Welcome a family →</Link>}>
    <div className="welcome-row">
      <div className="welcome-days" role="group" aria-label="Welcome task status">
        {['open', 'completed'].map(status => <button key={status} type="button" aria-pressed={view === status} onClick={() => {
          if (status !== view && editor.release()) setView(status)
        }}>
          {status === 'open' ? 'Open' : 'Completed'} · {tasks.filter(row => row.welcomeTask.status === status).length}
        </button>)}
      </div>
      <label className="welcome-check"><input type="checkbox" checked={mine} onChange={e => {
        if (editor.release()) setMine(e.target.checked)
      }}/>Assigned to my role</label>
    </div>
    {editor.problem && !rows.some(row => row?.id === editor.problem!.householdId) && <Problem editor={editor}/>}
    <div onFocusCapture={event => { focused.current = { node: event.target, card: event.target.closest('section') } }}>
      {rows.map((household, index) => <FollowUp key={household?.id ?? draft?.householdId} household={household}
        select={select} editor={editor} position={index} pinned={pinned && (!household || household.id === draft?.householdId)}/>)}
    </div>
    {!rows.length && <div className="chms-empty-state"><strong>No {view} welcome tasks {mine ? 'for your role' : 'yet'}.</strong>
      <p>{mine ? 'Clear the role filter to see all staff assignments.' : 'Schedule a first visit or an introduction when you welcome a household.'}</p>
    </div>}
  </Panel>
}
