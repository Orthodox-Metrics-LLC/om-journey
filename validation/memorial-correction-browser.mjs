// A mistaken link, a roster change and two office roles in one disposable parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-memorial-correction-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.OM_MEMORIAL_CORRECTION_PORT || 5468)
const base = 'http://127.0.0.1:'+port, id = 'wr-demo-001'
let browser, server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const session = await browser.newContext({viewport:{width:1280,height:880},reducedMotion:'reduce',serviceWorkers:'block'})
  await session.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  const errors = [], inspections = []
  const tab = async role => {
    const page = await session.newPage()
    page.setDefaultTimeout(25000)
    page.on('pageerror',error => errors.push(error.message))
    page.on('request',request => {
      if (request.url() === base+'/api/chms/remembrance' && !request.headers()['x-om-person']) inspections.push(request.headers())
    })
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.goto(base+'/orthodox/'+id)
    await page.locator('.worship-detail').waitFor()
    return page
  }
  const button = (area,name) => area.getByRole('button',{name,exact:true})
  const panel = page => page.locator('.rem-connect')
  const profile = page => page.getByLabel('Departed member of this household')
  const linked = page => panel(page).getByRole('link',{name:/Remembrance for Irene/})
  const fits = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const office = await tab('secretary')
  await profile(office).selectOption('p129')
  await panel(office).getByRole('checkbox').check()
  await button(office,'Connect memorial').click()
  await linked(office).waitFor()
  assert.equal(await button(office,'Review connection').count(),0)
  const priest = await tab('priest')
  await priest.setViewportSize({width:320,height:720})
  await button(priest,'Switch to dark mode').click()
  await linked(priest).waitFor()
  const reason = panel(priest).getByLabel('Reason for removal')
  const checked = panel(priest).getByRole('checkbox')
  const remove = button(priest,'Remove connection')
  const review = button(priest,'Review connection')
  await review.click()
  await panel(priest).locator('select:focus').waitFor()
  await panel(priest).getByText(/requested date of November 8, 2026/).waitFor()
  assert.equal(await reason.inputValue(),'')
  assert.ok(await remove.isDisabled())
  await reason.selectOption('wrong_profile')
  await checked.check()
  await reason.selectOption('unconfirmed')
  assert.equal(await checked.isChecked(),false)
  await fits(priest)
  await button(priest,'Keep connection').click()
  await panel(priest).locator('button:focus').waitFor()
  await review.click()
  assert.equal(await reason.inputValue(),'')
  await reason.selectOption('wrong_profile')
  await checked.check()
  const command = base+'/api/chms/command'
  const move = async householdId => {
    const saved = await session.request.post(command,{headers:{'X-OM-Demo-Role':'administrator'},
      data:{action:'people.savePerson',commandId:'move-'+householdId,payload:{id:'p129',householdId,reason:'Fictional correction'}}})
    assert.equal(saved.status(),200)
  }
  const attempt = route => {
    const {action,payload,commandId} = route.request().postDataJSON()
    assert.equal(action,'orthodox.disconnectMemorial')
    assert.deepEqual(Object.keys(payload).sort(),['expectedHistoryLength','expectedRevision','id','reason','reviewKey'])
    assert.doesNotMatch(JSON.stringify(payload),/p129|Irene|Iris009|St. George|Plot 9|FICTIONAL-OMR-/)
    return commandId
  }
  await priest.route(command,async route => {attempt(route);await move('h010');await route.continue()},{times:1})
  const response = priest.waitForResponse(res => res.url() === command)
  await remove.click()
  assert.equal((await response).status(),409)
  await button(panel(priest),'Refresh request').click()
  await panel(priest).getByText(/no longer matches/).waitFor()
  assert.equal(await linked(priest).count(),0)
  assert.equal(await profile(priest).count(),0)
  assert.equal(await priest.getByLabel('Processing decision').locator('option[value=approve]').count(),0)
  assert.doesNotMatch(await panel(priest).innerHTML(),/p129|Irene|Iris009|St. George|Plot 9|FICTIONAL-OMR-/)
  await review.click()
  await reason.selectOption('household_changed')
  await checked.check()
  await priest.emulateMedia({media:'print'})
  assert.ok(!(await panel(priest).isVisible()))
  await priest.emulateMedia({media:'screen'})
  await fits(priest)
  let original
  await priest.route(command,async route => {
    original = attempt(route)
    const response = await route.fetch()
    assert.equal(response.status(),200)
    await route.abort('failed')
  },{times:1})
  await remove.click()
  const retried = priest.waitForRequest(req => req.url() === command)
  await button(priest,'Retry removal').click()
  assert.equal((await retried).postDataJSON().commandId,original)
  await panel(priest).getByText(/Connection removed/).waitFor()
  await panel(priest).locator('h2:focus').waitFor()
  await panel(office).getByText(/Connection removed/).waitFor()
  assert.equal(await linked(office).count(),0)
  assert.equal(await priest.getByLabel('Processing decision').locator('option[value=approve]').count(),1)
  assert.equal(await priest.locator('.worship-history').getByText('Disconnect memorial').count(),1)
  await priest.locator('.worship-history').getByText(/original household connection/).waitFor()
  assert.doesNotMatch(await office.locator('.worship-history').innerText(),/original household connection/)
  assert.ok(inspections.length >= 2 && inspections.every(headers => headers['x-om-request'] === id))
  const member = await tab('parishioner')
  assert.doesNotMatch(await member.locator('.worship-detail').innerHTML(),/p129|Irene|Disconnect memorial|original household connection|St. George|Plot 9/)
  assert.equal(await member.locator('.worship-history').getByText('Preparation reviewed').count(),2)
  assert.equal(await panel(member).count(),0)
  await move('h009')
  await office.reload()
  await profile(office).waitFor()
  assert.equal(await profile(office).inputValue(),'')
  await profile(office).selectOption('p129')
  await panel(office).getByText(/Section St. George/).waitFor()
  assert.equal(await panel(office).getByRole('checkbox').isChecked(),false)
  assert.ok(await button(office,'Connect memorial').isDisabled())
  await fits(office)
  assert.deepEqual(errors,[])
  console.log('PASS narrow dark priest review, household move, private retry, office refresh and unselected replacement')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
