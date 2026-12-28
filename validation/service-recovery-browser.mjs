// All requests use a disposable local parish. No outside network or messages.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-service-recovery-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_SERVICE_RECOVERY_TEST_PORT || 5471)
const base = 'http://127.0.0.1:' + port
const headers = { 'Content-Type': 'application/json', 'X-OM-Demo-Role': 'parishioner' }
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(20000)
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role', 'parishioner')
    localStorage.setItem('omj-theme', 'dark')
  })
  const errors = [], writes = [], ids = []
  page.on('pageerror', error => errors.push(error.message))
  let offline = false, drop = ''
  await page.route('**/*', async route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (request.url() === base + '/api/chms/state' && offline) return route.abort('connectionfailed')
    if (request.url() !== base + '/api/chms/command' || request.postDataJSON().action !== 'orthodox.submitRequest') return route.continue()
    writes.push(request.postDataJSON())
    const mode = drop
    drop = ''
    if (mode === 'before') return route.abort('connectionfailed')
    const response = await route.fetch()
    const json = await response.json()
    ids.push(json.result?.record?.id)
    if (mode === 'offline') offline = true
    if (mode) return route.abort('connectionfailed')
    return route.fulfill({ response })
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const link = name => page.getByRole('link', { name, exact: typeof name === 'string' })
  const field = name => page.getByLabel(name)
  const label = 'Fictional Rowan'
  const note = 'A family anniversary in November'
  const rows = async date => {
    const { state } = await (await fetch(base + '/api/chms/state', { headers })).json()
    return state.collections.worshipRequests.filter(row => row.requestedDate === date && row.type === 'memorial')
  }
  const review = async (date, names = label, details = note) => {
    await link(/Request a service/).click()
    await button('Memorial').click()
    await field('Preferred date').fill(date)
    await field('Names to remember').fill(names)
    await field('Request details').fill(details)
    await button('Review request').click()
    await page.locator('.member-review').waitFor()
  }
  const submit = () => button('Submit parish request').click()
  const interrupt = async mode => {
    drop = mode
    await submit()
    await page.getByText('Confirmation interrupted', { exact: true }).waitFor()
    assert.doesNotMatch(await page.locator('main').innerText(), /Failed to fetch/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
  const leave = async back => {
    const prompt = page.waitForEvent('dialog')
    const route = back ? page.goBack() : link('All requests').click()
    const dialog = await prompt
    assert.match(dialog.message(), /may already have your request/)
    await dialog.accept()
    await route
    await page.waitForURL(base + '/my-parish/requests')
  }
  const saved = async () => {
    await page.waitForURL('**/my-parish/requests/family/*')
    const detail = page.locator('.mr-family[open]')
    await detail.waitFor()
    assert.ok(await detail.locator('summary').evaluate(node => node === document.activeElement))
    assert.ok(page.url().endsWith('/family/' + ids.at(-1)))
  }
  const retry = async () => {
    const before = writes.at(-1)
    await button('Retry confirmation').click()
    await saved()
    assert.deepEqual(writes.at(-1), before)
  }

  await page.goto(base + '/my-parish/requests')
  await review('2026-11-22', label + ', Fictional Iris\n' + label)
  await interrupt('offline')
  await leave(true)
  await button('Refresh family requests').waitFor()
  await page.waitForFunction(() => {
    const button = document.activeElement?.querySelector('button')
    if (button?.textContent !== 'Refresh family requests') return false
    const box = button.getBoundingClientRect()
    return box && box.top > 70 && box.bottom < innerHeight
  })
  assert.equal(await page.locator('.mr-family').count(), 0, 'no stale family list during an outage')
  assert.equal(writes.length, 1)
  const stored = await page.evaluate(() => JSON.stringify([history.state, location.href, localStorage, sessionStorage]))
  for (const key of [label, note, writes[0].commandId, ids[0]]) assert.ok(!stored.includes(key))
  offline = false
  await button('Refresh family requests').click()
  await page.locator('.mr-family').filter({ hasText: label }).waitFor()
  await page.getByText(/Family requests refreshed/).waitFor()
  assert.equal(writes.length, 1, 'a read never submits or retries')
  await review('2026-11-22', label + '\nFictional Iris')
  assert.equal(await link('View matching request').getAttribute('href'), '/my-parish/requests/family/' + ids[0])
  await retry()
  assert.equal(ids[0], ids[1])
  assert.equal((await rows('2026-11-22')).length, 1)

  // Exact repeats require explicit intent. A different intention is independent.
  await review('2026-11-22', label + '; Fictional Iris')
  assert.ok(await button('Submit parish request').isDisabled())
  await field(/separate request/).check()
  await submit()
  await saved()
  assert.notEqual(writes[2].commandId, writes[0].commandId)
  assert.equal((await rows('2026-11-22')).length, 2)
  await review('2026-11-22', 'Fictional Rose')
  assert.ok(await button('Submit parish request').isEnabled())
  await interrupt('before')
  let resume
  const delayed = new Promise(resolve => { resume = resolve })
  // StrictMode can cancel its first effect and immediately start a second
  // read. Keep the whole return offline until the reader chooses a link.
  const holdReturn = async route => { await delayed; return route.continue() }
  await page.route('**/api/chms/state',holdReturn)
  await leave(false)
  await page.getByText('Checking your family requests…').waitFor()
  const contact = link(/Contact the parish/)
  await contact.focus()
  assert.equal(await page.locator('.mr-family').count(),0)
  resume()
  await page.locator('.mr-family').first().waitFor()
  await page.unroute('**/api/chms/state',holdReturn)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.ok(await contact.evaluate(node => node === document.activeElement), 'do not steal focus after a delayed check')
  assert.equal((await rows('2026-11-22')).length, 2)
  await review('2026-11-22', 'Fictional Rose')
  await retry()
  assert.equal((await rows('2026-11-22')).length, 3)

  // A separate parish session saves this request during the review.
  await page.setViewportSize({ width: 1440, height: 900 })
  await review('2026-12-06')
  const concurrent = await fetch(base + '/api/chms/command', {
    method: 'POST', headers, body: JSON.stringify({ action: 'orthodox.submitRequest', commandId: 'another-session',
      payload: { ...writes[0].payload, requestedDate: '2026-12-06', names: label } })
  })
  assert.equal(concurrent.status, 200)
  await submit()
  await page.getByText(/We refreshed your family requests/).waitFor()
  assert.ok(await button('Submit parish request').isDisabled())
  assert.equal(writes.length, 5)
  await button('Edit request').click()
  await field('Preferred date').fill('2026-12-13')
  await button('Review request').click()
  await interrupt('after')
  await leave(false)
  await page.locator('.mr-family').first().waitFor()
  await page.getByLabel('ChMS role preview').selectOption('treasurer')
  await page.waitForURL(base + '/parish')
  await page.getByLabel('ChMS role preview').selectOption('parishioner')
  await page.getByRole('heading', { name: 'Welcome, Peter' }).waitFor()
  await page.getByRole('navigation', { name: 'My parish' }).getByRole('link', { name: 'Requests' }).click()
  await review('2026-12-13')
  assert.equal(await button('Retry confirmation').count(), 0)
  assert.ok(await button('Submit parish request').isDisabled())
  assert.equal((await rows('2026-12-13')).length, 1)

  // Request details remain optional for an office follow-up.
  await button('Edit request').click()
  await button('Change service').click()
  await button('Clear & choose another').click()
  await button('Certificate').click()
  await field('Preferred date').fill('2026-12-14')
  await button('Review request').click()
  await page.getByText(/haven’t specified a certificate/).waitFor()
  await submit()
  await saved()
  assert.equal(writes.at(-1).payload.notes, '')
  assert.equal(writes.at(-1).payload.names, '')
  assert.deepEqual(errors, [])
  console.log('PASS interrupted service review, offline return, exact retry, separate intention, stale history, role boundary and certificate guidance')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
