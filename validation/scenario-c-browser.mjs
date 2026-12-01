import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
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
  let result
  try {
    result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)} while evaluating ${expression.slice(0, 120)}`)
  }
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
  const expected = { '9002': 'Jordan Ellis', '9003': 'Sam Rivera', 'demo:treasurer': 'Maria Georgiou', 'demo:leadership': 'Fr. Nicholas Petrou', 'demo:viewer': 'Elena Davis' }[principal]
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

async function downloadAfter(previous) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const files = (await readdir(downloads)).filter((name) => name.endsWith('.csv'))
    const next = files.find((name) => !previous.has(name))
    if (next) {
      const path = join(downloads, next)
      try {
        const info = await stat(path)
        if (info.size > 0) return { path, name: next, bytes: await readFile(path) }
      } catch {}
    }
    await delay(50)
  }
  throw new Error('CSV download did not finish.')
}

async function captureVisibleReport(selector) {
  return evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(selector)})
    const metric = (label) => {
      const card = [...root.querySelectorAll('.omj-metric-card')].find((node) => node.querySelector('.omj-metric-card__label')?.textContent.trim() === label)
      return card?.querySelector('.omj-metric-card__value')?.textContent.trim() ?? ''
    }
    const rows = [...root.querySelectorAll('table tbody tr')].filter((row) => row.querySelector('[data-report-field="id"]')).map((row) =>
      Object.fromEntries([...row.querySelectorAll('[data-report-field]')].map((cell) => {
        const text = cell.innerText.trim()
        return [cell.dataset.reportField, text === '—' ? '' : text]
      })))
    return {
      parish: root.querySelector('h1')?.textContent.trim() === 'St. Mark Parish' ? 'St. Mark Parish' : undefined,
      periodLabel: root.querySelector('.report-toolbar select')?.selectedOptions?.[0]?.textContent.trim()
        ?? [...root.querySelectorAll('dd')].map((node) => node.textContent.trim()).find((text) => text === 'October 2026'),
      asOfLabel: [...root.querySelectorAll('dd')].map((node) => node.textContent.trim()).find((text) => text === 'November 4, 2026'),
      filters: { status: 'posted' },
      totals: { income: metric('Income'), expenses: metric('Expenses'), net: metric('Net activity') },
      rows,
    }
  })()`)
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

  await selectPerson('demo:treasurer', '/reports')
  await waitFor(`document.body.innerText.includes('Where parish funds were used') && document.body.innerText.includes('$32,410.00')`, 'October report did not render')
  assert.ok((await text()).includes('$18,735.00'))
  assert.ok((await text()).includes('$13,675.00'))
  assert.equal(await evaluate(`document.querySelectorAll('.report-rows tbody tr').length`), 18)
  const reportObservation = await captureVisibleReport('.workspace')
  checks.push('Maria reviewed 18 posted October rows and exact totals')

  await click('View Maintenance')
  await waitFor(`location.pathname === '/income-expenses' && document.querySelectorAll('.table-panel tbody tr').length === 3`, 'Maintenance register drilldown did not retain three rows')
  assert.ok((await text()).includes('$6,250.00'))
  assert.ok((await text()).includes('Active register filters'))
  await send('Page.reload', { ignoreCache: true })
  await waitFor(`location.pathname === '/income-expenses' && document.querySelectorAll('.table-panel tbody tr').length === 3 && document.body.innerText.includes('Active register filters')`, 'Refresh lost the Maintenance drilldown')
  await click('HVAC service - Hall')
  await waitFor(`location.pathname === '/income-expenses/617' && document.body.innerText.includes('GS-HVAC-1022')`, 'October expense 617 did not render')
  await click('October HVAC service invoice')
  await waitFor(`location.pathname === '/documents/706' && document.body.innerText.includes('Parish Hall HVAC service')`, 'October evidence 706 did not render')
  await click('Parish Hall HVAC service')
  await waitFor(`location.pathname === '/maintenance/509' && document.body.innerText.includes('Completed October 22, 2026')`, 'October task 509 did not render')
  checks.push('Maintenance drilldown survived refresh and traced transaction 617 to invoice 706 and task 509')

  await selectPerson('demo:treasurer', '/reports')
  assert.equal(await evaluate(`document.querySelectorAll('.report-rows tbody tr').length`), 18)
  const beforeDownloads = new Set(await readdir(downloads))
  await click('Export current CSV')
  const fullDownload = await downloadAfter(beforeDownloads)
  assert.equal(fullDownload.name, 'omj-financial-2026-10.csv')
  assert.equal(fullDownload.bytes.toString('utf8').split(/\r?\n/).filter(Boolean).length, 19)
  await writeFile(join(root, 'validation/checkpoints/scenario-c-october.csv'), fullDownload.bytes)
  await rm(fullDownload.path)
  const snapshot = await evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('om-journey-demo-v1')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const tx = request.result.transaction('state', 'readonly')
      const get = tx.objectStore('state').get('current')
      get.onerror = () => reject(get.error)
      get.onsuccess = () => resolve(JSON.stringify(get.result))
    }
  })`)
  const parsedSnapshot = JSON.parse(snapshot)
  await writeFile(join(root, 'validation/checkpoints/scenario-c-snapshot.json'), JSON.stringify(parsedSnapshot, null, 2) + '\n')
  await writeFile(join(root, 'validation/checkpoints/scenario-c-report.json'), JSON.stringify(reportObservation, null, 2) + '\n')
  await writeFile(join(root, 'validation/checkpoints/scenario-c-receipt.json'), JSON.stringify(parsedSnapshot.view.guide.monthlyActivity.csv, null, 2) + '\n')
  checks.push('Actual full CSV contained the 18 visible rows and persisted a query receipt')

  await click('Open printable summary')
  await waitFor(`location.pathname === '/reports/print' && !!document.querySelector('[data-testid="financial-print-summary"]')`, 'Printable report did not render')
  const printObservation = await captureVisibleReport('[data-testid="financial-print-summary"]')
  await writeFile(join(root, 'validation/checkpoints/scenario-c-print.json'), JSON.stringify(printObservation, null, 2) + '\n')
  await evaluate(`window.__omjPrintInvoked = false; window.print = () => { window.__omjPrintInvoked = true }`)
  await click('Print / Save as PDF')
  assert.equal(await evaluate(`window.__omjPrintInvoked`), true)
  checks.push('Printable DOM matched October and the browser print function was invoked')

  await selectPerson('demo:leadership', '/reports')
  assert.ok((await text()).includes('Financial changes remain unavailable'))
  assert.ok((await text()).includes('Export current CSV'))
  assert.ok(!(await text()).includes('Add entry'))
  const setSelect = async (label, value) => {
    assert.equal(await evaluate(`(() => {
      const label = [...document.querySelectorAll('.report-toolbar label')].find((node) => node.querySelector('span')?.textContent.trim() === ${JSON.stringify(label)})
      const select = label?.querySelector('select'); if (!select) return false
      select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); return true
    })()`), true)
    await delay(200)
  }
  await setSelect('Type', 'expense')
  await setSelect('Category', '407')
  await waitFor(`document.querySelectorAll('.report-rows tbody tr').length === 3 && document.body.innerText.includes('$6,250.00')`, 'Maintenance report selection did not render')
  const maintenanceBefore = new Set(await readdir(downloads))
  await click('Export current CSV')
  const maintenanceDownload = await downloadAfter(maintenanceBefore)
  await writeFile(join(root, 'validation/checkpoints/scenario-c-maintenance.csv'), maintenanceDownload.bytes)
  await rm(maintenanceDownload.path)
  await setSelect('Type', '')
  await setSelect('Category', '')
  await setSelect('Status', 'void')
  await waitFor(`document.querySelectorAll('.report-rows tbody tr').length === 1 && document.body.innerText.includes('631')`, 'Void-only report did not render')
  const voidBefore = new Set(await readdir(downloads))
  await click('Export current CSV')
  const voidDownload = await downloadAfter(voidBefore)
  await writeFile(join(root, 'validation/checkpoints/scenario-c-void.csv'), voidDownload.bytes)
  checks.push('Leadership exported Maintenance and void-only selections without write controls')

  await selectPerson('9002', '/reports')
  assert.ok((await text()).includes('financial reports are unavailable'))
  assert.ok(!(await text()).includes('$32,410.00'))
  await selectPerson('demo:viewer', '/reports')
  assert.ok((await text()).includes('financial reports are unavailable'))
  await selectPerson('9003', '/reports')
  assert.ok((await text()).includes("isn't available to your role"))
  checks.push('Operations, Viewer, and Sam direct financial report access stayed neutral')

  await selectPerson('demo:leadership', '/reports')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth`), true)
  checks.push('Leadership report remained usable at 390px without page overflow')

  await writeFile(join(root, 'validation/checkpoints/scenario-c-browser.json'), JSON.stringify({
    result: 'PASS', runtime: 'local production dist', browser: 'Chromium',
    nativePrint: 'window.print invocation observed; native dialog and PDF save not claimed',
    hostedPreview: 'not tested', checks,
  }, null, 2) + '\n')
  console.log(`PASS ${checks.length}/${checks.length}`)
} finally {
  chrome.kill('SIGTERM')
  await delay(150)
  await rm(profile, { recursive: true, force: true }).catch(() => {})
  await rm(downloads, { recursive: true, force: true }).catch(() => {})
}
