// Staff triage, Sunday handoff and keyboard return in a disposable demo.
// No duty response, request update or print is initiated here.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-staff-home-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_STAFF_HOME_PORT || 5431)
const base = 'http://127.0.0.1:' + port
let browser, server
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => { window.print = () => { throw new Error('Unexpected print') } })
  const button = name => page.getByRole('button', {name, exact: true})
  const link = name => page.getByRole('link', {name, exact: true})
  const home = page.locator('.parish-home')
  const plan = page.locator('.parish-sunday')
  const mix = page.locator('.parish-request-mix span')
  const more = button('View all 9 requests')
  const firstDuty = plan.locator('a[href="/ministries/m001/assignments/as001"]')
  const replies = link('6 replies pending')
  const visible = node => {
    const rect = node.getBoundingClientRect()
    return rect.top >= document.querySelector('.topbar').getBoundingClientRect().bottom && rect.bottom <= innerHeight
  }
  const widthFits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const focused = async locator => {
    await page.waitForFunction(node => node === document.activeElement, await locator.elementHandle())
    assert.ok(await locator.evaluate(visible), 'focused control is outside the usable viewport')
  }

  await page.goto(base + '/parish')
  await home.waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await mix.innerText(), '6 services · 3 forms')
  for (const locator of [replies, more, page.locator('.parish-task').first()]) assert.ok(await locator.evaluate(visible))
  assert.equal(await link('1 service to review').getAttribute('href'), '/orthodox/wr-demo-001')
  assert.equal(await replies.getAttribute('href'), '/parish/sunday#pending')
  await replies.press('Enter')
  await focused(firstDuty)
  assert.equal(await plan.locator('a:has([data-sunday-section="pending"])').count(), 6)
  assert.ok(await plan.getByRole('heading', {name:'Service team'}).evaluate(visible))
  await page.keyboard.press('Tab')
  assert.match(await page.locator(':focus').innerText(), /Altar server/)
  await page.goBack()
  await focused(replies)
  assert.equal(await page.evaluate(() => scrollY), 0)

  await more.press('Enter')
  await focused(page.locator('.parish-task').nth(5))
  const memorial = page.locator('.parish-task[href="/forms/sub0002"]')
  assert.equal(await page.locator('.parish-task').count(), 9)
  assert.match(await memorial.innerText(), /Peter Iris009 · Assigned to priest/)
  assert.match(await memorial.innerText(), /Review form/)
  assert.match(await page.locator('.parish-task[href="/orthodox/wr-demo-001"]').innerText(), /Memorial service/)
  await memorial.focus()
  const scroll = await page.evaluate(() => scrollY)
  await page.keyboard.press('Enter')
  await page.waitForURL(base + '/forms/sub0002')
  await page.locator('main h1').waitFor()
  await page.goBack()
  await focused(memorial)
  assert.equal(await page.locator('.parish-task').count(), 9)
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - scroll) <= 2)

  // The explicit return is available only from a direct trip. Preserve
  // the open list, even when the browser does not focus a clicked link.
  for (const task of [memorial, home.locator('.parish-task[href="/orthodox/wr-demo-007"]')]) {
    await task.click()
    await button('Back to Parish home').waitFor()
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(history.state)),/sub0002|wr-demo|Iris009/)
    await button('Back to Parish home').click()
    await focused(task)
    assert.equal(await page.locator('.parish-task').count(),9)
    assert.equal(page.url(),base+'/parish')
  }

  // Sunday navigation works from the normal header as well as the home
  // shortcuts. Changing Sundays clears any one-use print preference.
  await button('Prepare for Sunday').press('Enter')
  await plan.locator('h1:focus').waitFor()
  for (const locator of [button('Next Sunday'), button('6 replies pending'), button('1 service to review'), plan.getByRole('heading', {name:'Order of the day'})]) {
    assert.ok(await locator.evaluate(visible))
  }
  await button('1 service to review').press('Enter')
  await focused(plan.locator('a[href="/orthodox/wr-demo-001"]'))
  await button('6 replies pending').press('Enter')
  await focused(firstDuty)
  await button('Print options').press('Enter')
  const privacy = page.getByLabel('Include private details')
  await focused(privacy)
  assert.ok(!await privacy.isChecked())
  await privacy.check()
  await page.emulateMedia({media:'print'})
  const paper = await page.locator('body').innerText()
  assert.match(paper, /choose Print service plan/)
  assert.doesNotMatch(paper, /Iris009|Memorial|Service team|Divine Liturgy/)
  await page.emulateMedia({media:'screen'})
  await button('Next Sunday').press('Enter')
  await page.waitForURL(base + '/parish/sunday/2026-11-15')
  await plan.getByText('Sunday, November 15, 2026').waitFor()
  assert.ok(!await privacy.isChecked())
  await button('Previous Sunday').press('Enter')
  await page.waitForURL(base + '/parish/sunday/2026-11-08')
  await button('6 replies pending').waitFor()

  await button('Switch to dark mode').click()
  for (const [width, height] of [[320,640], [768,900], [1440,900]]) {
    await page.setViewportSize({width,height})
    await page.goto(base + '/parish')
    await home.waitFor()
    await page.evaluate(() => document.fonts.ready)
    await widthFits()
    assert.ok(await page.locator('.parish-task').first().evaluate(visible))
    await replies.click()
    await focused(firstDuty)
    await widthFits()
    await page.goBack()
    await focused(replies)
  }

  await page.getByLabel('ChMS role preview').selectOption('secretary')
  await page.getByText('6 services · 1 form', {exact:true}).waitFor()
  assert.equal(await replies.count(), 0)
  await page.goto(base + '/parish/sunday#pending')
  await plan.getByRole('heading', {name:'Your assignments'}).waitFor()
  assert.equal(await firstDuty.count(), 0)
  assert.equal(await plan.locator('[data-sunday-section="pending"]').count(), 0)
  assert.equal(await button('6 replies pending').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS staff request mix, Sunday reply focus, phone hierarchy, Back, role scope and print-safe defaults')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive:true, force:true })
}
