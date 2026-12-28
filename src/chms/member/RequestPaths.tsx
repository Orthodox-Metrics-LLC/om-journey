import { useEffect, useRef, type ReactNode } from 'react'
import { useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { go } from '../ui'
import type { ParishService } from '../worship/service-icons'
import { useRequestChoice, type RequestChoice } from './CertificateHandoff'
import './request-paths.css'

export const serviceAudience = 'Your household, the parish secretary, administrator and priest can read this request.'
type FormType = Extract<RequestChoice,{kind:'intake'}>['form']
export const isPreparation = (form:ChmsRow) => form.type === 'memorial' || form.type === 'baptism-wedding'
export function preparationTitle(form:ChmsRow) {
  if (form.id === 'form-memorial' && form.title === 'Memorial request') return 'Private memorial details'
  if (form.id === 'form-baptism-wedding' && form.title === 'Baptism / wedding preparation') return 'Private baptism or wedding details'
}

// Prefer the named parish template, never guess at a custom form or an
// unpublished version. Respect the current projection at both ends.
export function preparationForm(forms:ChmsRow[], type:FormType) {
  return forms.find(form => form.id === 'form-'+type && form.type === type && form.isPublic === true && form.status === 'published')
}

// Existing demos describe these two templates as clergy-only. Administrators
// can also review them. Preserve any parish-authored form description.
export function stockDescription(form:ChmsRow) {
  return form.id === 'form-memorial' && form.description === 'Private request for clergy review and liturgical scheduling.' ||
    form.id === 'form-baptism-wedding' && form.description === 'Private clergy intake only. Sacramental decisions remain with clergy.'
}

function SwitchPath({choice,children}:{choice:RequestChoice;children:ReactNode}) {
  const start = useRequestChoice()
  const path = '/my-parish/requests/' + (choice.kind === 'service' ? 'service' : 'forms')
  return <a href={path} onClick={event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // Never copy a draft across audiences. go checks both editors' existing
    // discard and pending-submit guards before recording the public choice.
    go(path,() => start(choice))
  }}>{children} <span aria-hidden="true">→</span></a>
}

export function ServicePath({type}:{type:ParishService}) {
  const {state} = useChms()
  const form = type === 'memorial' ? 'memorial' : type === 'marriage_preparation' || type === 'baptism_preparation' ? 'baptism-wedding' : undefined
  return <div className="mr-path" tabIndex={-1} role="group" aria-label="Shared request" aria-describedby="service-audience">
    <p id="service-audience">{serviceAudience} Only the priest can confirm a date.</p>
    {form && preparationForm(state.collections.forms,form) && <SwitchPath choice={{kind:'intake',form}}>
      {form === 'memorial' ? 'Private memorial form' : 'Private preparation form'}
    </SwitchPath>}
  </div>
}

export function IntakePath({form,fromService}:{form:ChmsRow;fromService:boolean}) {
  const {context} = useChms()
  const memorial = form.type === 'memorial'
  const guidance = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!fromService) return
    const frame = requestAnimationFrame(() => {
      guidance.current?.focus({preventScroll:true})
      guidance.current?.scrollIntoView({block:'start'})
    })
    return () => cancelAnimationFrame(frame)
  },[fromService])
  return <div className="mr-path" ref={guidance} role="group" tabIndex={-1} aria-label="Private preparation form" aria-describedby="form-audience">
    <h3>{preparationTitle(form) || 'Private preparation form'}</h3>
    <p id="form-audience" aria-live="polite">Only you, the priest and parish administrators can read these answers.
      {' '}Follow the review in My Parish. This form does not book a date.</p>
    {can(context,'worship.read') && <div className="mr-switches">
      {memorial ? <SwitchPath choice={{kind:'service',service:'memorial'}}>Request a memorial date</SwitchPath> : <>
        <SwitchPath choice={{kind:'service',service:'baptism_preparation'}}>Meet about baptism</SwitchPath>
        <SwitchPath choice={{kind:'service',service:'marriage_preparation'}}>Meet about marriage</SwitchPath>
      </>}
    </div>}
  </div>
}
