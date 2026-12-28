import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import type { ChmsRow } from '../core'
import { applicationPath } from '../home/day'
import { Button, Field, Link, Notice, Panel } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import type { MinistryDesk } from './desk'
import { needed, postedRoles, roleTime, upcomingService, type Listing } from './openings'
import './volunteer-openings.css'

type Props = { desk:MinistryDesk; group?:ChmsRow }
function Vacancy({item,desk}:{item:Listing;desk:MinistryDesk}) {
  const {team,event,position} = item
  const {busy,command} = useChms()
  const [open,confirm] = useState(false)
  const [error,fail] = useState('')
  const receipt = useRef('')
  const review = desk.applications.filter(row => row.ministryId === team.id && row.openingId === position.id && row.status === 'pending')
  const filled = !position.remaining
  const closed = position.status === 'closed'
  const label = closed ? 'Closed' : !position.available ? 'Unavailable' : filled ? 'All places reserved' : needed(position.remaining)
  const close = async () => {
    try {
      receipt.current ||= requestId()
      await command('ministries.closeRole',{ministryId:team.id,openingId:position.id},receipt.current)
      confirm(false)
    } catch (reason) { fail(reason instanceof Error ? reason.message : 'Could not close this opening.') }
  }
  return <article className="op-vacancy" data-opening={position.id} tabIndex={-1}>
    <div className="md-line"><div><small>{team.name}</small><h3>{position.roleLabel}</h3></div><strong>{label}</strong></div>
    <div className="op-reference">
      <strong>{event.title}</strong><small>{roleTime(event,desk.zone)}</small>
    </div>
    {position.description && <p>{position.description}</p>}
    <small>{position.needed} needed · {position.confirmed} confirmed · {position.pending} invited
      {position.cover > 0 && ' · ' + position.cover + ' awaiting cover'}</small>
    {!position.available && !closed && <p>The service or ministry changed. Close this listing before posting a new one.</p>}
    <div className="md-line">
      {review.length > 0 && <Link href={applicationPath(review[0])}>Review {review.length} {review.length === 1 ? 'offer' : 'offers'} →</Link>}
      {!closed && <Button tone="quiet" disabled={busy} onClick={() => { fail(''); confirm(true) }}>Close opening</Button>}
    </div>
    {!closed && <ConfirmDialog title="Close this opening?" open={open} busy={busy} confirmLabel="Close opening"
      description={position.roleLabel + ' · ' + event.title + '. You’ll stop new offers and approvals. Existing invitations and assignments stay in place.'}
      onConfirm={close} onCancel={() => confirm(false)} error={error}/>}
  </article>
}

