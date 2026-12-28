import { useMemo, useState } from 'react'
import { useChms } from '../api'
import type { ChmsRow } from '../core'
import { human } from '../home/day'
import { Button, Field, Link, nameOf, Panel } from '../ui'
import { ChmsIcon } from '../ChmsApp'
import { useReferenceAccess } from './useReferenceAccess'
import { ReferenceCheck, ReferenceDisclosure } from './ReferenceDisclosure'
import ReferenceEditor from './ReferenceEditor'
import { referenceSubjectHints } from './reference-identity'
import { ReviewLink, useReviewArrival } from './ReviewNavigation'
import { savedReviews, reviewPosition, type SavedReview } from './saved-reviews'
import { dayText } from '../modules/event-calendar'
import './references.css'

function recordDate(value:string,zone:string) {
  if (!Number.isFinite(Date.parse(value))) return 'Date unavailable'
  return new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:zone}).format(new Date(value))
}
const normalize = (text:string) => text.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase()

function requestLabel({request}:SavedReview) {
  const type = human(request.type)
  try { return type+' · '+dayText(request.scheduleDate || request.requestedDate,{dateStyle:'medium'}) }
  catch { return type }
}

export default function ReferenceDesk({profileId}:{profileId?:string}) {
  const {state,context} = useChms()
  const {people,sacramentalReferences} = state.collections
  const clergy = context.role === 'priest'
  const access = useReferenceAccess()
  const hints = useMemo(() => referenceSubjectHints(state, context), [state, context])
  const saved = useMemo(() => savedReviews(state,context),[state,context])
  const arrival = useReviewArrival()
  const desk = profileId ? '/orthodox/references/'+encodeURIComponent(profileId) : '/orthodox/references'
  const [query,search] = useState('')
  const [archive,showArchive] = useState(false)
  const [editor,edit] = useState<'new'|ChmsRow>()
  if (access.listStatus !== 'ready') return <Panel title="Shared records" className="reference-desk">
    <ReferenceCheck access={access}/>
  </Panel>
  const byId = new Map(people.map(row => [row.id,row]))
  const profile = byId.get(profileId || '')
  const unavailable = profileId && !profile
  const rows = sacramentalReferences.filter(row => row.tenantId === context.tenantId && row.recordSystem === 'OM Records' &&
    (!profileId || row.personId === profile?.id))
  const active = rows.filter(row => row.status === 'linked')
  const withdrawn = rows.filter(row => row.status === 'revoked')
  const groups = new Map<string,ChmsRow[]>()
  const current = archive ? withdrawn : active
  for (const row of current) {
    const subject = byId.get(row.personId)
    if (query && !normalize([subject && nameOf(subject),subject?.ecclesiasticalName,subject?.baptismalName,hints.get(row.personId),row.type].join(' ')).includes(normalize(query))) continue
    groups.set(row.personId,[...groups.get(row.personId) ?? [],row])
  }
  const label = (id:string) => byId.has(id) ? [nameOf(byId.get(id)),hints.get(id)].filter(Boolean).join(' · ') : 'Unavailable profile'
  const ordered = Array.from(groups.entries()).sort(([a],[b]) => label(a).localeCompare(label(b)))
  const start = (choice: 'new' | ChmsRow) => { access.hide(); edit(choice) }
  const title = profileId ? 'OM Records · ' + label(profileId) : clergy ? 'OM Records' : 'Shared records'
  const change = (archived:boolean) => { access.hide(); showArchive(archived); search('') }
  return <section className="reference-desk" aria-label="OM Records connections">
    <Panel title={title} action={clergy && !unavailable ?
      <Button icon={<ChmsIcon name="plus"/>} onClick={() => start('new')}>Link a reference</Button> : undefined}>
      <p className="chms-intro">{clergy ? 'Review links by person. OM Records keeps the official register.' :
        active.some(access.mayRequestCopy) ? 'Ask the parish office for a certificate without showing the record ID. You’ll review your request in My Parish.' :
          'A priest can share a reference with your household. The parish office can help with an official copy.'} Fictional parish data.</p>
      {access.listChanged && <p className="chms-intro" role="status">Parish details changed. Review the current list of shared records.</p>}
      {profileId && <div className="reference-return">
        <Link href="/orthodox/references">All permitted links</Link>
        {clergy && profile?.status === 'deceased' && <Link href={'/remembrance/' + profile.id}>Return to Remembrance</Link>}
      </div>}
      {clergy && <div className="reference-tabs" role="group" aria-label="Reference status">
        <button type="button" aria-pressed={!archive} onClick={() => change(false)}>Active · {active.length}</button>
        <button type="button" aria-pressed={archive} onClick={() => change(true)}>Revoked · {withdrawn.length}</button>
      </div>}
      {!profileId && current.length > 4 && <Field label="Search by person or register" type="search" autoComplete="off" value={query}
        onChange={event => { access.hide(); search(event.target.value) }}/>}
      {ordered.map(([id,items]) => <article key={id} className="reference-person" aria-label={label(id)}>
        <header>
          <span className="reference-book"><ChmsIcon name="book"/></span>
          <h3>{label(id)}</h3>
          {byId.has(id) && <Link href={'/people/' + id}>View profile</Link>}
        </header>
        <ul>{items.map(row => {
          const reviews = saved.filter(item => item.link.id === row.id)
          return <li key={row.id}>
          <div>
            <strong>{human(row.type)}</strong>
            <small>{archive ? 'Revoked' : row.visibleToFamily ? 'Shared with household' : 'Priest only'} · {recordDate(archive ? row.history?.at(-1)?.at : row.authorizedAt,state.settings.timezone)}</small>
            {clergy && row.requestId && !reviews.some(({request}) => request.id === row.requestId) &&
              <Link href={'/orthodox/' + row.requestId}>Related request</Link>}
            {reviews.map(item => {
              const requestId = item.request.id
              const name = requestLabel(item)
              const repeated = reviews.some(other => other !== item && requestLabel(other) === name)
              const title = name+(repeated ? ' · '+requestId : '')+reviewPosition(saved,item)
              return <div className="reference-saved" key={requestId} ref={arrival.destination(item)}>
                <ReviewLink target={{desk,requestId,linkId:row.id}} label={'Saved review · '+title+' · '+label(id)+' · '+human(row.type)}>
                  Saved review · {title} <span aria-hidden="true">→</span>
                </ReviewLink>
              </div>
            })}
          </div>
          {!archive && <ReferenceDisclosure row={row} access={access} description={human(row.type) + ' · ' + label(id)}/>}
          {!archive && clergy && <Button tone="secondary" size="sm" onClick={() => start(row)}>Revoke access</Button>}
          {clergy && access.selected?.id === row.id && access.selected?.externalId &&
            <p className="reference-reason">Priest authorization · {row.authorizationReason}</p>}
        </li>
        })}</ul>
      </article>)}
      {!ordered.length && <div className="reference-empty">
        <ChmsIcon name="book"/>
        <h3>{unavailable ? 'This profile is unavailable' : query ? 'No matching references' : archive ? 'No revoked links' : 'No active references'}</h3>
        {query ? <Button tone="quiet" onClick={() => search('')}>Clear search</Button> :
          !clergy && <Link href="/my-parish/requests/contact">Contact the parish</Link>}
      </div>}
      {active.length > 0 && !archive && <p className="chms-intro">Revealed IDs hide after 45 seconds or when you switch away.</p>}
    </Panel>
    {clergy && editor && <ReferenceEditor hints={hints} person={editor === 'new' ? profile : byId.get(editor.personId)}
      removing={editor === 'new' ? undefined : editor} close={() => { if (editor === 'new' && archive) change(false); edit(undefined) }}/>}
  </section>
}
