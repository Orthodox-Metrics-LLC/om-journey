import { useState } from 'react'
import { graveLabel, type GraveLocation, type GravePlan, type PlanRect } from './remembrance'
import './section-plan.css'

function bounds({ x, y, w, h, rotation }: PlanRect) {
  return { x, y, width: w, height: h, transform: `rotate(${rotation} ${x + w / 2} ${y + h / 2})` }
}

export function PlanDrawing({plan,omit}:{plan:GravePlan;omit?:number}) {
  const {width,height,gate,paths,outlines} = plan
  return <>
    <rect width={width} height={height} fill="var(--plot-grass)"/>
    {paths.map((path, index) => <rect key={index} {...bounds(path)} fill="var(--plot-lane)"/>)}
    <g fill="var(--plot-stone)" stroke="var(--plot-line)" strokeWidth="1.4">
      {outlines.map((outline, index) => index === omit ? null : <rect key={index} {...bounds(outline)} rx="4"/>)}
    </g>
    <g transform={`translate(${gate} ${height})`} fill="none" stroke="var(--plot-gate)" strokeWidth="2.5" strokeLinecap="round">
      <path d="M-21 -3v-10m42 0v10M0 -3v-13m-5 5 5-5 5 5" />
    </g>
  </>
}

function crop(centre: number, length: number) {
  return Math.min(length / 2, Math.max(0, centre - length / 4))
}

export default function SectionPlan({ location }: { location: GraveLocation }) {
  const [close, zoom] = useState(false)
  const { plan } = location
  if (!plan || !plan.outlines[plan.focus]) return null
  const { width, height, outlines, focus } = plan
  const marker = outlines[focus]
  const cx = marker.x + marker.w / 2
  const cy = marker.y + marker.h / 2
  const view = close
    ? [crop(cx, width), crop(cy, height), width / 2, height / 2]
    : [0, 0, width, height]
  return <details className="grave-plan" onToggle={e => { if (!e.currentTarget.open) zoom(false) }}>
    <summary>View section plan</summary>
    <figure>
      <svg viewBox={view.join(' ')} role="img"
        aria-label={`${graveLabel(location)} · ${close ? 'Close-up' : 'Section view, entrance at the bottom'}. The selected grave has a cross.`}>
        <PlanDrawing plan={plan} omit={focus}/>
        <g transform={`translate(${cx} ${cy}) rotate(${marker.rotation})`}>
          <circle r={Math.max(marker.w, marker.h) * .89} fill="var(--plot-accent)" stroke="var(--plot-ink)" strokeWidth="2"/>
          <rect x={-marker.w / 2} y={-marker.h / 2} width={marker.w} height={marker.h} rx="4" fill="var(--plot-ink)" />
          <path d="M0 -7v14M-5 -2h10" stroke="var(--plot-accent)" strokeWidth="3" strokeLinecap="round" />
        </g>
      </svg>
      {close ? <div className="grave-gate">{[location.row && 'Row ' + location.row, location.plot && 'Plot ' + location.plot,
        location.grave && 'Grave ' + location.grave].filter(Boolean).join(' · ')}
        <span>Entrance at bottom of full plan</span>
      </div> : <div className="grave-gate" aria-hidden="true">Section entrance</div>}
      <figcaption>
        <span>Cross marks this grave</span>
        <button type="button" onClick={() => zoom(!close)}>{close ? 'Whole section' : 'Zoom in'}</button>
      </figcaption>
    </figure>
    <p>Fictional OM Cemetery plan · Other outlines show positions only.</p>
  </details>
}
