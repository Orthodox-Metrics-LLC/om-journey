import { useEffect, useRef, useState } from 'react'
import { ChmsIcon } from '../../ChmsApp'
import { Button, download, Field, Notice } from '../../ui'
import { readDirectoryWorkbook } from '../../people-excel'
import { useDirectoryChange } from './useDirectoryChange'
import { csvSheet, type Sheet } from './columns'

const sample = [
  'First name,Last name,Email,Household name,Family code',
  'Anna,Vales,anna.vales@example.invalid,Vales household,F01',
  'Elias,Vales,elias.vales@example.invalid,Vales household,F01',
  'Sofia,River,sofia.river@example.invalid,River household,F02',
].join('\r\n')

function Folder() {
  return <svg viewBox="0 0 144 98" width="128" height="87" aria-hidden="true" className="bulk-folder">
    <ellipse cx="73" cy="90" rx="60" ry="5" fill="currentColor" opacity=".1"/>
    <path d="M23 25q0-6 6-6h23l11 9h53q5 0 5 6v48q0 6-6 6H30q-7 0-7-7Z" fill="#b7853c"/>
    <g className="bulk-papers">
      <path d="m32 27 59-20 14 50-60 16Z" fill="#dce6f1" stroke="#69809a"/>
      <path d="M39 18 96 6l12 53-57 13Z" fill="#f5f8fc" stroke="#69809a"/>
      <g transform="rotate(6 79 36)">
        <rect x="49" y="9" width="63" height="61" rx="4" fill="#fffaf0" stroke="#647d98"/>
        <circle cx="62" cy="24" r="6" fill="#d8ae65"/>
        <path d="M54 40q8-16 16 0Z" fill="#d8ae65"/>
        <path d="M75 23h28m-28 7h19m-19 7h25" stroke="#56708d" strokeWidth="2.6" strokeLinecap="round"/>
      </g>
    </g>
    <path d="M15 45q-1-5 5-5h38l9 7h48q4 0 5 5l6 31q1 5-5 5H30q-7 0-8-6Z" fill="#244966" stroke="#112f4a"/>
    <path d="M17 47 24 80q1 5 6 5h90" stroke="#537694" fill="none"/>
    <path d="M70 55v22m-8-15h16m-12-4h8m-8 11 8 4" stroke="#f2d197" strokeWidth="2" strokeLinecap="round"/>
  </svg>
}

export default function ImportSource({load, compare, initialCsv}:{
  load:(sheets:Sheet[],csv?:string)=>void; compare?:()=>void; initialCsv:string
}) {
  const [csv, paste] = useState(initialCsv)
  const [mode, choose] = useState<'file'|'paste'>(initialCsv ? 'paste' : 'file')
  const [dragging, drag] = useState(false)
  const [reading, read] = useState(false)
  const [error, problem] = useState('')
  const input = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mode === 'paste') input.current?.querySelector('textarea')?.focus()
  }, [mode])
  const picker = useRef<HTMLInputElement>(null)
  const {mayClose} = useDirectoryChange(!!csv.trim() || reading,'Leave this import and clear the file or pasted text?')
  function parse(input:string) {
    try { load([csvSheet(input,'Pasted CSV')],input) }
    catch (error) { problem(error instanceof Error ? error.message : 'Check your CSV and try again.') }
  }
  async function open(files:FileList) {
    if (!files.length || reading) return
    problem('')
    if (files.length !== 1) return problem('Choose one file at a time.')
    const file = files[0]
    if (file.size > 2_000_000) return problem('Choose a file smaller than 2 MB or split it into batches.')
    if (!/\.(xlsx|csv)$/i.test(file.name)) return problem('Choose a CSV or Excel .xlsx file. Save older Excel files as .xlsx first.')
    if (csv && !mayClose()) return
    read(true)
    try {
      const sheets = /\.xlsx$/i.test(file.name) ? await readDirectoryWorkbook(await file.arrayBuffer())
        : [csvSheet(await file.text(),file.name)]
      load(sheets)
    } catch (error) { problem(error instanceof Error ? error.message : 'Check your file and try again.') }
    finally { read(false) }
  }
  return <div className="bulk-start">
    <div className="bulk-input" ref={input}>
      {mode === 'file' ? <>
        <div className="bulk-drop" data-dragging={dragging}
          onDragOver={event => {event.preventDefault();drag(true)}}
          onDragLeave={event => {if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) drag(false)}}
          onDrop={event => {event.preventDefault();drag(false);void open(event.dataTransfer.files)}}>
          <Folder/>
          <h3>Bring in your directory</h3>
          <p>Drop one CSV or Excel file here.</p>
          <input type="file" ref={picker} hidden aria-label="Read local CSV or Excel workbook" accept=".csv,.xlsx" disabled={reading}
            onChange={event => {if (event.target.files) void open(event.target.files);event.target.value = ''}}/>
          <Button busy={reading} onClick={() => picker.current?.click()}>Choose a file</Button>
          <small>.csv or .xlsx · 500 people · 2 MB max</small>
        </div>
        <div className="bulk-actions">
          <Button tone="quiet" disabled={reading} onClick={() => {choose('paste');problem('')}}>Paste CSV instead</Button>
          <Button tone="quiet" disabled={reading} onClick={() => parse(sample)}>Try a sample</Button>
        </div>
      </> : <>
        <Field label="CSV with header row" kind="textarea" value={csv} autoComplete="off" rows={8}
          placeholder={'First name,Last name,Email\nAnna,Vales,anna@example.invalid'}
          onChange={event => {paste(event.target.value);problem('')}}/>
        <div className="bulk-actions">
          <Button disabled={!csv.trim()} onClick={() => parse(csv)}>Match columns</Button>
          <Button tone="quiet" onClick={() => {if (mayClose()) {paste('');choose('file');problem('')}}}>Choose a file instead</Button>
        </div>
      </>}
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
    <aside className="bulk-aside">
      <h3>Before you start</h3>
      <p>Use one row per person. Include first and last names, with a heading for each column.</p>
      <Button tone="secondary" size="sm" onClick={() => download('people-import-template.csv','firstName,lastName,email,phone,householdName,familyCode,birthDate,ecclesiasticalName,baptismalName\r\n')}>Download CSV template</Button>
      <div className="bulk-tip"><ChmsIcon name="check"/><p>Use fictional data here. Only the fields you match go to the demo parish for review.</p></div>
      {compare && <div className="bulk-second">
        <h3>Two profiles for one person?</h3>
        <p>Compare existing profiles before deciding which one to keep.</p>
        <Button tone="secondary" disabled={reading} onClick={() => {if (mayClose()) compare()}}>Compare profiles</Button>
      </div>}
    </aside>
  </div>
}
