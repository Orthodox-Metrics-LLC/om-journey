import type { ReactNode } from 'react'
import { useChms } from '../api'
import { portalIdentity } from '../modules/portal'
import { Notice } from '../ui'
import { MemberHeader } from './MemberHome'

export function MemberResource({title, children}: {title: string; children: ReactNode}) {
  const {state, context} = useChms()
  try { portalIdentity(state, context) }
  catch (reason) {
    return <Notice tone="danger">{reason instanceof Error ? reason.message : 'Please contact the parish office.'}</Notice>
  }
  return <div className="member-area">
    <MemberHeader section="resource" title={title}/>
    <div id="portal-section-content">{children}</div>
  </div>
}
