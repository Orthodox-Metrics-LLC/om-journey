import type { issueContent } from './week'

// Original two-ink parish mark. The fine lines also work on a monochrome printer.
function Chapel() {
  return <svg className="week-chapel" viewBox="0 0 170 91" width="170" height="91" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <g className="week-sun">
      <circle cx="85" cy="49" r="30" strokeWidth=".7" />
      {Array.from({ length: 29 }, (_, i) => <path key={i} transform={`rotate(${i * 6 - 84} 85 49)`} d={i % 2 ? 'M85 15v-4' : 'M85 15V7'}/>)}
    </g>
    <path fill="white" d="M38 82V60l23-13h48l23 13v22zM62 65V37h46v28" />
    <path d="M38 60h94M44 60v22m82-22v22M57 60v22m56-22v22M33 83h104M24 87h122"/>
    <path d="M85 2v14M80 7h10M82 11l6 2M61 36c2-11 15-14 24-21 9 7 22 10 24 21z" fill="white"/>
    <path d="M72 36q2-14 13-21 11 7 13 21m-13-21v21M60 39h50M65 57V39m40 18V39"/>
    <path d="M71 54v-8a3 3 0 0 1 6 0v8m16 0v-8a3 3 0 0 1 6 0v8m-17-4v-4a3 3 0 0 1 6 0v4"/>
    <path fill="white" d="M65 82V62l20-13 20 13v20z"/>
    <path d="M61 62l24-16 24 16M73 82V69a12 12 0 0 1 24 0v13m-20 0V69a8 8 0 0 1 16 0v13m-8-13v13m-8-13h16"/>
    <g className="week-sun"><path d="M20 83q6-12 9-23m-7 18q-11-3-12-13 9 4 12 13zm4-9q-4-9 5-18 2 10-5 18zm-5 12q10-1 12-10-7 1-12 10z"/>
      <path d="M150 83q-6-12-9-23m7 18q11-3 12-13-9 4-12 13zm-4-9q4-9-5-18-2 10 5 18zm5 12q-10-1-12-10 7 1 12 10z"/></g>
  </svg>
}

export default function WeekSheet({ issue, parish, zone }: {
  issue: ReturnType<typeof issueContent>; parish: string; zone: string
}) {
  return <article className="week-paper" aria-label="Bulletin preview">
    <header>
      <Chapel />
      <p>{parish}</p>
      <h2>This week at the parish</h2>
      <div><span>Week of {issue.date}</span></div>
    </header>
    {issue.welcome && <p className="week-lead">{issue.welcome}</p>}
    {issue.days.map(({ day, label, items }) => <section key={day}>
      <h3>{label}</h3>
      {items.map(item => <div className="week-entry" key={item.id}>
        <time>{item.time}</time><strong>{item.title}</strong>
      </div>)}
    </section>)}
    {issue.notice && <section><h3>Parish news</h3><p>{issue.notice}</p></section>}
    {!issue.body && <p className="week-lead">Choose a public event or add a note to begin.</p>}
    <footer><span>{zone.replaceAll('_', ' ')} · Parish time</span><span>Fictional parish bulletin</span></footer>
  </article>
}
