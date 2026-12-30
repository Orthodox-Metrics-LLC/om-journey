import type { ReactNode } from 'react';

export type Values = Record<string, string>;
export type OperatorField = {
  key: string;
  label: string;
  type?: 'text' | 'date' | 'number' | 'email' | 'textarea' | 'select' | 'month' | 'time';
  required?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  maxLength?: number;
};
export type OperatorResult = { message: string; href?: string; linkLabel?: string };
export type OperatorAction = {
  id: string;
  label: string;
  description?: string;
  fields: OperatorField[];
  initial?: Values;
  validate?: (values: Values) => string | undefined;
  submitLabel?: string;
  file?: { label: string; accept: string };
  run: (values: Values, operationId: string, file?: File) => Promise<OperatorResult>;
};
export type OperatorProps = {
  product: 'OM Journey' | 'OM Cemetery' | 'OM Records';
  contextKey: string;
  embedded?: boolean;
  // Sits in the host's header, so the closed launcher never covers page controls.
  inHeader?: boolean;
  onOpen?: () => void;
  churchId?: number;
  scope: string;
  actions: OperatorAction[];
  plan?: (body: unknown, signal: AbortSignal) => Promise<unknown>;
  onQuery?: (request: { text: string; actionId?: string }) => boolean;
  shortcuts?: { id: string; label: string }[];
  children?: ReactNode;
};
type Recognition = {
  start(): void;
  abort(): void;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

// Some local development origins have secure random bytes but no randomUUID.
function newOperationId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function localLink(href?: string) {
  if (!href) return undefined;
  try {
    const url = new URL(href, location.href);
    if (url.origin === location.origin && /^https?:$/.test(url.protocol))
      return url.href;
  } catch {
    /* A malformed destination has no link. */
  }
  return undefined;
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import OperatorEmblem from './OperatorEmblem';

type Line = { side: 'user' | 'operator'; text: string };
type Draft = { actionId: string; fields: Values };
type Proposal = { kind: 'draft' | 'answer'; actionId?: string; fields?: Values; message: string };

function describe({ id, label, description, fields }: OperatorAction) {
  return { id, label, description, fields: fields.map(({ key, label, type, required }) =>
    ({ key, label, type, required })) };
}
function applyPatch(action: OperatorAction, base: Values, fields: Values) {
  const next = { ...base };
  for (const [key, value] of Object.entries(fields)) {
    const field = action.fields.find(item => item.key === key);
    if (!field || typeof value !== 'string' || value.length > (field.maxLength ?? 2000)) throw Error();
    if (field.options || field.type === 'select') continue;
    next[key] = value;
  }
  return next;
}
export default function ProductOperator(props: OperatorProps) {
  return <Conversation key={JSON.stringify([props.product, props.contextKey, props.churchId])} {...props} />;
}

function Conversation({ product, scope, actions, embedded, inHeader, onOpen, shortcuts = [], children, plan, onQuery }: OperatorProps) {
  const [surface, setSurface] = useState<'closed' | 'chat' | 'menu'>(embedded ? 'chat' : 'closed');
  const [text, setText] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<OperatorResult>();
  const [notice, setNotice] = useState('');
  const [planning, setPlanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);
  const [spoken, setSpoken] = useState(false);
  const id = useId();
  const active = actions.find(action => action.id === draft?.actionId);
  const launcher = useRef<HTMLButtonElement>(null);
  const prompt = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const operation = useRef('');
  const mic = useRef<Recognition | null>(null);
  const voice = useRef<SpeechSynthesisUtterance | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);

  function stopMic() {
    const session = mic.current;
    mic.current = null;
    if (session) {
      session.onend = session.onerror = session.onresult = null;
      session.abort();
    }
  }
  function stopSpeech() {
    if (voice.current) {
      voice.current = null;
      window.speechSynthesis?.cancel();
    }
  }
  function speak(message: string) {
    stopSpeech();
    if (!spoken || !message || document.hidden || !window.speechSynthesis) return;
    const local = window.speechSynthesis.getVoices().find(v => v.localService && v.lang.startsWith('en'));
    if (!local) {
      setNotice('No local English voice is available. Replies will appear here.');
      return;
    }
    if (typeof SpeechSynthesisUtterance === 'undefined') return;
    const reply = new SpeechSynthesisUtterance(message);
    voice.current = reply;
    reply.voice = local;
    reply.onend = reply.onerror = () => { if (voice.current === reply) voice.current = null; };
    window.speechSynthesis.speak(reply);
  }
  function stopTurn() {
    pending.current?.abort();
    pending.current = null;
    setPlanning(false);
    stopMic();
    setListening(false);
    stopSpeech();
  }
  useLayoutEffect(() => {
    mounted.current = true;
    const hide = () => {
      if (document.hidden) { stopMic(); stopSpeech(); setListening(false); }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      mounted.current = false;
      clearTimeout(hold.current);
      pending.current?.abort();
      stopMic();
      stopSpeech();
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  useEffect(() => {
    if (surface === 'chat') prompt.current?.focus({ preventScroll: true });
    if (surface === 'menu') menu.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [surface]);
  const open = surface !== 'closed';
  useEffect(() => {
    if (open) onOpen?.();
  }, [open, onOpen]);
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [lines, surface, result]);

  function close() {
    stopTurn();
    if (embedded) return;
    setSurface('closed');
    launcher.current?.focus();
  }
  function showMenu() {
    stopTurn();
    if (!writing.current) setSurface(draft ? 'chat' : 'menu');
  }
  function clearDraft() {
    stopTurn();
    setDraft(undefined);
    setNotice('');
    setFile(undefined);
    setText('');
    setLines([]);
    operation.current = '';
  }
  function choose(action: OperatorAction) {
    if (writing.current || draft) return;
    clearDraft();
    setResult(undefined);
    setDraft({ actionId: action.id, fields: { ...action.initial } });
    setSurface('chat');
  }

  async function ask(raw: string, actionId?: string) {
    const message = raw.trim().slice(0, 2000);
    if (!message || writing.current || pending.current) return;
    stopTurn();
    setSurface('chat');
    setNotice('');
    setText('');
    setResult(undefined);
    const conversation = lines.concat({ side: 'user', text: message }).slice(-12);
    setLines(conversation);
    if (!draft && onQuery?.({ text: message, actionId })) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setPlanning(true);
    try {
      if (!plan) throw Error();
      const body = { product, text: message, actions: (active ? [active] : actions).map(describe),
        draft, history: lines.slice(-6) };
      const answer = (await plan(body, signal)) as Proposal;
      if (signal.aborted || !mounted.current) return;
      if (typeof answer?.message !== 'string' || answer.message.length > 1200) throw Error();
      if (answer.kind === 'draft') {
        const action = actions.find(item => item.id === answer.actionId);
        if (!action || (draft && action !== active) || !answer.fields) throw Error();
        const fields = applyPatch(action, draft?.fields || action.initial || {}, answer.fields);
        if (JSON.stringify(fields) !== JSON.stringify(draft?.fields)) operation.current = '';
        setDraft({ actionId: action.id, fields });
      } else if (answer.kind !== 'answer') throw Error();
      const reply = answer.message || 'Review the draft below.';
      setLines(conversation.concat({ side: 'operator', text: reply }));
      speak(reply);
    } catch {
      if (!signal.aborted) {
        setNotice(draft ? 'I could not change the draft. Review and edit the fields below.' :
          'I could not prepare a reply. You can still choose an action and fill in the draft.');
      }
    } finally {
      if (pending.current === controller) { pending.current = null; setPlanning(false); }
    }
  }
  function dictate() {
    if (mic.current) {
      stopMic();
      setListening(false);
      return;
    }
    stopSpeech();
    const browser = window as SpeechWindow;
    const Engine = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Engine) {
      setNotice(
        "Speech recognition is unavailable in this browser. Type your request below.",
      );
      return;
    }
    try {
      const session = new Engine();
      mic.current = session;
      session.lang = document.documentElement.lang || "en-US";
      session.continuous = false;
      session.interimResults = false;
      session.onresult = (event) => {
        if (mic.current !== session || document.hidden) return;
        const transcript = event.results[0]?.[0]?.transcript;
        if (transcript?.trim()) void ask(transcript);
      };
      session.onerror = () => {
        if (mic.current === session) {
          mic.current = null;
          setListening(false);
          setNotice(
            "Speech input failed. Type your request or try the microphone again.",
          );
        }
      };
      session.onend = () => {
        if (mic.current === session) {
          mic.current = null;
          setListening(false);
        }
      };
      setNotice("");
      setListening(true);
      session.start();
    } catch {
      stopMic();
      setListening(false);
      setNotice("Microphone unavailable. Type your request below.");
    }
  }

  function navigateMenu(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]',
      ),
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (!items.length) return;
    const offsets: Record<string, number> = {
      ArrowDown: 1,
      ArrowRight: 1,
      ArrowUp: -1,
      ArrowLeft: -1,
    };
    let next;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key in offsets)
      next = (index + items.length + offsets[event.key]) % items.length;
    else return;
    event.preventDefault();
    items[next].focus();
  }


  // Only the review button invokes a native action. Model output cannot submit.
  async function confirm() {
    if (!draft || !active || writing.current || pending.current || mic.current) return;
    const values = { ...draft.fields };
    const missing = active.fields.find(field => field.required && !values[field.key]?.trim());
    const invalid = active.fields.find(field => field.options && values[field.key] &&
      !field.options.some(option => option.value === values[field.key]));
    if (missing || invalid) { setNotice('Check ' + (missing || invalid)?.label + '.'); return; }
    if (active.file && !file) { setNotice('Choose a file first.'); return; }
    const problem = active.validate?.(values);
    if (problem) { setNotice(problem); return; }
    writing.current = true;
    setSaving(true);
    setNotice('');
    stopSpeech();
    try {
      operation.current ||= newOperationId();
      const receipt = await active.run(values, operation.current, file);
      if (!mounted.current) return;
      setResult(receipt);
      clearDraft();
      if (prompt.current) {
        try { speak(receipt.message); } catch { stopSpeech(); }
      }
    } catch (error) {
      if (mounted.current)
        setNotice(error instanceof Error ? error.message : 'Check the application before trying again.');
    } finally {
      writing.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  const busy = planning || saving;
  const href = localLink(result?.href);
  const commands = (
    <>
      {shortcuts.map(item => <button key={item.id} type="button" role="menuitem"
        onClick={() => void ask(item.label, item.id)}>{item.label}</button>)}
      {actions.map(item => <button key={item.id} type="button" role="menuitem"
        onClick={() => choose(item)}>{item.label}</button>)}
    </>
  );
  function clearHold() {
    clearTimeout(hold.current);
  }
  return (
    <div className="om-operator" data-product={product} data-header={inHeader || undefined} onKeyDown={event => {
      if (event.key === 'Escape' && surface !== 'closed') { event.stopPropagation(); close(); }
    }}>
      {surface === 'menu' && (
        <div className="omo-menu" role="menu" ref={menu} aria-label="OMBrain actions" onKeyDown={navigateMenu}>
          {commands}
          <button type="button" onClick={close}>Close</button>
        </div>
      )}
      {surface === 'chat' && (
        <section className="omo-panel" id={id} aria-label="OMBrain conversation">
          <div className="omo-head">
            <div><strong>OMBrain</strong><small>{product} · {scope}</small></div>
            {!embedded && <button type="button" aria-label="Close OMBrain conversation" onClick={close}>×</button>}
          </div>
          <div className="omo-body">
            {!draft && !lines.length && !result && <p>What would you like to do in {product}?</p>}
            <div className="omo-history" ref={history} aria-live="polite">
              {lines.map((line, i) => <p key={i} data-side={line.side}>{line.text}</p>)}
              {planning && <p>Preparing a reply…</p>}
            </div>
            {!draft && children}
            {result && <div className="omo-receipt" role="status">{result.message}
              {href && <a href={href}>{result.linkLabel || 'Open in ' + product}</a>}</div>}
            {!draft && !busy && <div role="menu" className="omo-choices" aria-label="Available actions" onKeyDown={navigateMenu}>{commands}</div>}
            {draft && !active && <div role="alert">This action is no longer available.
              <button type="button" onClick={clearDraft}>Discard</button></div>}
            {active && draft && (
              <form className="omo-draft" autoComplete="off" onSubmit={event => event.preventDefault()}>
                <strong>{active.label}</strong>
                {active.description && <p>{active.description}</p>}
                <fieldset disabled={busy || listening}>
                  {active.fields.map(field => {
                    const control = {
                      name: field.key, required: field.required, value: draft.fields[field.key] ?? '',
                      onChange: (event: { target: { value: string } }) => {
                        operation.current = '';
                        setNotice('');
                        setDraft({ ...draft, fields: { ...draft.fields, [field.key]: event.target.value } });
                      },
                    };
                    return <label key={field.key}><span>{field.label}{field.required ? ' *' : ''}</span>
                      {field.type === 'select' || field.options ?
                        <select {...control}><option value="">Choose…</option>
                          {field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select> : field.type === 'textarea' ?
                          <textarea {...control} maxLength={field.maxLength || 2000} /> :
                          <input {...control} type={field.type || 'text'} step={field.type === 'number' ? 'any' : undefined}
                            maxLength={field.maxLength || 2000} />}
                      {field.hint && <small>{field.hint}</small>}
                    </label>;
                  })}
                  {active.file && <label>{active.file.label}
                    <input type="file" required={!file} accept={active.file.accept} onChange={event => {
                      operation.current = '';
                      setFile(event.target.files?.[0]);
                    }} />
                    {file && <small>{file.name}</small>}
                  </label>}
                </fieldset>
                <div className="omo-row">
                  <button type="button" disabled={busy} onClick={clearDraft}>Discard</button>
                  <button type="button" className="omo-primary" disabled={busy || listening || !!text.trim()}
                    onClick={event => { if (event.currentTarget.form?.reportValidity()) void confirm(); }}>
                    {saving ? 'Working…' : active.submitLabel || active.label}
                  </button>
                </div>
              </form>
            )}
          </div>
          <div className="omo-foot">
            {notice && <p role="alert">{notice}</p>}
            <form className="omo-row" onSubmit={event => { event.preventDefault(); void ask(text); }}>
              <input aria-label="Ask OMBrain" autoComplete="off" placeholder={draft ? 'Tell me what to change…' : 'Ask OMBrain…'}
                ref={prompt} value={text} disabled={busy || listening} maxLength={2000} onChange={event => setText(event.target.value)} />
              <button className="omo-primary" type="submit" disabled={busy || listening || !text.trim()}>Send</button>
            </form>
            <div className="omo-row">
              <button type="button" aria-label="Use microphone" aria-pressed={listening} disabled={busy}
                onClick={dictate}>{listening ? 'Stop listening' : 'Use microphone'}</button>
              <button type="button" aria-pressed={spoken} onClick={() => { stopSpeech(); setSpoken(!spoken); }}>
                {spoken ? 'Mute replies' : 'Speak replies'}
              </button>
            </div>
            <small>Your browser’s speech service may process audio.</small>
          </div>
        </section>
      )}
      {!embedded && <div className="omo-launch">
        {!draft && !inHeader && <button type="button" aria-label="Open OMBrain actions" aria-expanded={surface === 'menu'}
          disabled={saving} onClick={surface === 'menu' ? close : showMenu}>Actions</button>}
        <button type="button" ref={launcher} aria-label="Open OMBrain conversation" aria-controls={id}
          aria-expanded={surface === 'chat'}
          onContextMenu={(event) => {
            event.preventDefault();
            clearHold();
            showMenu();
          }}
          onKeyDown={(event) => {
            if (
              event.key === "ContextMenu" ||
              (event.shiftKey && event.key === "F10")
            ) {
              event.preventDefault();
              showMenu();
            }
          }}
          onPointerDown={(event) => {
            held.current = false;
            clearHold();
            if (event.pointerType === "touch" || event.pointerType === "pen")
              hold.current = setTimeout(() => {
                held.current = true;
                showMenu();
              }, 520);
          }}
          onPointerCancel={clearHold}
          onPointerUp={clearHold}
          onPointerLeave={clearHold}
          onClick={() => {
            if (held.current) {
              held.current = false;
              return;
            }
            if (surface === "chat") close();
            else setSurface("chat");
          }}
        >
          <OperatorEmblem /><span>OMBrain</span>
        </button>
      </div>}
    </div>
  );
}
