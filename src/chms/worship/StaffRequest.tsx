import { useEffect, useMemo, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { ChmsError, DEMO_DATE } from '../core'
import { familyIndex, familyQuery } from '../family/welcome'
import { human } from '../home/day'
import { dayText } from '../modules/event-calendar'
import { currentRosterMember } from '../modules/member-scope'
import { memorialNames, REQUEST_TYPES } from '../modules/orthodox'
import { Button, Field, go, Link, nameOf, Notice, Panel } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import { focusTarget } from './RequestDraft'
import { serviceIcon } from './service-icons'
import './staff-request.css'

type Applicant = {id:string; home:string; name:string; family:string}
type Preview = {personId:string; expectedHouseholdId:string; type:string; requestedDate:string; names:string[]; notes:string}

// A staff member may be acting for any household. A role identity, the first
// search result and a previously opened person are never an applicant choice.
export default function StaffRequest() {
  const {state, context, busy, command, refresh} = useChms()
  const [query, search] = useState('')
  const [applicant, choose] = useState<Applicant>()
  const [type, service] = useState('')
  const [date, setDate] = useState('')
  const [names, setNames] = useState('')
  const [notes, setNotes] = useState('')
  const [preview, review] = useState<Preview>()
  const [error, problem] = useState('')
  const [saved, finish] = useState('')
  const [posting, post] = useState(false)
  const attempt = useRef({value:'',key:''})
  const heading = useRef<HTMLHeadingElement>(null)
  const editor = useRef<HTMLFormElement>(null)
  const roster = useMemo(() => {
    const homes = new Map(state.collections.households.filter(h => h.tenantId === context.tenantId).map(h => [h.id,h]))
    return state.collections.people.filter(p => p.tenantId === context.tenantId && !['deceased','transferred'].includes(p.status))
      .map(person => {
        const home = homes.get(person.householdId)
        const name = nameOf(person), family = nameOf(home)
        const eligible = currentRosterMember(person,home)
        const value = {id:person.id,home:person.householdId,name,family}
        const index = familyIndex([name,person.ecclesiasticalName,person.id,person.householdId,family])
        const label = name+' · '+family+' ('+person.id+')'+(eligible ? '' : ' · Unavailable for memorials and other requests')
        return {value,index,option:{value:person.id,label,disabled:!eligible}}
      }).sort((a,b) => a.option.label.localeCompare(b.option.label))
  },[state.collections.people,state.collections.households,context.tenantId])
  const matches = familyQuery(query)
  const options = roster.filter(row => matches(row.index)).map(row => row.option)
  const current = roster.find(row => row.value.id === applicant?.id && !row.option.disabled)?.value
  const changed = !!applicant && (!current || current.home !== applicant.home || current.name !== applicant.name || current.family !== applicant.family)
  const duplicate = current && type && date && state.collections.worshipRequests.find(row =>
    row.personId === current.id && row.type === type && row.requestedDate === date && !['rejected','cancelled','completed'].includes(row.status))
  const privateText = !!(names.trim() || notes.trim())
  useProtectDraft(!saved && !!(applicant || type || date || privateText), posting && !saved, 'Discard this unsaved parish request?')
  useEffect(() => { if (saved) go(saved) },[saved])
  useEffect(() => { if (preview) focusTarget(heading.current) },[preview])
  const resetPerson = () => {
    if (privateText && !window.confirm('Changing the applicant clears the names and notes so they cannot go to another household. Continue?')) return
    choose(undefined); search(''); setNames(''); setNotes(''); review(undefined); problem('')
    requestAnimationFrame(() => focusTarget(editor.current?.querySelector('input[type=search]')))
  }
  const check = () => {
    if (!applicant || !type || changed || busy || posting) return
    try {
      const list = memorialNames(names)
      if (type === 'memorial' && !list.length) throw new Error('Enter at least one name for the memorial.')
      problem('')
      review({personId:applicant.id,expectedHouseholdId:applicant.home,type,requestedDate:date,names:list,notes:notes.trim()})
    } catch (err) { problem(err instanceof Error ? err.message : 'Check the names.') }
  }
  const submit = async () => {
    if (!preview || changed || busy || posting || saved) return
    const value = JSON.stringify(preview)
    if (attempt.current.value !== value) attempt.current = {value,key:requestId()}
    problem(''); post(true)
    try {
      const response = await command('orthodox.submitRequest',preview,attempt.current.key)
      finish(response.record ? '/orthodox/'+encodeURIComponent(response.record.id) : '/orthodox')
    } catch (err) {
      problem(err instanceof Error ? err.message : 'Could not submit your request.')
      if (err instanceof ChmsError && err.status === 409) {
        try { await refresh() } catch { /* The page shows the connection status. */ }
      }
    } finally { post(false) }
  }
  const visibility = applicant && <div className="staff-audience">
    <div><ChmsIcon name="family"/><strong>{applicant.name}</strong><small>{applicant.id}</small></div>
    <p><b>{applicant.family}</b> and authorized parish staff can read the names and notes you submit.</p>
    <Button tone="quiet" disabled={busy || posting} onClick={resetPerson}>Change applicant</Button>
  </div>
  return <div className="staff-request">
    <Panel title={preview ? 'Review parish request' : 'Request a service for a household'}>
      {changed && <Notice tone="warning">The applicant or household changed. Choose the applicant again before submitting.</Notice>}
      {preview ? <>
        <h3 ref={heading} tabIndex={-1}><ChmsIcon name={serviceIcon(type)}/>{human(type)}</h3>
        {visibility}
        <dl>
          <dt>Requested date</dt><dd>{dayText(preview.requestedDate,{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</dd>
          {!!preview.names.length && <><dt>Names</dt><dd>{preview.names.join(', ')}</dd></>}
          {preview.notes && <><dt>Notes for the household and office</dt><dd>{preview.notes}</dd></>}
        </dl>
        <p>This submits a request for review. Only the priest can confirm a date.</p>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="staff-actions">
          <Button disabled={changed || busy || !!saved} busy={posting} onClick={() => void submit()}>Submit request for review</Button>
          <Button tone="secondary" disabled={busy || posting} onClick={() => {
            review(undefined);problem('')
            requestAnimationFrame(() => focusTarget(editor.current?.querySelector('select')))
          }}>Edit request</Button>
        </div>
      </> : <form autoComplete="off" ref={editor} onSubmit={event => { event.preventDefault();check() }}>
        {applicant ? visibility : <>
          <Field label="Find the applicant" type="search" placeholder="Name, household or ID" value={query}
            onChange={event => search(event.target.value)}/>
          <Field kind="select" label="Parish applicant" placeholder="Choose applicant" required options={options}
            value="" help={options.length ? 'Select a living member of a current household.' : 'No matches. Check the spelling or try a profile ID.'}
            onChange={event => {
              const person = roster.find(row => row.value.id === event.target.value && !row.option.disabled)
              if (person) { choose(person.value); requestAnimationFrame(() => focusTarget(editor.current?.querySelector('select'))) }
            }}/>
        </>}
        <div className="staff-type">
          <Field kind="select" label="Request type" required value={type} placeholder="Choose a service" options={REQUEST_TYPES.map(value => ({value,label:human(value)}))}
            onChange={event => service(event.target.value)}/>
          <Field type="date" label="Requested date" value={date} required min={DEMO_DATE} onChange={event => setDate(event.target.value)}/>
        </div>
        {duplicate && <Notice tone="warning">This applicant already has a similar request for that date. <Link href={'/orthodox/'+encodeURIComponent(duplicate.id)}>Check the open request</Link></Notice>}
        <Field label={type === 'memorial' ? 'Names to remember' : 'Preparation names'} kind="textarea"
          help={type === 'memorial' ? 'Enter the departed separately from the living applicant. Separate names with commas or new lines.' : 'Optional. Separate names with commas or new lines.'}
          disabled={!applicant || changed} required={type === 'memorial'} rows={2} value={names} onChange={event => setNames(event.target.value)}/>
        <Field label="Notes for the household and office" kind="textarea" rows={3} maxLength={2000} disabled={!applicant || changed}
          value={notes} onChange={event => setNotes(event.target.value)} help="Leave out private clergy notes, confession, pastoral care and register IDs."/>
        {error && <Notice tone="danger">{error}</Notice>}
        <div><Button type="submit" disabled={busy || !applicant || changed}>Review request</Button></div>
      </form>}
    </Panel>
    <aside>
      <Panel title="Preparing a memorial?">
        <p>When you know the departed person’s parish profile, start there to check the memorial date and grave location.</p>
        <Link href="/remembrance">Open Remembrance <span aria-hidden="true">→</span></Link>
      </Panel>
      <p>Fictional parish. Submitting creates a local request and an in-app notice. No appointment is booked. No email or text is sent.</p>
    </aside>
  </div>
}
