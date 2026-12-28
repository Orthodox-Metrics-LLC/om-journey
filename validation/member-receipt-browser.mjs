// Real, local gift receipts. Opening a specific gift must never require a URL or a saved browser identifier.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-member-receipt-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_MEMBER_RECEIPT_TEST_PORT || 5469)
const base = 'http://127.0.0.1:' + port
let browser, server
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role', 'parishioner'))
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort())
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor()
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const filters = page.getByLabel('Filter by fund')
  const query = page.getByLabel('Search my giving')
  const give = async (amount, fromFunds = false) => {
    await page.locator('.mg-summary').getByRole('button', { name: 'Simulate a gift' }).click()
    await dialog.getByLabel(/Gift amount/).fill(amount)
    if (!fromFunds) await dialog.getByLabel(/Giving fund/).selectOption('f001')
    await button('Review gift').click()
    const consent = dialog.getByRole('checkbox', { name: /separate simulated gift/ })
    if (await consent.count()) await consent.check()
    await button('Record simulated gift').click()
  }
  const follow = async () => {
    await heading('Simulated gift recorded')
    const receipt = await dialog.locator('dt').filter({ hasText: /^Receipt$/ }).locator('..').locator('dd').innerText()
    assert.ok(receipt)
    await button('See in history').click()
    await heading('My giving')
    const detail = page.locator('.mg-gift[open]').filter({ has: page.getByText(receipt, { exact: true }) })
    await detail.waitFor()
    assert.ok(await detail.evaluate(el => el.querySelector('summary') === document.activeElement))
    const box = await detail.getByText(receipt, { exact: true }).boundingBox()
    assert.ok(box && box.y > 70 && box.y + box.height < page.viewportSize().height - 70, JSON.stringify(box))
    assert.equal(page.url(), base + '/my-parish/giving')
    assert.ok(!await page.evaluate(value => JSON.stringify([localStorage, sessionStorage, history.state]).includes(value), receipt))
    return receipt
  }

  // Start on Funds before the personal history component has loaded.
  await page.goto(base + '/stewardship/funds')
  await give('18.26', true)
  const first = await follow()
  await page.goBack()
  await heading('Funds & pledges')
  await page.goForward()
  await heading('My giving')
  await filters.waitFor()
  assert.equal(await page.locator('.mg-gift[open]').count(), 0)

  // Remove incompatible filters, but leave the member's useful filters alone.
  await filters.selectOption('f003')
  await query.fill('Hidden by search')
  await give('12.37')
  const second = await follow()
  assert.notEqual(second, first)
  assert.equal(await filters.inputValue(), '')
  assert.equal(await query.inputValue(), '')
  await page.getByText(/cleared the filters/).waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })
  await filters.selectOption('f001')
  await query.fill('12.37')
  await give('12.37')
  const third = await follow()
  assert.notEqual(third, second)
  assert.equal(await filters.inputValue(), 'f001')
  assert.equal(await query.inputValue(), '12.37')
  assert.equal(await page.locator('.mg-gift').count(), 2)

  // Recover a delayed confirmation after twelve more recent gifts put the
  // original below the first page. All receipts come from the disposable API.
  await button('Clear giving filters').click()
  await page.route('**/api/chms/command', async route => {
    const earlier = route.request().postDataJSON()
    await route.fetch()
    const headers = { 'Content-Type': 'application/json', 'X-OM-Demo-Role': 'parishioner' }
    for (let i = 0; i < 12; i++) {
      const key = 'later-simulation-' + i
      const response = await fetch(base + '/api/chms/command', {
        method: 'POST', headers, body: JSON.stringify({ ...earlier, commandId: key,
          payload: { ...earlier.payload, paymentKey: key, amount: String(40 + i) } })
      })
      assert.equal(response.status, 200)
      await response.arrayBuffer()
    }
    return route.abort('connectionfailed')
  }, { times: 1 })
  await give('31.44')
  await page.getByRole('heading', { name: 'Confirm your earlier gift' }).waitFor({ timeout: 30000 })
  await page.locator('.mg-gift').first().filter({ hasText: '$51.00' }).waitFor()
  await button('Retry confirmation').click()
  const delayed = await follow()
  assert.ok((await page.locator('.mg-gift').nth(12).innerText()).includes(delayed))

  // A stale or misattributed response can only offer the normal history view.
  await page.getByRole('link', { name: 'View funds & pledges' }).click()
  await page.route('**/api/chms/command', async route => {
    const response = await route.fetch()
    const data = await response.json()
    data.result.record.personId = 'p249'
    return route.fulfill({ response, json: data })
  }, { times: 1 })
  await give('18.27', true)
  await heading('Check your giving history')
  await button('See in history').click()
  await heading('My giving')
  await filters.waitFor()
  assert.equal(await page.locator('.mg-gift[open]').count(), 0)
  await page.getByLabel('ChMS role preview').selectOption('priest')
  await page.waitForURL(base + '/parish')
  await page.goBack()
  await heading('My giving')
  assert.equal(await button('Simulate a gift').count(), 0)
  assert.equal(await page.locator('.mg-gift[open]').count(), 0)
  assert.ok(!(await page.locator('main').innerText()).includes(first))
  assert.deepEqual(errors, [])
  console.log('PASS Individual receipt focus, exact matching gift, filter handling, role and source protection, phone and desktop')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
