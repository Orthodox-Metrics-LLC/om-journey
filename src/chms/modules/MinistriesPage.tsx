import { useMemo, useState } from 'react'
import { useChms } from '../api'
import { DEMO_DATE, can } from '../core'
import ServiceAssignment from '../home/ServiceAssignment'
import { Coverage } from '../ministries/Coverage'
import { mediumDate, ministryDesk, ministryTab, personName, teamPath } from '../ministries/desk'
import { needed, remaining } from '../ministries/openings'
import { OpeningBoard } from '../ministries/OpeningBoard'
import { VolunteerOpenings } from '../ministries/VolunteerOpenings'
import { Planner } from '../ministries/Planner'
import { TeamDownload } from '../ministries/TeamDownload'
import { useMinistryAccess } from '../ministries/useMinistryAccess'
import { ApplicationReview, Applications, Roster, Settings, TeamCatalog } from '../ministries/Team'
import { ActionForm, Button, go, Link, Notice, PageHeader, Panel } from '../ui'
import { assignmentReview, ministriesCsv } from './ministries'
import '../ministries/desk.css'

function MinistryWorkspace({ path }: { path: string }) {
  const { state, context } = useChms()
  const [creating, create] = useState(false)
  const desk = useMemo(() => ministryDesk(state, context), [state, context])
  const { manager, leader } = desk
  const segments = path.split(/[?#]/)[0].split('/').filter(Boolean).slice(1)
  const groupId = segments[0]?.startsWith('m') ? segments.shift()! : ''
  const group = desk.teams.get(groupId)
  const [choice, choose] = useState(groupId)
  const [tab = 'schedule', id] = segments
  if (leader && !desk.groups.length) return <Notice title="Ministry unavailable" tone="warning">
    Ask the parish office to check your current ministry assignment. <Link href="/parish">Parish home</Link>
  </Notice>
  if (groupId && tab === 'assignments' && id) {
    const duty = desk.duties.find(item => item.row.id === id && item.group.id === groupId)
    if (!duty) return <Notice title="Assignment unavailable"><Link href="/ministries">View your ministries</Link></Notice>
    return <ServiceAssignment key={JSON.stringify(assignmentReview(duty.row))} desk={desk} duty={duty}/>
  }
  if (groupId && !group) return <Notice title="Ministry unavailable" tone="warning">
    This team is outside your current parish view. <Link href="/ministries">View your ministries</Link>
  </Notice>
  if (group && tab === 'applications' && id) return <ApplicationReview desk={desk} group={group} id={id}/>
  const groups = desk.groups
  const led = !group && manager && leader && groups.length === 1 ? groups[0] : undefined
  const sectionTeam = led?.id ?? groupId
  const welcome = tab === 'welcome' && group && manager && !leader
  const assigned = group && tab === 'schedule' && desk.volunteers.some(row =>
    row.ministryId === group.id && row.personId === id && row.status === 'active')
  const pending = desk.applications.filter(row => (!group || row.ministryId === group.id) && row.status === 'pending')
  const places = (group ? [group] : desk.groups).reduce((count,row) => count + remaining(row),0)
  const member = group && desk.volunteers.some(row => row.ministryId === group.id && row.personId === context.personId)
  const exploring = group && !manager && group.status === 'active' && !member && !pending.some(row => !row.openingId)
  const sections = [
    ['schedule', manager ? 'Schedule' : 'My schedule'],
    ...(manager ? [['openings','Openings']] : []),
    ['volunteers', manager ? 'Volunteers' : 'My memberships'],
    ['applications', manager ? 'Applications' : 'My applications'],
    ...(group ? [['details', manager ? 'Team details' : 'Documents']] : []),
  ]
  const current = welcome ? 'applications' : sections.some(([value]) => value === tab) ? tab : 'schedule'
  const overview = led && current === 'schedule' ? led : undefined
  const scope = leader ? 'Your ministry' : manager ? 'Parish teams' : 'Your own volunteer records'
  const download = !exploring && current !== 'openings' && <TeamDownload filename={group ? group.id + '-roster-and-schedule.csv' : 'ministry-records.csv'}
    content={() => ministriesCsv(state, context, group?.id)}>{group ? 'Export this ministry' : 'Export authorized records'}</TeamDownload>
  const planner = group && manager ? <Planner key={group.id} desk={desk} group={group} person={assigned ? id : ''}/> : null
  const destination = desk.teams.has(choice) ? choice : groupId
  const picker = <form className={group ? 'md-picker' : 'md-picker md-jump'} onSubmit={event => {
    event.preventDefault()
    if (destination && destination !== groupId) go(ministryTab(destination, current))
  }}>
    <select className="omj-field__control" aria-label={group ? 'Switch ministry' : 'Open a ministry'} value={destination}
      onChange={event => choose(event.target.value)}>
      {!group && <option value="">Open a ministry…</option>}
      {groups.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
    </select>
    <Button type="submit" size="sm" tone="secondary" aria-label="Go to selected ministry" disabled={!destination || destination === groupId}>Go</Button>
  </form>
  return <>
    <PageHeader title={group?.name ?? led?.name ?? 'Ministries & volunteers'} className={overview ? 'md-lead-title' : undefined}
      breadcrumb={<nav className="chms-breadcrumb" aria-label="Breadcrumb">
        <Link href="/parish">Parish home</Link><span aria-hidden="true">/</span>
        {group ? <Link href="/ministries">Ministries &amp; volunteers</Link> : <span aria-current="page">Ministries</span>}
      </nav>}
      subtitle={overview ? undefined : group ? group.description : scope + ' · ' + mediumDate(DEMO_DATE) + ' · Demo clock'}
      context={overview ? <><span>{mediumDate(DEMO_DATE)} · Demo clock</span>
        <Link href={teamPath(overview.id)}>Full schedule <span aria-hidden="true">→</span></Link></> :
        group && <span>Led by {personName(desk.people.get(group.leaderPersonId))} · {group.status === 'active' ? 'Active' : 'Inactive'}</span>}
      primaryAction={!group && manager && !leader ? <Button aria-expanded={creating} aria-controls="ministry-creation" onClick={() => create(!creating)}>
        {creating ? 'Close creation form' : 'Create ministry'}
      </Button> : group && current === 'schedule' && group.status === 'active' ?
        manager ? <Button onClick={() => go(ministryTab(group.id,'openings') + '/new')}>Post an opening</Button> :
        exploring ? <Button onClick={() => go(ministryTab(group.id,'applications'))}>Offer to help</Button> : undefined : undefined}
      secondaryActions={!leader && download}/>
    {creating && !group && manager && !leader && <div id="ministry-creation">
      <Panel title="Create a parish ministry">
        <p>The leader will join the active roster. You can then add applicants and schedule the first service.</p>
        <ActionForm action="ministries.create" fields={[
          { key: 'name', label: 'Ministry name', required: true },
          { key: 'leaderPersonId', label: 'Ministry leader', required: true, options: [{value: '', label: 'Choose a parishioner'}, ...desk.options] },
          { key: 'description', label: 'Description and purpose', kind: 'textarea', required: true },
        ]} submitLabel="Create ministry and leader roster" onSuccess={result => go(teamPath(result.record.id) + '/welcome')}/>
      </Panel>
    </div>}
    {group?.announcement && current !== 'openings' && <div className="md-announcement"><strong>Team note</strong> {group.announcement}</div>}
    {!overview && <div className="md-nav">
      <nav aria-label="Ministry sections">
        {sections.map(([value, title]) => <a key={value} href={ministryTab(sectionTeam, value)} aria-current={current === value ? 'page' : undefined}
          className={current === value ? 'md-selected' : ''} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
            event.preventDefault()
            if (current !== value || welcome || assigned) go(ministryTab(sectionTeam, value))
          }}>
          {title}{value === 'openings' && places > 0 && <span className="md-count" aria-label={places + ' places open'}>{places}</span>}
          {value === 'applications' && pending.length > 0 && <span className="md-count">{pending.length}</span>}
        </a>)}
      </nav>
      {group && groups.length > 1 && picker}
    </div>}
    {!group && !led && groups.length > 0 && picker}
    {group && group.status === 'active' && manager && current === 'schedule' && !assigned && desk.events.length > 0 &&
      desk.volunteers.some(row => row.ministryId === group.id && row.status === 'active') && <Button className="md-jump" tone="secondary"
      onClick={() => document.querySelector<HTMLSelectElement>('.md-planner select')?.focus()}>Schedule service ↓</Button>}
    {group && pending.length > 0 && !['applications','openings'].includes(current) && manager && <div className="md-callout">
      <Link href={teamPath(group.id) + '/applications'}>{pending.length} {pending.length === 1 ? 'application needs' : 'applications need'} review →</Link>
    </div>}
    {current === 'openings' && manager && <OpeningBoard desk={desk} group={group} creating={id === 'new'}/>}
    {current === 'schedule' && !manager && <VolunteerOpenings teamId={group?.id}/>}
    {current === 'schedule' && exploring && <Panel title="Interested in serving?">
      <p>Tell the {group.name} team what you enjoy and when you’re free. You’ll choose which dates to accept.</p>
      <Link href={ministryTab(group.id,'applications')}>Share your availability →</Link>
    </Panel>}
    {current === 'schedule' && !exploring && <div className={'md-layout' + (assigned ? ' md-plan-first' : '')}>
      {assigned && planner}
      <Coverage desk={desk} group={group ?? overview} overview={!!overview}/>
      {overview ? <Panel title="Your team" className="md-team-links">
        <nav aria-label="Ministry sections">
          {[
            ['volunteers','Volunteers', desk.volunteers.filter(row => row.status === 'active').length + ' active'],
            ['applications','Applications', pending.length ? pending.length + ' to review' : 'None pending'],
            ['openings','Openings', needed(places)],
            ['details','Team details','Notes & documents'],
          ].map(([tab,title,detail]) => <Link href={ministryTab(overview.id,tab)} key={tab}>
            <strong>{title}</strong><small>{detail}</small><span aria-hidden="true">›</span>
          </Link>)}
        </nav>
      </Panel> : !group ? <TeamCatalog desk={desk}/> : !assigned && planner}
    </div>}
    {current === 'volunteers' && <Roster desk={desk} group={group}/>}
    {current === 'applications' && <div className="md-layout">
      <div><Applications group={group} desk={desk}/></div>
      {!group ? <TeamCatalog desk={desk}/> : welcome && planner}
    </div>}
    {group && current === 'details' && manager && group.status === 'active' && can(context,'communications.manage') &&
      <div className="md-callout"><Link href={'/communications/team/' + group.id + '/compose'}>Message the team →</Link> Review the active roster before sending.</div>}
    {group && current === 'details' && <Settings group={group} desk={desk}/>}
    {leader && download && <div className="md-export">{download}</div>}
  </>
}

export default function MinistriesPage({ path = '/ministries' }: { path?: string }) {
  const { context } = useChms()
  useMinistryAccess('ministries')
  return <div className="md-desk"><MinistryWorkspace key={context.actorId + '/' + path} path={path}/></div>
}
