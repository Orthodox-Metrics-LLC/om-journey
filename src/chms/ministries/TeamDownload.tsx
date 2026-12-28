import { useChms } from '../api'
import { currentLeader } from '../modules/ministry-scope'
import { DownloadButton } from '../ui'
import { VerifiedDownload, type DownloadProps } from '../VerifiedDownload'

export function TeamDownload({filename,content,children,view}:DownloadProps) {
  const {state,context} = useChms()
  if (context.role !== 'ministry_leader') return <DownloadButton filename={filename} content={content}>{children}</DownloadButton>
  if (!currentLeader(state,context)) return null
  return <VerifiedDownload scope="ministry" filename={filename} content={content} view={view}>{children}</VerifiedDownload>
}
