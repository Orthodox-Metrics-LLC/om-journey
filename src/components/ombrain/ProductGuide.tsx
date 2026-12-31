import { createPortal } from 'react-dom'
import { useRef, useState, useEffect, useLayoutEffect } from 'react'

export type GuideInput = {
  action: 'start' | 'ask' | 'open' | 'next' | 'back' | 'help'
  lesson?: string
  step?: number
  revision?: number
  question?: string
}
export type GuideResult = {
  product: string
  revision: number
  lessons: { id: string; goal: string }[]
  step?: { lesson: string; index: number; count: number; goal: string; instruction: string; check: string; tip?: string }
  message?: string
}
type Props = {
  product: 'records' | 'cemetery' | 'journey'
  contextKey: string
  request: (input: GuideInput, signal: AbortSignal) => Promise<GuideResult>
}

const names = { records: 'OM Records', cemetery: 'OM Cemetery', journey: 'OM Journey' }

// One ephemeral walkthrough per signed-in product context. A new role, workspace
// or sign-in discards even a late response from the previous session.
export default function ProductGuide(props: Props) {
  return <GuidePanel key={JSON.stringify([props.product, props.contextKey])} {...props} />
}

function GuidePanel({ product, request }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [result, setResult] = useState<GuideResult>()
  const [question, setQuestion] = useState('')
  const active = useRef<AbortController | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const step = result?.step
  useLayoutEffect(() => () => { active.current?.abort() }, [])
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])
  function hide() {
    active.current?.abort()
    setOpen(false)
    setBusy(false)
    setQuestion('')
    trigger.current?.focus()
  }
  async function run(input: GuideInput) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setProblem('')
    try {
      const next = await request(input, controller.signal)
      if (controller.signal.aborted) return
      if (next?.product !== product || !Array.isArray(next.lessons) || !next.lessons.length) throw new Error()
      setResult(next)
      setQuestion('')
      panel.current?.scrollTo(0, 0)
    } catch {
      if (controller.signal.aborted) return
      setResult(undefined)
      setProblem('I couldn’t load this guide. Check your sign-in and access, then try again.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  function current(action: GuideInput['action'], text?: string) {
    void run({ action, revision: result?.revision, lesson: step?.lesson, step: step?.index, question: text })
  }
  return <>
    <button type="button" ref={trigger} aria-expanded={open} aria-haspopup="dialog"
      style={{ font:'inherit', fontSize:14, fontWeight:600, border:'1px solid currentColor', borderRadius:20,
        background:'transparent', color:'inherit', padding:'6px 13px', whiteSpace:'nowrap', cursor:'pointer' }}
      onClick={() => {
        if (open) { hide(); return }
        setOpen(true)
        void run(step ? { action:'open', lesson:step.lesson, step:step.index, revision:result?.revision } : { action:'start' })
      }}>{step && !open ? 'Resume guide' : 'Guide me'}</button>
    {open && createPortal(<aside className="om-step-guide" role="dialog" aria-label={names[product] + ' guide'}
      tabIndex={-1} ref={panel} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); hide() } }}>
      <style>{`
        .om-step-guide { --ink:#192c3b;--paper:#fff;--muted:#526475;--edge:#c6d4dc;--soft:#eff6f6;--accent:#096153;
          position:fixed;z-index:1500;bottom:max(12px,env(safe-area-inset-bottom));right:12px;
          width:min(380px,calc(100vw - 24px));max-height:min(74dvh,660px);overflow:auto;overscroll-behavior:contain;
          font:normal 15px/1.48 system-ui,sans-serif;text-align:left;letter-spacing:normal;white-space:normal;
          color:var(--ink);background:var(--paper);border:1px solid var(--edge);border-radius:18px;
          padding:16px;box-shadow:0 10px 45px #07182738;box-sizing:border-box;overflow-wrap:anywhere }
        .om-step-guide * { box-sizing:border-box }
        .om-step-guide .og-row { display:flex;gap:8px;align-items:center;flex-wrap:wrap }
        .om-step-guide small { font-size:13px;color:var(--muted);display:block;margin:8px 0 }
        .om-step-guide p { margin:10px 0;color:inherit;line-height:1.48;font-size:15px }
        .om-step-guide button,.om-step-guide input { font:inherit;font-size:14px;color:var(--ink);background:var(--paper);
          border:1px solid var(--edge);border-radius:10px;padding:9px 11px;min-height:40px;text-transform:none;width:auto }
        .om-step-guide button { cursor:pointer;white-space:normal;height:auto;font-weight:550 }
        .om-step-guide button:hover,.om-step-guide .og-check { background:var(--soft) }
        .om-step-guide button:disabled { opacity:.5;cursor:default }
        .om-step-guide .og-go { background:var(--accent);color:white }
        .om-step-guide .og-go:hover { background:#064e43 }
        .om-step-guide .og-item { width:100%;text-align:left;margin:4px 0;display:block }
        .om-step-guide .og-check { padding:12px;border-radius:10px }
        .om-step-guide input { flex:1;min-width:110px;font-size:16px }
        .om-step-guide form { margin:14px 0 0;display:block }
        .om-step-guide progress { accent-color:#168676;width:100%;height:7px;display:block;margin:8px 0 }
        .om-step-guide :focus-visible { outline:3px solid #509acf;outline-offset:1px }
        @media(max-width:600px){.om-step-guide{max-height:58dvh}}
        @media(prefers-color-scheme:dark){.om-step-guide{--paper:#17222c;--ink:#f1f7f8;--muted:#bfd0db;--soft:#243947;--edge:#455765;--accent:#117564}}
      `}</style>
      <div className="og-row" style={{ justifyContent:'space-between' }}>
        <b>{names[product]} guide</b>
        <button type="button" onClick={hide}>{step ? 'Minimize' : 'Close'}</button>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true">
        {busy && <p>Loading guidance…</p>}
        {!busy && problem && <p>{problem}</p>}
        {!busy && result?.message && <p>{result.message}</p>}
        {!busy && step && <>
          <small>Step {step.index + 1} of {step.count} · {step.goal}</small>
          <progress value={step.index + 1} max={step.count} aria-label="Walkthrough progress" />
          <p><strong>{step.instruction}</strong></p>
          <p className="og-check">{step.check}</p>
          <small>Need more space? Minimize, then choose Resume guide.</small>
          {step.tip && <p>{step.tip}</p>}
        </>}
      </div>
      {problem && <button type="button" onClick={() => void run({ action:'start' })}>Try again</button>}
      {result && <>
        {step ? <>
          <div className="og-row">
            {step.index > 0 && <button type="button" disabled={busy} onClick={() => current('back')}>Back</button>}
            <button type="button" disabled={busy} onClick={() => current('help')}>I’m stuck</button>
            {step.index + 1 < step.count
              ? <button type="button" className="og-go" disabled={busy} onClick={() => current('next')}>Next step</button>
              : <button type="button" className="og-go" disabled={busy} onClick={() => { setResult(undefined); hide() }}>Finish guide</button>}
          </div>
          <button type="button" style={{ marginTop:8 }} disabled={busy} onClick={() => void run({ action:'start' })}>All topics</button>
        </> : <>
          {!result.message && <p>What would you like to do?</p>}
          {result.lessons.map(l => <button type="button" className="og-item" key={l.id} disabled={busy}
            onClick={() => void run({ action:'open', lesson:l.id, revision:result.revision })}>{l.goal}</button>)}
        </>}
        <form onSubmit={e => { e.preventDefault(); if (!busy && question.trim()) current('ask', question.trim()) }}>
          <div className="og-row">
            <input aria-label="Ask the product guide" maxLength={500} placeholder="Ask in your own words" value={question}
              onChange={e => setQuestion(e.currentTarget.value)} />
            <button className="og-go" type="submit" disabled={busy || !question.trim()}>Ask</button>
          </div>
          <small>Only your question and guide progress go to OMBrain. Leave names and private details out. The guide can’t change your records.</small>
        </form>
      </>}
    </aside>, document.body)}
  </>
}
