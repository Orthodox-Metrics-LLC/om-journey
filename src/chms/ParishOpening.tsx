import { useEffect, useState } from 'react'
import { Button } from '../components/omj'
import ParishLandscape from './home/ParishLandscape'
import './opening.css'

const issues = {
  offline: ['You’re offline', 'We’ll try again when you reconnect. You can also try now.'],
  timeout: ['The parish is taking a while to respond', 'Check your connection and try again to open this page.'],
  unavailable: ['We couldn’t reach your parish', 'Try again in a moment. If this keeps happening, ask the parish office to check the service.'],
  address: ['We couldn’t open your parish', 'Check the address you used to open Journey, then try again.'],
  unverified: ['We couldn’t verify your access', 'For your privacy, the parish workspace is hidden. Try again or ask the parish office for help.'],
  storage: ['Journey couldn’t open local storage', 'Check that this browser allows site data and has space available. Keep your existing data when you try again.'],
} as const
export type OpeningIssue = keyof typeof issues

// Both the local Operations store and the parish service must be ready. Never
// fill a loading or error view with the previous role's projection.
export default function ParishOpening({issue,retry}:{issue?:OpeningIssue;retry:()=>void}) {
  const [slow,wait] = useState(false)
  useEffect(() => {
    if (issue) { wait(false); return }
    const timer = window.setTimeout(() => wait(true),4500)
    return () => window.clearTimeout(timer)
  },[issue])
  useEffect(() => {
    if (issue !== 'offline') return
    window.addEventListener('online',retry,{once:true})
    return () => window.removeEventListener('online',retry)
  },[issue,retry])
  return <div role="main" className="loading-screen parish-opening parish-shell">
    <div className="opening-panel">
      <div className="opening-header parish-hero">
        <ParishLandscape/>
        <div className="opening-wordmark">
          <span className="brand-mark" aria-hidden="true">OM</span>
          <span>Journey<small>Orthodox Metrics</small></span>
        </div>
      </div>
      <div className="opening-body">
        {issue ? <>
          <div role="alert">
            <h1>{issues[issue][0]}</h1>
            <p>{issues[issue][1]}</p>
          </div>
          <Button onClick={retry}>Try again</Button>
          {issue === 'address' && <details>
            <summary>Demo setup</summary>
            <p>The site answered with a web page. Open Journey on the server running the ChMS API. A standalone copy of the page can’t open the parish.</p>
          </details>}
        </> : <>
          <h1>Opening your parish</h1>
          <p role="status">{slow ? 'Still connecting. You can leave this tab open while we check.' : 'Checking access…'}</p>
          <div className="opening-progress" aria-hidden="true"/>
        </>}
      </div>
    </div>
  </div>
}