function Post({desk,group,onPost}:Props & {onPost:(id:string)=>void}) {
  const {busy,command} = useChms()
  const [teamId,team] = useState(group?.id || '')
  const [eventId,event] = useState('')
  const [label,role] = useState('')
  const [target,total] = useState('1')
  const [description,describe] = useState('')
  const [error,fail] = useState('')
  const attempt = useRef({signature:'',key:''})
  const teams = desk.groups.filter(row => row.status === 'active')
  const services = desk.events.filter(upcomingService)
  const selected = services.find(row => row.id === eventId)
  const ministry = teams.find(row => row.id === teamId)
  const dirty = !!(eventId || label || description || target !== '1')
  useProtectDraft(dirty,dirty && busy,'Discard this unpublished opening?')
  if (!services.length || !teams.length || group && group.status !== 'active') return <Panel title="Post an opening">
    <p>Choose an active ministry and a future public event to ask for volunteers.</p>
    <Link href="/events">See the parish calendar →</Link>
  </Panel>
  const post = async () => {
    if (!selected || !ministry || busy) return
    const payload = {ministryId:teamId,eventId,expectedStart:selected.start,expectedEnd:selected.end,roleLabel:label.trim(),needed:Number(target),description:description.trim()}
    const signature = JSON.stringify(payload)
    if (attempt.current.signature !== signature) attempt.current = {signature,key:requestId()}
    fail('')
    try {
      const posted = await command('ministries.openRole',payload,attempt.current.key)
      onPost(posted.openingId)
      event(''); role(''); total('1'); describe('')
      attempt.current = {signature:'',key:''}
    } catch (reason) { fail(reason instanceof Error ? reason.message : 'Could not post this role.') }
  }
  return <Panel title="Post an opening">
    <form className="md-form" onSubmit={e => { e.preventDefault(); void post() }} onChange={() => fail('')}>
      {!group && <Field kind="select" label="Recruit for" value={teamId} placeholder="Choose a ministry" required disabled={busy}
        options={teams.map(row => ({value:row.id,label:row.name}))} onChange={e => team(e.target.value)}/>}
      <Field kind="select" label="Public event" placeholder="Choose a service or event" value={eventId} required disabled={busy}
        options={services.map(row => ({value:row.id,label:roleTime(row,desk.zone).split(' · ')[0] + ' · ' + row.title}))}
        onChange={e => event(e.target.value)}/>
      {selected && <small>{roleTime(selected,desk.zone)} · Parish time</small>}
      <Field label="Role" placeholder="Welcome table host" value={label} disabled={busy} maxLength={80} required onChange={e => role(e.target.value)}/>
      <Field label="Total volunteers needed" type="number" min={1} max={24} required value={target} disabled={busy}
        help="Include anyone already invited or confirmed for this role." onChange={e => total(e.target.value)}/>
      <Field label="What’s involved? (optional)" kind="textarea" rows={3} maxLength={500} disabled={busy} value={description}
        placeholder="Welcome newcomers and help them find a seat." onChange={e => describe(e.target.value)}/>
      <div className="op-reference">
        <strong>Visible to parish members</strong>
        {selected && ministry && label.trim() && <p>{ministry.name} · {label.trim()} · {selected.title}<br/>{description.trim()}</p>}
        <small>Leave out names, contact details and links. Volunteers choose whether to accept after your review.</small>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" busy={busy} disabled={!ministry || !selected || !label.trim()}>Post opening</Button>
    </form>
  </Panel>
}

export function OpeningBoard({desk,group,creating}:Props & {creating:boolean}) {
  const {state} = useChms()
  const events = new Map(state.collections.events.filter(row => row.tenantId === state.tenantId).map(row => [row.id,row]))
  const roles = (group ? [group] : desk.groups).flatMap(team => postedRoles(team).flatMap(position => {
    const event = events.get(position.eventId)
    return event ? [{team,position,event}] : []
  })).sort((a,b) => a.event.start.localeCompare(b.event.start))
  const current = roles.filter(item => item.position.status === 'open')
  const closed = roles.filter(item => item.position.status === 'closed')
  const row = (item:Listing) => <Vacancy item={item} key={item.position.id} desk={desk}/>
  const [adding,add] = useState(creating || !current.length)
  const [saved,published] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (saved) board.current?.querySelector<HTMLElement>('[data-opening="' + CSS.escape(saved) + '"]')?.focus()
  },[saved])
  const more = () => {
    add(true)
    published('')
    requestAnimationFrame(() => editor.current?.querySelector<HTMLSelectElement>('select')?.focus())
  }
  return <div className="md-layout md-plan-first op-board" ref={board}>
    {adding && <div ref={editor}><Post group={group} desk={desk} onPost={id => { published(id);add(false) }}/></div>}
    <Panel title="Calls for volunteers" action={!adding && (!group || group.status === 'active') &&
      <Button onClick={more}>Post an opening</Button>}>
      {saved && <Notice tone="success" onDismiss={() => published('')}>Now listed in My Parish → Serve.</Notice>}
      {current.length ? current.map(row) : <p>Need an extra pair of hands? Post one role for one date. Offers arrive here for review.</p>}
      {closed.length > 0 && <details><summary>Closed openings ({closed.length})</summary>{closed.map(row)}</details>}
    </Panel>
  </div>
}
