import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useChms } from '../api'
import { currentLeader } from '../modules/ministry-scope'
import { Button, download, DownloadButton } from '../ui'

type Props = { filename:string; content:()=>string; children:ReactNode; view?:string }

// Only an active leader can take a team export. Revalidate the exact view
// at the click, even if a second window changed the roster without a signal.
export function TeamDownload({ filename, content, children, view }: Props) {
  const { state, context, checkWork, busy } = useChms()
  const [checking, setChecking] = useState(false)
  const [issue, explain] = useState('')
  const pending = useRef<AbortController | undefined>(undefined)
  useLayoutEffect(() => () => pending.current?.abort(), [view, filename, state.revision, context.actorId])
  if (context.role !== 'ministry_leader') return <DownloadButton filename={filename} content={content}>{children}</DownloadButton>
  if (!currentLeader(state, context)) return null
  async function verify() {
    if (busy || pending.current || document.visibilityState !== 'visible') return
    const controller = new AbortController()
    pending.current = controller
    setChecking(true)
    explain('')
    try {
      const result = await checkWork(controller.signal)
      if (result !== 'current' || controller.signal.aborted || document.visibilityState !== 'visible') {
        explain('The view changed. Review the current records before exporting.')
        return
      }
      download(filename,content())
    } catch {
      explain('Could not check the current roster. Reconnect and try the export again.')
    } finally {
      pending.current = undefined
      setChecking(false)
    }
  }
  return <div>
    <Button tone="secondary" busy={checking} disabled={busy} onClick={() => void verify()}>{children}</Button>
    {issue && <small role="alert">{issue}</small>}
  </div>
}
