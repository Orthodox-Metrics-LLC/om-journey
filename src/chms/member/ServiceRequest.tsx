import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { useServiceStart } from './CertificateHandoff'
import { ServicePath, serviceAudience } from './RequestPaths'
import { certificateApplicant } from '../heritage/certificate'
import { ChmsError, DEMO_DATE } from '../core'
import { comingSunday, human } from '../home/day'
import { dayText, shiftDay } from '../modules/event-calendar'
import { memorialNames, REQUEST_TYPES } from '../modules/orthodox'
import { portalRequestPayload, portalSummary } from '../modules/portal'
import { checkServices, finishService, interruptedService, matchesService, serviceAttempt, type ServiceAttempt } from './service-confirmation'
import { Button, Field, go, Link, nameOf, Notice, Panel } from '../ui'
import { type ParishService, serviceIcon } from '../worship/service-icons'
import './service-request.css'

const services: Record<ParishService, { action: string; guidance: string; example: string }> = {
  memorial: {
    action: 'Remember someone who has died',
    guidance: 'Choose a family member to make the request. List the departed separately, as you would like their names read.',
    example: 'An anniversary or another occasion…',
  },
  house_blessing: {
    action: 'Invite the priest to your home',
    guidance: 'Suggest a day for the visit. The parish can confirm the address and time with you separately.',
    example: 'Afternoons work best for us…',
  },
  catechumen: {
    action: 'Ask about entering the Orthodox Church',
    guidance: 'Choose a day for a first conversation about the faith or catechism classes.',
    example: 'I would like to learn about the next class…',
  },
  marriage_preparation: {
    action: 'Plan a first meeting about marriage',
    guidance: 'Suggest a day to meet the priest. Choosing a meeting date does not reserve a wedding.',
    example: 'We would like to discuss the first steps…',
  },
  baptism_preparation: {
    action: 'Ask about preparing for baptism',
    guidance: 'Suggest a day to discuss baptism with the priest. The parish arranges the service separately.',
    example: 'We have a question about sponsors…',
  },
  clergy_appointment: {
    action: 'Meet with a priest',
    guidance: 'Choose a day to meet. Office staff can read this request, so save private pastoral matters for the conversation.',
    example: 'I can meet before noon…',
  },
  certificate: {
    action: 'Ask the office for a church record',
    guidance: 'Choose who needs a certificate and when the office should follow up. This demo sends a request for review only. No certificate is issued.',
    example: 'A copy of a baptismal certificate…',
  },
}

function suggestedSundays(preferred?:string) {
  const next = comingSunday(preferred || DEMO_DATE)
  const prior = shiftDay(next,-7)
  return preferred && preferred !== next && prior >= DEMO_DATE ? [prior,next] : [next,shiftDay(next,7)]
}
const fullDate = (date: string) => dayText(date, { dateStyle: 'full' })
const familyRequest = (id: string) => '/my-parish/requests/family/' + encodeURIComponent(id)
type Review = { names: string[]; payload: ReturnType<typeof portalRequestPayload>; attempt: ServiceAttempt }

