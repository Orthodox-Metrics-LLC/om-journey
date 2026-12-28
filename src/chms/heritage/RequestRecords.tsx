import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { REFERENCE_TYPES } from '../modules/orthodox'
import { Button, Field, Link, nameOf, Panel } from '../ui'
import './request-records.css'

const supported = ['certificate', 'baptism_preparation', 'marriage_preparation', 'catechumen']
const openStatuses = ['submitted', 'triaged', 'information_requested', 'approved', 'scheduled']
const typeName = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const discard = () => window.confirm('Discard this unsaved OM Records reference?')

function Authorization({ request, subject, close }: { request: ChmsRow; subject: ChmsRow; close: (saved: boolean) => void }) {
  const { state, busy, command } = useChms()
  const [type, setType] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [reason, setReason] = useState('')
  const [confirmed, confirm] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const receipt = useRef({ signature: '', key: '' })
  const externalId = identifier.trim()
  const dirty = Boolean(type || identifier || reason || confirmed)
  const duplicate = state.collections.sacramentalReferences.some(row =>
    row.tenantId === state.tenantId && row.recordSystem === 'OM Records' && row.externalId === externalId)
  const problem = !externalId ? '' : !/^FICTIONAL-[A-Za-z0-9][A-Za-z0-9._:-]{0,109}$/.test(externalId)
    ? 'Use a fictional ID starting with FICTIONAL- or generate a sample.' :
    duplicate ? 'This identifier is already in the parish history. It cannot be reused.' : ''
  const ready = type && externalId && !problem && reason.trim() && confirmed

  useEffect(() => {
    if (!dirty) return
    function leave(event: Event) {
      if (!event.defaultPrevented && (pending.current || !discard())) event.preventDefault()
    }
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', leave)
      window.removeEventListener('beforeunload', unload)
    }
  }, [dirty])

  const changed = () => { confirm(false); setError('') }
  async function save() {
    if (!ready || busy || pending.current) return
    pending.current = true
    setError('')
    const payload = {
      requestId: request.id, personId: subject.id, recordSystem: 'OM Records', type, externalId,
      authorizationReason: reason.trim(), visibleToFamily: false,
    }
    const signature = JSON.stringify(payload)
    try {
      if (receipt.current.signature !== signature) receipt.current = { signature, key: requestId() }
      await command('orthodox.linkReference', payload, receipt.current.key)
      close(true)
    } catch (cause) {
      confirm(false)
      setError(cause instanceof Error ? cause.message : 'Could not save this reference. Check your details and try again.')
    } finally { pending.current = false }
  }

  return <ConfirmDialog className="rr-dialog" open title="Link a private reference" intent="primary"
    description="Only the priest can see this new link. It leaves the request and the official register unchanged."
    busy={busy} error={error} confirmLabel="Authorize link" confirmDisabled={!ready}
    onConfirm={save} onCancel={() => { if (!pending.current && (!dirty || discard())) close(false) }}>
    <div className="rr-person"><span>Parish profile · {subject.id}</span><strong>{nameOf(subject)}</strong></div>
    <Field label="Reference type" kind="select" value={type} required disabled={busy}
      options={[{ value: '', label: 'Choose a type' }, ...REFERENCE_TYPES.map(value => ({ value, label: typeName(value) }))]}
      onChange={event => { changed(); setType(event.target.value) }}/>
    <div className="rr-id">
      <Field label="Fictional identifier" value={identifier} required maxLength={120} autoComplete="off"
        placeholder="FICTIONAL-OMR-…" disabled={busy} error={problem}
        onChange={event => { changed(); setIdentifier(event.target.value) }}/>
      {!identifier && <Button size="sm" tone="secondary" disabled={busy}
        onClick={() => { changed(); setIdentifier('FICTIONAL-OMR-' + requestId().slice(0, 12).toUpperCase()) }}>Generate sample ID</Button>}
    </div>
    <Field label="Priest authorization reason" kind="textarea" value={reason} required maxLength={1000} rows={3}
      help="Use fictional details only. Leave out names and register contents." disabled={busy}
      onChange={event => { changed(); setReason(event.target.value) }}/>
    <label className="rr-verify"><input type="checkbox" checked={confirmed} disabled={busy}
      onChange={event => confirm(event.target.checked)}/>
      I verified the person and identifier and authorize this priest-only link.</label>
  </ConfirmDialog>
}

