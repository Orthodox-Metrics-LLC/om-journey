// Three views of the same fictional request with independent demo roles.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-review-conflict-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_REVIEW_RACE_TEST_PORT || 5342)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const session = await browser.newContext({viewport:{width:320,height:640},reducedMotion:'reduce'})
  await session.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  const errors = []
  const tab = async (role,id='wr-demo-001') => {
    const page = await session.newPage()
    page.setDefaultTimeout(30000)
    page.on('pageerror',error => errors.push(error.message))
    page.on('console',message => {
      if (message.type() === 'error' && !/Failed to load resource.*(409|503)/.test(message.text())) errors.push(message.text())
    })
    await page.addInitScript(role => sessionStorage.setItem('omj-chms-demo-role',role),role)
    await open(page,id)
    return page
  }
  const button = (page,name) => page.getByRole('button',{name,exact:true})
  const open = async (page,id) => {
    await page.goto(base+'/orthodox/'+id)
    await page.locator('.worship-detail').waitFor()
    await page.evaluate(() => document.fonts.ready)
  }
  const state = async () => JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8'))
  const post = async (page,label,code=200) => {
    const posted = page.waitForResponse(response => response.url().endsWith('/api/chms/command'))
    await button(page,label).click()
    const response = await posted
    const data = await response.json()
    assert.equal(response.status(),code,data.error)
    return {record:data.result?.record, ...response.request().postDataJSON()}
  }
  const decision = page => page.getByLabel('Processing decision')
  const notes = page => page.getByLabel(/^Administrative triage notes/)
  const question = page => page.getByLabel(/^Question for the family/)
  const priestReason = page => page.getByLabel(/^Review reason/)
  const onScreen = async locator => {
    await locator.waitFor()
    assert.ok(await locator.evaluate(node => {
      const box = node.getBoundingClientRect()
      return box.top >= 72 && box.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth
    }), 'Expected the control and its context to fit on this phone: '+locator)
  }
  const saveOffice = 'Save administrative triage', savePriest = 'Save priest decision'
  const resume = 'Continue with my draft', cancel = 'Cancel request, retain history'
  const secretary = await tab('secretary')
  const priest = await tab('priest')
  await priest.setViewportSize({width:390,height:844})
  await button(priest,'Switch to dark mode').click()
  const message = 'Please check how we should spell the name.'
  await decision(secretary).selectOption('request_information')
  await question(secretary).fill(message)
  await notes(secretary).fill('Internal office reminder.')
  await notes(priest).fill('Check the memorial list with the household.')
  await post(priest,savePriest)
  await decision(priest).selectOption('approve')
  await priestReason(priest).fill('Private clergy decision draft.')
  await priest.getByLabel(/^Confirmed date/).fill('2026-11-08')

  // The other tab changed this request. A failed refresh must not let the
  // operator submit against an unseen version or lose either text field.
  await secretary.route('**/api/chms/state',route => route.fulfill({status:503,json:{error:'Offline for this read.'}}),{times:1})
  const conflict = await post(secretary,saveOffice,409)
  assert.equal(conflict.payload.expectedHistoryLength,1)
  await button(secretary,'Refresh request').waitFor()
  assert.ok(!await question(secretary).isEditable())
  assert.equal(await question(secretary).inputValue(),message)
  assert.equal(await button(secretary,saveOffice).count(),0)
  await button(secretary,'Refresh request').click()
  await secretary.locator('.wr-change:focus').getByText('Check the memorial list with the household.').waitFor()
  await onScreen(button(secretary,resume))
  const originalRevision = (await state()).revision
  await button(secretary,resume).press('Enter')
  await secretary.locator('.wr-family-question textarea:focus').waitFor()
  assert.equal((await state()).revision,originalRevision)
  assert.equal(await notes(secretary).inputValue(),'Internal office reminder.')
  const asked = await post(secretary,saveOffice)
  assert.equal(asked.payload.expectedHistoryLength,2)
  assert.notEqual(asked.commandId,conflict.commandId)
  assert.equal(asked.record.status,'information_requested')
  console.log('PASS a stale question survives failed reload and explicit comparison, with no automatic resubmission')

  const first = await post(priest,savePriest,409)
  assert.equal(first.payload.expectedHistoryLength,2)
  await button(priest,resume).waitFor()
  assert.equal(await priestReason(priest).inputValue(),'Private clergy decision draft.')
  assert.equal(await priest.getByLabel(/^Confirmed date/).inputValue(),'2026-11-08')
  assert.equal(await button(priest,savePriest).count(),0)
  await button(priest,'Read the latest message').press('Enter')
  await priest.locator('.family-reply li:focus').getByText(message).waitFor()
  await button(priest,'Go to decision').press('Enter')
  await priest.locator('.wr-change:focus').waitFor()
  await button(priest,resume).click()

  const family = await tab('parishioner')
  const reply = 'Please remember Anna, with two n’s.'
  await family.getByLabel(/^Your reply/).fill(reply)
  await post(family,'Submit reply')
  await family.getByText('Reply saved with your request for parish review.').waitFor()
  assert.doesNotMatch(await family.locator('body').innerText(),/Private clergy decision|Internal office reminder/)
  await family.getByText('Withdraw request',{exact:true}).click()
  const reason = family.getByLabel(/^Cancellation reason/)
  await reason.fill('A change in the family plans.')
  const second = await post(priest,savePriest,409)
  assert.equal(second.payload.expectedHistoryLength,3)
  await button(priest,resume).waitFor()
  await button(priest,resume).click()
  for (const width of [320,390]) {
    await priest.setViewportSize({width,height:width === 320 ? 640 : 844})
    await button(priest,'Continue review').press('Enter')
    await onScreen(priest.locator('.family-reply li:last-child').getByText(reply))
    await onScreen(decision(priest))
  }
  assert.equal(await decision(priest).inputValue(),'approve')
  const approved = await post(priest,savePriest)
  assert.equal(approved.payload.expectedHistoryLength,4)
  assert.equal(approved.record.status,'scheduled')
  assert.equal(approved.record.scheduleDate,'2026-11-08')
  console.log('PASS a new question and a later answer each block an older scheduling decision, preserving its private reason and date')

  await post(family,cancel,409)
  await button(family,resume).waitFor()
  assert.match(await family.locator('.wr-change').innerText(),/The priest confirmed November 8, 2026/)
  assert.doesNotMatch(await family.locator('body').innerText(),/Private clergy decision|Internal office reminder/)
  assert.equal(await reason.inputValue(),'A change in the family plans.')
  await button(family,resume).press('Enter')
  await family.locator('.worship-withdraw textarea:focus').waitFor()
  await family.route('**/api/chms/command',async route => {
    const result = await route.fetch()
    assert.equal(result.status(),200)
    await route.fulfill({status:503,json:{error:'The reply to this save was lost.'}})
  },{times:1})
  const lost = await post(family,cancel,503)
  await family.locator('.worship-withdraw').getByText('The reply to this save was lost.').waitFor()
  const retry = await post(family,cancel)
  assert.equal(retry.commandId,lost.commandId)
  assert.equal(retry.payload.expectedHistoryLength,5)
  assert.equal(retry.record.status,'cancelled')
  assert.equal(retry.record.history.filter(item => item.decision==='cancel').length,1)
  console.log('PASS a stale withdrawal stops at a new scheduled date, preserves the reason and retries once without duplicate history')

  // An already open priest comparison receives an automatic, authorized
  // refresh after a write in another tab. This must not rebase a draft.
  await open(priest,'wr-demo-007')
  await open(secretary,'wr-demo-007')
  await open(family,'wr-demo-007')
  await priest.getByLabel('Person named on the record').selectOption('p009')
  await priest.getByRole('list',{name:'Authorized OM Records references'}).waitFor()
  await decision(priest).selectOption('approve')
  await priestReason(priest).fill('Keep the unfinished private reason.')
  await notes(secretary).fill('Updated office triage.')
  await post(secretary,saveOffice)
  await button(priest,resume).waitFor()
  assert.equal(await priestReason(priest).inputValue(),'Keep the unfinished private reason.')
  await button(priest,resume).click()
  const empty = await tab('priest','wr-demo-007')
  await empty.getByLabel('Person named on the record').selectOption('p009')
  await empty.getByRole('list',{name:'Authorized OM Records references'}).waitFor()
  await decision(empty).selectOption('request_information')
  await open(family,'wr-demo-007')
  await family.getByText('Withdraw request',{exact:true}).click()
  await reason.fill('No longer needed.')
  await post(family,cancel)
  await empty.getByText('This request is cancelled.').waitFor()
  assert.equal(await decision(empty).count(),0,'an empty selection does not leave a read-only form on a closed request')
  await priest.locator('.wr-change').getByText(/no longer available/).waitFor()
  assert.equal(await button(priest,resume).count(),0)
  assert.equal(await button(priest,savePriest).count(),0)
  assert.equal(await priestReason(priest).inputValue(),'Keep the unfinished private reason.')
  assert.ok(!await priestReason(priest).isEditable())
  priest.once('dialog',dialog => dialog.accept())
  await button(priest,'Discard draft').click()
  await priestReason(priest).waitFor({state:'hidden'})
  console.log('PASS background updates protect drafts and closed requests cannot be reopened from an unfinished review')

  // The household can change without incrementing the request's history.
  // An unanswered office question must not be posted into an unreachable inbox.
  await open(secretary,'wr-demo-004')
  await decision(secretary).selectOption('request_information')
  await question(secretary).fill('Should we use the earlier spelling?')
  await notes(secretary).fill('Retain this unsent review.')
  const change = await secretary.request.post(base+'/api/chms/command',{
    headers:{'X-OM-Demo-Role':'secretary'},data:{commandId:'eligibility-change',
      action:'people.savePerson',payload:{id:'p010',status:'inactive',reason:'Testing a household change.'}},
  })
  assert.equal(change.status(),200,(await change.json()).error)
  await post(secretary,saveOffice,409)
  await secretary.locator('.wr-change').getByText(/household needs review/).waitFor()
  assert.equal(await question(secretary).inputValue(),'Should we use the earlier spelling?')
  assert.equal(await question(secretary).isEditable(),false)
  assert.equal(await button(secretary,saveOffice).count(),0)
  await secretary.getByRole('link',{name:'Review applicant profile'}).waitFor()
  secretary.once('dialog',dialog => dialog.accept())
  await button(secretary,'Discard draft').click()
  assert.deepEqual(await decision(secretary).locator('option').evaluateAll(items => items.map(item => item.value)),['triage'])
  await open(priest,'wr-demo-004')
  assert.deepEqual(await decision(priest).locator('option').evaluateAll(items => items.map(item => item.value)),['triage','reject'])
  assert.equal(await priest.getByLabel('Person named on the record').count(),0)
  assert.equal((await state()).collections.worshipRequests.find(row => row.id === 'wr-demo-004').status,'submitted')
  assert.deepEqual(errors,[])
  console.log('PASS a recipient change blocks family questions and priest approval while preserving the unsent draft')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
