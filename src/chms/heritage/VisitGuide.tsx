import { useEffect, useRef } from 'react'
import { Button, nameOf } from '../ui'
import type { RemembranceEntry } from './HeritagePage'
import { placementKey, readableDate, type GraveLocation } from './remembrance'
import './visit.css'
import SectionPlan from './SectionPlan'
import { sectionGroups } from './section-stops'
import { SectionStops } from './SectionStops'

export type Stop = {
  key:string
  name:string
  location:GraveLocation
  dates:string[]
}

export type VisitProgress = {current?:string;visited:string[];covered:boolean;overview:boolean;changed?:boolean}

// The personal register details on the paper copy are never needed at a stop.
// Track the exact placement, so a corrected location cannot inherit a check.
export function visitStops(ordered:RemembranceEntry[]):Stop[] {
  return ordered.flatMap(entry => {
    const grave = entry.source?.grave
    if (!grave) return []
    return [{
      key:placementKey(entry.person.id, grave),
      name:nameOf(entry.person),location:grave,
      dates:entry.requests.filter(row => row.status === 'scheduled' && row.scheduleDate).map(row => readableDate(row.scheduleDate))
    }]
  })
}

type Props = {
  entries:RemembranceEntry[]
  progress:VisitProgress
  setProgress:(next:VisitProgress)=>void
  resume:()=>void
  toSheet:()=>void
  finish:()=>void
}

function Lantern() {
  return <svg width="44" height="56" viewBox="0 0 44 56" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="22" cy="6" r="4"/>
    <path d="M10 16q12-12 24 0M7 18h30M10 21l4 24h16l4-24M11 48h22M9 52h26"/>
    <path d="M22 40c-7 0-7-6-2-11 2-2 3-5 3-6 1 7 7 9 3 15q-1 2-4 2Z" fill="currentColor" fillOpacity=".5"/>
  </svg>
}

export default function VisitGuide({entries,progress,setProgress,resume,toSheet,finish}:Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const stops = visitStops(entries)
  const unplaced = entries.length - stops.length
  const visited = (item:Stop) => progress.visited.includes(item.key)
  const remaining = stops.filter(item => !visited(item))
  const current = stops.find(item => item.key === progress.current)
  const index = current ? stops.indexOf(current) : -1
  const others = stops.slice(index+1).concat(stops.slice(0,index)).filter(item => !visited(item))
  const count = stops.length-remaining.length
  const groups = sectionGroups(stops)
  const mapped = groups.some(group => group.drawing)
  const display = (item?:Stop) => setProgress({...progress,current:item?.key,overview:!item,changed:false})
  const mark = (item:Stop) => {
    if (visited(item)) setProgress({...progress,visited:progress.visited.filter(key => key !== item.key)})
    else setProgress({...progress,visited:[...progress.visited,item.key],current:others[0]?.key,overview:!others.length})
  }
  useEffect(() => {
    heading.current?.focus({preventScroll:true})
    heading.current?.closest('dialog')?.scrollTo(0,0)
  },[progress.current,progress.overview,progress.covered])
  if (progress.covered) return <div className="visit-covered">
    <Lantern/><h2 ref={heading} tabIndex={-1}>Visit paused</h2>
    <p>Names and locations are hidden.</p>
    <Button onClick={resume}>Resume visit</Button>
    <Button tone="quiet" onClick={finish}>Close visit</Button>
  </div>
  return <div className="visit-guide">
    <header>
      <div><small>OM Cemetery · Demo</small><strong aria-live="polite">{count} of {stops.length} visited</strong></div>
      <Button tone="secondary" onClick={() => setProgress({...progress,covered:true})}>Hide names</Button>
    </header>
    {current && !progress.overview ? <>
      <div className="visit-person">
        <Lantern/>
        <h2 tabIndex={-1} ref={heading}>{current.name}</h2>
        {current.dates.map((date,i) => <p key={i}>Memorial · {date}</p>)}
      </div>
      <div className="visit-location">
        <small>Section</small>
        <strong>{current.location.section}</strong>
        <dl>{(['row','plot','grave'] as const).map(field => current.location[field] && <div key={field}>
          <dt>{field}</dt><dd>{current.location[field]}</dd>
        </div>)}</dl>
      </div>
      <SectionPlan key={current.key} location={current.location}/>
      <div className="visit-main">
        <Button onClick={() => mark(current)}>{visited(current) ? 'Undo visit' : 'Mark visited'}</Button>
        {others.length > 0 && <Button tone="secondary" onClick={() => display(others[0])}>Skip for now</Button>}
      </div>
      <button className="visit-overview" type="button" onClick={() => display()}>{mapped ? 'All stops and section map' : 'All stops'}{unplaced ? ' · '+unplaced+' without a location' : ''}</button>
    </> : <div className="visit-list">
      <h2 tabIndex={-1} ref={heading}>{!stops.length ? 'No confirmed locations' : !remaining.length ? 'All confirmed stops visited' : 'Choose a stop'}</h2>
      {progress.changed && <p role="status">A location changed. Check the list again. Only marks at unchanged stops were kept.</p>}
      <p>{mapped ? 'Select a number or name. Closing the sheet clears your marks.' :
        'Grouped by section, row and plot. Marks stay here until you close this sheet.'}</p>
      {groups.map(group => <SectionStops key={group.section} {...group} showCount={groups.length > 1} visited={visited} display={display}/>)}
      {!!unplaced && <p>{unplaced} {unplaced === 1 ? 'name has' : 'names have'} no confirmed grave. Check the visit sheet before leaving.</p>}
    </div>}
    <footer>
      <Button tone="quiet" onClick={toSheet}>Visit sheet</Button>
      <Button tone="quiet" onClick={finish}>Close visit</Button>
    </footer>
    <p className="visit-disclaimer">For parish use · Closing clears your marks</p>
  </div>
}
