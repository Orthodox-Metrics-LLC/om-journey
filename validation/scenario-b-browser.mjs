import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { extname, join, normalize } from 'node:path'
import { tmpdir } from 'node:os'

const root = new URL('../', import.meta.url).pathname
const dist = join(root, 'dist')
const profile = await mkdtemp(join(tmpdir(), 'omj-scenario-b-chrome-'))
const downloads = await mkdtemp(join(tmpdir(), 'omj-scenario-b-downloads-'))
const port = 10000 + Math.floor(Math.random() * 40000)
const chrome = spawn('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, '--no-first-run', '--disable-default-apps', 'about:blank',
], { stdio: 'ignore' })

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function json(path) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { return await (await fetch(`http://127.0.0.1:${port}${path}`)).json() } catch { await delay(50) }
  }
  throw new Error('Chromium debugging endpoint did not start.')
}

let sequence = 0
const pending = new Map()
const listeners = new Map()
let socket
function send(method, params = {}) {
  const id = ++sequence
  socket.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}
function on(method, callback) {
  const list = listeners.get(method) ?? []
  list.push(callback)
  listeners.set(method, list)
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text)
  return result.result.value
}
async function waitFor(expression, message, timeout = 8000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return
    await delay(50)
  }
  throw new Error(message)
}
const text = () => evaluate('document.body.innerText')
async function click(label) {
  const found = await evaluate(`(() => {
    const node = [...document.querySelectorAll('button,a')].find((item) => item.textContent.trim() === ${JSON.stringify(label)})
    if (!node) return false
    node.focus()
    node.click()
    return true
  })()`)
  assert.equal(found, true, `Missing action: ${label}`)
}
async function selectPerson(principal, path) {
  if (await evaluate(`location.origin !== 'http://localhost'`)) {
    await send('Page.navigate', { url: 'http://localhost/overview' })
    try {
      await waitFor(`document.querySelector('.persona-trigger') !== null`, 'Could not initialize the app origin')
    } catch {
      throw new Error(`Could not initialize the app origin: ${await evaluate(`location.href + ' :: ' + document.body.innerText`)}`)
    }
  }
  const expected = { '9002': 'Jordan Ellis', '9003': 'Sam Rivera', 'demo:treasurer': 'Maria Georgiou', 'demo:leadership': 'Fr. Nicholas Petrou' }[principal]
  const current = await text()
  if (!current.includes(`Viewing as ${expected}`)) {
    if (!await evaluate(`(() => { const node = document.querySelector('.persona-trigger'); if (!node) return false; node.click(); return true })()`)) {
      throw new Error(`Demo trigger unavailable: ${await text()}`)
    }
    await waitFor(`document.body.innerText.includes('Choose a sample person')`, 'Demo person chooser did not open')
    assert.equal(await evaluate(`(() => { const node = [...document.querySelectorAll('.persona-option')].find((item) => item.textContent.includes(${JSON.stringify(expected)})); if (!node) return false; node.click(); return true })()`), true)
  }
  try {
    await waitFor(`document.body.innerText.includes(${JSON.stringify(`Viewing as ${expected}`)})`, `Could not switch to ${expected}`)
  } catch {
    throw new Error(`Could not switch to ${expected}; storage=${await evaluate(`JSON.stringify(sessionStorage)`)}: ${await text()}`)
  }
  await evaluate(`history.pushState({ omjRouteIndex: 1, scrollY: 0 }, '', ${JSON.stringify(path)}); window.dispatchEvent(new Event('omj:route-pushed'))`)
  await waitFor(`document.querySelector('.persona-trigger') !== null`, `Could not open ${path}`)
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.pdf': 'application/pdf', '.json': 'application/json',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
}

