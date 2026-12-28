import { useState } from 'react'
import { useChms } from '../../api'
import { useRecordPages } from '../../RecordPages'
import { Button, Field, nameOf, StatusBadge } from '../../ui'
import { IMPORT_FIELDS, type ImportReview } from '../import'
import { captions, fullName, type Entry, type Mapping, type Sheet } from './columns'
import { HomePreview } from './MatchColumns'

export type Checked = { entry:Entry; review:ImportReview }
export type Edit = { index:number; draft:Record<string,string> }
interface Props {
  checked:Checked[]; skipped:Set<number>; sheet:Sheet; mapping:Mapping; group:string
  edit: Edit|null; setEdit:(edit: Edit|null)=>void; update:(edit:Edit)=>void
  exclude:(index:number)=>void; restore:()=>void
  approved:boolean; approve:(approved:boolean)=>void; current:boolean
}

function Why({row,checked,group}:{row:Checked;checked:Checked[];group:string}) {
  const {state} = useChms()
  const {entry,review} = row
  const profile = (id:string) => {
    const other = id.match(/^import-row-(\d+)$/)
    if (other) {
      const item = checked[Number(other[1])-1]?.entry
      return item ? fullName(item.values) + ' · Entry ' + (item.index+1) : 'Another entry in the file'
    }
    const person = state.collections.people.find(p => p.id === id)
    return person ? nameOf(person) + ' · ' + id : 'Existing directory profile'
  }
  const mapped = IMPORT_FIELDS.filter(field => !!entry.values[field])
  return <>
    {review.error && <p className="bulk-error">{review.error}</p>}
    {review.matches.length > 0 && <div className="bulk-flags">
      <b>{review.status === 'duplicate' ? 'Possible duplicate' : 'Check a shared detail'}</b>
      {review.matches.map(match => <p key={match.id}>{profile(match.id)} · Same {match.by.join(', ')}</p>)}
      {review.matchCount > review.matches.length && <p>+ {review.matchCount-review.matches.length} other possible matches</p>}
    </div>}
    <details className="bulk-details">
      <summary>Review fields</summary>
      <dl>{mapped.map(field => <div key={field}><dt>{captions[field]}</dt><dd>{entry.values[field]}</dd></div>)}
        {group && <div><dt>Household</dt><dd>{review.groupSize === 1 ? 'Separate' : review.groupSize+' people together'}</dd></div>}
      </dl>
    </details>
  </>
}

export default function CheckPeople({checked,skipped,sheet,mapping,group,edit,setEdit,update,exclude,restore,approved,approve,current}:Props) {
  const [issuesOnly,filter] = useState(false)
  const included = checked.filter(row => !skipped.has(row.entry.index))
  const needs = included.filter(row => row.review.status !== 'ready' || row.review.matchCount)
  const blocked = included.filter(row => row.review.status !== 'ready')
  const issues = issuesOnly && needs.length > 0
  const shown = issues ? needs : included
  const page = useRecordPages('Entries',shown.length,JSON.stringify([issues,checked.length]),{fixedSize:10,singular:'entry'})
  if (edit) {
    const controls = IMPORT_FIELDS.filter(key => !!mapping[key]).map(key => ({label:captions[key],column:mapping[key]!}))
    if (group && !controls.some(item => item.column === group)) controls.push({label:'Family code',column:group})
    return <form className="bulk-editor" onSubmit={event => {event.preventDefault();update(edit)}}>
      <h3>Correct entry {edit.index+1}</h3>
      <p>These changes apply only to this import. The file on your device stays as it is.</p>
      <div className="bulk-fields">
        {controls.map(({label,column}) => <Field key={column} label={label} autoComplete="off" value={edit.draft[column] ?? ''}
          onChange={event => setEdit({...edit,draft:{...edit.draft,[column]:event.target.value}})}/>)}
      </div>
      <div className="bulk-actions">
        <Button type="submit">Check changes</Button>
        <Button tone="quiet" onClick={() => setEdit(null)}>Cancel edit</Button>
      </div>
    </form>
  }
  return <>
    <div className="bulk-toolbar">
      <h3>{!current ? 'Check the remaining entries' : blocked.length ? 'Resolve possible duplicates and errors' : 'Review before adding'}</h3>
      {!!needs.length && <Button tone="secondary" size="sm" aria-pressed={issues} onClick={() => filter(!issues)}>
        {issues ? 'Show all entries' : 'Show flagged ('+needs.length+')'}</Button>}
    </div>
    {skipped.size > 0 && <div className="bulk-toolbar bulk-skips">
      <span>{skipped.size} skipped in this batch</span>
      <Button size="sm" tone="quiet" onClick={restore}>Restore skipped entries</Button>
    </div>}
    <div className="bulk-start">
      <div>
        {shown.length > 10 && page.controls}
        {shown.slice(page.start,page.end).map(row => {
          const {entry,review} = row
          const name = fullName(entry.values)
          const status = review.status === 'invalid' ? 'Needs a fix' : review.status === 'duplicate' ? 'Duplicate' :
            review.matchCount ? 'Check details' : 'Ready'
          return <article key={entry.index} className="bulk-check" aria-label={'Entry '+(entry.index+1)+', '+name}>
            <div className="bulk-toolbar">
              <div><small>Entry {entry.index+1}</small><b>{name}</b></div>
              {current && <StatusBadge label={status} tone={status === 'Ready' ? 'success' : 'warning'}/>}
            </div>
            <p>{[entry.values.email,entry.values.phone,entry.values.birthDate].filter(Boolean).join(' · ')}</p>
            {current && <Why row={row} checked={checked} group={group}/>}
            <div className="bulk-actions">
              <Button tone="secondary" size="sm" onClick={() => setEdit({index:entry.index,draft:sheet.rows[entry.index]})}>Edit entry</Button>
              <Button tone="quiet" size="sm" onClick={() => exclude(entry.index)}>Skip entry</Button>
            </div>
          </article>
        })}
        {page.footer}
        {!included.length && <p>All entries are skipped. Restore them to continue or choose another file.</p>}
      </div>
      <aside className="bulk-aside">
        <h3>This import</h3>
        <HomePreview entries={included.map(item => item.entry)}/>
        {!current ? <p>Check the list again before adding anyone to the directory.</p>
          : blocked.length ? <p>Correct or skip {blocked.length === 1 ? 'the flagged entry' : blocked.length+' flagged entries'}. No profiles will be merged.</p>
          : <><p>Everyone starts with a private profile and no email or text consent.</p>
            <label className="bulk-confirm"><input type="checkbox" checked={approved} onChange={event => approve(event.target.checked)}/>
              I reviewed these people and their new households.</label>
          </>}
      </aside>
    </div>
  </>
}
