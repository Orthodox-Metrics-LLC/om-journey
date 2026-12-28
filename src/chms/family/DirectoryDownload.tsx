import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { Button, download } from '../ui'
import { exportPeople } from '../modules/people'
import { exportDirectoryWorkbook } from '../people-excel'
import { contactColumns, directoryFile, sharedColumns, type Listing } from './member-directory'

type Format = 'csv' | 'xlsx'
type Prepared = { content: Blob | string; format: Format; signature: string; revision: number }
type DownloadProps = {
  count: number
  signature: string
  filename: string
  description: string
  create: (format: Format) => Promise<Blob | string>
  member?: boolean
}

export function MemberDownload({ rows }: { rows: Listing[] }) {
  const grid = useMemo(() => sharedColumns(rows), [rows])
  const count = Math.max(0, grid.length - 1)
  return <VerifiedFile member count={count} filename="parish-directory" signature={JSON.stringify(grid)}
    create={format => directoryFile(grid, format)}
    description={count + ' matching ' + (count === 1 ? 'listing' : 'listings') + ' across all pages. Keep this file private.'}/>
}

export function OfficeDownload({ rows }: { rows: ChmsRow[] }) {
  const { context } = useChms()
  const office = can(context, 'people.manage')
  const grid = useMemo(() => office ? [] : contactColumns(rows, context), [rows, context, office])
  const count = office ? rows.length : Math.max(0, grid.length - 1)
  const description = office
    ? 'Includes private profile details from every matching page. For parish office use only.'
    : context.role === 'treasurer'
      ? 'Only donor and directory contacts. Private household profiles are excluded.'
      : 'Shared directory contacts only. Private household profiles are excluded.'
  return <VerifiedFile count={count} filename={'people-' + DEMO_DATE}
    signature={JSON.stringify(office ? rows.map(row => row.id) : grid)}
    create={async format => !office ? directoryFile(grid, format)
      : format === 'csv' ? exportPeople(rows) : exportDirectoryWorkbook(rows)}
    description={count.toLocaleString('en-US') + (count === 1 ? ' person. ' : ' people. ') + description}/>
}

// A role can access private fields on an individual profile without having
// office export rights. Build the permitted columns first and verify the
// current role, parish revision and filtered selection before releasing it.
function VerifiedFile({ count, signature, filename, description, create, member }: DownloadProps) {
  const {state,context,role,checkWork,busy} = useChms()
  const [working,prepare] = useState<Format>()
  const [ready,confirm] = useState<Prepared>()
  const [message,explain] = useState('')
  const pending = useRef<AbortController | null>(null)
  const path = location.pathname
  const changed = 'The directory changed. Review the latest results before downloading.'
  useLayoutEffect(() => {
    function cancel() {
      pending.current?.abort()
      pending.current = null
    }
    function clear() {
      cancel()
      prepare(undefined)
      confirm(undefined)
      explain('')
    }
    const hide = () => { if (document.hidden) clear() }
    clear()
    window.addEventListener('pagehide',clear)
    document.addEventListener('visibilitychange',hide)
    return () => {
      cancel()
      window.removeEventListener('pagehide',clear)
      document.removeEventListener('visibilitychange',hide)
    }
  },[path,context.actorId,context.tenantId,context.role,context.personId])

  async function save(format:Format) {
    if (busy || pending.current || document.hidden || !count || role !== context.role) return
    const controller = new AbortController()
    pending.current = controller
    prepare(format)
    explain('')
    const timeout = window.setTimeout(() => controller.abort(),15000)
    try {
      // Excel may take a moment to load. Check access after building the file.
      const content = await create(format)
      if (pending.current !== controller) return
      const result = await checkWork(controller.signal)
      if (pending.current !== controller) return
      if (controller.signal.aborted) throw new Error()
      if (result === 'current') {
        confirm({content,format,signature,revision:state.revision})
        return
      }
      explain(changed)
    } catch {
      if (pending.current !== controller) return
      explain('We couldn’t verify the directory and prepare your file. Please try again.')
    } finally {
      window.clearTimeout(timeout)
    }
    pending.current = null
    prepare(undefined)
  }
  useLayoutEffect(() => {
    if (!ready || !pending.current) return
    pending.current = null
    prepare(undefined)
    confirm(undefined)
    if (document.hidden || location.pathname !== path || document.querySelector('dialog[open]')) return
    if (busy || role !== context.role || ready.revision !== state.revision || ready.signature !== signature) {
      explain(changed)
      return
    }
    try {
      download(filename + '.' + ready.format,ready.content)
      explain('Your directory file is ready.')
    } catch { explain('Download unavailable. Check your browser settings.') }
  },[ready,busy,role,context.role,path,state.revision,signature,filename])

  if (member && !count && !message && !working) return null
  return <div className={member ? 'mdr-download' : 'family-download'}>
    <small>{description}</small>
    <div>{(['csv','xlsx'] as const).map(format => <Button key={format} tone="secondary" size="sm"
      disabled={busy || !count} aria-disabled={!!working || undefined} onClick={() => void save(format)}>
      Export filtered {format === 'csv' ? 'CSV' : 'Excel'}
    </Button>)}</div>
    <small role="status">{working ? 'Checking sharing preferences…' : message}</small>
  </div>
}