function SubjectReferences({ subject, request }: { subject: ChmsRow; request: ChmsRow }) {
  const { state, busy } = useChms()
  const [revealed, reveal] = useState('')
  const [editing, edit] = useState(false)
  const [saved, setSaved] = useState(false)
  const references = state.collections.sacramentalReferences.filter(row =>
    row.tenantId === state.tenantId && row.personId === subject.id && row.recordSystem === 'OM Records' &&
    row.status === 'linked' && row.authorizedRole === 'priest' && row.authorizedBy && row.authorizedAt &&
    row.authorizationReason && row.externalId && REFERENCE_TYPES.includes(row.type))
  return <>
    <div className="rr-profile">
      <h3>{nameOf(subject)}</h3>
      {!references.length ? <p>No authorized references for this profile.</p> :
        <ul aria-label="Authorized OM Records references">
          {references.map(row => <li key={row.id}>
            <div><strong>{typeName(row.type)}</strong>
              <span>{row.visibleToFamily ? 'Household sharing authorized' : 'Priest only'}
                {row.requestId === request.id && ' · This request'}</span></div>
            <Button tone="quiet" size="sm" aria-expanded={revealed === row.id}
              onClick={() => reveal(revealed === row.id ? '' : row.id)}>{revealed === row.id ? 'Hide ID' : 'Show ID'}</Button>
            {revealed === row.id && <code>{row.externalId}</code>}
          </li>)}
        </ul>}
    </div>
    {saved && <p role="status">Private reference linked to {nameOf(subject)}.</p>}
    <div className="rr-actions">
      <Link href={'/orthodox/references/' + subject.id}>Manage or revoke references</Link>
      <Button tone="secondary" disabled={busy} onClick={() => { setSaved(false); reveal(''); edit(true) }}>Link a reference</Button>
    </div>
    {editing && <Authorization request={request} subject={subject} close={success => { edit(false); setSaved(success) }}/>}
  </>
}

function SubjectPicker({ request, family, applicant }: { request: ChmsRow; family: ChmsRow[]; applicant: ChmsRow }) {
  const { busy } = useChms()
  const [personId, select] = useState('')
  const subject = family.find(row => row.id === personId)
  const options = family.map(person => {
    const name = nameOf(person)
    const suffix = person.id === applicant.id ? ' · Applicant' : ''
    const ambiguous = family.some(row => row.id !== person.id && nameOf(row) === name)
    return { value: person.id, label: name + suffix + (ambiguous ? ' · ' + person.id : '') }
  })
  return <>
    <p>The applicant is {nameOf(applicant)}. Choose whose record to review in this household.</p>
    <Field label="Person named on the record" kind="select" value={personId} disabled={busy}
      options={[{ value: '', label: 'Choose a person' }, ...options]} onChange={event => select(event.target.value)}/>
    {subject && <SubjectReferences key={subject.id} subject={subject} request={request}/>}
  </>
}

export default function RequestRecords({ request }: { request: ChmsRow }) {
  const { state, context, role } = useChms()
  if (role !== 'priest' || role !== context.role || !can(context, 'worship.clergy') || !can(context, 'people.read') ||
    state.tenantId !== context.tenantId || request.tenantId !== context.tenantId) return null
  const { people, households, worshipRequests } = state.collections
  const current = worshipRequests.find(row => row.id === request.id && row.tenantId === context.tenantId)
  if (!current || !supported.includes(current.type) || !openStatuses.includes(current.status)) return null
  const home = households.find(row => row.tenantId === context.tenantId && row.id === current.householdId && row.status === 'active')
  const family = home && Array.isArray(home.memberIds) ? people.filter(row =>
    row.tenantId === context.tenantId && row.householdId === home.id && home.memberIds.includes(row.id) &&
    !['deceased', 'transferred'].includes(row.status)) : []
  const applicant = family.find(row => row.id === current.personId)
  return <Panel title="OM Records" className="rr-panel" action={<span className="rr-access">Priest only</span>}>
    {applicant ? <SubjectPicker key={[context.tenantId, context.actorId, current.id, current.householdId, applicant.id].join('/')}
      request={current} family={family} applicant={applicant}/> :
      <p>Check the applicant’s current household in People before reviewing records.</p>}
    <p className="rr-footnote">Demo only. ChMS stores references here. No official record is retrieved or changed.</p>
  </Panel>
}
