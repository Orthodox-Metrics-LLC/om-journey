import { lazy, useEffect, useState } from 'react'
import { useChms } from '../api'
import { can } from '../core'
import { currentLeader } from './ministry-scope'
import { useMinistryAccess } from '../ministries/useMinistryAccess'
import { memberInbox } from '../member/member-week'
import { MemberResource } from '../member/MemberResource'
import { Button, go, Link, Notice } from '../ui'
import { Campaigns, DeliveryHistory } from '../communications/Campaigns'
import Composer from '../communications/Composer'
import { Inbox, Preferences, Templates } from '../communications/Library'
import { isFuture, type Start } from '../communications/desk'
import { canPrepareWeek, issueSunday } from '../communications/week'
import '../communications/desk.css'

const WeeklyBulletin = lazy(() => import('../communications/WeeklyBulletin'))

const sections = {
  inbox: 'Inbox', compose: 'Compose', campaigns: 'Campaigns & queue',
  templates: 'Templates', history: 'Delivery history', preferences: 'Consent & preferences',
}
type View = keyof typeof sections
function sectionFor(path: string): View {
  const tail = path.split('/').filter(Boolean).at(-1) || 'inbox'
  if (tail === 'scheduled' || tail === 'queue') return 'campaigns'
  return Object.hasOwn(sections, tail) ? tail as View : 'inbox'
}

export default function CommunicationsPage({ path = '/communications' }: { path?: string }) {
  const { state, context } = useChms()
  useMinistryAccess('communications')
  const manager = can(context,'communications.manage') && (context.role !== 'ministry_leader' || currentLeader(state,context))
  const bulletin = path.match(/^\/communications\/bulletin(?:\/([^/]+))?$/)
  const sunday = bulletin && canPrepareWeek(context) ? issueSunday(bulletin[1]) : undefined
  const target = path.match(/^\/communications\/team\/([^/]+)\/compose$/)?.[1]
  if (path.startsWith('/communications/team/') && (!target || !manager ||
    !state.collections.ministries.some(row => row.id === target && row.tenantId === context.tenantId &&
      row.status === 'active' && (context.role !== 'ministry_leader' || row.leaderPersonId === context.personId && row.id === context.ministryId)))) {
    return <Notice title="Team unavailable"><Link href="/communications">Return to communications</Link></Notice>
  }
  if (context.role === 'parishioner' && sectionFor(path) === 'preferences') return <MemberResource title="Message preferences">
    <div className="communications-desk">
      <Preferences/>
      <div className="member-cal-foot">
        <Link href="/my-parish/inbox">Return to inbox</Link>
        <Link href="/communications/history">Delivery history</Link>
      </div>
    </div>
  </MemberResource>
  return <Desk key={context.actorId + '/' + manager + '/' + (target || '')} manager={manager}
    section={sectionFor(path)} sunday={sunday} team={target}/>
}

function Desk({ section, sunday, team, manager }: { section: View; sunday?: string; team?:string; manager:boolean }) {
  const { state, context, clearNotice, busy } = useChms()
  const available = (Object.keys(sections) as View[]).filter(view => manager || ['inbox','history','preferences'].includes(view))
  const active = available.includes(section) ? section : 'inbox'
  const [start, seed] = useState<Start | undefined>(() => team ? {type:'ministry',ministryId:team} : undefined)
  const [campaign, setCampaign] = useState('')
  const records = state.collections.messages.filter(row => row.ownerActorId && (context.role !== 'ministry_leader' || row.ownerActorId === context.actorId))
  const drafts = records.filter(row => row.status === 'draft').length
  const due = records.filter(row => row.status === 'scheduled' && !isFuture(row)).length
  const family = context.role === 'parishioner' ? memberInbox(state,context) : undefined
  const unread = family ? family.filter(row => !row.read).length : state.collections.notifications.filter(row => row.status === 'unread').length
  useEffect(() => {
    if (active === 'compose') seed(undefined)
    if (active !== 'history') setCampaign('')
  }, [active])
  function open(view: View, from?: Start, id = '') {
    if (busy || (!sunday && view === active)) return
    go('/communications/' + view, () => { clearNotice(); seed(from); setCampaign(id); return true })
  }
  const compose = (from?: Start) => open('compose', from)
  const history = (id: string) => open('history', undefined, id)
  if (sunday) return <WeeklyBulletin key={sunday} sunday={sunday} write={issue => compose({ type: 'bulletin', issue })}/>
  return <div className="communications-desk">
    <header className="cd-heading cd-top">
      <div><h1>Communications</h1><p>Simulation only · No real email or text messages are sent.</p></div>
      {manager && active !== 'compose' && <div className="cd-buttons">
        <Button tone="secondary" disabled={busy} onClick={() => compose({type:'bulletin'})}>New bulletin</Button>
        <Button disabled={busy} onClick={() => compose()}>New message</Button>
      </div>}
    </header>
    {!manager && context.role === 'ministry_leader' && <Notice tone="warning">
      Team messaging is unavailable. Ask the parish office to check your current ministry assignment.
    </Notice>}
    <nav className="cd-sections" aria-label="Communication sections">
      {available.map(view => <button key={view} type="button" aria-pressed={active === view}
        disabled={busy} onClick={() => open(view)}>
        {sections[view]}{view === 'inbox' && !!unread && <span>{unread}<span className="omj-sr-only"> unread</span></span>}
        {view === 'campaigns' && !!due && <span>{due} due</span>}
      </button>)}
    </nav>
    {active === 'inbox' && <>
      {manager && <div className="cd-work">
        <div><h2>Parish messages</h2><p>{drafts} {drafts === 1 ? 'draft' : 'drafts'} · {records.filter(row => row.status === 'scheduled').length} scheduled · {due} due for simulation</p></div>
        <Button tone="secondary" disabled={busy} onClick={() => open('campaigns')}>Open queue</Button>
      </div>}
      <Inbox family={family} unread={unread} manager={manager}/>
    </>}
    {active === 'compose' && manager && <Composer start={start} history={history}/>}
    {active === 'campaigns' && manager && <Campaigns rows={records} compose={compose} history={history}/>}
    {active === 'templates' && manager && <Templates compose={compose}/>}
    {active === 'history' && <DeliveryHistory campaign={campaign}/>}
    {active === 'preferences' && <Preferences/>}
  </div>
}
