import { useEffect, useId, useRef, useState } from 'react'
import { type ChmsApi, useChms } from '../api'
import type { ChmsContext } from '../core'
import type { Category } from './day'

type View = { active: Category | null; expanded: boolean; chosen: string }
type Visit = { index:number; scope: string; view: View; link?: string; ordinal: number; action?: string }

// The history entry only receives an opaque key. Keep links in this tab's
// memory, scoped to the signed-in person, and never cache a task or event.
const sessions = new WeakMap<ChmsApi['refresh'], Map<string, Visit>>()
const visitLog = (refresh:ChmsApi['refresh']) => {
  let visits = sessions.get(refresh)
  if (!visits) sessions.set(refresh,visits = new Map())
  return visits
}
const empty: View = { active: null, expanded: false, chosen: '' }

export function parishScope(context: ChmsContext) {
  return JSON.stringify([context.tenantId, context.actorId, context.personId, context.role])
}

// Only a direct trip from this role's home list can traverse back to it.
// A copied address, new session or intervening queue keeps its own way back.
export function useParishBack() {
  const {context,refresh} = useChms()
  const entry = sessions.get(refresh)?.get(window.history.state?.omjParishSource)
  if (!entry || entry.scope !== parishScope(context) || entry.link !== window.location.pathname ||
      entry.index + 1 !== window.history.state?.omjRouteIndex) return
  return () => window.history.back()
}

export function useParishReturn(context: ChmsContext) {
  const { refresh } = useChms()
  const visits = visitLog(refresh)
  const root = useRef<HTMLDivElement>(null)
  const key = useId()
  const scope = parishScope(context)
  const [previous] = useState(() => {
    if (typeof window === 'undefined') return undefined
    const entry = visits.get(window.history.state?.omjParishView)
    return entry?.scope === scope ? entry : undefined
  })
  const [view, setView] = useState(previous?.view ?? empty)
  const update = (change: Partial<View>) => setView(current => ({ ...current, ...change }))

  useEffect(() => {
    let source: Visit | undefined
    let clicked: HTMLAnchorElement | null = null
    const rootNode = root.current
    const rememberClick = (event:MouseEvent) => {
      // Pointer-activated links do not gain focus in every browser.
      clicked = event.target instanceof Element ? event.target.closest('a[href]') : null
      queueMicrotask(() => { clicked = null })
    }
    const save = (event:Event) => {
      // A popstate notification already points at the destination entry.
      if (window.location.pathname !== '/parish' || !root.current) return
      const focused = document.activeElement
      const target = clicked ?? (focused instanceof HTMLElement && root.current.contains(focused) ? focused : null)
      const link = target?.getAttribute('href') ?? undefined
      const links = Array.from(root.current.querySelectorAll('a[href]')).filter(node => node.getAttribute('href') === link)
      const visit = { scope, view, link, ordinal: target ? links.indexOf(target) : -1, action: target?.dataset.parishAction,
        index:window.history.state?.omjRouteIndex }
      visits.set(key,visit)
      source = link && link === (event as CustomEvent).detail?.path ? visit : undefined
      if (visits.size > 20) visits.delete(visits.keys().next().value!)
      window.history.replaceState({ ...window.history.state, omjParishView: key }, '')
    }
    const mark = () => {
      if (source?.link === window.location.pathname && source.index + 1 === window.history.state?.omjRouteIndex) {
        window.history.replaceState({ ...window.history.state, omjParishSource:key }, '')
      }
      source = undefined
    }
    rootNode?.addEventListener('click',rememberClick,true)
    window.addEventListener('omj:before-route', save)
    window.addEventListener('omj:route-pushed',mark,true)
    return () => {
      rootNode?.removeEventListener('click',rememberClick,true)
      window.removeEventListener('omj:before-route', save)
      window.removeEventListener('omj:route-pushed',mark,true)
    }
  }, [key, scope, view, visits])

  useEffect(() => {
    if (!previous || previous.scope !== scope || (!previous.link && !previous.action)) return
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (!root.current || (active !== document.body && active?.id !== 'journey-workspace')) return
      const links = Array.from(root.current.querySelectorAll<HTMLAnchorElement>('a[href]'))
        .filter(node => node.getAttribute('href') === previous.link)
      const action = Array.from(root.current.querySelectorAll<HTMLButtonElement>('[data-parish-action]'))
        .find(node => node.dataset.parishAction === previous.action)
      const target = links[previous.ordinal] ?? links[0] ?? action ?? root.current.querySelector<HTMLElement>('[aria-pressed="true"]')
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [previous, scope])

  return { root, view, update }
}
