import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useChms } from './api'
import { Button, download } from './ui'
import { watchAccess, type AccessScope } from './useAccessRefresh'

export type DownloadProps = { filename:string; content:()=>string; children:ReactNode; view?:string }
type Props = DownloadProps & { scope:AccessScope; disabled?:boolean }
const changed = 'The view changed. Review the current records before exporting.'
const unavailable = 'Could not check the current roster. Reconnect and try the export again.'

// A successful check covers exactly one click, role, selection and file.
// Never cache permission or download a previous view after a slow read.
export function VerifiedDownload({scope,filename,content,children,view,disabled}:Props) {
  const {state,context,role,checkWork,busy} = useChms()
  const [checking,setChecking] = useState(false)
  const [issue,explain] = useState('')
  const [ready,confirm] = useState<string>()
  const pending = useRef<AbortController | undefined>(undefined)
  const path = location.pathname
  const blocked = busy || disabled || role !== context.role
  useLayoutEffect(() => {
    const cancel = () => pending.current?.abort()
    const stop = watchAccess(scope,cancel)
    window.addEventListener('pagehide',cancel)
    window.addEventListener('offline',cancel)
    return () => {
      cancel()
      stop()
      window.removeEventListener('pagehide',cancel)
      window.removeEventListener('offline',cancel)
    }
  },[scope,path,filename,view,context.actorId,context.tenantId,context.personId,context.role,role,state.revision,blocked])

  function finish(message:string) {
    pending.current = undefined
    setChecking(false)
    confirm(undefined)
    explain(message)
  }
  async function verify() {
    if (blocked || pending.current || document.hidden) return
    const controller = new AbortController()
    pending.current = controller
    setChecking(true)
    explain('')
    let timedOut = false
    const timer = window.setTimeout(() => { timedOut = true; controller.abort() },15000)
    try {
      const file = content()
      const result = await checkWork(controller.signal)
      if (result !== 'current' || controller.signal.aborted) finish(timedOut ? unavailable : changed)
      else confirm(file)
    } catch {
      finish(controller.signal.aborted && !timedOut ? changed : unavailable)
    } finally { window.clearTimeout(timer) }
  }
  useLayoutEffect(() => {
    if (ready === undefined || !pending.current) return
    if (pending.current.signal.aborted || blocked || document.hidden || path !== location.pathname ||
        document.querySelector('dialog[open]')) {
      finish(changed)
      return
    }
    try {
      // Re-read the rendered projection as well. Even an equivalent revision
      // from a restarted service must produce exactly the same permitted rows.
      const current = content()
      if (ready !== current) { finish(changed); return }
      finish('')
      download(filename,current)
    } catch { finish('Download unavailable. Check your browser settings.') }
  },[ready,blocked,path,content,filename])
  return <div>
    <Button tone="secondary" busy={checking} disabled={blocked} onClick={() => void verify()}>{children}</Button>
    {issue && <small role="alert">{issue}</small>}
  </div>
}
