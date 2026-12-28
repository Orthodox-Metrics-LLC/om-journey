import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { Link } from '../ui'
import { formatParishDate } from '../../domain/dates'
import type { Update } from './updates'

function destination(item:Update) {
  const url = item.service ? '/my-parish/requests/family/' : item.correction ? '/my-parish/family/corrections/' : '/forms/'
  return url + encodeURIComponent(item.id)
}

export function RequestUpdates({updates,compact=false}:{updates:Update[];compact?:boolean}) {
  const {state} = useChms()
  if (!updates.length) return null
  const displayed = compact ? updates.slice(0,2) : updates
  return <section aria-label="New request updates" className="member-updates">
    {displayed.map(item => <Link key={destination(item)} href={destination(item)} className="member-summary">
      <span className="member-emblem"><ChmsIcon name="message"/></span>
      <div>
        <strong>{item.service ? 'Your service request has an update' : item.correction ? 'Your profile correction has an update' : item.officeReply ? 'The parish office replied' : 'Your request has an update'}</strong>
        <small>{item.service ? 'View the decision · Request sent ' + formatParishDate(item.sent,state.settings.timezone,'date') : updates.length === 1 ? (item.correction ? 'See the office response' : item.officeReply ? 'Read your reply' : 'View your update') :
          'Sent ' + formatParishDate(item.sent,state.settings.timezone,'date') + ' · ' + item.id.replace(/^(?:sub|cor)0*(\d+)$/, 'Request #$1')}</small>
      </div>
      <ChmsIcon name="next"/>
    </Link>)}
    {displayed.length < updates.length && <Link className="member-more-updates" href="/my-parish/requests">
      All {updates.length} request updates <ChmsIcon name="next"/>
    </Link>}
  </section>
}
