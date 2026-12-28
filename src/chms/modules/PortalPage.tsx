import { lazy } from 'react'
import { useChms } from '../api'
import { Notice, PageHeader } from '../ui'
import { portalIdentity } from './portal'
import { MemberHeader, MemberHome } from '../member/MemberHome'

const MemberServe = lazy(() => import('../member/MemberServe'))
const PrayerCard = lazy(() => import('../member-family/PrayerCard'))
const MemberFamily = lazy(() => import('../member-family/MemberFamily'))
const MemberGiving = lazy(() => import('../member-giving/MemberGiving'))
const MemberCalendar = lazy(() => import('../member/MemberCalendar'))
const MemberSunday = lazy(() => import('../member/MemberSunday'))
const MemberInbox = lazy(() => import('../member/MemberInbox'))
const MemberRequests = lazy(() => import('../member/MemberRequests'))

import { memberSection } from '../member/navigation'

export default function PortalPage({ path = '' }: { path?: string }) {
  const { state, context } = useChms()
  try { portalIdentity(state, context) }
  catch (reason) {
    return <div className="chms-page">
      <PageHeader title="My parish" subtitle="We couldn’t verify your household."/>
      <Notice tone="danger">{reason instanceof Error ? reason.message : 'Please contact the parish office.'}</Notice>
    </div>
  }
  const section = memberSection(path)
  const prayer = context.role === 'parishioner' && path === '/my-parish/family/prayer-card'
  const sunday = path === '/my-parish/events/sunday'
  return <div className="member-area" key={context.actorId}>
    <MemberHeader section={section} title={sunday ? 'Sunday plan' : prayer ? 'Prayer card' : undefined} />
    <div id="portal-section-content">
      {section === 'home' && <MemberHome/>}
      {section === 'events' && (sunday ? <MemberSunday/> : <MemberCalendar/>)}
      {section === 'family' && (prayer ? <PrayerCard/> : <MemberFamily path={path}/>)}
      {section === 'giving' && <MemberGiving/>}
      {section === 'serve' && <MemberServe/>}
      {section === 'requests' && <MemberRequests path={path}/>}
      {section === 'inbox' && <MemberInbox/>}
    </div>
  </div>
}
