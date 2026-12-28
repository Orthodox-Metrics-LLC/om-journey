// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-family-remembrance-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_FAMILY_REMEMBRANCE_PORT || 5337)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 320, height: 844 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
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
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role','parishioner')
    localStorage.setItem('omj-theme','dark')
  })
  const commands = []
  page.on('request',request => {
    if (request.url().endsWith('/api/chms/command')) commands.push(request.postDataJSON())
    if (/\/api\/chms\/(reference|remembrance)/.test(request.url())) errors.push('Profile attempted a restricted read')
  })
  const family = async () => {
    await page.goto(base + '/my-parish/family')
    await button('Privacy settings').waitFor()
    const departed = page.getByRole('button',{name:/Irene Iris009.*Deceased/})
    await departed.click()
    await heading('Memory eternal').waitFor()
    await page.getByText(/First anniversary.*Aug 12, 2027/).waitFor()
    await fits()
    const profile = page.locator('.mf-profile')
    assert.equal(await button('Privacy settings').count(),0)
    assert.doesNotMatch(await profile.innerText(),/202-555|example\.invalid|Opted in|Parish SMS|OM Cemetery|grave|OM Records/)
    await button('Request a correction').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Name & birth date').waitFor()
    assert.equal(await dialog.getByText('Contact details').count(),0)
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert.ok(await page.getByRole('radio',{name:'Irene First name'}).isChecked())
    await page.getByRole('radio',{name:'Matthew Church name'}).check()
    await button('Request a memorial').click()
    await field('Names to remember').waitFor()
    await fits()
    assert.equal(page.url(),base + '/my-parish/requests/service')
    assert.equal(await field('Family applicant').inputValue(),'p009')
    assert.equal(await field('Preferred date').inputValue(),'2027-08-12')
    assert.equal(await field('Names to remember').inputValue(),'Matthew')
    assert.equal(await field('Request details').inputValue(),'')
    await button('Sun, Aug 15, 2027').waitFor()
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([history.state,sessionStorage,localStorage])),/p129|Irene Iris009|Matthew|2027-08-12/)
  }
  await family()
  await page.reload()
  await button('Memorial').waitFor()
  await button('Memorial').click()
  assert.equal(await field('Names to remember').inputValue(),'')
  assert.equal(await field('Preferred date').inputValue(),'')
  await page.setViewportSize({width:1250,height:900})
  await family()
  await button('Switch to light mode').click()
  await field('Names to remember').fill('Irene')
  await button('Sun, Aug 15, 2027').click()
  await button('Review request').click()
  await page.locator('.service-names').getByText('Irene',{exact:true}).waitFor()
  assert.equal(commands.length,0)
  await button('Submit parish request').click()
  await page.waitForURL('**/my-parish/requests/family/*')
  await page.locator('details[open]').filter({hasText:'Irene'}).waitFor()
  assert.equal(commands.length,1)
  assert.equal(commands[0].action,'orthodox.submitRequest')
  assert.doesNotMatch(JSON.stringify(commands),/departedPersonId|p129|Matthew|2027-08-12|recordId|grave|location|repose/)
  const data = JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8'))
  const request = data.collections.worshipRequests.at(-1)
  assert.deepEqual([request.personId,request.requestedDate,request.names,request.status],['p009','2027-08-15',['Irene'],'submitted'])
  assert.ok(!('departedPersonId' in request))
  assert.deepEqual(errors,[])
  console.log('PASS Departed family profile, contact privacy, editable memorial suggestion and one-time handoff without external keys.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
