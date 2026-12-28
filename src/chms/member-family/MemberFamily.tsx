import { useEffect, useId, useRef, useState } from 'react'
import { useChms } from '../api'
import type { ChmsRow } from '../core'
import { ChmsIcon } from '../ChmsApp'
import { portalSummary } from '../modules/portal'
import { Button, Link, nameOf, StatusBadge } from '../ui'
import { dateLabel, detailLabel, directoryStatus, fields, preferences } from './details'
import { Remember } from './Remember'
import Editor, { type EditorMode } from './Editor'
import './member-family.css'

function Portrait({ person }: { person: ChmsRow }) {
  const initials = [person.firstName, person.lastName].map(value => String(value || '').trim()[0]).join('').toUpperCase()
  return <span className="mf-portrait" aria-hidden="true">
    {/^data:image\/(png|jpeg|webp);base64,/.test(person.photoDataUrl) ? <img src={person.photoDataUrl} alt="" /> : initials}
  </span>
}

function memberNote(person: ChmsRow, self: string, relationships: ChmsRow[]) {
  if (person.id === self) return 'You'
  const relation = relationships.find(row => row.status === 'active' &&
    ((row.fromPersonId === self && row.toPersonId === person.id) || (row.toPersonId === self && row.fromPersonId === person.id)))
  const role = relation?.kind === 'spouse' ? 'Spouse' : relation?.kind === 'child' ? (relation.fromPersonId === self ? 'Child' : 'Parent') : ''
  return [person.status === 'deceased' ? 'Deceased' : role, person.birthDate && 'Born ' + person.birthDate.slice(0, 4)].filter(Boolean).join(' · ') || 'Family member'
}

function History({ people, requests }: { people: ChmsRow[]; requests: ChmsRow[] }) {
  const pending = requests.filter(row => row.status === 'pending').length
  const ordered = [...requests].reverse().sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.createdAt.localeCompare(a.createdAt))
  return <section className="mf-panel mf-history" aria-label="Family correction requests">
    <div className="mf-heading"><h2>Correction requests</h2>{!!pending && <span className="mf-pending">{pending} pending</span>}</div>
    {!requests.length && <p>You haven’t requested any changes for your family yet.</p>}
    {ordered.map(row => {
      const member = people.find(person => person.id === row.personId)
      if (!member) return null
      const proposed = fields.filter(field => Object.hasOwn(row.changes || {}, field.key))
      return <details key={row.id}>
        <summary>
          <span><strong>{nameOf(member)}</strong>
            <small>{[member.birthDate && 'Born ' + member.birthDate.slice(0, 4), dateLabel(row.createdAt)].filter(Boolean).join(' · ')}</small>
          </span>
          <StatusBadge value={row.status} />
          <ChmsIcon name="next" />
        </summary>
        <div className="mf-ticket">
          <h3>Requested changes</h3>
          <dl className="mf-facts">
            {proposed.map(field => <div key={field.key}><dt>{field.label}</dt><dd>{detailLabel(field.key, row.changes[field.key]) || 'Remove value'}</dd></div>)}
            {Object.hasOwn(row.changes || {}, 'photoDataUrl') && <div><dt>Photo</dt><dd>{row.changes.photoDataUrl ? 'Update photo' : 'Remove photo'}</dd></div>}
            <div><dt>Your reason</dt><dd>{row.reason}</dd></div>
            {row.reviewReason && <div><dt>Office response{row.reviewedAt ? ' · ' + dateLabel(row.reviewedAt) : ''}</dt><dd>{row.reviewReason}</dd></div>}
          </dl>
          {row.status === 'pending' && <p>The office will review these changes before updating the profile.</p>}
        </div>
      </details>
    })}
  </section>
}

