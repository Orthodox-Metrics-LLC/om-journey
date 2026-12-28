import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { assignmentPath } from '../home/day'
import { type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel, StatusBadge } from '../ui'
import { dayText, matchesSearch } from '../modules/event-calendar'
import { portalApplicationPayload, portalSummary } from '../modules/portal'
import { currentDuties } from './member-week'
import { Invitation } from './MemberHome'

function Offer({group, volunteer, pending}:{group:ChmsRow; volunteer?:ChmsRow; pending:boolean}) {
  const { state, context, command, busy } = useChms()
  const [editing, edit] = useState(false)
  const [availability, change] = useState('')
  const [error, problem] = useState('')
  const attempt = useRef({signature:'',key:''})
  const dirty = editing && availability !== (volunteer?.availability ?? '')
  useEffect(() => {
    if (!dirty) return
    const leave = (e:Event) => { if (busy || !window.confirm('Discard your availability changes?')) e.preventDefault() }
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('omj:before-route',leave)
    window.addEventListener('beforeunload',unload)
    return () => { window.removeEventListener('omj:before-route',leave); window.removeEventListener('beforeunload',unload) }
  },[dirty,busy])
  const submit = async () => {
    if (!dirty || busy) return
    problem('')
    try {
      const payload = volunteer ? { id:volunteer.id, availability:availability.trim() } :
        portalApplicationPayload(state,context,{ministryId:group.id,availability})
      const signature = JSON.stringify(payload)
      if (attempt.current.signature !== signature) attempt.current = {signature,key:requestId()}
      if (volunteer) await command('ministries.availability', payload, attempt.current.key)
      else await command('ministries.apply', payload, attempt.current.key)
      attempt.current = {signature:'',key:''}
      edit(false)
    } catch (reason) { problem(reason instanceof Error ? reason.message : 'Could not save your availability.') }
  }
  return <article className="member-offer">
    <div className="member-row"><h3>{group.name}</h3>
      {pending ? <StatusBadge label="Awaiting review"/> : volunteer && <StatusBadge label="On the team" tone="success"/>}
    </div>
    <p>{group.description}</p>
    {group.announcement && <p className="chms-inline-note">{group.announcement}</p>}
    {volunteer && !editing && <p className="member-availability"><strong>My availability</strong> {volunteer.availability}</p>}
    {editing ? <form onSubmit={e => { e.preventDefault(); void submit() }}>
      <Field label="When can you help?" value={availability} kind="textarea" required maxLength={1000}
        help={volunteer ? 'Your ministry leader can use this when scheduling future duties.' : 'Include your skills and availability. Your ministry leader will review the application.'}
        placeholder="For example, two Sundays each month after Liturgy." onChange={e => change(e.target.value)}/>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="member-buttons">
        <Button type="submit" disabled={!availability.trim() || !dirty} busy={busy}>{volunteer ? 'Save availability' : 'Submit ministry application'}</Button>
        <Button tone="quiet" disabled={busy} onClick={() => edit(false)}>Cancel</Button>
      </div>
    </form> : !pending && <Button tone="secondary" disabled={busy} onClick={() => {edit(true); problem(''); change(volunteer?.availability ?? '')}}>
      {volunteer ? 'Update availability' : 'Offer to help'}
    </Button>}
  </article>
}

export default function MemberServe() {
  const {state,context} = useChms()
  const summary = portalSummary(state,context)
  const [query,search] = useState('')
  const groups = state.collections.ministries.filter(row => row.status === 'active')
  const active = new Map(summary.volunteers.filter(row => row.status === 'active').map(row => [row.ministryId,row]))
  const pending = new Set(summary.applications.filter(row => row.status === 'pending').map(row => row.ministryId))
  const duties = currentDuties(summary,state.collections.events,state.settings.timezone)
  const history = summary.assignments.filter(row => !duties.some(item => item.row.id === row.id)).reverse()
  const visible = groups.filter(row => !active.has(row.id) && matchesSearch(query,[row.name,row.description,row.announcement]))
  return <div className="member-columns">
    <div>
      <Panel title="My assignments" action={<Link href="/my-parish/events">My plans</Link>}>
        {duties.map(({row,event}) => <Invitation key={row.id} row={row} event={event}/>)}
        {!duties.length && <p>You have no upcoming service assignments.</p>}
        {history.length > 0 && <details><summary>Other assignments ({history.length})</summary>
          {history.map(row => <Link key={row.id} className="member-duty-link" href={assignmentPath(row)}>
            <strong>{row.roleLabel} · {dayText(row.date,{dateStyle:'medium'})}</strong><StatusBadge value={row.status}/></Link>)}
        </details>}
      </Panel>
      {active.size > 0 && <Panel title="My ministries">
        {groups.filter(row => active.has(row.id)).map(row => <Offer group={row} key={row.id} volunteer={active.get(row.id)} pending={false}/>)}
      </Panel>}
      {summary.applications.length > 0 && <Panel title="My applications">
        {summary.applications.slice().reverse().map(row => <article className="member-booking" key={row.id}>
          <div className="member-row"><strong>{nameOf(state.collections.ministries.find(group => group.id === row.ministryId))}</strong>
            <StatusBadge value={row.status}/></div><p>{row.availability}</p></article>)}
      </Panel>}
    </div>
    <Panel title="Find a ministry">
      <Field label="Search ministries" type="search" placeholder="Try hospitality or music" value={query} onChange={e => search(e.target.value)}/>
      <div role="status" className="member-count">{visible.length} {visible.length === 1 ? 'ministry' : 'ministries'} to explore</div>
      {groups.filter(row => !active.has(row.id)).map(row => <div key={row.id} hidden={!visible.includes(row)}>
        <Offer group={row} pending={pending.has(row.id)}/>
      </div>)}
      {!visible.length && query && <Button tone="quiet" onClick={() => search('')}>Clear ministry search</Button>}
    </Panel>
  </div>
}
