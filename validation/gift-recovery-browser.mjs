// Exercise the real one-off gift endpoints using a disposable fictional parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-gift-recovery-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_GIFT_RECOVERY_TEST_PORT || 5468)
const base = 'http://127.0.0.1:' + port
let browser, server
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = [], writes = [], receipts = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role', 'parishioner')
    localStorage.setItem('omj-theme', 'dark')
  })
  let drop = ''
  await page.route('**/*', async route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (request.url() !== base + '/api/chms/command' || request.postDataJSON().action !== 'giving.simulatePayment') return route.continue()
    writes.push(request.postDataJSON())
    const loss = drop
    drop = ''
    if (loss === 'before') return route.abort('connectionfailed')
    const response = await route.fetch()
    const data = await response.json()
    receipts.push(data.result?.record?.receiptNumber)
    if (loss === 'after') return route.abort('connectionfailed')
    if (loss === 'record') return route.fulfill({ response, json: { ...data, result: { message: 'Receipt no longer visible' } } })
    return route.fulfill({ response })
  })
  const dialog = page.getByRole('dialog')
  const button = (name, scope = dialog) => scope.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor()
  const funds = () => page.getByRole('link', { name: 'View funds & pledges' }).click()
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  const fits = async () => assert.ok(await dialog.evaluate(el =>
    el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1))
  const review = async (amount, { shortcut = false, campaign = false, name = '' } = {}) => {
    if (shortcut && !campaign) await button('Simulate gift to General parish fund', page).click()
    else await button('Simulate a gift', page.locator('.mg-summary')).click()
    await dialog.getByLabel(/Gift amount/).fill(amount)
    if (!shortcut) {
      await dialog.getByLabel(/Giving fund/).selectOption(campaign ? 'f002' : 'f001')
      if (campaign) await dialog.getByLabel(/Optional campaign/).selectOption('c001')
    }
    if (name) await dialog.getByLabel(/Memorial dedication/).fill(name)
    await button('Review gift').click()
    await dialog.locator('.mg-review-amount').waitFor()
    await fits()
  }
  const record = () => button('Record simulated gift').click()
  const retry = async () => {
    await button('Retry confirmation').click()
    await heading('Simulated gift recorded')
    assert.ok(receipts.at(-1))
    assert.ok((await dialog.innerText()).includes(receipts.at(-1)))
  }
  const history = async amount => {
    const response = await fetch(base + '/api/chms/state', { headers: { 'X-OM-Demo-Role': 'parishioner' } })
    assert.equal(response.status, 200)
    const { state } = await response.json()
    return state.collections.contributions.filter(g => g.personId === 'p009' && g.method === 'simulated_online' && g.amountCents === amount)
  }

  // A response lost after commit must replay across Escape, edited formatting,
  // and the shortcut on another screen. Opening a review never writes anything.
  await page.goto(base + '/my-parish/giving')
  await heading('My giving')
  const name = 'Fictional Éva Recovery'
  await review('17.60', { name })
  drop = 'after'
  await record()
  await heading('Confirm your earlier gift')
  await fits()
  await close()
  await review('17.6', { name: 'Fictional Eva Recovery' })
  await button('Retry confirmation').waitFor()
  assert.ok((await dialog.innerText()).includes(name))
  await close()
  await funds()
  await review('017.60', { name, shortcut: true })
  assert.equal(writes.length, 1)
  await retry()
  assert.deepEqual(writes[1], writes[0])
  assert.equal(receipts[1], receipts[0])
  assert.equal((await history(1760)).length, 1)
  await button('See in history').click()
  await heading('My giving')

  // A genuinely separate matching gift requires both explicit consent and a new key.
  await review('17.60', { name })
  assert.ok(await button('Record simulated gift').isDisabled())
  await dialog.getByRole('checkbox', { name: /separate simulated gift/ }).check()
  await record()
  await heading('Simulated gift recorded')
  assert.notEqual(writes[2].commandId, writes[0].commandId)
  assert.equal((await history(1760)).length, 2)
  await close()

  // A pledge shortcut can also lose a reply, then Back takes us to Giving.
  await funds()
  await review('23.71', { shortcut: true, campaign: true })
  drop = 'after'
  await record()
  await heading('Confirm your earlier gift')
  await page.goBack()
  await heading('My giving')
  await review('23.71', { campaign: true })
  await retry()
  assert.deepEqual(writes[4], writes[3])
  assert.equal(writes[4].payload.campaignId, 'c001')
  assert.equal((await history(2371)).length, 1)
  await close()

  // A lost request before commit can still succeed once, without silently sending.
  await page.setViewportSize({ width: 1440, height: 880 })
  await review('13.28')
  drop = 'before'
  await record()
  await heading('Confirm your earlier gift')
  await close()
  await review('13.28')
  assert.equal((await history(1328)).length, 0)
  await retry()
  assert.deepEqual(writes[6], writes[5])
  assert.equal((await history(1328)).length, 1)
  await close()

  // A second session saves a matching gift after the first has opened its review.
  // No new payment may be posted against the stale view, or when freshness is unknown.
  await review('12.46')
  const concurrent = await fetch(base + '/api/chms/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OM-Demo-Role': 'parishioner' },
    body: JSON.stringify({ action: 'giving.simulatePayment', commandId: 'other-session',
      payload: { ...writes[5].payload, amount: '12.46', paymentKey: 'other-session' } })
  })
  assert.equal(concurrent.status, 200)
  await record()
  await dialog.getByText(/Review the gift again/).waitFor()
  assert.equal(await dialog.getByLabel(/Gift amount/).inputValue(), '12.46')
  await button('Review gift').click()
  assert.ok(await button('Record simulated gift').isDisabled())
  await dialog.getByRole('checkbox', { name: /separate simulated gift/ }).check()
  await page.route('**/api/chms/state', route => route.abort('connectionfailed'), { times: 1 })
  await record()
  await dialog.getByText(/couldn’t check/).waitFor()
  assert.equal(writes.length, 7)
  assert.equal((await history(1246)).length, 1)
  await close()

  // An unverified success response must not show a fabricated receipt or lose the key.
  await review('18.21')
  drop = 'record'
  await record()
  await heading('Check your giving history')
  assert.ok(!(await dialog.innerText()).includes(receipts.at(-1)))
  await close()
  await review('18.21')
  await retry()
  assert.deepEqual(writes[8], writes[7])
  assert.equal((await history(1821)).length, 1)
  await close()

  // Switching roles creates a fresh provider, even on returning to the original role.
  await review('21.73', { name })
  drop = 'after'
  await record()
  await heading('Confirm your earlier gift')
  const persisted = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage, history.state, location.href]))
  for (const value of [name, '17.60', '23.71', '21.73', ...writes.map(w => w.commandId), ...receipts]) {
    assert.ok(value && !persisted.includes(value))
  }
  await close()
  const roles = page.getByLabel('ChMS role preview')
  await roles.selectOption('treasurer')
  await page.waitForURL(base + '/parish')
  await roles.selectOption('parishioner')
  await heading('Welcome, Peter')
  await page.getByRole('link', { name: 'Giving', exact: true }).first().click()
  await review('21.73', { name })
  assert.ok(await button('Record simulated gift').isDisabled())
  assert.equal(await button('Retry confirmation').count(), 0)
  assert.equal((await history(2173)).length, 1)
  assert.deepEqual(errors, [])
  console.log('PASS Gift recovery through Escape, Back and Funds, same-key retry, separate intent, stale history, 320 px and desktop')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
