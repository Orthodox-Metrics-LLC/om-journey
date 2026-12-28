import { lazy } from 'react'
import { useChms } from '../api'
import { Notice, PageHeader } from '../ui'
import { portalIdentity } from './portal'
import { MemberHeader, MemberHome } from '../member/MemberHome'

const MemberServe = lazy(() => import('../member/MemberServe'))
const MemberFamily = lazy(() => import('../member-family/MemberFamily'))
const MemberGiving = lazy(() => import('../member-giving/MemberGiving'))
const MemberCalendar = lazy(() => import('../member/MemberCalendar'))
const MemberInbox = lazy(() => import('../member/MemberInbox'))
const MemberRequests = lazy(() => import('../member/MemberRequests'))

const initialSection = (path: string) => {
  const route = path.split('/')[2] ?? ''
  if (route === 'inbox') return 'inbox'
  if (/giving|statement/.test(route)) return 'giving'
  if (/family|profile|preferences/.test(route)) return 'family'
  if (/event|calendar/.test(route)) return 'events'
  if (/serve|ministr|assignment|volunteer/.test(route)) return 'serve'
  if (/request|contact/.test(route)) return 'requests'
  return 'home'
}

export default function PortalPage({ path = '' }: { path?: string }) {
  const { state, context } = useChms()
  try { portalIdentity(state, context) }
  catch (reason) {
    return <div className="chms-page">
      <PageHeader title="My parish" subtitle="We couldn’t verify your household."/>
      <Notice tone="danger">{reason instanceof Error ? reason.message : 'Please contact the parish office.'}</Notice>
    </div>
  }
  const section = initialSection(path)
  return <div className="member-area" key={context.actorId}>
    <MemberHeader section={section} />
    <div id="portal-section-content">
      {section === 'home' && <MemberHome/>}
      {section === 'events' && <MemberCalendar/>}
      {section === 'family' && <MemberFamily/>}
      {section === 'giving' && <MemberGiving/>}
      {section === 'serve' && <MemberServe/>}
      {section === 'requests' && <MemberRequests path={path}/>}
      {section === 'inbox' && <MemberInbox/>}
    </div>
  </div>
}