export default function MemberFamily() {
  const { context, state, busy } = useChms()
  const { household, family, corrections } = portalSummary(state, context)
  const [selected, select] = useState(context.personId)
  const [editor, setEditor] = useState<{ mode: EditorMode; memberId: string } | null>(null)
  const [success, setSuccess] = useState('')
  const [privacyClosed, setPrivacyClosed] = useState(false)
  const profile = useRef<HTMLElement>(null)
  const profileId = useId()
  const receipt = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    // The launcher may still have been disabled as the command finished.
    if (success) receipt.current?.focus()
  }, [success])
  const people = family.filter(row => !Array.isArray(household.memberIds) || household.memberIds.includes(row.id))
  const person = people.find(row => row.id === selected) || people.find(row => row.id === context.personId)!
  const note = memberNote(person, context.personId, state.collections.relationships)
  const departed = person.status === 'deceased'
  useEffect(() => {
    if (editor?.mode !== 'privacy' || (editor.memberId === person.id && !departed)) return
    setEditor(null)
    select(person.id)
    setPrivacyClosed(true)
    profile.current?.focus()
  }, [editor, person.id, departed])
  const pending = corrections.filter(row => row.personId === person.id && row.status === 'pending')
  const directory = directoryStatus(person, person.directoryVisible === true)
  function choose(memberId: string) {
    setPrivacyClosed(false)
    setSuccess('')
    select(memberId)
    // Keep the selected profile within reach even for a long roster on a phone.
    if (profile.current && profile.current.getBoundingClientRect().top > window.innerHeight * .55) {
      profile.current.scrollIntoView({ block: 'start' })
      profile.current.focus({ preventScroll: true })
    }
  }
  function open(mode: EditorMode) {
    setPrivacyClosed(false)
    setSuccess('')
    setEditor({ mode, memberId: person.id })
  }
  return <div className="member-family">
    <div className="mf-layout">
      <section className="mf-panel mf-roster">
        <div className="mf-house"><ChmsIcon name="family"/><h2>{nameOf(household)}</h2></div>
        <div role="group" aria-label="Choose a family member">
          {people.map(row => {
            const waiting = corrections.some(request => request.personId === row.id && request.status === 'pending')
            return <button key={row.id} type="button" className="mf-choice" aria-pressed={row.id === person.id}
              aria-controls={profileId} onClick={() => choose(row.id)}>
              <Portrait person={row}/>
              <span><strong>{nameOf(row)}</strong>
                <small>{memberNote(row, context.personId, state.collections.relationships)}{waiting && <span className="mf-wait"> · Pending</span>}</small>
              </span>
              <ChmsIcon name={row.id === person.id ? 'check' : 'next'} />
            </button>
          })}
        </div>
        {context.role === 'parishioner' && <Link href="/my-parish/family/prayer-card" className="mf-card-link">
          <ChmsIcon name="cross"/><span>Prepare a prayer card</span><ChmsIcon name="next"/>
        </Link>}
      </section>
      <section className="mf-panel mf-profile" tabIndex={-1} ref={profile} id={profileId} aria-label={'Profile for ' + nameOf(person)}>
        <div className="mf-heading" aria-live="polite">
          <div><small>{note}</small><h2>{nameOf(person)}</h2></div>
          {person.status && !departed && <StatusBadge value={person.status}/>}
        </div>
        {departed && <Remember key={person.id} person={person} busy={busy}/>}
        <div className="mf-actions">
          <Button tone={departed ? 'secondary' : 'primary'} onClick={() => open('correction')} disabled={busy} aria-haspopup="dialog" icon={<ChmsIcon name="forms"/>}>Request a correction</Button>
          {!departed && <Button tone="secondary" onClick={() => open('privacy')} disabled={busy} aria-haspopup="dialog">Privacy settings</Button>}
        </div>
        {privacyClosed && <p role="alert" className="mf-pending">Privacy settings closed because that profile is no longer available for changes.</p>}
        <div role="status">{success && person.id === selected && <p className="mf-saved" tabIndex={-1} ref={receipt}><ChmsIcon name="check"/>{success}</p>}</div>
        {!success && pending.length > 0 && <p className="mf-pending">
          {pending.length === 1 ? '1 correction is' : pending.length + ' corrections are'} awaiting review. The details below are still on file.
        </p>}
        <dl className="mf-facts mf-profile-facts">
          {fields.filter(field => field.key !== 'firstName' && field.key !== 'lastName' && (!departed || field.group !== 0)).map(field =>
            <div key={field.key}><dt>{field.label}</dt><dd>{detailLabel(field.key, person[field.key]) || <span>Not provided</span>}</dd></div>)}
        </dl>
        {!departed && <dl className="mf-facts mf-consent">
          {preferences.map(({ key, label }) => <div key={key}><dt>{label}</dt>
            <dd>{key === 'directoryVisible' ? directory.listing : person[key] ? 'Opted in' : 'Off'}
              {key === 'directoryVisible' && person.directoryVisible && directory.listing === 'Hidden' && <small>Opted in for future listing</small>}</dd></div>)}
        </dl>}
      </section>
      <History people={people} requests={corrections} />
    </div>
    {editor && (!departed || editor.mode !== 'privacy') && editor.memberId === person.id && <Editor
      key={person.id} mode={editor.mode} member={person} memberNote={note} pending={pending}
      close={message => { setEditor(null); setSuccess(message || '') }}
    />}
  </div>
}
