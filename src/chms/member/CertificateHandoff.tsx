import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type MutableRefObject } from 'react'

import type { WelcomeForm } from './welcome-forms'
import type { ParishService } from '../worship/service-icons'

// One role lifetime and one navigation. No register key, grave location,
// form draft, URL parameter or history state crosses the route boundary.
export type RequestChoice = {kind:'intake'; form:'memorial' | 'baptism-wedding' | WelcomeForm} |
  {kind:'service'; service:ParishService}
type Start = RequestChoice | {kind:'certificate'; applicant:string} | {kind:'memorial'; name:string; date:string} | {kind:'records-question'}
const Handoff = createContext<MutableRefObject<Start | undefined> | null>(null)

export function ServiceHandoff({ children }: { children: ReactNode }) {
  const next = useRef<Start | undefined>(undefined)
  useEffect(() => {
    const clear = () => { next.current = undefined }
    window.addEventListener('omj:before-route', clear)
    window.addEventListener('popstate', clear)
    window.addEventListener('pagehide', clear)
    return () => {
      window.removeEventListener('omj:before-route', clear)
      window.removeEventListener('popstate', clear)
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  return <Handoff.Provider value={next}>{children}</Handoff.Provider>
}

function useTransfer() {
  const next = useContext(Handoff)
  // Called by go() only after any unsaved-work guards have accepted.
  return (start:Start) => {
    if (!next) return false
    next.current = start
    return true
  }
}
export function useRequestChoice() {
  const transfer = useTransfer()
  return (choice:RequestChoice) => transfer(choice)
}
export function useCertificateStart() {
  const transfer = useTransfer()
  return (applicant:string) => transfer({kind:'certificate',applicant})
}
export function useMemorialStart() {
  const transfer = useTransfer()
  return (name:string,date:string) => transfer({kind:'memorial',name,date})
}
// Deliberately no arguments. A general office question must never inherit
// the subject, kind, identifier or authority of the card it was opened from.
export function useRecordsQuestionStart() {
  const transfer = useTransfer()
  return () => transfer({kind:'records-question'})
}
export function useServiceStart() {
  const next = useContext(Handoff)
  const [initial] = useState(() => next?.current)
  useLayoutEffect(() => { if (next) next.current = undefined }, [next])
  return initial
}
