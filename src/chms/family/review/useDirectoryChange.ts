import { useEffect, useRef } from 'react'
import { requestId, useChms } from '../../api'

export function useDirectoryChange(dirty:boolean, message:string) {
  const { command, busy } = useChms()
  const attempt = useRef({body:'',key:''})
  const pending = useRef(false)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const mayClose = () => !busy && !pending.current && (!dirtyRef.current || window.confirm(message))
  useEffect(() => {
    const leave = (event:Event) => {
      if (!event.defaultPrevented && !mayClose()) event.preventDefault()
    }
    const warn = (event:BeforeUnloadEvent) => {
      if (dirtyRef.current || pending.current) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('omj:before-route',leave)
    window.addEventListener('beforeunload',warn)
    return () => {
      window.removeEventListener('omj:before-route',leave)
      window.removeEventListener('beforeunload',warn)
    }
  },[busy,message])

  async function save(action:'people.merge'|'people.import', payload:Record<string,unknown>) {
    if (pending.current || busy) return
    pending.current = true
    const body = JSON.stringify(payload)
    if (attempt.current.body !== body) attempt.current = {body,key:requestId()}
    try {
      const result = await command(action,payload,attempt.current.key)
      attempt.current = {body:'',key:''}
      dirtyRef.current = false
      return result
    } finally { pending.current = false }
  }
  return { busy, mayClose, save }
}
