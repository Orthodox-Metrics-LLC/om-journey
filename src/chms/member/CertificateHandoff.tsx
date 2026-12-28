import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type MutableRefObject } from 'react'

// One role lifetime, one navigation. Only the applicant crosses the route
// boundary. No source key, form draft, URL parameter or history state.
const Applicant = createContext<MutableRefObject<string> | null>(null)

export function CertificateHandoff({ children }: { children: ReactNode }) {
  const next = useRef('')
  useEffect(() => {
    const clear = () => { next.current = '' }
    window.addEventListener('omj:before-route', clear)
    window.addEventListener('popstate', clear)
    window.addEventListener('pagehide', clear)
    return () => {
      window.removeEventListener('omj:before-route', clear)
      window.removeEventListener('popstate', clear)
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  return <Applicant.Provider value={next}>{children}</Applicant.Provider>
}

export function useCertificateStart() {
  const next = useContext(Applicant)
  // Called by go() only after any unsaved-work guards have accepted.
  return (personId: string) => {
    if (!next) return false
    next.current = personId
    return true
  }
}

export function useCertificateApplicant() {
  const next = useContext(Applicant)
  const [initial] = useState(() => next?.current)
  useLayoutEffect(() => { if (next) next.current = '' }, [next])
  return initial
}