export default function ServiceRequest() {
  const { state, context, command, clearNotice, busy, checkWork, refresh } = useChms()
  const { family, requests } = portalSummary(state, context)
  const applicants = family.filter(row => !['deceased', 'transferred'].includes(row.status))
  const options = applicants.map(row => {
    const name = nameOf(row)
    const duplicate = applicants.some(person => person.id !== row.id && nameOf(person) === name)
    const detail = [row.id === context.personId ? 'You' : '',row.birthDate && 'Born ' + row.birthDate.slice(0,4)].filter(Boolean).join(' · ')
    const sameYear = applicants.some(other => other.id !== row.id && nameOf(other) === name && other.birthDate?.slice(0,4) === row.birthDate?.slice(0,4))
    const label = duplicate && sameYear ? detail + (detail ? ' · ' : '') + 'Family member ' + (family.indexOf(row)+1) : detail
    return {value:row.id,label:duplicate && label ? name + ' · ' + label : name}
  })
  const initial = useServiceStart()
  const start = initial?.kind === 'certificate' && certificateApplicant(state, context, initial.applicant) ? initial.applicant : ''
  const memorial = initial?.kind === 'memorial' ? initial : undefined
  const [originDate,suggest] = useState(memorial?.date)
  const [type, choose] = useState<ParishService | undefined>(start ? 'certificate' : memorial ? 'memorial' : initial?.kind === 'service' ? initial.service : undefined)
  const [personId, person] = useState(start || context.personId)
  const [date, changeDate] = useState(memorial?.date || '')
  const [names, changeNames] = useState(memorial?.name || '')
  const [notes, changeNotes] = useState('')
  const [review, preview] = useState<Review>()
  const [separate, acknowledge] = useState('')
  const [working, wait] = useState(false)
  const [error, problem] = useState('')
  const [switching, ask] = useState(false)
  const dirty = useRef(false)
  const submitting = useRef<AbortController | null>(null)
  const editor = useRef<HTMLDivElement>(null)
  const lastType = useRef<ParishService | undefined>(undefined)
  const editingReview = useRef(false)
  const applicant = options.find(row => row.value === personId)
  const existing = requests.find(row => date && row.type === type && personId === row.personId &&
    !['cancelled','completed','rejected'].includes(row.status) && (row.scheduleDate || row.requestedDate) === date)
  const retry = review?.attempt.retry
  const duplicate = review && requests.find(row =>
    !['cancelled','completed','rejected'].includes(row.status) && matchesService(row, context, review.payload))
  const blocked = !retry && !!duplicate && separate !== duplicate.id

  useEffect(() => {
    if (!type && !lastType.current) return
    const selector = !type ? '[data-service="' + lastType.current + '"]' : review ? 'h2' : editingReview.current ? 'form select' : '.mr-path'
    const target = editor.current?.querySelector<HTMLElement>(selector)
    lastType.current = type
    editingReview.current = !!review
    if (!target) return
    if (review) target.tabIndex = -1
    target.focus({preventScroll:true})
    const frame = requestAnimationFrame(() => editor.current?.scrollIntoView({block:'start'}))
    return () => cancelAnimationFrame(frame)
  }, [review, type])
  useEffect(() => () => {
    submitting.current?.abort()
    submitting.current = null
  }, [])
  useEffect(() => {
    const guard = (e:Event) => {
      const question = retry ? 'Leave this review? The parish may already have your request. Check Family requests before submitting again.'
        : 'Discard your unsaved service request?'
      if (submitting.current || (dirty.current && !window.confirm(question))) e.preventDefault()
    }
    const unload = (e:BeforeUnloadEvent) => { if (dirty.current) {e.preventDefault(); e.returnValue = true} }
    window.addEventListener('omj:before-route',guard)
    window.addEventListener('beforeunload',unload)
    return () => {
      window.removeEventListener('omj:before-route',guard)
      window.removeEventListener('beforeunload',unload)
    }
  },[retry])

  function reset() {
    dirty.current = false
    ask(false)
    problem('')
    person(context.personId)
    changeNames(''); changeNotes(''); changeDate(''); suggest(undefined)
    acknowledge('')
    choose(undefined)
  }

  function payloadFor(names:string[]) {
    return portalRequestPayload(state, context, { type, personId, requestedDate:date, names:names.join('\n'), notes })
  }

  async function submit() {
    if (!review || !type || !applicant || blocked || busy || submitting.current) return
    const controller = new AbortController()
    submitting.current = controller
    const active = () => submitting.current === controller
    const { attempt } = review
    let sent = false
    wait(true)
    try {
      problem('')
      const status = await checkServices(checkWork, controller)
      if (!active()) return
      if (status !== 'current') {
        acknowledge('')
        problem(status === 'changed' ? 'We refreshed your family requests. Check these details again before continuing.'
          : 'We couldn’t check your family requests. Reconnect and try again.')
        return
      }
      const payload = payloadFor(review.names)
      if (serviceAttempt(refresh, context, payload, attempt.key).digest !== attempt.digest) {
        problem('Your family details changed. Edit the request and review it again.')
        return
      }
      dirty.current = true
      interruptedService(refresh, attempt)
      sent = true
      const result = await command('orthodox.submitRequest',payload,attempt.key)
      if (!active()) return
      if (!result.record?.id || !matchesService(result.record, context, payload)) throw new Error()
      finishService(refresh, attempt)
      submitting.current = null
      wait(false)
      dirty.current = false
      clearNotice()
      go(familyRequest(result.record.id))
    } catch(reason) {
      if (!active()) return
      if (sent) clearNotice()
      if (sent && (!(reason instanceof ChmsError) || reason.status >= 500)) {
        await checkServices(checkWork, controller)
        if (active()) preview({ ...review, attempt: { ...attempt, retry: true } })
      } else {
        if (sent && !retry) finishService(refresh, attempt)
        if (reason instanceof ChmsError && [403, 409].includes(reason.status)) await checkServices(checkWork, controller)
        if (active()) problem(reason instanceof Error ? reason.message : 'Please check your request.')
      }
    } finally {
      if (active()) { submitting.current = null; wait(false) }
    }
  }

  if (!type) return <div ref={editor} className="mr-service-request">
    <Panel title="Request a service">
      <p>Choose a service or certificate. The parish reviews your request before a priest confirms a date.</p>
      <div className="service-choices">
        {REQUEST_TYPES.map(id => <div className="service-option" key={id}>
          <span className="service-mark"><ChmsIcon name={serviceIcon(id)}/></span>
          <div>
            <button type="button" data-service={id} onClick={() => choose(id)}
              aria-describedby={'purpose-' + id}><strong>{human(id)}</strong></button>
            <small id={'purpose-' + id}>{services[id].action}</small>
          </div>
          <ChmsIcon name="next"/>
        </div>)}
      </div>
    </Panel>
  </div>

  const service = services[type]
  return <div ref={editor} className="mr-service-request"><Panel title={review ? 'Review your request' : human(type)}
    action={!review && <Button tone="quiet" disabled={busy} onClick={() => dirty.current ? ask(true) : reset()}>Change service</Button>}>
    {review ? <div className="member-review">
      <h3>{human(type)}</h3>
      <p>{applicant?.label} · {fullDate(date)}</p>
      {retry && <Notice tone="warning" title="Confirmation interrupted">
        The parish may already have this request. Retry to confirm it without submitting it twice.
        {duplicate && <> <Link href={familyRequest(duplicate.id)}>View matching request</Link></>}
      </Notice>}
      {type === 'memorial' && <ul className="service-names" aria-label="Names to remember">
        {review.names.map(name => <li key={name}>{name}</li>)}
      </ul>}
      {notes.trim() && <p className="service-notes">{notes.trim()}</p>}
      {type === 'certificate' && !notes.trim() && <Notice>
        You haven’t specified a certificate. Edit to name it, such as a baptismal certificate, or submit a general request for the office to review.
      </Notice>}
      <p>{serviceAudience} Follow the review and reply here in My Parish.</p>
      {!applicant && <Notice tone="warning">Choose a current family applicant before you submit.</Notice>}
      {!retry && duplicate && <Notice tone="warning" title="Your family has a matching request">
        <Link href={familyRequest(duplicate.id)}>View existing request</Link>
        <label className="service-separate"><input type="checkbox" checked={!blocked} disabled={working || busy}
          onChange={e => acknowledge(e.target.checked ? duplicate.id : '')}/>I want to submit a separate request.</label>
      </Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="member-buttons">
        <Button busy={busy || working} disabled={!applicant || blocked} onClick={() => void submit()}>
          {retry ? 'Retry confirmation' : 'Submit parish request'}
        </Button>
        <Button tone="secondary" disabled={busy || working} onClick={() => { problem(''); preview(undefined); acknowledge('') }}>Edit request</Button>
      </div>
    </div> : <form className="chms-form" autoComplete="off" onChange={() => {dirty.current = true; problem('')}} onSubmit={e => {
      e.preventDefault()
      try {
        const listed = type === 'memorial' ? memorialNames(names) : []
        if (type === 'memorial' && !listed.length) throw new Error('Add at least one name to remember.')
        if (!applicant) throw new Error('Choose a current family applicant.')
        const payload = payloadFor(listed)
        problem(''); preview({ names: listed, payload, attempt: serviceAttempt(refresh, context, payload, requestId()) })
      } catch (reason) { problem(reason instanceof Error ? reason.message : 'Check the names before continuing.') }
    }}>
      <div className="service-guide" data-service={type}>
        <span className="service-mark"><ChmsIcon name={serviceIcon(type)}/></span>
        <p>{service.guidance}</p>
      </div>
      <ServicePath type={type}/>
      <div className="chms-form-grid">
        <Field label="Family applicant" required kind="select" value={applicant?.value ?? ''} onChange={e => person(e.target.value)}
          options={[{value:'',label:'Choose a family member'}, ...options]}/>
        <Field label="Preferred date" type="date" required min={DEMO_DATE} value={date} onChange={e => changeDate(e.target.value)}/>
        {type === 'memorial' && <>
          <div className="chms-field-wide service-sundays" role="group" aria-label="Suggest a Sunday">
            {suggestedSundays(originDate).map(day => <button type="button" key={day} aria-pressed={date === day}
              onClick={() => { dirty.current = true; changeDate(day); problem('') }}>
              {dayText(day,{weekday:'short',month:'short',day:'numeric',year:day.slice(0,4) === DEMO_DATE.slice(0,4) ? undefined : 'numeric'})}
            </button>)}
          </div>
          <Field className="chms-field-wide" label="Names to remember" kind="textarea" required value={names} maxLength={2000}
            onChange={e => changeNames(e.target.value)} help="One name per line. Identical names appear once in the review."/>
        </>}
        <Field label="Request details" kind="textarea" className="chms-field-wide" maxLength={2000} value={notes}
          placeholder={service.example} onChange={e => changeNotes(e.target.value)}
          help={type === 'certificate' ? 'Tell the office which certificate you need. Use fictional details and leave out record numbers.'
            : 'Use fictional details only. Leave out confidential pastoral information.'}/>
      </div>
      {existing && <Notice tone="warning">Your family already has a {human(type).toLowerCase()} request for this date. <Link href={familyRequest(existing.id)}>View existing request</Link></Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div><Button type="submit">Review request</Button></div>
    </form>}
    <ConfirmDialog open={switching} title="Change service?" description="Choosing a different service will clear this unsaved request."
      confirmLabel="Clear & choose another" cancelLabel="Keep editing" onConfirm={reset} onCancel={() => ask(false)}/>
  </Panel></div>
}
