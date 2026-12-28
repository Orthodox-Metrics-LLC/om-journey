import { can, DEMO_DATE, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { isOffice } from '../home/day'
import { compareRequests, replied } from '../worship/request-order'
import { portalSummary } from '../modules/portal'

type Action = { href: string; label: string }
export type Service = {
  title: string
  icon: string
  purpose: string
  main: Action
  more?: Action
  next?: { description: string; label: string; requestId: string }
}

function nextInQueue(rows: ChmsRow[], label: string, singular: string, plural: string) {
  const first = rows.sort(compareRequests)[0]
  if (!first) return
  const description = rows.length + ' ' + (rows.length === 1 ? singular : plural)
  return { description:replied(first) ? 'Family replied · '+description : description, label, requestId:first.id }
}

function officeServices(state: ChmsState, context: ChmsContext): Service[] {
  const priest = context.role === 'priest' && can(context, 'worship.clergy')
  const requests = state.collections.worshipRequests.filter(row => row.tenantId === context.tenantId && row.id)
  const memorials = requests.filter(row => row.type === 'memorial')
  const confirmed = memorials.filter(row => row.status === 'scheduled' && row.scheduleDate >= DEMO_DATE).length
  const visit = confirmed ? confirmed + (confirmed === 1 ? ' upcoming memorial is' : ' upcoming memorials are') +
    ' confirmed. Check grave locations in Remembrance and prepare a visit sheet.' :
    'Check a grave location and prepare a visit sheet in Remembrance. Verify the names before linking a memorial.'
  const unresolved = memorials.filter(row => !row.departedPersonId &&
    ['submitted', 'triaged', 'approved', 'information_requested', 'scheduled'].includes(row.status))
  const needsReview = unresolved.filter(row => row.memorialReviewRequired)
  const preparation = requests.filter(row =>
    ['submitted', 'triaged'].includes(row.status) &&
    ['certificate', 'marriage_preparation', 'baptism_preparation', 'catechumen'].includes(row.type))
  const incoming = requests.filter(row => row.status === 'submitted' && row.type !== 'memorial')
  return [
    priest ? {
      title: 'OM Records', icon: 'book',
      purpose: 'Verify the person named on a request. Authorize or revoke a reference while the official register stays in OM Records.',
      main: { href: '/orthodox/references', label: 'Manage references' },
      more: { href: '/orthodox', label: 'All service requests' },
      next: nextInQueue(preparation, 'Review next request', 'request for clergy review', 'requests for clergy review'),
    } : {
      title: 'Parish requests', icon: 'cross',
      purpose: 'Ask families for missing details and prepare requests for the priest. Only a priest can authorize an OM Records reference.',
      main: { href: '/orthodox', label: 'Open service requests' },
      more: { href: '/people', label: 'Find a parish profile' },
      next: nextInQueue(incoming, 'Review next request', 'request for office review', 'requests for office review'),
    },
    {
      title: 'OM Cemetery', icon: 'candle',
      purpose: visit,
      main: { href: '/remembrance', label: 'Open Remembrance' },
      more: { href: '/parish/sunday', label: 'Prepare for Sunday' },
      next: nextInQueue(needsReview, 'Check memorial connection', 'memorial connection needs review', 'memorial connections need review') ??
        nextInQueue(unresolved, 'Review next memorial', 'unlinked memorial request', 'unlinked memorial requests'),
    },
  ]
}

function householdServices(state: ChmsState, context: ChmsContext): Service[] {
  let identity
  try { identity = portalSummary(state, context) } catch { return [] }
  const { person, household } = identity
  if (household.status !== 'active' || !Array.isArray(household.memberIds) || ['transferred', 'deceased'].includes(person.status)) return []
  const family = new Set(state.collections.people.filter(row => row.tenantId === context.tenantId &&
    row.householdId === household.id && household.memberIds.includes(row.id) && row.status !== 'transferred').map(row => row.id))
  const waiting = identity.requests.filter(row => row.canReply && row.status === 'information_requested' &&
    row.correspondence?.at(-1)?.kind === 'question').sort(compareRequests)[0]
  const shared = state.collections.sacramentalReferences.some(row => row.tenantId === context.tenantId &&
    row.recordSystem === 'OM Records' && row.status === 'linked' && row.visibleToFamily === true &&
    row.authorizedRole === 'priest' && row.authorizedAt && !row.requestId && family.has(row.personId))
  return [
    {
      icon: 'cross', title: 'Family requests',
      purpose: 'Ask for a service, follow a request or answer a question from the parish office.',
      main:waiting ? {href:'/my-parish/requests/family/'+encodeURIComponent(waiting.id),label:'Reply to the parish'} :
        { href: '/my-parish/requests/service', label: 'Request a service' },
      more: { href: '/my-parish/requests', label: waiting ? 'All requests & services' : 'Follow my requests' },
    },
    shared ? {
      icon: 'book', title: 'OM Records',
      purpose: 'View references your priest shared with this household. Contact the parish office for a certificate or a correction.',
      main: { href: '/orthodox/references', label: 'Open shared references' },
      more: { href: '/my-parish/requests/contact', label: 'Contact the parish' },
    } : {
      icon: 'family', title: 'Household details',
      purpose: 'Keep your contact details current so the parish office can follow up with your family.',
      main: { href: '/my-parish/family', label: 'Check family details' },
      more: { href: '/my-parish/requests/contact', label: 'Contact the parish' },
    },
  ]
}

// These handoffs use the existing role preview. Neither the catalog nor the
// remembrance adapter is needed to render the workspace.
export function connectedServices(state: ChmsState, context: ChmsContext): Service[] {
  if (state.tenantId !== context.tenantId || !can(context, 'portal.self')) return []
  if (isOffice(context) && can(context, 'people.read') && can(context, 'worship.read')) return officeServices(state, context)
  const sunday = { icon: 'calendar', title: 'Sunday plan', purpose: 'Check the services and assignments visible to you before preparing for Sunday.',
    main: { href: '/parish/sunday', label: 'Prepare for Sunday' } }
  switch (context.role) {
    case 'parishioner': return can(context, 'worship.read') ? householdServices(state, context) : []
    case 'ministry_leader': return [{
      icon: 'ministries', title: 'Ministry teams', purpose: 'Review volunteer requests, assignments and cover for your ministry.',
      main: { href: '/ministries', label: 'Open ministries' },
    }, sunday]
    case 'operations': return [
      { icon: 'calendar', title: 'Parish events', purpose: 'Check room bookings and equipment reservations alongside the parish calendar.',
        main: { href: '/events', label: 'Check the calendar' } },
      { icon: 'home', title: 'Facilities', purpose: 'Open a facility to see its parish events and reservations.',
        main: { href: '/facilities', label: 'Find a facility' } },
    ]
    case 'maintenance': return [{
      icon: 'forms', title: 'Assigned work', purpose: 'Check your maintenance tasks and add updates before the next service.',
      main: { href: '/maintenance', label: 'View my work' },
    }, sunday]
    case 'treasurer': return [
      { icon: 'giving', title: 'Giving & deposits', purpose: 'Balance a deposit against the gifts recorded in Journey.',
        main: { href: '/stewardship/deposits', label: 'Review deposits' } },
      { icon: 'book', title: 'Parish finances', purpose: 'Check posted contributions and approved expenses against the parish budget.',
        main: { href: '/stewardship/finance', label: 'Open finance' } },
    ]
    case 'council': return [
      { icon: 'people', title: 'Parish council', purpose: 'Check council membership and current terms before your next meeting.',
        main: { href: '/orthodox/council', label: 'View council terms' } },
      { icon: 'book', title: 'Finance summary', purpose: 'Review parish finances and requests within your council permissions.',
        main: { href: '/stewardship/finance', label: 'Review finances' } },
    ]
    default: return []
  }
}
