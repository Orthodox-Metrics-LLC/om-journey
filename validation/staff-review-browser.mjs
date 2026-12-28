// Run with a fresh fictional parish, without loading any external services.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-staff-review-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_STAFF_REVIEW_TEST_PORT || 5337)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server:{host:'127.0.0.1',port,strictPort:true,hmr:false} })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'}) })
  const page = await browser.newPage({ viewport:{width:320,height:640}, reducedMotion:'reduce', timezoneId:'America/New_York' })
  await page.route('**/*', route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  page.setDefaultTimeout(25000)
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','secretary')
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const section = name => page.getByRole('group',{name:'Request sections'}).getByRole('button',{name,exact:true})
  const detail = page.locator('.worship-detail')
  const decision = page.getByLabel('Processing decision')
  const officeNote = page.getByLabel(/^Administrative triage notes/)
  const privateNote = page.getByLabel(/^Review reason/)
  const question = page.getByLabel(/^Question for the family/)
  const date = page.getByLabel(/^Confirmed date/)
  const selected = async locator => assert.ok(await locator.evaluate(node => node === document.activeElement))
  const visible = async locator => {
    await locator.waitFor()
    assert.ok(await locator.evaluate(node => {
      const box = node.getBoundingClientRect()
      return box.top >= 72 && box.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth
    }), 'Check the first screen and control position for ' + locator)
  }
  const open = async (role,id) => {
    await page.evaluate(role => sessionStorage.setItem('omj-chms-demo-role',role),role)
    await page.goto(base+'/orthodox/'+id)
    await page.locator('.worship-detail:focus').waitFor()
    await page.evaluate(() => document.fonts.ready)
  }
  const posted = async (label,action='orthodox.reviewRequest') => {
    const promise = page.waitForResponse(response => response.url().endsWith('/api/chms/command') && response.request().postDataJSON().action === action)
    await button(label).click()
    const response = await promise
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    if (action === 'orthodox.reviewRequest') await page.locator('.wr-next:focus').waitFor()
    return {request:response.request().postDataJSON(),record:data.result.record}
  }

  await page.goto(base+'/orthodox')
  const memorial = page.locator('button[data-request="wr-demo-001"]')
  await memorial.press('Enter')
  await page.locator('.worship-detail:focus').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await visible(button('Start triage'))
  await visible(section('Remembrance'))
  await button('Start triage').press('Enter')
  await selected(decision)
  await visible(page.getByRole('heading',{name:'Administrative triage'}))
  await visible(button('Save administrative triage'))
  assert.deepEqual(await decision.locator('option').evaluateAll(options => options.map(o => o.value)),['triage','request_information'])
  await officeNote.fill('Office checked the fictional memorial names.')
  await section('Remembrance').press('Enter')
  await selected(page.getByRole('heading',{name:'Remembrance',exact:true}))
  await page.locator('.wr-related .wr-back').press('Enter')
  await selected(decision)
  page.once('dialog',prompt => prompt.dismiss())
  await button('Close request detail').click()
  assert.match(await officeNote.inputValue(),/fictional memorial names/)

  // Simulate a lost acknowledgement. The same review must not be posted twice.
  let firstKey
  await page.route('**/api/chms/command',async route => {
    firstKey = route.request().postDataJSON().commandId
    const result = await route.fetch()
    assert.equal(result.status(),200)
    await route.fulfill({status:503,json:{error:'Try the same fictional review again.'}})
  },{times:1})
  await button('Save administrative triage').click()
  await page.locator('.wr-editor').getByText('Try the same fictional review again.').waitFor()
  assert.match(await officeNote.inputValue(),/fictional memorial names/)
  const triage = await posted('Save administrative triage')
  assert.ok(firstKey)
  assert.equal(triage.request.commandId,firstKey)
  assert.equal(triage.record.history.filter(entry => entry.decision === 'triage').length,1)
  await visible(page.getByText('Awaiting priest review',{exact:true}))
  await section('History').press('Enter')
  await selected(page.getByRole('heading',{name:'Request history'}))
  await button('Close request detail').click()
  await page.locator('[data-request="wr-demo-001"]:focus').waitFor()
  console.log('PASS phone triage, keyboard shortcuts, draft and retry protection, return to queue')

  await page.setViewportSize({width:390,height:844})
  await open('priest','wr-demo-001')
  await button('Switch to dark mode').click()
  await visible(button('Review options'))
  await button('Review options').press('Enter')
  await selected(decision)
  await decision.selectOption('approve')
  await privateNote.fill('Private fictional priest decision.')
  page.once('dialog',prompt => prompt.dismiss())
  await decision.selectOption('request_information')
  assert.equal(await decision.inputValue(),'approve')
  assert.match(await privateNote.inputValue(),/Private fictional priest/)
  page.once('dialog',prompt => prompt.accept())
  await decision.selectOption('request_information')
  assert.equal(await officeNote.inputValue(),'')
  assert.equal(await question.inputValue(),'')
  await decision.selectOption('approve')
  await privateNote.fill('Private fictional priest decision.')
  assert.equal((await posted('Save priest decision')).record.status,'approved')
  await visible(button('Schedule'))
  await open('administrator','wr-demo-001')
  await visible(page.getByText('Awaiting a date',{exact:true}))
  assert.equal(await decision.count(),0)
  assert.doesNotMatch(await detail.innerText(),/Private fictional priest/)
  await open('priest','wr-demo-001')
  await button('Schedule').press('Enter')
  await selected(decision)
  assert.equal(await decision.inputValue(),'schedule')
  assert.ok(await date.evaluate(node => node.required))
  await date.fill('2026-11-04')
  await privateNote.fill('Fictional date confirmed with the family.')
  assert.equal((await posted('Save priest decision')).record.status,'scheduled')
  await button('Review completion').press('Enter')
  assert.equal(await decision.inputValue(),'complete')
  await privateNote.fill('Fictional service completed.')
  assert.equal((await posted('Save priest decision')).record.status,'completed')
  await visible(page.getByText('Request complete',{exact:true}))
  assert.equal(await decision.count(),0)
  console.log('PASS dark-mode private decision, approval, waiting office, priest scheduling and completion')

  await page.setViewportSize({width:320,height:640})
  await open('priest','wr-demo-007')
  await visible(section('Review OM Records'))
  await section('Review OM Records').press('Enter')
  await selected(detail.getByRole('heading',{name:'OM Records',exact:true}))
  await page.locator('.wr-related .wr-back').press('Enter')
  await selected(decision)
  await decision.selectOption('request_information')
  await question.fill('Which day can you collect the certificate?')
  await officeNote.fill('Non-public office reminder.')
  await posted('Post question in My Parish')
  await visible(page.getByText('Waiting for the family',{exact:true}))
  await open('parishioner','wr-demo-007')
  assert.equal(await page.locator('.wr-staff').count(),0)
  assert.doesNotMatch(await detail.innerText(),/Non-public office reminder|Review OM Records/)
  await page.getByLabel(/^Your reply/).fill('Wednesday after prayers.')
  await posted('Submit reply','orthodox.replyRequest')
  await page.setViewportSize({width:1366,height:900})
  await open('secretary','wr-demo-007')
  await visible(decision)
  await visible(button('Save administrative triage'))
  assert.equal(await section('Review OM Records').count(),0)
  await section('Latest reply').press('Enter')
  await page.locator('.family-reply li:focus').getByText('Wednesday after prayers.').waitFor()
  await page.locator('.family-reply + .wr-back').press('Enter')
  await selected(decision)
  assert.deepEqual(errors,[])
  console.log('PASS priest-only source jump, unchanged family reply and desktop decision with return from conversation')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
