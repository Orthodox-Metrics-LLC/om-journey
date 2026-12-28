import { useEffect, useRef, useState } from 'react'
import { useChms } from '../../api'
import { Button, Field, Link, nameOf, Notice } from '../../ui'
import { ChmsError, type ChmsRow } from '../../core'
import type { MergeReview } from '../../modules/merge-review'
import { Monogram } from '../FamilyWelcome'
import { familyIndex, familyQuery, possibleMatches } from '../welcome'
import { useDirectoryChange } from './useDirectoryChange'

function Finder({keep,selected,other,pick}:{keep:boolean; selected?:ChmsRow; other?:ChmsRow; pick:(id:string)=>void}) {
  const {state} = useChms()
  const [query,search] = useState('')
  const people = state.collections.people.filter(row => row.id !== other?.id)
  const households = new Map(state.collections.households.map(row => [row.id,row.name]))
  const include = familyQuery(query)
  const hints = !query.trim() && other ? possibleMatches(people,other) : []
  const matches = query.trim().length >= 2 ? people.filter(row => include(familyIndex([
    row.firstName,row.lastName,row.id,row.ecclesiasticalName,row.email,row.phone,households.get(row.householdId),
  ]))) : hints.map(item => item.person)
  const label = keep ? 'Profile to keep' : 'Duplicate profile'
  const finder = useRef<HTMLElement>(null)
  function choose(id:string) {
    pick(id)
    search('')
    requestAnimationFrame(() => finder.current?.querySelector<HTMLElement>(id ? '.bulk-picked button' : 'input')?.focus({preventScroll:true}))
  }
  return <section ref={finder} data-keep={keep} className="bulk-finder">
    <h3>{keep ? 'Keep this profile' : 'Remove this duplicate'}</h3>
    {selected ? <div className="bulk-picked">
      <Monogram firstName={selected.firstName} lastName={selected.lastName} photo={selected.photoDataUrl}/>
      <div><b>{nameOf(selected)}</b><small>{selected.id} · {selected.status}</small></div>
      <Button size="sm" tone="quiet" aria-label={'Change '+label.toLowerCase()} onClick={() => choose('')}>Change</Button>
    </div> : <>
      <Field label={label} type="search" autoComplete="off" value={query} placeholder="Name, email, phone or ID" onChange={e => search(e.target.value)}/>
      <p role="status">{hints.length ? 'Possible matches · Verify both profiles' : query.trim().length < 2 ? 'Type at least two characters.' :
        matches.length > 8 ? 'Showing 8 of '+matches.length+'. Narrow your search.' : !matches.length ? 'No other profiles match.' : ''}</p>
      {matches.slice(0,8).map(person => <button type="button" key={person.id} onClick={() => choose(person.id)} className="bulk-person">
        <Monogram firstName={person.firstName} lastName={person.lastName} photo={person.photoDataUrl}/>
        <span><b>{nameOf(person)}</b><small>{[person.id,households.get(person.householdId),person.birthDate].filter(Boolean).join(' · ')}</small></span>
      </button>)}
    </>}
  </section>
}

function Differences({source,target}:{source:ChmsRow;target:ChmsRow}) {
  const {state} = useChms()
  const details = (person:ChmsRow) => {
    const household = state.collections.households.find(row => row.id === person.householdId)
    return {
      'Household': [household?.name,person.householdId].filter(Boolean).join(' · '),
      'Birth date':person.birthDate, 'Ecclesiastical name':person.ecclesiasticalName,
      'Baptismal name':person.baptismalName, 'Email':person.email,'Phone':person.phone,'Address':person.address,
      'Directory':person.directoryVisible ? (person.directoryContactVisible ? 'Name and contact' : 'Name only') : 'Private',
      'Email consent':person.emailConsent ? 'Yes' : 'No', 'Text consent':person.smsConsent ? 'Yes' : 'No',
    }
  }
  const a = details(source), b = details(target)
  const [different,filter] = useState(false)
  const keys = (Object.keys(a) as (keyof typeof a)[]).filter(key => a[key] || b[key])
  const count = keys.filter(key => a[key] !== b[key]).length
  return <>
    {count > 0 && <button className="bulk-toggle" type="button" aria-pressed={different} onClick={() => filter(!different)}>
      {different ? 'Show all fields' : 'Show differences only ('+count+')'}
    </button>}
    <dl className="bulk-diff">
    <div><dt>Profile</dt><dd>Remove · {source.id}</dd><dd>Keep · {target.id}</dd></div>
    {keys.map(key => (!different || a[key] !== b[key]) && <div key={key} data-different={a[key] !== b[key]}>
      <dt>{key}</dt><dd>{a[key] || '—'}</dd><dd>{b[key] || '—'}</dd>
    </div>)}
    </dl>
  </>
}

