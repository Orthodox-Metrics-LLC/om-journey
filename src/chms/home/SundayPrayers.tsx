import { useLayoutEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import type { ChmsState } from '../core'
import { dayText } from '../modules/event-calendar'
import { Button, Link } from '../ui'
import { watchAccess } from '../useAccessRefresh'
import PrayerOrnament from '../worship/PrayerOrnament'
import { sundayCommemorations, type PrayerList } from './commemorations'
import './sunday-prayers.css'

type Review = { day:string; state:ChmsState; list:PrayerList }
const unavailable = 'Couldn’t check the latest requests. Reconnect and try again.'
const changed = 'The requests may have changed. Review the latest list before printing.'

export function useSundayPrayers(day:string) {
  const {state,context,checkWork,busy} = useChms()
  const [review,show] = useState<Review>()
  const [message,explain] = useState('')
  const [loading,wait] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const priest = context.role === 'priest'
  const list = priest && review?.state === state && review.day === day ? review.list : undefined
  function hide(reason = '') {
    pending.current?.abort()
    pending.current = null
    show(undefined)
    wait(false)
    explain(reason)
  }
  useLayoutEffect(() => {
    hide()
    return () => { pending.current?.abort(); pending.current = null }
  },[day,priest])
  useLayoutEffect(() => {
    if (review && !list) hide(changed)
  },[review,list])
  useLayoutEffect(() => {
    if (!list && !loading) return
    const cover = () => hide('Names hidden. Open the list again to check current requests.')
    const stop = watchAccess('person',cover)
    window.addEventListener('pagehide',cover)
    window.addEventListener('offline',cover)
    return () => {
      stop()
      window.removeEventListener('pagehide',cover)
      window.removeEventListener('offline',cover)
    }
  },[list,loading])
  async function reveal() {
    if (!priest || pending.current || busy || document.hidden) return
    const controller = new AbortController()
    pending.current = controller
    const timer = window.setTimeout(() => controller.abort(),15000)
    wait(true)
    explain('')
    try {
      const result = await checkWork(controller.signal)
      if (pending.current !== controller) return
      if (document.hidden || controller.signal.aborted) explain(unavailable)
      else if (result !== 'current') explain(changed)
      else show({state,day,list:sundayCommemorations(state,context,day)})
    } catch {
      if (pending.current === controller) explain(unavailable)
    } finally {
      window.clearTimeout(timer)
      if (pending.current === controller) { pending.current = null; wait(false) }
    }
  }
  return {priest,list,message,loading,reveal,hide:() => hide()}
}

const quantity = (count:number) => count + (count === 1 ? ' name' : ' names')
const pendingText = (count:number) => count + (count === 1 ? ' request needs' : ' requests need') + ' review.'

// This renderer has no access to the applicant, family, location, staff notes
// or register. Only the on-screen review can link back to a held request.
export function Commemoration({day,list}:{day:string;list:PrayerList}) {
  return <div className="commemoration">
    <div className="commemoration-heading">
      <PrayerOrnament/>
      <h3>For the departed</h3>
      <time dateTime={day}>{dayText(day,{dateStyle:'full'})}</time>
    </div>
    {list.groups.map((names,index) => <ul key={index} aria-label={'Request ' + (index+1)}>
      {names.map((name,order) => <li key={order} dir="auto">{name}</li>)}
    </ul>)}
    <small>Private · Parish demo · {quantity(list.count)}{list.withheld.length > 0 &&
      <> · Partial list · {pendingText(list.withheld.length)}</>}</small>
  </div>
}

export function PrayerReview({day,review,onPrint,disabled,message}:{
  day:string; review:ReturnType<typeof useSundayPrayers>; onPrint:()=>Promise<void>; disabled:boolean; message:string
}) {
  const {list,loading,hide,reveal} = review
  const root = useRef<HTMLDivElement>(null)
  async function returnToButton(action:()=>void | Promise<void>) {
    await action()
    requestAnimationFrame(() => {
      if (!document.hidden && document.activeElement === document.body)
        root.current?.querySelector('button')?.focus()
    })
  }
  if (!review.priest) return null
  return <div className="commemoration-tools sunday-private" ref={root}>
    <Button tone="secondary" busy={loading} disabled={disabled} aria-expanded={!!list} onClick={() => void returnToButton(list ? hide : reveal)}>
      {list ? 'Hide prayer names' : 'Review prayer names'}
    </Button>
    {(review.message || message) && <p role="status">{review.message || message}</p>}
    {list && <section aria-label="Memorial prayer sheet">
      <p>Check the names as submitted for each confirmed memorial. A grave location is optional.</p>
      {!!list.withheld.length && <div className="commemoration-held" role="status">
        <strong>{pendingText(list.withheld.length)}</strong>
        <p>Check the names, approval and household. These requests are left off the sheet.</p>
        {list.withheld.map((id,i) => <Link key={id} href={'/orthodox/'+encodeURIComponent(id)}>Review memorial {i+1} →</Link>)}
      </div>}
      {!!list.count && <>
        <Commemoration day={day} list={list}/>
        <div className="commemoration-actions">
          <Button disabled={disabled} onClick={() => void returnToButton(onPrint)}>Print {quantity(list.count)}</Button>
          <Button disabled={disabled} tone="quiet" onClick={() => void returnToButton(hide)}>Hide names</Button>
        </div>
      </>}
    </section>}
  </div>
}
