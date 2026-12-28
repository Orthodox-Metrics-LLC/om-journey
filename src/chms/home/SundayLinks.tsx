import { ChmsIcon } from '../ChmsApp'
import { Link } from '../ui'
import { assignmentPath, type sundayGroups } from './day'

type Briefing = ReturnType<typeof sundayGroups>
type Section = 'cover' | 'pending' | 'confirmed' | 'review' | 'waiting' | 'scheduled'

// Keep the single-item shortcut on the home page. The Sunday plan also
// uses the same counts as jumps within the selected week's visible work.
export default function SundayLinks({ briefing, jump }: { briefing: Briefing; jump?: (section: Section) => void }) {
  const { cover, pending, confirmed, shifts, review, waiting, approved } = briefing
  const item = (section: Section, rows: Briefing['shifts'], single: string, many: string) => {
    if (!rows.length) return null
    const complete = section === 'confirmed' || section === 'scheduled'
    const direct = rows.length === 1 && !complete
    const href = !direct ? '/parish/sunday#' + section : section === 'cover' || section === 'pending'
      ? assignmentPath(rows[0]) : '/orthodox/' + rows[0].id
    const className = section === 'cover' ? 'needs-cover' : undefined
    const content = <>
      {complete && <ChmsIcon name="check"/>}
      {rows.length} {rows.length === 1 ? single : many}
      <ChmsIcon name="next"/>
    </>
    return jump
      ? <button type="button" className={className} onClick={() => jump(section)}>{content}</button>
      : <Link className={className} href={href}>{content}</Link>
  }
  return <div className="sunday-links">
    {item('cover', cover, 'shift needs cover', 'shifts need cover')}
    {item('pending', pending, 'reply pending', 'replies pending')}
    {shifts.length === confirmed.length && item('confirmed', confirmed, 'shift confirmed', 'shifts confirmed')}
    {item('review', review, 'service to review', 'services to review')}
    {item('waiting', waiting, 'awaiting family reply', 'awaiting family reply')}
    {!review.length && !waiting.length && item('scheduled', approved, 'service confirmed', 'services confirmed')}
  </div>
}
