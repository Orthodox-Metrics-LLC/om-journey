import type { IncomingMessage } from 'node:http'

// The LAN preview has no staff identity. Only the local, separately configured
// relay knows the Journey guide credential and the public preview lesson IDs.
const relay = 'http://127.0.0.1:5197'
const hosts = new Set(['192.168.1.203', 'om-app01', 'apps.orthodoxplatform.com'])
const keys = new Set(['action', 'revision', 'lesson', 'step', 'question'])
const actions = new Set(['start', 'ask', 'open', 'next', 'back', 'help'])

function validInput(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.has(key))) return false
  const { action, revision, lesson, step, question } = value as Record<string, unknown>
  return typeof action === 'string' && actions.has(action) &&
    (revision === undefined || (typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0)) &&
    (lesson === undefined || (typeof lesson === 'string' && /^[a-z][a-z0-9-]{1,59}$/.test(lesson))) &&
    (step === undefined || (typeof step === 'number' && Number.isInteger(step) && step >= 0 && step < 20)) &&
    (action === 'ask' ? typeof question === 'string' && !!question.trim() && question.length <= 500 : question === undefined)
}

export async function previewGuide(req: IncomingMessage, send = fetch): Promise<[number, unknown]> {
  const { host = '', origin } = req.headers
  const ready = req.method === 'GET'
  if (!ready && req.method !== 'POST') return [405, {}]
  if (!hosts.has(host.replace(/:\d{1,5}$/, '')) ||
      (!ready || origin !== undefined) && origin !== 'http://' + host && origin !== 'https://' + host ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) return [403, {}]
  let body: string | undefined
  if (!ready) {
    if (req.headers['x-om-journey-guide'] !== '1') return [403, {}]
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return [415, {}]
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      const bytes = Buffer.from(chunk)
      size += bytes.length
      if (size > 4096) return [413, {}]
      chunks.push(bytes)
    }
    try {
      const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!validInput(input)) return [400, {}]
      body = JSON.stringify(input)
    } catch { return [400, {}] }
  }
  try {
    const res = await send(relay + (ready ? '/ready' : '/guide'), {
      method: ready ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(ready ? 5000 : 32000),
      headers: ready ? {} : { 'Content-Type': 'application/json' }, body,
    })
    if (ready) return [200, { enabled: res.ok && (await res.json())?.enabled === true }]
    if (res.status === 400 || res.status === 429) return [res.status, {}]
    if (res.ok) {
      const guide = await res.json()
      if (guide?.product === 'journey' && Array.isArray(guide.lessons)) return [200, guide]
    }
  } catch { /* The rest of Journey works without guidance. */ }
  return ready ? [200, { enabled: false }] : [503, {}]
}
