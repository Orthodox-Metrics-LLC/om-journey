import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { dayText } from '../modules/event-calendar'
import { currentPerson, listedMember } from '../modules/member-scope'
import { human, isOffice, parishEventTime, personLabel, sundayPlan } from './day'

type Sheet = { revision:number; privateCopy:boolean }

// A checkbox is a preference for the next print, never permission to print
// the live workspace. Only the app action can open this single-use sheet.
export function useSundayPrint(path:string) {
  const { state, context, busy, checkWork } = useChms()
  const [details, includeDetails] = useState(false)
  const [message, explain] = useState('')
  const [checking, wait] = useState(false)
  const [sheet, prepare] = useState<Sheet | null>(null)
  const paper = useRef<HTMLDivElement>(null)
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    function reset() {
      pending.current?.abort()
      pending.current = null
      prepare(null)
      includeDetails(false)
      explain('')
      wait(false)
    }
    const discard = () => flushSync(reset)
    const hide = () => { if (document.hidden) discard() }
    reset()
    window.addEventListener('afterprint', discard)
    window.addEventListener('pagehide', discard)
    document.addEventListener('visibilitychange', hide)
    return () => {
      pending.current?.abort()
      pending.current = null
      window.removeEventListener('afterprint', discard)
      window.removeEventListener('pagehide', discard)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [path, context.actorId])

  async function print() {
    if (pending.current || busy || document.hidden) return
    const controller = new AbortController()
    pending.current = controller
    explain('')
    wait(true)
    const timer = window.setTimeout(() => controller.abort(), 15000)
    const changed = 'The plan changed. Review it and choose your print options again.'
    const current = () => pending.current === controller && !document.hidden && location.pathname === path &&
      !document.querySelector('dialog[open], body > .rem-print-only')
    try {
      const result = await checkWork(controller.signal)
      if (!current()) return
      if (controller.signal.aborted) throw new Error()
      if (result !== 'current') { explain(changed); return }
      // Native print can start before a queued React update paints. Commit
      // only the reviewed revision, without enabling a second print later.
      flushSync(() => prepare({revision:state.revision, privateCopy:details}))
      if (!current() || !paper.current?.hasAttribute('data-verified')) { explain(changed); return }
      window.print()
    } catch {
      if (current()) explain('We couldn’t verify and print this plan. Check your connection and try again.')
    } finally {
      window.clearTimeout(timer)
      if (pending.current === controller) {
        pending.current = null
        flushSync(() => { prepare(null); includeDetails(false); wait(false) })
      }
    }
  }
  return { details, includeDetails, message, checking, print, paper,
    sheet: sheet?.revision === state.revision && !busy ? sheet : null }
}

// No live links, notes, requested dates, contact details or visit lists
// belong in a paper handout or the link annotations in a saved PDF.
export function SundayPaper({day, privateCopy}:{day:string;privateCopy:boolean}) {
  const {state,context} = useChms()
  const {events,team,approved} = sundayPlan(state, context, day)
  const office = isOffice(context)
  const manager = can(context,'ministries.manage')
  const staff = office || manager || can(context,'events.manage')
  const local = (row:ChmsRow) => row.tenantId === context.tenantId
  const listed = events.filter(row => local(row) && (row.visibility === 'public' ||
    privateCopy && row.visibility === 'private' && (can(context,'events.manage') || row.personallyInvited === true)))
  const people = new Map(state.collections.people.filter(local).map(row => [row.id,row]))
  const services = privateCopy && office ? approved.filter(local) : []
  const shifts = privateCopy ? team.filter(row => local(row) &&
    (manager ? context.role !== 'ministry_leader' || row.ministryId === context.ministryId : row.personId === context.personId)) : []
  return <>
    <header><strong>{state.settings.parishName} · {privateCopy ? staff ? 'Staff copy' : 'Personal copy' : 'Public events'}</strong>
      <h2>{dayText(day,{dateStyle:'full'})}</h2>
      <p>Parish time · {state.settings.timezone.replaceAll('_',' ')}</p>
    </header>
    <h3>Order of the day</h3>
    {listed.map(event => {
      const time = parishEventTime(event,state.settings.timezone)
      return <p key={event.id}><strong>{event.title}</strong> {event.visibility === 'private' && '· Private'} · {human(event.type)} · {time.label}</p>
    })}
    {!listed.length && <p>No {privateCopy ? 'published' : 'public'} events for this Sunday.</p>}
    {services.length > 0 && <h3>Confirmed services</h3>}
    {services.map(row => {
      const person = people.get(row.personId)
      const home = state.collections.households.find(h => local(h) && h.id === row.householdId)
      const valid = home?.status === 'active' && currentPerson(person) && listedMember(person,home)
      return <p key={row.id}><strong>{human(row.type)}</strong> · {valid ? personLabel(person) : 'Review household with the parish office'}</p>
    })}
    {shifts.length > 0 && <h3>{manager ? 'Service team' : 'Your assignments'}</h3>}
    {shifts.map(row => {
      const person = people.get(row.personId)
      const roster = state.collections.volunteers.find(item => local(item) && item.id === row.volunteerId)
      const active = roster?.status === 'active' && roster.personId === row.personId && roster.ministryId === row.ministryId &&
        state.collections.ministries.some(group => local(group) && group.id === row.ministryId && group.status === 'active') &&
        (currentPerson(person) || !can(context,'people.read') && (!person || person.projection === 'directory'))
      const event = listed.find(item => item.id === row.eventId)
      return <p key={row.id}><strong>{row.roleLabel}</strong> · {event?.title || 'Recurring assignment'} · {active
        ? <>{personLabel(person) || 'Protected parish identity'} · {row.status === 'substitute_requested' ? 'Needs cover' : human(row.status)}</>
        : 'Review coverage with the ministry leader'}</p>
    })}
    <footer>Fictional parish data · As of {dayText(DEMO_DATE,{dateStyle:'medium'})}</footer>
  </>
}
