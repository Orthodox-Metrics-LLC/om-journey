import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import type { ChmsRow } from '../core'
import { applicationPath, assignmentPath } from '../home/day'
import { ActionForm, Button, Field, go, Link, Notice, PageHeader, Panel, StatusBadge, type FieldSpec } from '../ui'
import { ApplicationDetails } from './VolunteerOpenings'
import { regularAvailability } from './service'
import { needed, remaining, offerDetails } from './openings'
import { activityTerms } from './activities'
import { filterVolunteers, mediumDate, personName, teamPath, type MinistryDesk } from './desk'

type Props = { desk: MinistryDesk; group?: ChmsRow }

export function MinistryRecovery({title, children, href = '/ministries', action = 'View your ministries'}:{
  title:string; children:string; href?:string; action?:string
}) {
  return <>
    <PageHeader title={title}/>
    <Notice tone="warning" action={<Link className="md-recovery" href={href}>{action}</Link>}>
      {children}
    </Notice>
  </>
}

export function TeamCatalog({ desk }: Props) {
  const [search, query] = useState('')
  const results = desk.groups.filter(row => [row.name, row.description, activityTerms(row), personName(desk.people.get(row.leaderPersonId))]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return <Panel title={desk.leader ? 'Your ministry' : 'Ministries'} className="md-catalog" action={<small>{results.length} of {desk.groups.length}</small>}>
    {desk.groups.length > 1 && <Field type="search" label="Search ministries" placeholder="Name, purpose or leader" value={search} onChange={e => query(e.target.value)}/>}
    {results.map(group => {
      const active = desk.volunteers.filter(row => row.ministryId === group.id && row.status === 'active')
      const open = desk.duties.filter(duty => duty.group.id === group.id && duty.upcoming)
      const pending = desk.applications.filter(row => row.ministryId === group.id && row.status === 'pending')
      const places = remaining(group)
      return <Link key={group.id} href={teamPath(group.id)} className="md-team">
        <span><strong>{group.name}</strong>
          <small>{desk.manager ? active.length + ' active' : active.length ? 'Member' : 'View ministry'}{places > 0 ?
            ' · ' + needed(places) : desk.manager || active.length > 0 ? ' · ' + open.length + ' upcoming' : ''}
            {pending.length > 0 && ' · ' + pending.length + ' pending'}</small>
          {(search.trim() || !desk.manager || desk.leader) && <small>{group.description}</small>}
        </span>
        <span aria-hidden="true">›</span>
      </Link>
    })}
    {!results.length && <div className="md-empty">{search ? <>No matching ministries.<Button tone="secondary" onClick={() => query('')}>Clear search</Button></> : 'No ministries in this view.'}</div>}
  </Panel>
}

const membershipKey = (row:ChmsRow) => JSON.stringify([row.ministryId,row.id,row.personId])

function Volunteer({ row, desk, editing, edit }: { row: ChmsRow; desk: MinistryDesk; editing:boolean; edit:(value:boolean) => void }) {
  const { busy, command } = useChms()
  const [changing, change] = useState<string>()
  const [updated, report] = useState(false)
  const [error, fail] = useState('')
  const group = desk.teams.get(row.ministryId)!
  const person = personName(desk.people.get(row.personId))
  const active = row.status === 'active'
  const lead = row.personId === group.leaderPersonId
  const duties = desk.duties.filter(duty => duty.row.volunteerId === row.id)
  const outstanding = duties.filter(({ row }) => ['pending','accepted','substitute_requested'].includes(row.status))
  const next = duties.find(duty => duty.upcoming)
  const blocked = active && (lead || outstanding.length > 0)
  // A refresh must never turn an open deactivation prompt into reactivation.
  useEffect(() => {
    if (!busy && changing && (changing !== row.status || blocked)) {
      change(undefined)
      report(true)
    }
  },[changing,row.status,blocked,busy])
  const toggle = async () => {
    if (changing !== row.status || blocked) return
    try {
      await command('ministries.roster', { id: row.id, status: active ? 'inactive' : 'active' })
      change(undefined)
    } catch (reason) { fail(reason instanceof Error ? reason.message : 'Could not change this membership.') }
  }
  return <article className="md-volunteer">
    <div className="md-line">
      <div><strong>{person}</strong><small><Link href={teamPath(group.id)}>{group.name}</Link> · {lead ? 'Ministry leader' : row.roleLabel}</small></div>
      <StatusBadge size="sm" value={row.status}/>
    </div>
    {editing ? <div className="md-edit">
      <ActionForm title={'Availability for ' + person} initialValues={{ id: row.id, availability: row.availability }} action="ministries.availability"
        fields={[{ key: 'availability', label: 'Availability', kind: 'textarea', required: true }]} submitLabel="Save availability" onSuccess={() => edit(false)}/>
      <Button tone="quiet" onClick={() => edit(false)}>Cancel edit</Button>
    </div> : <p>{regularAvailability(row)}</p>}
    {next && <small>Next · <Link href={assignmentPath(next.row)}>{mediumDate(next.row.date)} · {next.row.roleLabel}</Link></small>}
    <div className="md-actions">
      {active && desk.manager && group.status === 'active' && <Button size="sm" tone="secondary" onClick={() => go(teamPath(group.id) + '/schedule/' + row.personId)}>Schedule service</Button>}
      {!editing && <Button tone="quiet" size="sm" onClick={() => edit(true)}>Edit availability</Button>}
    </div>
    {(desk.manager || duties.length > 0) && <details>
      <summary>Service history{desk.manager && ' & membership'}</summary>
      <small>Volunteer {row.id} · Joined {mediumDate(row.joinedDate)}</small>
      {duties.map(({row: duty}) => <Link className="md-history" href={assignmentPath(duty)} key={duty.id}>
        <span>{mediumDate(duty.date)} · {duty.roleLabel}</span><StatusBadge value={duty.status} size="sm"/>
      </Link>)}
      {desk.manager && (blocked ? <p>{lead ? 'Change the ministry leader before making this membership inactive.' :
        'Resolve pending replies, substitute requests and attendance before making this membership inactive.'}</p> :
        <Button size="sm" tone="secondary" disabled={busy} onClick={() => { fail(''); report(false); change(row.status) }}>{active ? 'Make inactive' : 'Reactivate'}</Button>)}
    </details>}
    {updated && <Notice tone="warning" onDismiss={() => report(false)}>This membership changed. Review the current status before continuing.</Notice>}
    {desk.manager && <ConfirmDialog open={!!changing && changing === row.status && !blocked} busy={busy} title={active ? 'Make membership inactive?' : 'Reactivate membership?'}
      description={person + ' · ' + group.name + '. Service history will be kept.'} intent={active ? 'danger' : 'primary'}
      confirmLabel={active ? 'Make membership inactive' : 'Reactivate membership'} onCancel={() => change(undefined)} onConfirm={toggle} error={error}/>}
  </article>
}

export function Roster({ desk, group }: Props) {
  const [search, query] = useState('')
  const [availability, find] = useState('')
  const [role, match] = useState('')
  const [status, filter] = useState('all')
  const [order, sort] = useState('name')
  const [limit, show] = useState(12)
  const [editing,setEditing] = useState<string[]>([])
  const visible = filterVolunteers(desk, group?.id ?? '', search, availability, role, status)
  if (order === 'ministry') visible.sort((a, b) => desk.teams.get(a.ministryId)!.name.localeCompare(desk.teams.get(b.ministryId)!.name))
  if (order === 'next') {
    const next = new Map<string, string>()
    for (const { upcoming, row } of desk.duties) {
      if (upcoming && !next.has(row.volunteerId)) next.set(row.volunteerId, row.date)
    }
    visible.sort((a, b) => (next.get(a.id) ?? '9999').localeCompare(next.get(b.id) ?? '9999'))
  }
  // Retain an authorized editor when its row moves beyond a filter or page.
  // Never retain a former person or a row missing from the current projection.
  const shown = visible.slice(0,limit)
  const retained = desk.volunteers.filter(row => (!group || row.ministryId === group.id) &&
    editing.includes(membershipKey(row)) && !shown.includes(row))
  const reset = () => { query(''); find(''); match(''); filter('all'); show(12) }
  return <Panel title={desk.manager ? 'Find a volunteer' : 'My volunteer records'} className="md-roster">
    {desk.manager && <>
      <div className="md-search" onChange={() => show(12)}>
        <Field type="search" label="Volunteer or ministry" placeholder="Search by name" value={search} onChange={e => query(e.target.value)}/>
        <Field type="search" label="Availability" placeholder="Sunday mornings" value={availability} onChange={e => find(e.target.value)}/>
        <Field type="search" label="Service role" placeholder="Role or past duty" value={role} onChange={e => match(e.target.value)}/>
        <Field kind="select" label="Roster status" options={[{ value: 'all', label: 'All memberships' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]}
          value={status} onChange={e => filter(e.target.value)}/>
      </div>
      <p>Availability searches each volunteer’s own words. Check with them before recording a response.</p>
    </>}
    <div className="md-line">
      <small role="status">{visible.length} {visible.length === 1 ? 'membership' : 'memberships'} · {visible.filter(v => v.status === 'active').length} active</small>
      {(search || availability || role || status !== 'all') && <button type="button" className="chms-text-button" onClick={reset}>Clear filters</button>}
      {desk.manager && <select className="omj-field__control md-order" value={order} onChange={e => sort(e.target.value)} aria-label="Roster order">
        <option value="name">By name</option>
        {!group && <option value="ministry">By ministry</option>}
        <option value="next">By next shift</option>
      </select>}
    </div>
    {!!retained.length && <small role="status">Open availability edits remain below the matching results.</small>}
    <div className="md-people">{[...shown,...retained].map(row => {
      const key = membershipKey(row)
      return <Volunteer key={key} row={row} desk={desk} editing={editing.includes(key)}
        edit={open => setEditing(current => open ? [...current,key] : current.filter(id => id !== key))}/>
    })}</div>
    {visible.length > limit && <div className="md-actions">
      <Button tone="secondary" onClick={() => show(limit + 12)}>Show {Math.min(visible.length - limit, 12)} more</Button>
      <Button tone="quiet" onClick={() => show(visible.length)}>Show all {visible.length}</Button>
    </div>}
    {!visible.length && <div className="md-empty">
      {search || availability || role || status !== 'all' ? 'No matching volunteers. Try a shorter phrase.' :
        group ? <Link href={teamPath(group.id) + '/applications'}>Open applications →</Link> : 'Choose a ministry to get started.'}
    </div>}
  </Panel>
}

function Application({ row, desk, onApproved }: { row: ChmsRow; desk: MinistryDesk; onApproved?: (row: ChmsRow) => void }) {
  const { command, busy, state } = useChms()
  const receipt = useRef({key:'',decision:''})
  const [declining, confirm] = useState(false)
  const [error, fail] = useState('')
  const person = personName(desk.people.get(row.personId))
  const group = desk.teams.get(row.ministryId)!
  const position = offerDetails(state,row)?.position
  const full = row.openingId && (!position?.available || !position.remaining)
  const existing = desk.volunteers.find(v => v.ministryId === group.id && v.personId === row.personId && v.status === 'active')
  const alreadyShared = !row.openingId && existing && existing.availability !== ''
  const duty = row.assignmentId && desk.duties.find(item => item.row.id === row.assignmentId && item.group.id === group.id)
  const review = async (decision: 'approve' | 'decline') => {
    fail('')
    try {
      if (receipt.current.decision !== decision) receipt.current = {key:requestId(),decision}
      const result = await command('ministries.reviewApplication', { id: row.id, decision },receipt.current.key)
      if (decision === 'approve') onApproved?.(result.record || row)
      confirm(false)
    }
    catch (reason) { fail(reason instanceof Error ? reason.message : 'Could not review the application.') }
  }
  return <article className="md-application">
    <div className="md-line">
      <div><strong>{person}</strong><small><Link href={teamPath(group.id)}>{group.name}</Link> · {mediumDate(row.reviewedDate || row.submittedDate)}</small></div>
      <StatusBadge value={row.status} size="sm"/>
    </div>
    <ApplicationDetails row={row}/>
    {duty && <Link href={assignmentPath(duty.row)}>View service assignment →</Link>}
    {desk.manager && row.status === 'pending' && <>
      {!desk.people.has(row.personId) && <small>Confirm this person with the parish office before approving.</small>}
      {row.openingId && (full ?
        <p>{position?.available ? 'All places are reserved. Wait for a place to reopen or decline the offer.' :
          'This opening is no longer available for approval.'}</p> :
        <p>{needed(position!.remaining)}. {existing ? 'Keeps their current availability.' : 'Adds this volunteer to the roster for a single invitation. No regular availability is assumed.'}
          {' '}The volunteer chooses whether to accept the invitation.</p>)}
      {!row.openingId && (alreadyShared ?
        <p>This volunteer has already shared availability on the roster. Declining this application keeps those details.</p> :
        <p>{existing ? 'Approving adds these regular hours to the existing roster entry.' :
          'Approving adds this volunteer and their availability to the roster.'} No dates are booked.</p>)}
      <div className="md-actions">
        <Button size="sm" busy={busy} disabled={!!full || !!alreadyShared} onClick={() => void review('approve')}>
          {row.openingId ? 'Approve & invite' : existing ? 'Approve availability' : 'Approve'}
        </Button>
        <Button size="sm" tone="quiet" disabled={busy} onClick={() => { fail(''); confirm(true) }}>Decline</Button>
      </div>
      {error && !declining && <Notice tone="danger">{error}</Notice>}
      <ConfirmDialog title="Decline this application?" open={declining} busy={busy} description={existing ? 'The current membership and assignments stay in place.' : person + ' will stay off the ' + group.name + ' roster.'}
        onConfirm={() => review('decline')} onCancel={() => { confirm(false); fail('') }} error={error} confirmLabel="Decline application"/>
    </>}
    {desk.manager && !row.openingId && row.status === 'approved' && desk.volunteers.some(v => v.ministryId === group.id && v.personId === row.personId && v.status === 'active') &&
      <Link href={teamPath(group.id) + '/schedule/' + row.personId}>Schedule this volunteer →</Link>}
  </article>
}

export function ApplicationReview({desk,group,id}:{desk:MinistryDesk;group:ChmsRow;id:string}) {
  const applications = desk.applications.filter(row => row.ministryId === group.id)
  const application = applications.find(row => row.id === id)
  const pending = applications.filter(row => row.status === 'pending' && row.id !== id)
  const url = teamPath(group.id) + '/applications'
  if (!application || !desk.manager) return <MinistryRecovery title="Application unavailable" href={url} action="Open applications">
    This review is outside your current ministry view.
  </MinistryRecovery>
  const name = personName(desk.people.get(application.personId))
  const next = pending[0]
  return <div className="md-application-review">
    <nav className="chms-breadcrumb" aria-label="Breadcrumb">
      <Link href="/parish">Parish home</Link><span aria-hidden="true">/</span>
      <Link href={url}>{group.name} applications</Link>
    </nav>
    <h1>{name}</h1>
    <Panel title="Volunteer application">
      <Application row={application} desk={desk}/>
      <div className="md-line">
        <Link href={url}>All applications</Link>
        {next ? <Link href={applicationPath(next)}>Next to review · {personName(desk.people.get(next.personId))} →</Link> :
          <Link href="/parish">Return to parish home</Link>}
      </div>
    </Panel>
  </div>
}

export function Applications({ desk, group }: Props) {
  const { context } = useChms()
  const [approved, setApproved] = useState<ChmsRow>()
  const applications = desk.applications.filter(row => !group || row.ministryId === group.id)
  const pending = applications.filter(row => row.status === 'pending')
  const past = applications.filter(row => row.status !== 'pending')
  const active = new Set(desk.volunteers.filter(row => row.ministryId === group?.id && row.status === 'active').map(row => row.personId))
  const unavailable = new Set([...active, ...pending.filter(row => !row.openingId).map(row => row.personId)])
  const fields: FieldSpec[] = [
    ...(desk.manager ? [{ key: 'personId', label: 'Applicant', required: true, options: [{ value: '', label: 'Choose a parishioner' },
      ...desk.options.filter(option => !unavailable.has(option.value))] }] : []),
    { key: 'availability', label: 'Availability and service interests', kind: 'textarea', required: true,
      help: 'Include days, times and service interests. Only the volunteer and authorized ministry staff can see this.' },
  ]
  return <>
    <Panel title={desk.manager ? 'Applications to review' : 'My applications'} action={<small>{pending.length} pending</small>}>
      {desk.manager && approved?.assignmentId && <Notice tone="success" onDismiss={() => setApproved(undefined)}>
        Invitation ready in My Parish. <Link href={teamPath(approved.ministryId) + '/assignments/' + approved.assignmentId}>View assignment →</Link>
      </Notice>}
      {desk.manager && approved && !approved.openingId && desk.volunteers.some(v => v.ministryId === approved.ministryId && v.personId === approved.personId && v.status === 'active') &&
        <Notice tone="success" onDismiss={() => setApproved(undefined)}>Availability saved for {personName(desk.people.get(approved.personId))} on the {desk.teams.get(approved.ministryId)?.name} roster.{' '}
          <Link href={teamPath(approved.ministryId) + '/schedule/' + approved.personId}>Plan a first shift →</Link>
        </Notice>}
      {pending.map(row => <Application row={row} desk={desk} key={row.id} onApproved={setApproved}/>)}
      {!pending.length && <p>No applications awaiting review.</p>}
      {!!past.length && <details className="md-past">
        <summary>Reviewed applications ({past.length})</summary>
        {past.map(row => <Application row={row} desk={desk} key={row.id}/>)}
      </details>}
    </Panel>
    {group && group.status === 'active' && <Panel title={desk.manager ? 'Add an applicant' : 'Apply to this ministry'}>
      {!desk.manager && unavailable.has(context.personId) ? active.has(context.personId) ?
        <Link href={teamPath(group.id) + '/volunteers'}>You’re already a member. Edit your availability →</Link>
        : <p>Your application is awaiting review.</p> :
        <ActionForm key={applications.length} fields={fields} action="ministries.apply" submitLabel="Submit application"
          initialValues={{ ministryId: group.id, ...(!desk.manager ? { personId: context.personId } : {}) }}/>}
    </Panel>}
  </>
}

export function Settings({ group, desk }: { group: ChmsRow; desk: MinistryDesk }) {
  const { command } = useChms()
  const docs: { label: string; reference: string }[] = group.documentReferences ?? []
  return <Panel title={desk.manager ? 'Team details & documents' : 'Document references'}>
    {docs.length ? <ul>{docs.map((doc, index) => <li key={index}><strong>{doc.label}</strong> · <code>{doc.reference}</code></li>)}</ul>
      : <p>No document references attached.</p>}
    <p>References point to existing parish documents. Files stay in their original location.</p>
    {desk.manager && <ActionForm title="Edit ministry details" initialValues={{ id: group.id, name: group.name, description: group.description,
      leaderPersonId: group.leaderPersonId, announcement: group.announcement, references: docs.map(doc => doc.label + ' | ' + doc.reference).join('\n') }}
      fields={[
        { key: 'name', label: 'Name', required: true },
        { key: 'description', label: 'Purpose', kind: 'textarea', help: 'Anyone browsing parish ministries can see the name and purpose.', required: true },
        ...(!desk.leader ? [{ key: 'leaderPersonId', label: 'Leader', required: true, options: desk.options }] : []),
        { key: 'announcement', label: 'Team note', kind: 'textarea', help: 'Visible to the active roster and authorized ministry staff. No one is messaged.' },
        { key: 'references', label: 'Document references', kind: 'textarea', help: 'One per line, up to ten. Enter a label, then | and an existing reference ID.' },
      ]} onSubmit={values => {
        const documentReferences = String(values.references ?? '').split(/\r?\n/).filter(line => line.trim()).map(line => {
          const divider = line.indexOf('|')
          if (divider < 1) throw new Error('Each document line needs a label | reference ID.')
          return { label: line.slice(0, divider).trim(), reference: line.slice(divider + 1).trim() }
        })
        return command('ministries.update', { id: group.id, name: values.name, description: values.description,
          announcement: values.announcement, documentReferences, ...(!desk.leader ? { leaderPersonId: values.leaderPersonId } : {}) })
      }} submitLabel="Save ministry details"/>}
  </Panel>
}
