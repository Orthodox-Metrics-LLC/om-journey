import { useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { ReviewActivity, useRequestReview } from '../intake/ReviewActivity'
import { Button, Field, go, Link, nameOf, Notice, PageHeader, Panel, StatusBadge } from '../ui'
import { daysAfter, familyIndex, familyQuery, familySearch, possibleMatches, WELCOME_TASKS, type WelcomePlan } from './welcome'
import { useDirectoryPages } from './DirectoryPages'
import { displayDay, PlanFields } from './FollowUps'
import './family.css'

const statuses = ['Visitor', 'Catechumen', 'Active'].map(label => ({ label, value: label.toLowerCase() }))
const relations = { spouse: 'Spouse', child: 'Child', extended_family: 'Relative' }
const newPerson = () => ({ firstName: '', lastName: '', email: '', phone: '', birthDate: '', ecclesiasticalName: '', baptismalName: '', status: 'visitor' })
type Person = ReturnType<typeof newPerson>
type Member = Person & { key: string; kind: keyof typeof relations }
const fullName = (entry: Person) => [entry.firstName, entry.lastName].join(' ').trim()
const canWelcome = (person: ChmsRow) => statuses.some(option => option.value === person.status)

export function Monogram({ firstName, lastName, photo }: { firstName: string; lastName: string; photo?: string }) {
  if (photo) return <img aria-hidden="true" alt="" src={photo} className="family-monogram" />
  const initials = ((firstName?.trim()[0] ?? '') + (lastName?.trim()[0] ?? '')).toLocaleUpperCase()
  return <span aria-hidden="true" className="family-monogram" data-shade={(initials.charCodeAt(0) || 0) % 4}>{initials || '·'}</span>
}

function PersonFields({ entry, update, primary = false }: { entry: Person; update: (changes: Partial<Person>) => void; primary?: boolean }) {
  const fields = (key: keyof Person, label: string, type = 'text', required = false) => <Field
    label={label} type={type} required={required} value={entry[key]} max={type === 'date' ? DEMO_DATE : undefined}
    onChange={event => update({ [key]: event.target.value })} />
  const contact = <>{fields('email', 'Email', 'email')}{fields('phone', 'Phone', 'tel')}</>
  return <>
    <div className="welcome-grid">
      {fields('firstName', 'First name', 'text', true)}
      {fields('lastName', 'Last name', 'text', true)}
      {primary && contact}
      {fields('birthDate', 'Birth date', 'date')}
      <Field label="Membership status" kind="select" options={statuses} value={entry.status} onChange={e => update({ status: e.target.value })} />
    </div>
    <details>
      <summary>{primary ? 'Orthodox names' : 'Contact details & Orthodox names'}</summary>
      <div className="welcome-grid">
        {!primary && contact}
        {fields('ecclesiasticalName', 'Ecclesiastical name')}
        {fields('baptismalName', 'Baptismal name')}
      </div>
    </details>
  </>
}

function ExistingContact({ person, pick, reason }: { person: ChmsRow; pick?: () => void; reason?: string }) {
  const { state } = useChms()
  const household = state.collections.households.find(h => h.id === person.householdId)
  return <div className="welcome-row welcome-contact">
    <Monogram firstName={person.firstName} lastName={person.lastName} photo={person.photoDataUrl} />
    <div>
      <strong>{nameOf(person)}</strong>
      <p>{[household?.name, person.email || person.phone].filter(Boolean).join(' · ')}</p>
      {reason && <p>{reason}</p>}
    </div>
    {pick && canWelcome(person) && household?.status === 'active'
      ? <Button tone="secondary" size="sm" onClick={pick}>Use household</Button>
      : <StatusBadge value={person.status} />}
  </div>
}

function RequestComparison({ request, person }: { request: ChmsRow; person: ChmsRow }) {
  const fields = [['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email'], ['address', 'Address'], ['birthDate', 'Birth date']]
  const different = fields.filter(([key]) => request.data[key] && familySearch(request.data[key]) !== familySearch(person[key]))
  return <div className="welcome-comparison">
    <strong>{different.length ? 'Details to check' : 'No differences in the supplied profile fields'}</strong>
    {different.map(([key, label]) => <div key={key}>
      <span>{label}</span>
      <span>On file · {person[key] || 'None'}</span>
      <span>Submitted · {String(request.data[key])}</span>
    </div>)}
    {request.data.notes && <p>{String(request.data.notes)}</p>}
    <p>Registration keeps the existing profile and consent choices. Review any changes separately in the profile.</p>
  </div>
}

type EventArrival = { title: string; returnTo: string; onSelect: (personId: string) => void }

export default function FamilyWelcome({ path, arrival }: { path: string; arrival?: EventArrival }) {
  const { state, context, command, busy, clearNotice } = useChms()
  const { people, households, submissions, relationships } = state.collections
  const route = path.split('/')
  const intake = route[3] === 'request' ? submissions.find(r => r.id === route[4] && r.formType === 'new-member') : undefined
  // If another reviewer completes an open registration, keep this draft
  // available to read in this editor. Never turn it into an unlinked save.
  const openedApproved = useRef(intake?.status === 'approved')
  const request = openedApproved.current ? intake : undefined
  const checkpoint = useRequestReview(request)
  const reviewRequired = checkpoint.blocked || !!request && request.status !== 'approved'
  const fixedId = request?.personId ?? (route[3] === 'person' ? route[4] : '')
  const [selectedId, select] = useState<string>(fixedId)
  const [search, setSearch] = useState('')
  const [finding, setFinding] = useState(false)
  const [proposedId, propose] = useState<string | null>(null)
  const editor = useRef<HTMLDivElement>(null)
  const [primary, setPrimary] = useState(newPerson)
  const [householdName, setName] = useState<string | null>(null)
  const [address, setAddress] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [plan, setPlan] = useState<WelcomePlan>({ title: WELCOME_TASKS[0], assigneeRole: 'secretary', dueDate: daysAfter(DEMO_DATE, 1) })
  const [schedule, setSchedule] = useState(!arrival)
  const [reviewed, setReviewed] = useState(false)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const draft = useRef({ dirty: false, submitting: false, key: '', signature: '' })
  const current = selectedId ? people.find(p => p.id === selectedId) : undefined
  const household = current && households.find(h => h.id === current.householdId)
  const existingMembers = current ? people.filter(p => p.householdId === current.householdId) : []
  const name = householdName ?? (primary.lastName.trim() ? primary.lastName.trim() + ' household' : '')
  const contact = current || primary
  const newFamily = !selectedId
  const canAdd = !finding && (newFamily || Boolean(current))
  const scheduled = schedule && household?.welcomeTask?.status !== 'open'
  const lookup = useMemo(() => {
    if (!finding || !can(context, 'people.manage')) return []
    const homes = new Map(households.map(h => [h.id, h.name]))
    return people.map(person => ({ person, index: familyIndex([
      nameOf(person), person.email, person.phone, homes.get(person.householdId),
    ]) }))
  }, [context, finding, households, people])
  const match = familyQuery(search)
  const ready = familySearch(search).length >= 2
  const results = ready ? lookup.filter(entry => match(entry.index)) : []
  const page = useDirectoryPages('Matches', results.length, search)
  const proposed = proposedId ? people.find(person => person.id === proposedId) : undefined
  const proposedHousehold = proposed && households.find(home => home.id === proposed.householdId)
  const spouse = members.some(m => m.kind === 'spouse') || current && relationships.some(row => row.status === 'active' && row.kind === 'spouse' && [row.fromPersonId, row.toPersonId].includes(current.id))
  const matches = useMemo(() => (newFamily ? [primary, ...members] : members).flatMap(entry =>
    possibleMatches(people, entry).map(match => ({ ...match, entry }))), [people, newFamily, primary, members])
  const matchIds = [...new Set(matches.map(m => m.person.id))]
  useEffect(() => {
    const leave = (event: Event) => {
      if (draft.current.submitting || (draft.current.dirty && !window.confirm('Discard this unsaved family registration?'))) event.preventDefault()
    }
    const unload = (event: BeforeUnloadEvent) => {
      if (draft.current.dirty || draft.current.submitting) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => { window.removeEventListener('omj:before-route', leave); window.removeEventListener('beforeunload', unload) }
  }, [])
  if (!can(context, 'people.manage')) return <Notice tone="warning">Family registration is available to parish staff. <Link href="/forms">Open forms and requests</Link></Notice>
  if ((route[3] && (!fixedId || !current || !canWelcome(current) || !household || route[5])) || (request && request.householdId !== household?.id)) {
    return <Notice tone="warning">This registration is no longer available. <Link href="/people">Return to the directory</Link></Notice>
  }

  function changed() {
    draft.current.dirty = true
    setError('')
    setReviewed(false)
  }
  // Looking up another contact does not change the current draft. In particular,
  // never silently attach the relatives already entered to a different person.
  function showLookup() {
    setFinding(true)
    requestAnimationFrame(() => editor.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus())
  }
  function setContact(id: string) {
    if (id !== selectedId) {
      changed()
      select(id)
    }
    propose(null)
    setFinding(false)
    setSearch('')
    requestAnimationFrame(() => editor.current?.querySelector<HTMLElement>('.welcome-contact + button, input')?.focus())
  }
  function choose(id: string) {
    if (members.length && id !== selectedId) propose(id)
    else setContact(id)
  }
  function add(kind: Member['kind']) {
    changed()
    const key = requestId()
    setMembers(previous => [...previous, { ...newPerson(), key, kind, lastName: contact.lastName }])
    requestAnimationFrame(() => document.getElementById('member-' + key)?.querySelector('input')?.focus())
  }
  async function submit() {
    if (busy || reviewRequired || draft.current.submitting || !canAdd || (matchIds.length && !reviewed)) return
    if (arrival && current && !scheduled && !members.length) {
      draft.current.dirty = false
      arrival.onSelect(current.id)
      return
    }
    const shared = {
      members: members.map(({ key, ...entry }) => entry),
      reviewedMatchIds: matchIds,
      ...(scheduled ? { welcomeTask: plan } : {}),
    }
    const action = current ? 'people.welcomeHousehold' : 'people.createFamily'
    const payload = current
      ? { ...shared, personId: current.id, householdId: current.householdId, ...(request ? {
        submissionId: request.id, completionNotes: notes, expectedHistoryLength: checkpoint.expectedHistoryLength,
      } : {}) }
      : { ...shared, ...primary, address, householdName: name }
    // Retry a dropped response with the original command ID. Edits get their own request.
    const signature = JSON.stringify({ action, payload })
    if (draft.current.signature !== signature) draft.current = { dirty: true, submitting: false, signature, key: requestId() }
    draft.current.submitting = true
    try {
      const result = await command(action, payload, draft.current.key)
      draft.current.dirty = false
      draft.current.submitting = false
      if (arrival && result.record) {
        clearNotice()
        arrival.onSelect(result.record.id)
        return
      }
      go(result.record ? `/people/${result.record.id}` : '/people')
    } catch (reason) {
      draft.current.submitting = false
      if (request && checkpoint.conflict(reason)) return
      setError(reason instanceof Error ? reason.message : 'Registration failed. Check the form and try again.')
    }
  }
  const profileCount = members.length + Number(newFamily)
  const canSave = canAdd && (arrival || newFamily || members.length > 0 || scheduled || Boolean(request)) && (!matchIds.length || reviewed)
  return <div className="family-welcome">
    <PageHeader title={request ? 'Review the household' : 'Welcome a family'}
      breadcrumb={arrival ? <Link href={arrival.returnTo}>← Register a walk-in</Link> : <nav className="chms-breadcrumb" aria-label="Registration"><Link href="/people">People & Households</Link><span aria-hidden="true">/</span>{request ? <Link href={`/forms/${request.id}`}>Family request</Link> : 'Family registration'}</nav>}
      subtitle={arrival ? `For ${arrival.title} · Save the household here, then choose who is attending.` : request ? 'Confirm the family on this approved request before closing it.' : 'Start with one person. You can add relatives and plan a first visit in the same step.'} />
    <form autoComplete="off" onSubmit={e => { e.preventDefault(); void submit() }}>
      <fieldset disabled={busy || reviewRequired} className="welcome-layout">
        <div ref={editor}>
          <Panel title="Household contact" action={!fixedId && <div className="welcome-days" role="group" aria-label="Registration type">
            <button type="button" aria-pressed={newFamily && !finding} onClick={() => choose('')}>New household</button>
            <button type="button" aria-pressed={!newFamily || finding} onClick={showLookup}>Find existing</button>
          </div>}>
            {finding ? <>
              <Field label="Find a person or household" type="search" placeholder="Name, email, phone or household" value={search} onChange={e => setSearch(e.target.value)} />
              {(current || members.length > 0 || fullName(primary)) && <Button tone="quiet" size="sm" onClick={() => setContact(selectedId)}>Return to draft</Button>}
              {results.length ? page.controls : <p role="status">{ready ? 'No matches. Try another name, email or phone.' : 'Type two characters to start.'}</p>}
              {results.slice(page.start, page.end).map(({ person }) => <ExistingContact key={person.id} person={person} pick={() => choose(person.id)} />)}
              {page.footer}
            </> : newFamily ? <>
              <PersonFields entry={primary} update={fields => { changed(); setPrimary({ ...primary, ...fields }) }} primary />
              <div className="welcome-grid">
                <Field label="Household name" required value={name} onChange={e => { changed(); setName(e.target.value) }} />
                <Field label="Postal address" value={address} onChange={e => { changed(); setAddress(e.target.value) }} />
              </div>
            </> : current ? <>
              <ExistingContact person={current} />
              {!fixedId && <Button tone="quiet" size="sm" onClick={showLookup}>Choose someone else</Button>}
              {request && <RequestComparison request={request} person={current} />}
            </> : <Notice tone="warning">This contact is no longer available. Choose another household.</Notice>}
          </Panel>
          {canAdd && <Panel title="Family members" action={<span className="chms-count">{members.length} to add</span>}>
            {existingMembers.length > 1 && <p>Already in this household · {existingMembers.filter(m => m.id !== selectedId).map(nameOf).join(', ')}</p>}
            {!members.length && <p>Each relationship starts with {contact.firstName.trim() || 'the contact above'}. You can add relatives later, too.</p>}
            {members.map((entry, index) => <fieldset id={'member-' + entry.key} key={entry.key} className="welcome-member">
              <legend>{relations[entry.kind]} of {contact.firstName || 'the household contact'}</legend>
              <PersonFields entry={entry} update={fields => { changed(); setMembers(members.map(m => m.key === entry.key ? { ...m, ...fields } : m)) }} />
              <Button tone="quiet" size="sm" onClick={() => { changed(); setMembers(members.filter(m => m.key !== entry.key)) }}>Remove member {index + 1}</Button>
            </fieldset>)}
            <div className="welcome-buttons">{(Object.keys(relations) as Member['kind'][]).map(kind => <Button key={kind} size="sm" tone="secondary"
              disabled={members.length >= 20 || (kind === 'spouse' && Boolean(spouse))} onClick={() => add(kind)}>
              <span aria-hidden="true">+ </span>Add {relations[kind].toLowerCase()}
            </Button>)}</div>
          </Panel>}
          {request && <Panel title="Reply to the family">
            <Field kind="textarea" label="Completion notes" required value={notes} help="The requester will see this note in their request history." onChange={e => { draft.current.dirty = true; setNotes(e.target.value) }} />
          </Panel>}
        </div>
        {canAdd && <div className="welcome-aside">
          <Panel className="welcome-summary">
            <span className="family-eyebrow">{newFamily ? 'New household' : 'Existing household'}</span>
            <h2>{household?.name || name || 'Your family preview'}</h2>
            <div className="welcome-roster">
              {[contact, ...members].map((entry, index) => <div className="welcome-row" key={index}>
                <Monogram firstName={entry.firstName} lastName={entry.lastName} photo={'photoDataUrl' in entry ? entry.photoDataUrl : undefined} />
                <div><strong>{[entry.firstName, entry.lastName].join(' ').trim() || 'Add a name'}</strong>
                  <p>{index ? relations[members[index - 1].kind] : 'Household contact'}</p></div>
              </div>)}
            </div>
            {matches.length > 0 && !reviewed && <button type="button" className="welcome-find-matches" onClick={() => {
              const panel = document.querySelector<HTMLElement>('.welcome-matches')
              panel?.scrollIntoView({ block: 'start' })
              panel?.querySelector<HTMLElement>('button, input')?.focus()
            }}>Review {matchIds.length} possible {matchIds.length === 1 ? 'match' : 'matches'} ↓</button>}
            <p className="welcome-private">New profiles are visible to parish staff and hidden from the parish directory. The treasurer can see contact details for adults with a recorded birth date and for linked donors. No account is created or message sent.</p>
          </Panel>
          <Panel title="First follow-up">
            {household?.welcomeTask?.status === 'open'
              ? <p>{household.welcomeTask.title} · {displayDay(household.welcomeTask.dueDate)}. You can change this on the profile.</p>
              : <>
                <label className="welcome-check"><input type="checkbox" checked={schedule} onChange={event => { draft.current.dirty = true; setSchedule(event.target.checked) }} />Add a staff reminder</label>
                {schedule && <PlanFields plan={plan} change={next => { draft.current.dirty = true; setPlan(next) }} />}
              </>}
          </Panel>
        </div>}
      </fieldset>
      {!finding && matches.length > 0 && <Panel title="Possible matches" className="welcome-matches">
        <p>Check the directory before creating another record. Using a household keeps the existing contact details.</p>
        {matches.map(({ person, by, entry }, index) => <ExistingContact key={index} person={person} reason={`Shared ${by.join(', ')} with ${fullName(entry) || 'the new contact'}`}
          pick={entry === primary ? () => choose(person.id) : undefined} />)}
        <label className="welcome-check"><input type="checkbox" checked={reviewed} disabled={busy} onChange={event => setReviewed(event.target.checked)} />I reviewed the matches. These are different people.</label>
      </Panel>}
      {error && <Notice tone="danger">{error}</Notice>}
      {request && <ReviewActivity review={checkpoint} onAccept={() => {
        requestAnimationFrame(() => editor.current?.querySelector('textarea')?.focus())
      }}/>}
      {canAdd && <div className="welcome-submit">
        <span aria-live="polite">{matches.length && !reviewed ? 'Review possible matches above' : !canSave ? 'Add a member or a follow-up to continue' : `${profileCount} new ${profileCount === 1 ? 'profile' : 'profiles'} · ${scheduled ? '1 staff reminder' : 'No new reminder'}`}</span>
        <Button tone="quiet" disabled={busy} onClick={() => go(arrival?.returnTo ?? (request ? `/forms/${request.id}` : '/people'))}>Cancel</Button>
        <Button type="submit" busy={busy} disabled={!canSave || reviewRequired}>{arrival
          ? profileCount || scheduled ? 'Save & choose attendees' : 'Choose attendees'
          : request ? 'Link household & complete' : newFamily ? 'Register family' : 'Update household'}</Button>
      </div>}
    </form>
    {proposedId !== null && <ConfirmDialog open title="Review family relationships"
      description="Check the contact and each relationship before changing this draft. Nothing will be saved yet."
      className="welcome-change" intent="primary" confirmLabel="Use this contact" cancelLabel="Keep current draft"
      confirmDisabled={Boolean(proposedId) && (!proposed || !canWelcome(proposed) || proposedHousehold?.status !== 'active')}
      onCancel={() => setContact(selectedId)} onConfirm={() => setContact(proposedId)}>
      <strong>{proposedId ? (proposed && nameOf(proposed)) || 'Contact unavailable' : fullName(primary) || 'New household contact'}</strong>
      <p>{proposedId ? proposedHousehold?.name : name || 'New household'}</p>
      <ul>{members.map(member => <li key={member.key}>{relations[member.kind]} · {fullName(member) || 'Name pending'}</li>)}</ul>
    </ConfirmDialog>}
  </div>
}