export default function MergePeople({back}:{back:()=>void}) {
  const {context,state,refresh,clearNotice} = useChms()
  const [pair,setPair] = useState({sourceId:'',targetId:''})
  const [review,show] = useState<MergeReview>()
  const [note,write] = useState('')
  const [approved,approve] = useState(false)
  const [saved,complete] = useState('')
  const [error,problem] = useState('')
  const [interrupted,lost] = useState(false)
  const [loadError,loadProblem] = useState('')
  const [reload,retry] = useState(0)
  const {busy,save,mayClose} = useDirectoryChange(!saved && (!!note || approved),'Discard your merge review and approval reason?')
  const source = state.collections.people.find(row => row.id === pair.sourceId)
  const target = state.collections.people.find(row => row.id === pair.targetId)
  const revision = state.revision
  const {role,tenantId} = context
  const stale = review && review.revision !== revision
  const ready = source && target && review?.allowed && review.sourceId === source.id && review.targetId === target.id && !stale
  useEffect(() => {
    show(undefined)
    approve(false)
    loadProblem('')
    if (!pair.sourceId || !pair.targetId || saved) return
    const abort = new AbortController()
    async function check() {
      try {
        const response = await fetch('/api/chms/merge-review',{method:'POST',signal:abort.signal,cache:'no-store',
          headers:{'Content-Type':'application/json','X-OM-Demo-Role':role,'X-OM-Tenant':tenantId},body:JSON.stringify(pair)})
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Could not check these profiles.')
        if (result.sourceId !== pair.sourceId || result.targetId !== pair.targetId || !Number.isSafeInteger(result.revision) ||
          typeof result.allowed !== 'boolean' || !Number.isSafeInteger(result.relationshipCount) ||
          ![result.blockers,result.warnings,result.addedTags].every(values => Array.isArray(values) && values.every(value => typeof value === 'string')) ||
          result.allowed !== (result.blockers.length === 0)) {
          throw new Error('The comparison changed. Check both profiles again.')
        }
        if (!abort.signal.aborted) show(result)
      } catch (error) {
        if (!abort.signal.aborted) loadProblem(error instanceof Error ? error.message : 'Could not check these profiles.')
      }
    }
    void check()
    return () => abort.abort()
  },[pair,role,tenantId,saved,reload])
  function choose(sourceId:string,targetId:string) {
    if (interrupted || !mayClose()) return
    show(undefined)
    setPair({sourceId,targetId})
    write('')
    approve(false)
    problem('')
  }
  async function recheck() {
    show(undefined)
    approve(false)
    clearNotice()
    problem('')
    try { await refresh();retry(i => i+1) }
    catch { loadProblem('Could not refresh the directory. Try again.') }
  }
  async function merge() {
    if (!ready || !approved || !note.trim() || busy) return
    try {
      const result = await save('people.merge',{...pair,reason:note.trim(),expectedRevision:review.revision})
      if (result?.record?.id === target.id) {
        lost(false)
        complete(target.id)
        write('')
        approve(false)
        problem('')
      }
    } catch (error) {
      clearNotice()
      if (error instanceof ChmsError && error.status < 500) {
        // The server declined the change. Only a fresh comparison can
        // authorize another attempt, even with the same profiles.
        lost(false)
        show(undefined)
        approve(false)
        loadProblem(error.message)
      } else {
        // A dropped response may follow a successful write. Freeze the pair
        // until the user can recover the original receipt with the same key.
        lost(true)
        problem('The parish did not confirm the result. Retry to check the same merge without repeating it.')
      }
    }
  }
  if (saved) return <div className="bulk-result">
    <h3>Profiles merged</h3><p>The retained profile keeps its contact details and permissions.</p>
    <div className="bulk-actions"><Link href={'/people/'+saved}>Open {nameOf(target)}</Link>
      <Button onClick={back} tone="quiet">Back to import</Button></div>
  </div>
  return <>
    <fieldset disabled={busy || interrupted}>
    <div className="bulk-toolbar">
      <p>Choose two profiles for the same person. The parish will check their links before you decide.</p>
      <Button tone="quiet" size="sm" onClick={() => {if (mayClose()) back()}}>Back to import</Button>
    </div>
    <div className="bulk-pair">
      <Finder selected={source} other={target} keep={false} pick={id => choose(id,pair.targetId)}/>
      <Finder selected={target} other={source} keep pick={id => choose(pair.sourceId,id)}/>
    </div>
    {source && target && <>
      <div className="bulk-toolbar">
        <h3>Check the differences</h3>
        <Button size="sm" tone="secondary" onClick={() => choose(target.id,source.id)}>Swap profiles</Button>
      </div>
      {!review && !loadError && <p role="status">Checking links and household history…</p>}
        {review && !stale && review.blockers.length > 0 && <Notice title="These profiles must stay separate" tone="warning">
          <ul>{review.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </Notice>}
      <Differences key={source.id+target.id} source={source} target={target}/>
      {review && !stale && <div className="bulk-verdict">
        {ready && <>
          <h3>Before you merge</h3>
          <p>Linked items move to {nameOf(target)}. This keeps their household, membership, contact details and permissions.</p>
          {review.relationshipCount > 0 && <p>Family links checked · {review.relationshipCount}</p>}
          {!!review.addedTags.length && <p>Tags to carry over · {review.addedTags.join(', ')}</p>}
          {review.warnings.length > 0 && <ul>{review.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
          <Field kind="textarea" rows={2} required autoComplete="off" label="Approval reason" value={note} maxLength={500}
            placeholder="How did you verify these are the same person?" onChange={event => {write(event.target.value);approve(false)}}/>
          <label className="bulk-confirm"><input type="checkbox" checked={approved} disabled={!note.trim()} onChange={event => approve(event.target.checked)}/>
            I verified this is one person. Remove {source.id} and keep {target.id}. I understand this can’t be undone here.</label>
          {!interrupted && <Button tone="danger" busy={busy} disabled={!approved || !note.trim()} onClick={() => void merge()}>
            Merge into {target.id}
          </Button>}
        </>}
      </div>}
    </>}
    </fieldset>
    {interrupted ? <Notice tone="warning">{error}
      <Button busy={busy} onClick={() => void merge()}>Retry merge</Button>
    </Notice> : (stale || loadError) && <Notice tone="warning">
      {stale ? 'The directory changed. Refresh and review both profiles before merging.' : error || loadError}
      <Button tone="quiet" onClick={() => void recheck()}>Refresh comparison</Button>
    </Notice>}
  </>
}
