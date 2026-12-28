import { useEffect, useRef, useState } from 'react'
import { registrationSection, type PartyChoice } from './registration'

export function useRegistrationChoices(first: string) {
  const [choice, select] = useState<PartyChoice>(() => ({ primary: first, others: [] }))
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const [sending, sendingNow] = useState(false)
  const initial = useRef(first)
  const inFlight = useRef(false)
  const attempt = useRef({ signature: '', id: '' })
  const dirty = sending || !!error || choice.primary !== initial.current || choice.others.length > 0
  function reset() {
    initial.current = ''
    attempt.current = { signature: '', id: '' }
    select({ primary: '', others: [] })
    search('')
    fail('')
  }
  return { choice, select, query, search, error, fail, dirty, attempt, inFlight, sending, sendingNow, reset }
}

// EventDetails is keyed by actor and event. Keep the same selection and retry
// key across its tabs, without storing anything in the URL or browser storage.
export function useEventRegistration(first: string, eventId: string, enabled: boolean) {
  const draft = useRegistrationChoices(first)
  const { dirty, inFlight } = draft
  useEffect(() => {
    if (!enabled || !dirty) return
    const guard = (event: Event) => {
      if (event.defaultPrevented) return
      if (inFlight.current) { event.preventDefault(); return }
      const destination = (event as CustomEvent<{path?:string}>).detail?.path
      if (registrationSection(destination,eventId)) return
      if (!window.confirm('Discard the unsaved choices for this registration?')) event.preventDefault()
    }
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route',guard)
    window.addEventListener('beforeunload',unload)
    return () => {
      window.removeEventListener('omj:before-route',guard)
      window.removeEventListener('beforeunload',unload)
    }
  }, [enabled,dirty,eventId,inFlight])
  // A confirmed exit to the separate desk still renders this same event.
  // Clear the draft after navigation succeeds, never inside the vetoable guard.
  useEffect(() => {
    if (!enabled && dirty) draft.reset()
  }, [enabled,dirty])
  return draft
}
