import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { go } from '../ui'
import type { SavedReview } from './saved-reviews'

type Destination = { requestId:string; linkId:string; desk:string }
const Navigation = createContext<MutableRefObject<Destination | undefined> | null>(null)

// One accepted navigation within the same worship workspace. Never put
// reference IDs into location, history or storage. This only moves focus.
export function ReviewNavigation({path,children}:{path:string;children:ReactNode}) {
  const next = useRef<Destination | undefined>(undefined)
  useLayoutEffect(() => { next.current = undefined },[path])
  return <Navigation.Provider value={next}>{children}</Navigation.Provider>
}

export function ReviewLink({target,back,children,label}:{
  target:Destination; back?:boolean; children:ReactNode; label?:string
}) {
  const next = useContext(Navigation)
  const href = back ? target.desk : '/orthodox/'+encodeURIComponent(target.requestId)
  return <a href={href} aria-label={label} onClick={event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    go(href,() => {
      if (next) next.current = target
      return true
    })
  }}>{children}</a>
}

export function useReviewArrival() {
  const next = useContext(Navigation)
  const [origin] = useState(() => next?.current)
  const item = useRef<HTMLElement | null>(null)
  const returning = ({link,request}:SavedReview) => link.id === origin?.linkId && request.id === origin.requestId
  useEffect(() => {
    if (!origin) return
    const frame = requestAnimationFrame(() => {
      if (!item.current?.isConnected) return
      item.current.querySelector<HTMLElement>('button, a')?.focus({preventScroll:true})
      // Keep both the person and record type above the action on small screens.
      item.current.scrollIntoView({block:'center'})
    })
    return () => cancelAnimationFrame(frame)
  },[origin])
  return { origin, returning, destination:(review:SavedReview) => returning(review) ?
    (node:HTMLElement | null) => { item.current = node } : undefined }
}
