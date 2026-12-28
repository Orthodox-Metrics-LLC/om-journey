import { useRef, useState } from 'react'
import { useChms } from '../../api'
import { ChmsError } from '../../core'
import { ChmsIcon } from '../../ChmsApp'
import { Button, Link, nameOf, Notice, Panel } from '../../ui'
import type { ImportReview } from '../import'
import { homes, people, prepareRows, suggestMapping, validateMapping, type Sheet } from './columns'
import CheckPeople, { type Checked, type Edit } from './CheckPeople'
import MatchColumns from './MatchColumns'
import ImportSource from './ImportSource'
import MergePeople from './MergePeople'
import { useDirectoryChange } from './useDirectoryChange'
import './review.css'

type FileData = {sheets:Sheet[]; csv:string}
type Saved = {ids:string[]; households:number}

function Steps({active}:{active:number}) {
  return <ol className="bulk-steps" aria-label="Import progress">
    {['Choose file','Match columns','Review & add'].map((text,i) =>
      <li key={text} aria-current={active === i ? 'step' : undefined} data-done={active>i}>
        <span>{active>i ? <ChmsIcon name="check"/> : i+1}</span>{text}
      </li>)}
  </ol>
}

function Batch({file,back,finish,focus}:{file:FileData;back:()=>void;finish:(result:Saved)=>void;focus:()=>void}) {
  const {command, state, clearNotice} = useChms()
  const {busy,save,mayClose} = useDirectoryChange(true,'Discard this import and its local changes?')
  const [sheets,setSheets] = useState(file.sheets)
  const [active,select] = useState(0)
  const [mapping,match] = useState(() => suggestMapping(Object.keys(sheets[0].rows[0])))
  const [group,groupBy] = useState('')
  const [skipped,skip] = useState(new Set<number>())
  const [checked,setChecked] = useState<Checked[]>([])
  const [revision,setRevision] = useState(-1)
  const [approved,approve] = useState(false)
  const [error,problem] = useState('')
  const [edit,setEdit] = useState<Edit|null>(null)
  const [retry,uncertain] = useState(false)
  const checking = useRef(false)
  const sheet = sheets[active]
  const entries = prepareRows(sheet,mapping,group,skipped)
  const reviewed = !!checked.length
  const current = revision === state.revision && entries.length === checked.length
  const ready = reviewed && current && checked.every(item => item.review.status === 'ready')
  function invalidate() {
    setChecked([])
    setRevision(-1)
    approve(false)
    problem('')
    uncertain(false)
    focus()
  }
  function changeSheet(index:number) {
    select(index)
    match(suggestMapping(Object.keys(sheets[index].rows[0])))
    groupBy('')
    skip(new Set())
    invalidate()
  }
  function changeSkipped(value:Set<number>) {
    skip(value)
    setRevision(-1)
    approve(false)
    problem('')
    uncertain(false)
  }
  async function check(source = sheet) {
    if (busy || checking.current || validateMapping(mapping)) return
    const checkingRows = prepareRows(source,mapping,group,skipped)
    if (!checkingRows.length) return
    checking.current = true
    approve(false)
    problem('')
    uncertain(false)
    try {
      const result = await command('people.import',{version:2,reviewOnly:true,rows:checkingRows.map(item => item.values)})
      clearNotice()
      const review:ImportReview[] = result.review
      if (!Number.isSafeInteger(result.reviewedRevision) || !Array.isArray(review) || review.length !== checkingRows.length || review.some((item,i) =>
        item?.index !== i || !['ready','invalid','duplicate'].includes(item.status) || !Number.isSafeInteger(item.matchCount) ||
        !Array.isArray(item.matches) || item.matches.some(hit => typeof hit.id !== 'string' || !Array.isArray(hit.by)))) {
        throw new Error('The complete review was unavailable. Check the batch again.')
      }
      setChecked(review.map(item => ({review:item,entry:checkingRows[item.index]})))
      setRevision(result.reviewedRevision)
      setEdit(null)
      focus()
    } catch (err) {
      problem(err instanceof Error ? err.message : 'Could not review the file. Try again.')
    } finally { checking.current = false }
  }
  function correct({index,draft}:Edit) {
    const updated = {...sheet,rows:sheet.rows.map((row,i) => index === i ? draft : row)}
    setSheets(sheets.map((item,i) => active === i ? updated : item))
    setRevision(-1)
    void check(updated)
  }
  async function commit() {
    if (!ready || !approved || busy || edit) return
    problem('')
    try {
      const result = await save('people.import',{version:2,reviewOnly:false,rows:entries.map(item => item.values)})
      if (result?.ids) finish({ids:result.ids,households:result.householdCount})
    } catch (err) {
      clearNotice()
      if (err instanceof ChmsError && err.status < 500) {
        setRevision(-1)
        approve(false)
        uncertain(false)
        problem(err.message + ' Check the batch again before saving.')
      } else {
        uncertain(true)
        problem('The parish did not confirm the result. Retry the same batch to check the result without adding anyone twice.')
      }
    }
  }

  return <>
    <Steps active={reviewed ? 2 : 1}/>
    <fieldset disabled={busy || retry}>
      {!reviewed ? <MatchColumns {...{sheets,active,mapping,match,group,groupBy,entries}} select={changeSheet}/>
        : <CheckPeople {...{sheet,checked,skipped,group,mapping,edit,approved,approve,current}}
          setEdit={value => {if (value?.index !== edit?.index) focus();setEdit(value);approve(false);problem('')}} update={correct}
          exclude={index => changeSkipped(new Set([...skipped,index]))}
          restore={() => {changeSkipped(new Set());invalidate()}}/>}
    </fieldset>
    {error && <Notice tone="danger">{error}</Notice>}
    {!edit && <div className="bulk-foot">
        <Button tone="quiet" disabled={busy || retry} onClick={() => {if (reviewed) invalidate();else if (mayClose()) back()}}>
          {reviewed ? 'Back to columns' : file.csv ? 'Back to pasted CSV' : 'Choose another file'}
        </Button>
        {ready ? <Button busy={busy} disabled={!approved} onClick={() => void commit()}>
          {retry ? 'Retry this batch' : 'Add '+people(entries.length)}
        </Button> : <Button disabled={!!validateMapping(mapping) || !entries.length || reviewed && current} busy={busy}
          onClick={() => void check()}>{reviewed ? 'Check again' : 'Review '+people(entries.length)}</Button>}
      </div>}
  </>
}

