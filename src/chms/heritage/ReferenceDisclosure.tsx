import type { ChmsRow } from '../core'
import { Button } from '../ui'
import type { useReferenceAccess } from './useReferenceAccess'

type Props = { row:ChmsRow; access:ReturnType<typeof useReferenceAccess>; description?:string }
export function ReferenceDisclosure({row,access,description}:Props) {
  const current = access.selected?.id === row.id && !access.selected.requestId ? access.selected : undefined
  const copying = Boolean(current?.pending && current.copy)
  const opening = Boolean(current?.pending && !copying)
  const shown = Boolean(current?.externalId)
  const label = shown ? 'Hide ID' : opening ? 'Checking…' : 'Show ID'
  return <>
    <Button tone="quiet" size="sm" aria-expanded={shown} aria-busy={opening}
      aria-label={description ? label + ' for ' + description : undefined}
      onClick={() => { if (shown || opening) access.hide(); else void access.reveal(row) }}>{label}</Button>
    {access.mayRequestCopy(row) && <Button tone="secondary" size="sm" busy={copying} className="reference-copy"
      aria-label={description ? 'Request a copy · ' + description : undefined}
      onClick={() => void access.requestCopy(row)}>Request a copy <span aria-hidden="true">→</span></Button>}
    {current?.externalId && <code className="reference-identifier" role="status">{current.externalId}</code>}
    {current?.error && <small role="alert">{current.error}</small>}
  </>
}