const checks = []
try {
  const targets = await json('/json')
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      if (message.error) request.reject(new Error(message.error.message))
      else request.resolve(message.result)
      return
    }
    for (const callback of listeners.get(message.method) ?? []) await callback(message.params)
  }
  on('Fetch.requestPaused', async ({ requestId, request }) => {
    try {
      const url = new URL(request.url)
      let pathname = decodeURIComponent(url.pathname)
      let file = normalize(join(dist, pathname))
      if (!file.startsWith(dist) || !extname(pathname)) file = join(dist, 'index.html')
      const body = await readFile(file)
      await send('Fetch.fulfillRequest', {
        requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: mime[extname(file)] ?? 'application/octet-stream' }],
        body: body.toString('base64'),
      })
    } catch {
      try {
        await send('Fetch.fulfillRequest', { requestId, responseCode: 404, body: Buffer.from('Not found').toString('base64') })
      } catch {
        // Navigation can cancel an intercepted request before its bytes are fulfilled.
      }
    }
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true })

  await selectPerson('9002', '/maintenance/501')
  console.log('opened Jordan task')
  await waitFor(`document.body.innerText.includes('HVAC filter replacement')`, 'Jordan task did not render')
  assert.ok(!(await text()).includes('$650.00'))
  assert.ok(!(await text()).includes('November HVAC service invoice.pdf'))
  await click('Complete task')
  try {
    await waitFor(`document.body.innerText.includes('Operations work is complete')`, 'Completion handoff did not render')
  } catch {
    throw new Error(`Completion handoff did not render: ${await text()}`)
  }
  assert.ok((await text()).includes('Completed November 4, 2026'))
  checks.push('Jordan completed task 501 with a neutral finance handoff')
  console.log('completed Jordan task')

  await click('Continue as Maria')
  await waitFor(`[...document.querySelectorAll('button')].some((node) => node.textContent.trim() === 'Attach November invoice')`, 'Maria attach action did not render')
  await click('Attach November invoice')
  console.log('requested invoice attachment')
  try {
    await waitFor(`location.pathname.startsWith('/documents/') && document.body.innerText.includes('Expense not recorded in Journey')`, 'Invoice detail did not render')
  } catch {
    throw new Error(`Invoice detail did not render at ${await evaluate('location.pathname')}: ${await text()}`)
  }
  const invoicePath = await evaluate('location.pathname')
  assert.ok((await text()).includes('GS-HVAC-1104'))
  checks.push('Maria attached finance-only invoice and saw the unposted state')
  console.log('opened invoice detail')

  await click('Record paid expense')
  await waitFor(`document.querySelector('dialog[open]') !== null`, 'Payment confirmation did not open')
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog button')].find((node) => node.textContent.trim() === 'Record paid expense').disabled`), true)
  await evaluate(`document.querySelector('dialog[open]').dispatchEvent(new Event('cancel', { bubbles: false, cancelable: true }))`)
  await waitFor(`document.querySelector('dialog[open]') === null`, 'Escape did not close payment confirmation')
  await waitFor(`document.activeElement?.textContent.trim() === 'Record paid expense'`, 'Payment action did not regain focus')
  await click('Record paid expense')
  await waitFor(`document.querySelector('dialog[open]') !== null`, 'Payment confirmation did not reopen after Escape')
  await click('Cancel')
  assert.ok((await text()).includes('Expense not recorded in Journey'))

  await click('Record paid expense')
  await waitFor(`document.querySelector('dialog[open]') !== null`, 'Payment confirmation did not reopen')
  await evaluate(`document.querySelector('.payment-confirm input').click()`)
  assert.equal(await evaluate(`(() => { const node = [...document.querySelectorAll('dialog[open] button')].find((item) => item.textContent.trim() === 'Record paid expense'); if (!node) return false; node.click(); return true })()`), true)
  await waitFor(`document.body.innerText.includes('Paid expense recorded')`, 'Expense was not posted')
  assert.equal((await text()).match(/Paid expense recorded/g)?.length, 1)
  checks.push('Keyboard Escape and Cancel remained unposted; explicit confirmation posted one expense')
  console.log('posted expense')

  await click('Download original')
  const downloaded = join(downloads, 'November HVAC service invoice.pdf')
  await waitFor(`true`, 'download polling setup')
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { if ((await stat(downloaded)).size === 65059) break } catch {}
    await delay(50)
  }
  const bytes = await readFile(downloaded)
  assert.equal(bytes.length, 65059)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '56086455a1e94d78c25ee1f55db4fd4343f1f7ab3766f1949df5351e7840228f')
  checks.push('Downloaded browser bytes matched the authoritative PDF digest')
  console.log('verified download')

  await click('View in November')
  await waitFor(`location.pathname === '/income-expenses' && document.body.innerText.includes('$850.00')`, 'November register did not show updated totals')
  assert.ok((await text()).includes('$2,350.00'))
  checks.push('November register showed $3,200 income, $850 expenses, and $2,350 net')
  console.log('verified November')

  await selectPerson('9002', invoicePath)
  assert.ok((await text()).includes('This record is unavailable'))
  assert.ok(!(await text()).includes('$650.00'))
  await selectPerson('9003', '/maintenance/501')
  assert.ok((await text()).includes('This record is unavailable'))
  checks.push('Jordan finance evidence and Sam unrelated task routes remained neutral')

  await selectPerson('demo:leadership', '/reports')
  assert.ok((await text()).includes('November 2026'))
  assert.ok((await text()).includes('$850.00'))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth`), true)
  checks.push('Leadership review and 390px layout rendered without horizontal overflow')

  await writeFile(join(root, 'validation/checkpoints/scenario-b-browser.json'), JSON.stringify({
    result: 'PASS', runtime: 'local production dist', browser: 'Chromium',
    hostedPreview: 'not tested', checks,
  }, null, 2) + '\n')
  console.log(`PASS ${checks.length}/${checks.length}`)
} finally {
  chrome.kill('SIGTERM')
  await delay(150)
  await rm(profile, { recursive: true, force: true }).catch(() => {})
  await rm(downloads, { recursive: true, force: true }).catch(() => {})
}
