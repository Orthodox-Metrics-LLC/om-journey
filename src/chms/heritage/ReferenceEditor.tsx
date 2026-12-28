import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { requestId, useChms } from '../api'
import type { ChmsRow } from '../core'
import { human } from '../home/day'
import { currentReferenceSubject } from './certificate'
import { REFERENCE_TYPES } from '../modules/orthodox'
import { Button, Field, nameOf } from '../ui'

const normalize = (text:string) => text.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase()
const discard = () => window.confirm('Discard this unfinished reference review?')
const empty = {value:'',label:'Choose a person'}

type Props = {
  hints:ReadonlyMap<string, string>
  person?:ChmsRow
  removing?:ChmsRow
  close:()=>void
}

export default function ReferenceEditor({hints,person,removing,close}:Props) {
  const {state,command,busy} = useChms()
  const [query,find] = useState('')
  const [subjectId,select] = useState(person?.id ?? '')
  const [type,setType] = useState('')
  const [identifier,setId] = useState('')
  const [reason,setReason] = useState('')
  const [shared,share] = useState(false)
  const [confirmed,confirm] = useState(false)
  const [error,setError] = useState('')
  const receipt = useRef({signature:'',key:''})
  const pending = useRef(false)
  const c = state.collections
  const subject = c.people.find(row => row.id === subjectId)
  const household = c.households.find(row => subject && row.id === subject.householdId)
  const canShare = household?.status === 'active' && Array.isArray(household.memberIds) &&
    household.memberIds.includes(subjectId) && currentReferenceSubject(subject) && type !== 'burial'
  const roster = new Map(c.households.map(home => [home.id,home.name]))
  const identity = (row:ChmsRow) => [nameOf(row), hints.get(row.id)].filter(Boolean).join(' · ')
  const choice = (row:ChmsRow) => {
    const home = roster.get(row.householdId)
    return [identity(row), home && !hints.get(row.id)?.startsWith(home) && home, row.status === 'deceased' && 'Departed']
      .filter(Boolean).join(' · ')
  }
  const choices = person ? [person] : c.people.filter(row =>
    normalize([identity(row),row.ecclesiasticalName,row.baptismalName,roster.get(row.householdId)].filter(Boolean).join(' ')).includes(normalize(query)))
    .sort((a,b) => nameOf(a).localeCompare(nameOf(b)))
  const externalId = identifier.trim()
  const problem = !externalId ? '' : !/^FICTIONAL-[A-Za-z0-9][A-Za-z0-9._:-]{0,109}$/.test(externalId)
    ? 'Generate a sample or enter an ID beginning with FICTIONAL-.' : ''
  const ready = reason.trim() && confirmed && (removing || (subject && type && externalId && !problem && (!shared || canShare)))
  const dirty = Boolean(reason || confirmed || identifier || type || shared)
  const signature = JSON.stringify([subjectId,subject && choice(subject),household?.id,canShare,type,externalId,reason,shared,removing?.id])
  // Changes in another tab must never carry a prior household confirmation forward.
  useEffect(() => { confirm(false); setError('') },[signature])
  useEffect(() => {
    if (!dirty) return
    const leave = (ev:Event) => { if (!ev.defaultPrevented && (pending.current || !discard())) ev.preventDefault() }
    const unload = (ev:BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = true }
    window.addEventListener('omj:before-route',leave)
    window.addEventListener('beforeunload',unload)
    return () => {
      window.removeEventListener('omj:before-route',leave)
      window.removeEventListener('beforeunload',unload)
    }
  },[dirty])
  const save = async () => {
    if (busy || pending.current || !ready) return
    pending.current = true
    setError('')
    if (receipt.current.signature !== signature) receipt.current = {signature,key:requestId()}
    try {
      await command(removing ? 'orthodox.revokeReference' : 'orthodox.linkReference',
        removing ? {id:removing.id,reason:reason.trim()} : {
          personId:subjectId,recordSystem:'OM Records',type,externalId,authorizationReason:reason.trim(),
          visibleToFamily:shared,...(shared ? {householdId:household?.id} : {}),
        },receipt.current.key)
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this reference. Try again.')
    } finally { pending.current = false }
  }
  return <ConfirmDialog open title={removing ? 'Revoke access?' : 'Link an OM Records reference'}
    description={removing ? 'This ends access in Journey for everyone, including the household. The official register is unchanged.'
      : 'Use a fictional identifier. OM Records keeps the original register.'}
    className="reference-edit" confirmLabel={removing ? 'Revoke reference access' : 'Authorize and link reference'}
    intent={removing ? 'danger' : 'primary'} confirmDisabled={!ready} busy={busy} error={error} onConfirm={save}
    onCancel={() => { if (!pending.current && (!dirty || discard())) close() }}>
    <div className="reference-fields">
      {removing ? <div className="reference-summary"><strong>{person ? identity(person) : 'Unavailable profile'} · {human(removing.type)}</strong>
        <span>{removing.authorizationReason}</span>
        <span>{removing.visibleToFamily ? 'Shared with household' : 'Priest only'}</span></div> : <>
        {!person && <Field label="Find a parishioner" type="search" autoComplete="off" value={query}
          placeholder="Person, baptismal name or household" disabled={busy}
          onChange={event => { find(event.target.value); select(''); share(false) }}/>}
        <Field label="Parish person" kind="select" required disabled={busy || Boolean(person)} value={subjectId}
          options={[empty,...choices.map(row => ({value:row.id,label:choice(row)}))]}
          help={!choices.length ? 'No matching person. Try a different name.' : undefined}
          onChange={event => { select(event.target.value); share(false) }}/>
        <Field label="Reference type" kind="select" required value={type} disabled={busy}
          options={[{value:'',label:'Choose a register'},...REFERENCE_TYPES.map(value => ({value,label:human(value)}))]}
          onChange={event => { setType(event.target.value); if (event.target.value === 'burial') share(false) }}/>
        <div className="reference-key">
          <Field label="Fictional identifier" maxLength={120} required autoComplete="off" value={identifier} disabled={busy}
            error={problem} onChange={event => setId(event.target.value)}/>
          <Button tone="secondary" size="sm" disabled={busy} onClick={() => setId('FICTIONAL-OMR-' + requestId().slice(0,12).toUpperCase())}>Generate sample</Button>
        </div>
        <Field label="Who can see this link?" kind="select" required disabled={busy || !canShare}
          value={shared ? 'household' : 'private'} options={[{value:'private',label:'Priest only'},
            {value:'household',label:'Share with this household'}]}
          help={shared && canShare ? 'Shared with ' + household?.name + '. Household members can reveal the identifier.' :
            type === 'burial' ? 'Burial references stay with the priest.' :
            subject && !canShare ? 'Household sharing requires a current member on an active roster.' : 'The link stays private unless you choose to share it.'}
          onChange={event => share(event.target.value === 'household')}/>
      </>}
      <Field label={removing ? 'Revocation reason' : 'Priest authorization reason'} kind="textarea" rows={2} maxLength={1000}
        required disabled={busy} value={reason} onChange={event => setReason(event.target.value)}/>
      <label className="reference-confirm">
        <input type="checkbox" disabled={busy} checked={confirmed} onChange={event => confirm(event.target.checked)}/>
        <span>{!removing && subject && hints.has(subject.id) && <><strong>{identity(subject)}</strong><br/></>}
          {removing ? 'I confirm that this link should be withdrawn.' : 'I verified the person, register and sharing permission.'}</span>
      </label>
    </div>
  </ConfirmDialog>
}
