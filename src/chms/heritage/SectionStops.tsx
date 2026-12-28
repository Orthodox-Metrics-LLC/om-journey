import type { Stop } from './VisitGuide'
import { graveLabel } from './remembrance'
import { PlanDrawing } from './SectionPlan'
import type { sectionPins } from './section-stops'
import './section-stops.css'

type Props = {
  showCount: boolean
  items: Stop[]
  section: string
  drawing: ReturnType<typeof sectionPins>
  visited: (item:Stop) => boolean
  display: (item:Stop) => void
}

export function SectionStops({section,items,drawing,visited,display,showCount}:Props) {
  const complete = items.filter(visited).length
  return <div className="visit-group">
    {drawing && <div className="grave-plan group-map">
      <div className="visit-group-title">
        <h3>{section}</h3>
        {showCount && <span>{complete} of {items.length} visited</span>}
      </div>
      <figure>
        <div className="visit-drawing" role="group" aria-label={section + ' stop map'}>
          <svg viewBox={'0 0 ' + drawing.plan.width + ' ' + drawing.plan.height} aria-hidden="true">
            <PlanDrawing plan={drawing.plan}/>
          </svg>
          {items.map((item,index) => {
            const pin = drawing.pins[index]
            return <button key={item.key} type="button" className="visit-pin"
              aria-label={'Stop ' + (index+1) + ', ' + graveLabel(item.location) + (visited(item) ? ', visited' : '')}
              onClick={() => display(item)} data-visited={visited(item)}
              style={{left:pin.left * 100 + '%',top:pin.top * 100 + '%'}}>
              <b>{index+1}</b>
            </button>
          })}
        </div>
        <div className="grave-gate">Section entrance</div>
      </figure>
    </div>}
    {items.map((item,index) => <button key={item.key} type="button" className="visit-choice" onClick={() => display(item)}>
      {!!drawing && <b aria-hidden="true" data-visited={visited(item)}>{index+1}</b>}
      <span><strong>{item.name}</strong><small>
        {drawing ? <><span className="visit-area">Section {section} · </span>
          {graveLabel({...item.location,section:''}).replace(/(Row|Plot|Grave) /g,'$1\u00a0')}</> : graveLabel(item.location)}
      </small></span>
      <span>{visited(item) ? 'Visited' : 'View'}</span>
    </button>)}
  </div>
}
