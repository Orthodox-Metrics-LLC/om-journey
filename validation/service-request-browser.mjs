// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-service-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_SERVICE_TEST_PORT || 5291)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', {name, exact:true})
  const link = name => page.getByRole('link', {name})
  const field = name => page.getByLabel(new RegExp('^'+name+'(?: \\*)?$'))
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const size = await page.evaluate(() => [document.documentElement.scrollWidth,window.innerWidth])
    assert.ok(size[0] <= size[1],page.url() + ' is ' + size[0] + 'px wide at ' + size[1] + 'px')
  }
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role','parishioner')
    localStorage.setItem('omj-theme','dark')
  })
  await page.goto(base + '/my-parish/requests/service')
  await button('Memorial').waitFor()
  assert.equal(await page.locator('[data-service]').count(),7)
  await fits()
  await button('Clergy appointment').click()
  await page.getByText(/Office staff can read this request/).waitFor()
  await field('Request details').fill('Only for this conversation')
  await button('Change service').click()
  await button('Keep editing').click()
  assert.equal(await field('Request details').inputValue(),'Only for this conversation')
  await button('Change service').click()
  await button('Clear & choose another').click()
  await button('Clergy appointment').waitFor()
  await page.setViewportSize({width:320,height:700})
  await button('Marriage preparation').click()
  await page.getByText(/does not reserve a wedding/).waitFor()
  assert.equal(await field('Request details').inputValue(),'')
  await button('Change service').click()
  await button('Memorial').focus()
  await page.keyboard.press('Enter')
  await button('Sun, Nov 8').click()
  assert.equal(await field('Preferred date').inputValue(),'2026-11-08')
  assert.ok((await link('View existing request').getAttribute('href')).endsWith('/family/wr-demo-001'))
  await button('Sun, Nov 15').click()
  assert.equal(await link('View existing request').count(),0)
  await field('Names to remember').fill(', ; ,')
  await button('Review request').click()
  await page.getByText('Add at least one name to remember.').waitFor()
  await field('Names to remember').fill('Fictional Alexi, Fictional Ingrid\nFictional Alexi')
  await fits()
  await button('Review request').click()
  await heading('Review your request').waitFor()
  const names = page.getByRole('list',{name:'Names to remember'}).getByRole('listitem')
  assert.deepEqual(await names.allTextContents(), ['Fictional Alexi', 'Fictional Ingrid'])
  await fits()
  const attempts = []
  await page.route('**/api/chms/command', async route => {
    const data = route.request().postDataJSON()
    if (data.action !== 'orthodox.submitRequest') return route.continue()
    attempts.push(data)
    if (attempts.length === 1) {
      assert.equal((await route.fetch()).status(),200)
      return route.abort('failed')
    }
    return route.continue()
  })
  await button('Submit parish request').click()
  await page.locator('.member-review').getByText('Confirmation interrupted').waitFor()
  await button('Retry confirmation').click()
  await page.waitForURL('**/my-parish/requests/family/*')
  const saved = page.locator('details[open]').filter({hasText:'Fictional Alexi'})
  await saved.waitFor()
  assert.ok(await saved.locator('summary').evaluate(el => el === document.activeElement))
  assert.equal(attempts.length,2)
  assert.equal(attempts[0].commandId,attempts[1].commandId)
  assert.doesNotMatch(JSON.stringify(attempts),/Only for this conversation|departedPersonId/)
  const data = JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8'))
  const rows = data.collections.worshipRequests.filter(r => r.names.includes('Fictional Alexi'))
  assert.equal(rows.length,1)
  assert.equal(rows[0].status,'submitted')
  assert.equal(rows[0].scheduleDate,'')
  assert.deepEqual(rows[0].names, ['Fictional Alexi','Fictional Ingrid'])
  await fits()
  await button('Switch to light mode').click()
  await page.setViewportSize({width:1350,height:920})
  await link('Request a service').click()
  for (const name of ['Certificate','Baptism preparation','House blessing','Catechumen']) {
    await button(name).click()
    await field('Family applicant').waitFor()
    assert.equal(await field('Request details').inputValue(),'')
    await fits()
    await button('Change service').click()
  }
  assert.deepEqual(errors,[])
  console.log('PASS service choices, date suggestions, draft isolation, duplicate warning, names, lost response, and return to request')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
