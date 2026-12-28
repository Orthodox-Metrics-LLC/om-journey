import { useEffect } from 'react'

export function useProtectDraft(dirty:boolean, saving:boolean, question:string) {
  useEffect(() => {
    if (!dirty && !saving) return
    const leave = (e:Event) => {
      if (!e.defaultPrevented && (saving || !window.confirm(question))) e.preventDefault()
    }
    const unload = (e:BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('omj:before-route',leave)
    window.addEventListener('beforeunload',unload)
    return () => {
      window.removeEventListener('omj:before-route',leave)
      window.removeEventListener('beforeunload',unload)
    }
  },[dirty,saving,question])
}
