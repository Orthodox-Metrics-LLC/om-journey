// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-church-dates-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_CHURCH_DATES_TEST_PORT || 5393)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', {name, exact:true})
  const field = name => page.getByLabel(new RegExp('^'+name+'(?: \\*)?$'))
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const size = await page.evaluate(() => [document.documentElement.scrollWidth,window.innerWidth])
    assert.ok(size[0] <= size[1],page.url() + ' is ' + size[0] + 'px wide at ' + size[1] + 'px')
  }
  const command = async (name,element) => {
    const posted = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === name)
    await element.click()
    const response = await posted
    assert.equal(response.status(),200,(await response.json()).error)
  }
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  const changes = []
  page.on('request', request => {
    if (request.url().endsWith('/api/chms/command')) changes.push(request.postDataJSON().action)
  })
  const dates = page.locator('.church-dates')
  const timeline = dates.locator('.season-timeline')
  const link = name => dates.getByRole('link',{name})
  const jump = async (role,path='/orthodox/calendar') => {
    await page.evaluate(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.goto(base+path)
    if (path.startsWith('/orthodox')) await dates.waitFor()
    assert.equal(await page.getByLabel('ChMS role preview').inputValue(),role)
  }
  await page.goto(base+'/orthodox/calendar')
  await heading('Church dates').waitFor()
  await dates.waitFor()
  assert.equal(await timeline.locator(':scope > li').count(),5)
  assert.equal(await link(/Plan an event/).count(),0)
  assert.equal(await dates.locator('.season-settings').count(),0)
  await fits()
  await page.setViewportSize({width:320,height:720})
  await button('Switch to dark mode').click()
  await fits()
  await timeline.locator('summary').press('Enter')
  assert.doesNotMatch(await timeline.innerText(), /Parish council meeting|Festival committee briefing/)
  await timeline.locator('details').getByText('Entrance of the Theotokos Liturgy').click()
  await heading('Entrance of the Theotokos Liturgy').waitFor()
  await page.getByRole('link',{name:/Church dates/}).filter({hasText:'←'}).click()
  await page.waitForFunction(() => document.activeElement?.matches('.season-events a') && document.activeElement.closest('details')?.open)
  await button('Old calendar').click()
  await dates.getByText(/Preview only/).waitFor()
  assert.match(await timeline.innerText(),/Jan 7, 2027/)
  assert.equal(await timeline.locator('details[open]').count(),0)
  const download = page.waitForEvent('download')
  await button('Export sample dates').click()
  const file = await download
  assert.equal(file.suggestedFilename(),'orthodox-sample-calendar-old.csv')
  const text = await readFile(await file.path(),'utf8')
  assert.match(text,/2027-01-07/)
  assert.match(text,/not an authoritative liturgical calendar/)
  assert.doesNotMatch(text,/Divine Liturgy|Peter|parishioner|Festival/)
  await timeline.locator('summary').click()
  await timeline.getByText('Nativity Divine Liturgy',{exact:true}).click()
  await heading('Nativity Divine Liturgy').waitFor()
  await page.goBack()
  await page.waitForFunction(() => document.activeElement?.matches('.season-events a') && document.activeElement.closest('details')?.open)
  assert.equal(await button('Old calendar').getAttribute('aria-pressed'),'true')
  await fits()
  await jump('secretary')
  assert.equal(await button('New calendar').getAttribute('aria-pressed'),'true')
  await link('Plan an event on Nov 21').click()
  await heading('Create event').waitFor()
  assert.equal(await field('Event title').inputValue(),'')
  assert.equal(await field('Start').inputValue(),'2026-11-21T09:00')
  assert.equal(await field('End').inputValue(),'2026-11-21T11:00')
  await page.goBack()
  await button('Old calendar').click()
  assert.equal(await link(/Plan an event/).count(),0)
  assert.equal(await dates.locator('.season-settings').count(),0)
  await jump('secretary','/events/new/2026-11-31')
  await page.getByText(/Choose a valid event date/).waitFor()
  assert.deepEqual(changes,[])

  await jump('priest','/orthodox/settings')
  await field('Calendar convention').selectOption('old')
  await fits()
  page.once('dialog', d => d.dismiss())
  await link('Browse events').click()
  assert.equal(await field('Calendar convention').inputValue(),'old')
  const response = await fetch(base+'/api/chms/command',{method:'POST',headers:{
    'Content-Type':'application/json','X-OM-Demo-Role':'administrator',
  },body:JSON.stringify({action:'orthodox.saveSettings',payload:{calendar:'new', jurisdiction:'Updated demo label'},commandId:'local-parish-change'})})
  assert.equal(response.status,200)
  const conflict = page.waitForResponse(r => r.url().endsWith('/api/chms/command'))
  await button('Save parish settings').click()
  assert.equal((await conflict).status(),409)
  await dates.getByText(/The parish changed its settings/).waitFor()
  assert.equal(await field('Calendar convention').inputValue(),'old')
  assert.equal(await button('Save parish settings').isDisabled(),true)
  await button('Reset form').click()
  assert.equal(await field('Administrative jurisdiction label').inputValue(),'Updated demo label')
  await field('Calendar convention').selectOption('old')
  await command('orthodox.saveSettings',button('Save parish settings'))
  await page.waitForFunction(() => document.querySelector('.season-toolbar button:last-child')?.getAttribute('aria-pressed') === 'true')
  await jump('parishioner')
  assert.equal(await button('Old calendar').getAttribute('aria-pressed'),'true')
  await dates.getByText('Using the parish choice').waitFor()
  assert.deepEqual(changes,['orthodox.saveSettings','orthodox.saveSettings'])
  assert.deepEqual(errors,[])
  console.log('PASS Church date previews, public events, parish time, event return, unsaved drafts, settings conflict and sample export')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
