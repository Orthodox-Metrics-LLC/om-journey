// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-communications-review-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_COMMUNICATIONS_REVIEW_PORT || 5470)
const base = 'http://127.0.0.1:' + port
let browser, server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const open = async (role,path,width) => {
    const page = await browser.newPage({ viewport:{width,height:width === 320 ? 568 : 812}, timezoneId:'Asia/Tokyo', reducedMotion:'reduce' })
    page.setDefaultTimeout(20000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
    await page.goto(base + path)
    await page.locator('.communications-desk').waitFor()
    return page
  }
  const page = await open('secretary','/communications/compose',320)
  const desk = page.locator('.communications-desk')
  const button = name => desk.getByRole('button',{name,exact:true})
  const field = name => desk.getByLabel(new RegExp('^'+name+'(?: \\*)?$'))
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const verify = () => button('Preview eligible audience')
  const send = () => button('Confirm SIMULATED send')
  const post = async (action,control,status=200) => {
    const result = page.waitForResponse(r => r.url() === base + '/api/chms/command' && r.request().postDataJSON().action === action)
    await control.click()
    const response = await result
    const value = await response.json()
    assert.equal(response.status(),status,value.error)
    return value.result || value.error
  }
  const headers = {'Content-Type':'application/json','X-OM-Demo-Role':'secretary'}
  const snapshot = async () => (await (await fetch(base + '/api/chms/state',{headers})).json()).state.collections
  const deliveries = async id => (await snapshot()).deliveries.filter(row => row.messageId === id)
  let seq = 0
  const external = async (action,payload) => {
    const response = await fetch(base + '/api/chms/command',{method:'POST',headers,
      body:JSON.stringify({action,payload,commandId:'other-tab-' + ++seq})})
    const data = await response.json()
    assert.equal(response.status,200,data.error)
    return data.result
  }
  const move = householdId => external('people.savePerson',{id:'p024',householdId})
  const title = 'Fictional family update'
  await field('Title').fill(title)
  await field('Message body').fill('Fictional household news')
  await field('Channel').selectOption('group')
  await field('Audience').selectOption('household')
  await field('Audience reference').selectOption('h009')
  const original = await post('communications.preview',verify())
  assert.equal(original.eligibleCount,2)
  const {record:{id}} = await post('communications.compose',button('Save draft (no send)'))
  await send().waitFor()
  assert.equal(await send().isEnabled(),true)
  await move('h009')
  const issue = await post('communications.send',send(),409)
  assert.match(issue,/outside your preview/)
  assert.doesNotMatch(issue,/p024/)
  await desk.getByText(issue,{exact:true}).waitFor()
  await page.waitForFunction(() => document.activeElement?.querySelector('[role="alert"]'))
  await page.keyboard.press('Tab')
  assert.ok(await verify().evaluate(button => document.activeElement === button))
  assert.equal(await send().isEnabled(),false)
  assert.equal(await desk.locator('.cd-checked').count(),0)
  assert.equal((await deliveries(id)).length,0)
  await fits()
  // A single deliberate recheck includes the latest state, even without a broadcast.
  const next = await post('communications.preview',verify())
  assert.equal(next.eligibleCount,3)
  await desk.locator('.cd-checked').waitFor()
  await desk.getByText(issue,{exact:true}).waitFor({state:'hidden'})
  await move('h024')
  const attempts = []
  await page.route('**/api/chms/command', async route => {
    const data = route.request().postDataJSON()
    if (data.action !== 'communications.send') return route.continue()
    attempts.push(data.commandId)
    if (attempts.length > 1) return route.continue()
    const saved = await route.fetch()
    assert.equal(saved.status(),200)
    await route.fulfill({status:503,json:{error:'Interrupted after saving. Please retry.'}})
  })
  await post('communications.send',send(),503)
  await desk.getByText(/Interrupted after saving/).waitFor()
  const receipt = await post('communications.send',send())
  assert.equal(receipt.deliveredCount,2)
  assert.equal(attempts.length,2)
  assert.equal(attempts[0],attempts[1])
  await desk.getByText(/1 fewer than the 3 reviewed/).waitFor()
  await fits()
  assert.deepEqual((await deliveries(id)).map(row => row.personId).sort(),['p009','p249'])
  const browserState = await page.evaluate(() => JSON.stringify([sessionStorage,localStorage,history.state,location.href]))
  for (const token of [original.reviewId,next.reviewId]) assert.ok(!browserState.includes(token))
  await page.unroute('**/api/chms/command')
  // A reload loses temporary previews but keeps the reviewed outcome and unsent drafts.
  await external('communications.cancel',{id:'msg003'})
  const family = {channel:'group',audienceKind:'household',audienceId:'h009'}
  const draft = {...family,title:'Check after reload',body:'Fictional family note'}
  await external('communications.compose',draft)
  await external('communications.compose',{...draft,title:'Scheduled family note',sendAt:'2026-11-04T15:00:00Z'})
  await page.goto(base + '/communications/campaigns')
  await button(draft.title).click()
  await post('communications.preview',verify())
  await desk.locator('.cd-checked').waitFor()
  await page.reload()
  await button(draft.title).click()
  assert.ok(await send().isDisabled())
  await button('Close message').click()
  await button(title).click()
  await desk.getByText(/1 fewer than the 3 reviewed/).waitFor()
  await button('Close message').click()
  await page.getByRole('button',{name:'Switch to dark mode'}).click()
  const reviewQueue = () => post('communications.previewDue',button('Review due queue'))
  const processQueue = () => post('communications.deliverDue',button('Process due queue — SIMULATED'))
  await reviewQueue()
  await desk.getByText('2 eligible · 1 excluded',{exact:true}).waitFor()
  await fits()
  await move('h009')
  const blocked = await processQueue()
  assert.equal(blocked.failures.length,1)
  assert.equal(blocked.deliveredCount,0)
  await desk.locator('.cd-outcome').getByText(/outside your preview/).waitFor()
  await desk.locator('.cd-outcome:focus').waitFor()
  await fits()
  await page.setViewportSize({width:1280,height:960})
  await reviewQueue()
  await desk.getByText('3 eligible · 1 excluded',{exact:true}).waitFor()
  await move('h024')
  const queued = await processQueue()
  assert.equal(queued.deliveredCount,2)
  await desk.locator('.cd-outcome').getByText(/2 of 3 reviewed recipients still eligible/).waitFor()
  await fits()
  assert.deepEqual(errors,[])
  console.log('Audience review passed on phone and desktop with growth, reductions, reload, lost confirmation and due queue safety.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
