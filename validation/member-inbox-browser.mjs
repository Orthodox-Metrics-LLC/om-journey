// Disposable parish. Exercise only local read receipts, never dispatch.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'
import { createServer } from 'vite'

const { createState } = await tsImport('../src/chms/core.ts', import.meta.url)
const { CHMS_MODULES } = await tsImport('../src/chms/registry.ts', import.meta.url)
const state = createState(CHMS_MODULES)
const { messages, deliveries, notifications } = state.collections
const bulletin = { ...messages[0], id: 'msg901', channel: 'bulletin', title: 'This week in November',
  body: 'Notes for the parish\n\n' + 'Please join us for coffee in the hall after Sunday liturgy.\n'.repeat(25) + 'Bring the embroidered cloth on Sunday.' }
const latest = { ...messages[1], id: 'msg902', title: 'Your household visit', body: 'Please use the courtyard door.' }
const hidden = { ...messages[1], id: 'msg903', title: 'Other family only', body: 'Another household', audienceId: 'p001' }
messages.push(bulletin, latest, hidden)
for (const message of [latest, hidden]) {
  const delivery = { ...deliveries[0], id: 'del-' + message.id, messageId: message.id, personId: message.audienceId }
  deliveries.push(delivery)
  notifications.push({ ...notifications[0], id: 'not-' + message.id, messageId: message.id, deliveryId: delivery.id,
    personId: message.audienceId, title: message.title, body: message.body })
}
const runtime = await mkdtemp(join(tmpdir(), 'journey-member-inbox-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_MEMBER_INBOX_PORT || 5458)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  await writeFile(process.env.OM_CHMS_STORAGE_PATH, JSON.stringify(state))
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(20000)
  const errors = [], reads = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role', 'parishioner'))
  let retry = true
  await page.route('**/*', route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (request.url() === base + '/api/chms/command') {
      const { action, payload } = request.postDataJSON()
      if (action === 'communications.markRead') {
        reads.push(payload.id)
        if (retry) {
          retry = false
          return route.fulfill({ status: 409, json: { error: 'Please try marking this message again.' } })
        }
      } else if (action !== 'operations.syncCatalog') {
        errors.push(action)
        return route.abort()
      }
    }
    return route.continue()
  })
  const area = page.locator('.member-area')
  const inbox = area.locator('.member-inbox')
  const letters = inbox.locator('.member-letter')
  const personal = inbox.getByRole('article', { name: latest.title, exact: true })
  const news = inbox.getByRole('article', { name: bulletin.title, exact: true })
  const preference = inbox.getByRole('link', { name: 'Message preferences', exact: true })
  const search = inbox.getByLabel('Search inbox', { exact: true })
  const count = n => area.locator('.member-links a[href="/my-parish/inbox"] b[aria-label="' + n + ' unread"]').waitFor()
  const button = (name, section = inbox) => section.getByRole('button', { name, exact: true })
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const focused = el => el === document.activeElement
  const press = key => page.keyboard.press(key)
  await page.goto(base + '/my-parish/inbox')
  await personal.waitFor()
  await count(4)
  assert.deepEqual((await letters.locator('h3').allTextContents()).slice(0, 2), [latest.title, bulletin.title])
  assert.doesNotMatch(await inbox.textContent(), /Other family only|Another household|embroidered/)
  for (const [width, height] of [[1366, 800], [320, 700]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    await fits()
    const first = await personal.locator('h3').boundingBox()
    const settings = await preference.boundingBox()
    const collapsed = await news.boundingBox()
    assert.ok(first.y >= 0 && first.y + first.height < height, 'Newest message above the fold')
    assert.ok(settings.y >= 0 && settings.y + settings.height < first.y, 'Preferences before the messages')
    assert.ok(collapsed.height < 400, 'Long bulletin preview stays bounded')
    console.log(width + 'px: latest notice y' + Math.round(first.y) + ', preferences y' + Math.round(settings.y) +
      ', bulletin preview ' + Math.round(collapsed.height) + 'px')
  }
  await preference.click()
  await page.getByRole('heading', { name: 'Message preferences', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Return to inbox', exact: true }).click()
  await count(4)
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await search.fill('EMBROIDERED CLOTH')
  assert.equal(await letters.count(), 1)
  assert.match(await news.innerText(), /embroidered cloth/)
  await button('Clear search').click()
  assert.ok(await search.evaluate(focused))
  assert.equal(await search.getAttribute('autocomplete'), 'off')
  const open = button('Show message', news)
  await open.focus()
  await press('Enter')
  await news.locator('h3:focus').waitFor()
  assert.equal(await news.locator('p').textContent(), bulletin.body)
  await fits()
  const close = button('Show less', news)
  assert.equal(await close.getAttribute('aria-expanded'), 'true')
  await close.click()
  assert.ok(await open.evaluate(focused))
  assert.ok(await open.evaluate(node => node.getBoundingClientRect().bottom <= innerHeight + 1))
  assert.doesNotMatch(await news.innerText(), /embroidered/)
  assert.deepEqual(reads, [])

  // A failed save must retain the open post and its unread state for retry.
  await open.click()
  const mark = button('Mark as read', news)
  await mark.click()
  await news.getByText('Please try marking this message again.').waitFor()
  await count(4)
  await close.waitFor()
  await mark.focus()
  await press('Enter')
  await count(3)
  await inbox.locator('h3:focus').waitFor()
  assert.equal(await news.locator('p').textContent(), bulletin.body)
  assert.equal(await mark.count(), 0)
  assert.equal(await news.count(), 1)
  await button('Unread only').click()
  assert.equal(await news.count(), 0)
  await button('Mark as read', personal).focus()
  await press('Enter')
  await count(2)
  await letters.first().locator('h3:focus').waitFor()
  assert.equal(await personal.count(), 0)
  assert.deepEqual(reads, [bulletin.id, bulletin.id, 'not-' + latest.id])
  await page.reload()
  await count(2)
  await news.waitFor()
  await open.waitFor()
  assert.equal(await button('Mark as read', personal).count(), 0)
  await fits()
  await area.locator('.member-links a[href="/my-parish"]').click()
  await area.locator('.member-hero').waitFor()
  assert.doesNotMatch(await area.textContent(), /Your household visit|courtyard door|Other family only/)
  assert.deepEqual(errors, [])
  console.log('PASS tied-clock inbox, contextual preview, keyboard read, retry, preferences and retained privacy')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
