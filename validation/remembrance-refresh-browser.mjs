// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { captureVisitPrint } from './visit-print.mjs'

const runtime = await mkdtemp(join(tmpdir(),'journey-remembrance-refresh-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_REMEMBRANCE_REFRESH_PORT || 5464)
const base = 'http://127.0.0.1:' + port
const path = '/remembrance/p043'
const sources = base + '/api/chms/remembrance'
let browser, server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const session = await browser.newContext({viewport:{width:1280,height:880},reducedMotion:'reduce',serviceWorkers:'block'})
  await session.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  const open = async (route,role='priest') => {
    const page = await session.newPage()
    page.setDefaultTimeout(18000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.goto(base + route)
    await page.getByLabel('ChMS role preview').waitFor()
    return page
  }
  const button = (area,name) => area.getByRole('button',{name,exact:true})
  const front = await open(path)
  const fields = front.locator('.rem-plan')
  const date = fields.getByLabel('Requested date')
  const family = fields.getByLabel(/Family member requesting/)
  const name = fields.getByLabel(/Name for commemoration/)
  const panel = front.locator('.rem-sources')
  const linked = panel.getByText(/Buried October 5/)
  const checkDraft = async () => {
    assert.equal(await date.inputValue(),'2026-11-09')
    assert.equal(await family.inputValue(),'p163')
    assert.equal(await name.inputValue(),'Fictional memorial draft')
    assert.ok(await button(fields,'Submit for review').isEnabled())
  }
  const focus = page => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  async function delayRead(page) {
    let resume, received
    const pause = new Promise(resolve => { resume = resolve })
    const ready = new Promise(resolve => { received = resolve })
    await page.route(sources,async route => {
      const response = await route.fetch()
      received((await response.json()).entries.find(row => row.personId === 'p043'))
      await pause
      await route.fulfill({response})
    },{times:1})
    return {ready,resume}
  }

  await button(front,'Review register link').click()
  await front.getByRole('checkbox',{name:/I verified/}).check()
  await button(front,'Link for clergy').click()
  await linked.waitFor()
  await date.fill('2026-11-09')
  await family.selectOption('p163')
  await name.fill('Fictional memorial draft')
  await panel.locator('.grave-plan summary').click()
  await panel.getByRole('img').waitFor()
  await checkDraft()

  // One window stays in the memorial editor, another has a sheet. Both are
  // visible when a priest withdraws access. The sheet has a stale read in flight.
  const sheet = await open(path)
  await button(sheet,'Preview visit sheet').click()
  const preview = sheet.getByRole('dialog',{name:'Clergy visit sheet'})
  await preview.getByText(/Buried October 5/).waitFor()
  const other = await open('/orthodox/references/p043')
  await button(other,'Revoke access').click()
  await other.getByLabel('Revocation reason').fill('Withdraw this fictional approval')
  await other.getByRole('dialog').getByRole('checkbox').check()
  for (const page of [front,sheet,other]) assert.equal(await page.evaluate(() => document.visibilityState),'visible')
  assert.ok(await linked.isVisible())
  const old = await delayRead(sheet)
  const stale = sheet.waitForRequest(sources)
  await focus(sheet)
  await stale
  assert.equal((await old.ready).register.status,'linked')
  assert.doesNotMatch(await preview.innerText(),/Buried|St\. George/)
  const fresh = await delayRead(front)
  const next = front.waitForRequest(sources)
  await button(other,'Revoke reference access').click()
  await next
  assert.equal((await fresh.ready).register.status,'unavailable')
  await other.getByRole('heading',{name:'No active references'}).waitFor()
  assert.equal(await front.evaluate(() => document.visibilityState),'visible')
  assert.equal(await panel.locator('.grave-plan,.rem-grave,a').count(),0)
  assert.doesNotMatch(await panel.innerText(),/Buried|St\. George|Cedar043/)
  assert.ok(await button(front,'Preview visit sheet').isDisabled())
  await checkDraft()
  fresh.resume()
  await panel.getByText('No reviewed reference available.').waitFor()
  await panel.locator('.rem-grave').waitFor()
  assert.equal(await button(front,'Review register link').count(),0)
  await checkDraft()

  // A late result cannot repopulate the editor, visit preview or native print.
  await button(sheet,'Show visit sheet').waitFor()
  old.resume()
  await button(sheet,'Show visit sheet').click()
  await button(sheet,'Print visit sheet').waitFor()
  assert.doesNotMatch(await preview.innerText(),/Buried|OM Records/)
  const printed = await captureVisitPrint(sheet)
  assert.match(printed,/St\. George/)
  assert.doesNotMatch(printed,/Buried|OM Records|Fictional memorial draft/)
  await sheet.close()

  // Focus alone must conceal the location even without a revision change.
  await front.setViewportSize({width:320,height:740})
  await front.route(sources,route => route.fulfill({status:503}),{times:1})
  await focus(front)
  await panel.getByText(/Placement could not be verified/).waitFor()
  assert.doesNotMatch(await panel.innerText(),/Buried|St\. George|Cedar043/)
  assert.ok(await button(front,'Preview visit sheet').isDisabled())
  await checkDraft()
  await button(front.locator('.rem-page'),'Refresh').click()
  await panel.locator('.rem-grave').waitFor()
  await checkDraft()
  assert.ok(await front.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  const office = await open(path,'secretary')
  await office.locator('.rem-grave').waitFor()
  assert.doesNotMatch(await office.locator('.rem-sources').innerText(),/Buried|Manage clergy link|Review register link/)

  // Correcting only the date of repose also invalidates a previously matched
  // location. No outstanding memorial draft should follow the old marker.
  await other.goto(base + '/people/p043')
  await button(other,'Edit').click()
  await other.getByLabel(/^Date of repose/).fill('2026-10-03')
  const corrected = front.waitForRequest(sources)
  await button(other,'Save person profile').click()
  await corrected
  await panel.getByText(/Check the interment/).waitFor()
  await office.getByText(/Check the interment/).waitFor()
  assert.equal(await panel.locator('.grave-plan,.rem-grave').count(),0)
  await checkDraft()
  assert.deepEqual(errors,[])
  console.log('PASS Immediate cross-window withdrawal, hidden stale reads, fresh Cemetery access, memorial drafts and safe print.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
