import { useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { businessDate, can, ChmsError, DEMO_DATE, type ChmsRow } from '../core'
import { Button, Field, Link, nameOf, Notice, Panel } from '../ui'
import { focusTarget } from '../worship/RequestDraft'
import { useSources } from './useSources'
import { LinkedMemorial } from './LinkedMemorial'
import { openMemorial } from './memorial-connection'
import { memorialSubject } from './scheduled-visits'
import { eligibleApplicant, graveLabel, memorialOnDate, readableDate } from './remembrance'
import './connect-memorial.css'

function dateOf(value: unknown) {
  try { return businessDate(value) } catch { return '' }
}

function ConfirmLink({ request, person, reviewKey, reload }: { request: ChmsRow; person: ChmsRow; reviewKey: string; reload: () => Promise<void> }) {
  const { busy, command } = useChms()
  const [checked, check] = useState(false)
  const [error, setError] = useState('')
  const [stale, markStale] = useState(false)
  const warning = useRef<HTMLDivElement>(null)
  const [key] = useState(requestId)
  const pending = useRef(false)
  async function connect() {
    if (!checked || pending.current || busy || stale || document.hidden) return
    pending.current = true
    setError('')
    try {
      await command('orthodox.connectMemorial', {
        id: request.id, departedPersonId: person.id, expectedDate: request.scheduleDate || request.requestedDate,
        expectedHistoryLength: request.history?.length ?? 0, reviewKey,
      }, key)
    } catch (reason) {
      check(false)
      markStale(reason instanceof ChmsError && reason.status === 409)
      setError(reason instanceof Error ? reason.message : 'Unable to connect this memorial. Please try again.')
      requestAnimationFrame(() => focusTarget(warning.current))
    } finally { pending.current = false }
  }
  if (stale) return <div ref={warning}><Notice tone="warning" action={<Button tone="secondary" disabled={busy}
    onClick={async event => {
      const detail = event.currentTarget.closest('.worship-detail')
      await reload()
      requestAnimationFrame(() => {
        if (detail?.isConnected) focusTarget(detail.querySelector<HTMLElement>('.wr-conversation li:last-child') ?? detail.querySelector('h2'))
      })
    }}>Refresh request</Button>}>{error}</Notice></div>
  return <>
    {error && <Notice tone="danger" action={<Button tone="secondary" size="sm" disabled={busy}
      onClick={() => void reload()}>Refresh records</Button>}>{error}</Notice>}
    <div className="rem-connect-confirm">
      <label><input type="checkbox" checked={checked} disabled={busy} onChange={event => check(event.target.checked)}/>
        I verified the family’s names, the service date and the identity of {nameOf(person)}.</label>
      <Button disabled={!checked || busy} busy={pending.current} onClick={connect}>Connect memorial</Button>
    </div>
  </>
}

// Only mount for a deliberate choice. A source refresh unmounts the confirmation
// so a check made against an older preview cannot carry forward.
function PlacementReview({ request, person, date }: { request: ChmsRow; person: ChmsRow; date: string }) {
  const { state, busy } = useChms()
  const { entries, error, reload, reviewKey } = useSources({requestId:request.id, personId:person.id})
  const source = entries?.find(row => row.personId === person.id)
  const existing = memorialOnDate(state.collections.worshipRequests, person.id, date, request.id)
  if (error || (entries && !source)) return <Notice tone="warning"
    action={<Button size="sm" tone="secondary" disabled={busy} onClick={() => void reload()}>Refresh records</Button>}>
    {error || 'The selected profile is missing from the current parish records.'}
  </Notice>
  if (!source || !reviewKey) return <p role="status">Checking OM Cemetery…</p>
  return <>
    <div role="status" className="rem-connect-pair">
      <div><small>Parish profile</small><strong>{nameOf(person)}</strong>Reposed {readableDate(person.deceasedDate)}</div>
      <div><small>OM Cemetery · Sample</small>{source.grave ? graveLabel(source.grave) :
        'No confirmed placement for this profile. You can still connect the memorial.'}</div>
    </div>
    {existing ? <Notice tone="warning">A memorial already exists for this person and date.{' '}
      <Link href={'/orthodox/' + existing.id}>Open existing request</Link></Notice> :
      <ConfirmLink key={reviewKey} request={request} person={person} reviewKey={reviewKey} reload={reload}/>}
  </>
}

function ProfilePicker({ request, choices, date }: { request: ChmsRow; choices: ChmsRow[]; date: string }) {
  const { busy } = useChms()
  const [id, choose] = useState('')
  const person = choices.find(row => row.id === id)
  const options = choices.map(row => {
    const name = nameOf(row)
    const ambiguous = choices.some(other => other.id !== row.id && nameOf(other) === name)
    return { value: row.id, label: ambiguous ? name + ' · ' + readableDate(row.deceasedDate, 'short') + ' · ' + row.id : name }
  })
  return <>
    <p>Connect one profile to help clergy prepare. The names, date and request status stay unchanged.</p>
    <div className="rem-connect-pair">
      <div><small>Names from the family</small><strong>{request.names.join(' · ')}</strong></div>
      <div><small>{request.scheduleDate ? 'Confirmed date' : 'Requested date'}</small><strong>{readableDate(date, 'full')}</strong></div>
    </div>
    <Field kind="select" label="Departed member of this household" value={id} disabled={busy}
      onChange={event => choose(event.target.value)}
      options={[{ value: '', label: 'Choose a profile' }, ...options]}/>
    {person && <PlacementReview key={person.id} request={request} person={person} date={date}/>}
  </>
}

export default function ConnectMemorial({ request }: { request: ChmsRow }) {
  const { state, context, role } = useChms()
  if (role !== context.role || !['priest', 'administrator', 'secretary'].includes(role) ||
    !can(context, 'people.read') || !can(context, 'worship.read') ||
    state.tenantId !== context.tenantId || request.tenantId !== context.tenantId) return null

  const { people, households, worshipRequests } = state.collections
  const current = worshipRequests.find(row => row.tenantId === context.tenantId && row.id === request.id)
  if (current?.type !== 'memorial') return null
  if (current.departedPersonId || current.memorialReviewRequired) {
    const active = openMemorial(current.status)
    const archived = !active && memorialSubject(state,context)(current)
    return <Panel title="Remembrance" className="rem-connect">
      {active ? <LinkedMemorial key={current.id} request={current}/> : <>
        {archived && <Link href={'/remembrance/' + encodeURIComponent(archived.id)}>Remembrance for {nameOf(archived)} →</Link>}
        <p>This request is closed. Its original connection stays in parish history.</p>
      </>}
    </Panel>
  }
  if (!openMemorial(current.status)) return null
  const household = households.find(row => row.tenantId === context.tenantId && row.id === current.householdId && row.status === 'active')
  const family = people.filter(row => row.tenantId === context.tenantId && row.householdId === household?.id &&
    Array.isArray(household?.memberIds) && household.memberIds.includes(row.id))
  const applicant = family.find(row => row.id === current.personId)
  const date = dateOf(current.scheduleDate || current.requestedDate)
  const choices = applicant ? family.filter(row => {
    if (row.status !== 'deceased' || !eligibleApplicant(applicant, row)) return false
    const repose = dateOf(row.deceasedDate)
    return repose && repose <= DEMO_DATE && repose <= date
  }) : []
  return <Panel title="Remembrance" className="rem-connect">
    {current.history?.at(-1)?.decision === 'disconnect_memorial' &&
      <p role="status">Connection removed. Check the family’s request before choosing another profile.</p>}
    {!date || !Array.isArray(current.names) || !current.names.length ?
      <p>Verify the memorial names and service date before connecting a profile.</p> :
      !choices.length ? <p>No eligible profile in this household. Check that the applicant is a living adult and the departed person has a confirmed date of repose.</p> :
      <ProfilePicker key={[context.tenantId, role, context.actorId, current.id, state.revision].join('/')}
        request={current} choices={choices} date={date}/>}
  </Panel>
}
