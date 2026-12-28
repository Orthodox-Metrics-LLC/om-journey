// Exercise daily staff actions and history using a disposable fictional parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-day-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_HOME_DAY_PORT || 5294)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const press = key => page.keyboard.press(key)
  const search = page.getByLabel('Search workspaces', { exact: true })
  const results = page.locator('.workspace-search-results li > button')
  const viewport = (width, height) => page.setViewportSize({ width, height })
  const home = page.locator('.parish-home')
  const resize = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const find = async query => {
    await press('Control+k')
    await search.fill(query)
    await results.first().waitFor()
  }
  const checkAction = async (query, label, path, heading) => {
    await find(query)
    assert.match(await results.first().innerText(), label)
    await press('Enter')
    await page.waitForURL(base + path)
    await page.locator('main h1').waitFor()
    if (heading) await page.getByRole('heading', { name: heading, exact: true }).waitFor()
    await page.goBack()
    await home.waitFor()
  }
  await page.goto(base + '/parish')
  await home.waitFor()
  const desk = page.locator('.parish-live').first()
  const deskPath = await desk.getAttribute('href')
  assert.match(deskPath, /^\/events\/[^/]+\/check-in$/)

  // Resume a deep queue item, its scroll position, then a specific day.
  await page.getByRole('button', { name: /^Team \d+/ }).press('Enter')
  await page.getByRole('button', { name: /View all \d+ team tasks/ }).press('Enter')
  const task = page.locator('.parish-task').nth(7)
  await task.scrollIntoViewIfNeeded()
  await task.focus()
  const y = await page.evaluate(() => scrollY)
  const href = await task.getAttribute('href')
  await press('Enter')
  await page.waitForURL(base + href)
  await page.locator('main h1').waitFor()
  await page.goBack()
  await page.locator('.parish-task:focus').waitFor()
  assert.equal(await page.locator('.parish-task:focus').getAttribute('href'), href)
  assert.equal(await page.locator('.parish-task').count(), 9)
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) <= 2)
  const sunday = page.getByRole('button', { name: /Sun 8 November 2026/ })
  await sunday.click()
  await desk.waitFor({ state: 'hidden' })
  const event = page.locator('.parish-event').first()
  const destination = await event.getAttribute('href')
  await event.click()
  await page.waitForURL(base + destination)
  await page.locator('main h1').waitFor()
  await page.goBack()
  await page.locator('.parish-event:focus').waitFor()
  assert.equal(await page.locator('.parish-event:focus').getAttribute('href'), destination)
  assert.equal(await sunday.getAttribute('aria-pressed'), 'true')
  await button('Show upcoming').click()
  await desk.waitFor()
  const tuesday = page.getByRole('button',{ name:/Tue 10 November 2026/ })
  const friday = page.getByRole('button',{ name:/Fri 6 November 2026/ })
  const calendar = page.locator('.parish-agenda').getByRole('link',{name:'Calendar'})
  await tuesday.click()
  const classTitle = await event.locator('strong').innerText()
  await calendar.click()
  await page.waitForURL(base+'/events?day=2026-11-10')
  await page.locator('.ev-calendar').getByText(classTitle,{exact:true}).first().waitFor()
  assert.equal(await button('Day').getAttribute('aria-pressed'),'true')
  await page.goBack()
  await calendar.waitFor()
  assert.equal(await tuesday.getAttribute('aria-pressed'),'true')
  await friday.click()
  const plan = page.getByRole('link',{name:/Plan an event for Nov 6/})
  await plan.click()
  assert.equal(await page.getByLabel(/^Start( |$)/).inputValue(),'2026-11-06T09:00')
  await page.goBack()
  await plan.waitFor()
  await calendar.click()
  await button('Create event').click()
  assert.equal(await page.getByLabel(/^Start( |$)/).inputValue(),'2026-11-06T09:00')
  await button('Back to calendar').click()
  await button('Day').waitFor()
  assert.match(await page.locator('.ev-calendar-head h2').innerText(),/November 6/)
  await page.goto(base+'/events?day=2026-02-30')
  await button('Week').waitFor()
  assert.equal(await button('Week').getAttribute('aria-pressed'),'true')
  await page.goto(base+'/parish')
  await desk.waitFor()
  await checkAction('check-in', /Check in · Wednesday/, deskPath, 'Wednesday parish gathering')
  await checkAction('baptism', /Request a service/, '/orthodox/submit')
  await checkAction('deposit', /Deposits/, '/stewardship/deposits', 'Deposits')
  await checkAction('gift', /Record a gift/, '/stewardship/give', 'Record a gift')
  await checkAction('assignment', /Ministries/, '/ministries')

  // A drawer that was open on a tablet must stay dismissed after crossing desktop.
  await viewport(768, 1024)
  await button('Open navigation').click()
  await page.locator('main[inert]').waitFor()
  await viewport(1366, 768)
  await page.locator('main:not([inert])').waitFor()
  await viewport(320, 640)
  await button('Open navigation').waitFor()
  assert.equal(await button('Open navigation').getAttribute('aria-expanded'), 'false')
  assert.equal(await page.locator('main').evaluate(node => node.inert), false)
  await page.goto(base + '/parish')
  await home.waitFor()
  const withinScreen = node => node.getBoundingClientRect().top >= 0 && node.getBoundingClientRect().bottom <= innerHeight
  assert.ok(await desk.evaluate(withinScreen))
  assert.ok(await page.locator('.parish-task').first().evaluate(withinScreen))
  await button('Switch to dark mode').click()
  await button('Search parish').click()
  await viewport(320, 305)
  await search.fill('Anna')
  await page.locator('.workspace-search-dialog[data-compact]').waitFor()
  await resize()
  for (const item of [search, results.nth(1), page.locator('.workspace-search-footer')]) assert.ok(await item.evaluate(withinScreen))
  assert.ok(await page.locator('.workspace-search-dialog').evaluate(node => node.scrollHeight <= node.clientHeight + 1))
  assert.equal(await search.evaluate(node => getComputedStyle(node).fontSize), '16px')
  for (let index = 0; index < 6; index++) await press('ArrowDown')
  await search.fill('gift')
  await resize()
  assert.equal(await page.locator('.workspace-search-results').evaluate(node => node.scrollTop), 0)
  await press('Escape')
  await viewport(320, 640)
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })

  // Use the shell's own role switch so legacy operational pages receive
  // their existing mapped demo role. Do not merge the two personas' records.
  for (const [role, action, path] of [
    ['maintenance', 'Assigned work', '/overview'],
    ['operations', 'Maintenance tasks', '/maintenance'],
    ['council', 'Finance summary', '/stewardship/finance'],
    ['ministry_leader', 'Service schedule', '/ministries'],
    ['treasurer', 'Open deposits', '/stewardship/deposits'],
  ]) {
    await page.getByLabel('ChMS role preview').selectOption(role)
    await button(action).waitFor()
    if (role === 'maintenance') {
      await friday.click()
      assert.equal(await plan.count(),0)
      await button('Show upcoming').click()
      assert.match(await page.locator('.parish-tabs [aria-pressed="true"]').innerText(), /Requests/)
      await press('Control+k')
      for (const query of ['check in', 'deposit', 'gift']) {
        await search.fill(query)
        await page.getByText('No matching workspace', { exact: true }).waitFor()
      }
      await press('Escape')
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await button(action).press('Enter')
    await page.waitForURL(base + path)
    await page.locator('main h1').waitFor()
    assert.doesNotMatch(await page.locator('main h1').first().innerText(), /unavailable|isn.t available|not found/i)
    await page.goBack()
    await page.locator('.parish-primary:focus').waitFor()
  }
  assert.deepEqual(errors, [])
  console.log('PASS daily links, role-aware action search, return focus, mobile search and drawer resize')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
