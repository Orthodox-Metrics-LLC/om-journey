import type { ChmsRow } from '../core'
import { Button, Notice } from '../ui'
import type { useReferenceAccess } from './useReferenceAccess'

type Props = { row:ChmsRow; access:ReturnType<typeof useReferenceAccess>; description?:string }

export function ReferenceCheck({access}:{access:Props['access']}) {
  return access.listStatus === 'checking' ? <p role="status">Checking shared records…</p> :
    <Notice tone="warning" action={<Button tone="secondary" onClick={access.retryList}>Check again</Button>}>
      We couldn’t verify your shared records. Check your connection and try again.
    </Notice>
}

export function ReferenceDisclosure({row,access,description}:Props) {
  const current = access.selected?.id === row.id && !access.selected.requestId ? access.selected : undefined
  const copying = Boolean(current?.pending && current.copy)
  const asking = Boolean(current?.pending && current.asking)
  const opening = Boolean(current?.pending && !copying && !asking)
  const shown = Boolean(current?.externalId)
  const label = shown ? 'Hide ID' : opening ? 'Checking…' : 'Show ID'
  return <>
    {access.mayRequestCopy(row) && <Button tone="primary" size="sm" busy={copying} className="reference-copy"
      aria-label={description ? 'Request a copy · ' + description : undefined}
      onClick={() => void access.requestCopy(row)}>Request a copy <span aria-hidden="true">→</span></Button>}
    {access.mayAsk(row) && <Button tone="secondary" size="sm" busy={asking} className="reference-question"
      aria-label={description ? 'Ask about this record · ' + description : undefined}
      onClick={() => void access.ask(row)}>Ask about this record</Button>}
    <Button tone="quiet" size="sm" aria-expanded={shown} aria-busy={opening}
      aria-label={description ? label + ' for ' + description : undefined}
      onClick={() => { if (shown || opening) access.hide(); else void access.reveal(row) }}>{label}</Button>
    {current?.externalId && <code className="reference-identifier" role="status">{current.externalId}</code>}
    {current?.error && <small role="alert">{current.error}</small>}
  </>
}