export default function ImportDesk() {
  const {context,state} = useChms()
  const [mode,show] = useState<'import'|'merge'>('import')
  const [file,setFile] = useState<FileData>()
  const [csv,paste] = useState('')
  const [saved,complete] = useState<Saved>()
  const top = useRef<HTMLDivElement>(null)
  const focus = () => requestAnimationFrame(() => {
    const target = top.current?.querySelector<HTMLElement>('.chms-panel-heading h2')
    if (!target) return
    target.tabIndex = -1
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
  })
  const compare = ['administrator','priest'].includes(context.role) ? () => {show('merge');paste('');focus()} : undefined
  const title = mode === 'merge' ? 'Compare profiles' : saved ? 'People added' : 'Import people'
  const again = () => {show('import');complete(undefined);focus()}
  return <div className="bulk-desk" ref={top}>
    <Panel title={title}>
      {mode === 'merge' ? <MergePeople back={again}/>
        : saved ? <div className="bulk-result">
          <h3>{people(saved.ids.length)} · {homes(saved.households)}</h3>
          <p>Open a profile to review the new household or plan a welcome.</p>
          <ul>{saved.ids.slice(0,8).map(id => <li key={id}>
            <Link href={'/people/'+id}>{nameOf(state.collections.people.find(row => row.id === id))} · {id}</Link>
          </li>)}</ul>
          <div className="bulk-actions">
            <Link href="/people">View directory</Link>
            <Button tone="secondary" onClick={again}>Import another file</Button>
          </div>
        </div> : file ? <Batch file={file} focus={focus} back={() => {paste(file.csv);setFile(undefined);focus()}}
          finish={result => {complete(result);setFile(undefined);paste('');focus()}}/>
        : <><Steps active={0}/><ImportSource initialCsv={csv} compare={compare}
          load={(sheets,csv='') => {setFile({sheets,csv});focus()}}/></>}
    </Panel>
  </div>
}
