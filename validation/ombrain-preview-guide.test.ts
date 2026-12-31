import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import { previewGuide } from '../server/preview-guide.ts'

function request(method: string, data: unknown, headers: Record<string, string> = {}) {
  return Object.assign(Readable.from([JSON.stringify(data)]), {
    method, headers: { host: '192.168.1.203', ...headers },
  }) as IncomingMessage
}
const headers = { origin: 'http://192.168.1.203', 'content-type': 'application/json', 'x-om-journey-guide': '1' }

test('readiness is local and unavailable guidance stays hidden', async () => {
  const get = () => request('GET', {})
  assert.deepEqual(await previewGuide(get(), async url => {
    assert.equal(url, 'http://127.0.0.1:5197/ready')
    return Response.json({ enabled: true, extra: 'not forwarded' })
  }), [200, { enabled: true }])
  assert.deepEqual(await previewGuide(get(), async () => { throw Error('offline') }), [200, { enabled: false }])
})

test('preview sends only a guide turn to the fixed relay, independent of role and cookies', async () => {
  const input = { action: 'ask', question: 'How do I start?', revision: 123 }
  const reply = { product: 'journey', lessons: [{ id: 'preview-home', goal: 'Explore' }], revision: 123 }
  const req = request('POST', input, { ...headers, 'x-om-demo-role': 'administrator', cookie: 'fake', authorization: 'fake' })
  let forwarded
  const result = await previewGuide(req, async (url, init) => {
    forwarded = { url, headers: init?.headers, body: init?.body, redirect: init?.redirect }
    return Response.json(reply)
  })
  assert.deepEqual(forwarded, {
    url: 'http://127.0.0.1:5197/guide', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input), redirect: 'error',
  })
  assert.deepEqual(result, [200, reply])
})

test('preview rejects cross-site, role-injected, out-of-bounds and malformed requests before dispatch', async () => {
  let calls = 0
  const send = async () => { calls++; return Response.json({}) }
  for (const req of [
    request('POST', { action: 'start' }),
    request('POST', { action: 'start' }, { ...headers, origin: 'https://stranger.invalid' }),
    request('POST', { action: 'start' }, { ...headers, 'x-om-journey-guide': '' }),
    request('POST', { action: 'start', allowed: ['register-family'] }, headers),
    request('POST', { action: 'ask', question: 'x'.repeat(501) }, headers),
    request('POST', { action: 'open', lesson: 'preview-home', step: 20 }, headers),
    request('POST', { action: 'ask', question: { name: 'Fictional' } }, headers),
    request('PUT', {}, headers),
  ]) assert.ok((await previewGuide(req, send))[0] >= 400)
  assert.equal(calls, 0)
})
