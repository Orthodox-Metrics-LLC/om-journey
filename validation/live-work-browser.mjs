// One fictional parish in two visible windows. The notification is a hint
// to read the current view. No identity or message travels on the channel.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-handoff-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'parish.json')
const port = Number(process.env.CHMS_LIVE_WORK_PORT || 5673)
const base = 'http://127.0.0.1:'+port
let browser,server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const context = await browser.newContext({reducedMotion:'reduce'})
  const errors = []
  const open = async (role,width,path) => {
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    await page.setViewportSize({width,height:840})
    await page.addInitScript(role => {
      sessionStorage.setItem('omj-chms-demo-role',role)
      window.signals = []
      window.watcher = new BroadcastChannel('om-journey:parish-work')
      window.watcher.onmessage = e => window.signals.push(e.data)
    },role)
    page.on('pageerror',error => errors.push(error.message))
    await page.goto(base+path)
    return page
  }
  const button = (page,name) => page.getByRole('button',{name,exact:true})
  const posted = async (page,action,control) => {
    const done = page.waitForResponse(r => r.url() === base+'/api/chms/command' && r.request().postDataJSON()?.action === action)
    await button(page,control).click()
    const response = await done
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  const changed = async page => {
    await page.waitForFunction(() => window.signals.length)
    assert.deepEqual(await page.evaluate(() => window.signals.splice(0)),['changed'])
    // Give the debounced reader time to run if the guard were missing.
    await page.waitForTimeout(350)
  }
  const stateReads = page => {
    const reads = []
    page.on('request',r => { if (r.url() === base+'/api/chms/state') reads.push(r.headers()['x-om-demo-role']) })
    return reads
  }
  const office = await open('secretary',1440,'/parish')
  const queue = office.locator('.parish-request-mix button')
  await queue.waitFor()
  const initial = Number((await queue.innerText()).match(/\d+/)[0])
  const family = await open('parishioner',360,'/my-parish/requests/service')
  await button(family,'Memorial').click()
  await family.getByLabel(/^Preferred date/).fill('2026-11-22')
  await family.getByLabel(/^Names to remember/).fill('Irene')
  await button(family,'Review request').click()
  await button(office,'Search parish').click()
  const search = office.getByLabel('Search workspaces')
  await search.fill('Choir')
  const received = stateReads(office)
  const request = await posted(family,'orthodox.submitRequest','Submit parish request')
  await changed(office)
  assert.deepEqual(received,[])
  assert.equal(await search.inputValue(),'Choir')
  await office.keyboard.press('Escape')
  await button(office,'View all '+(initial+1)+' requests').waitFor()
  assert.deepEqual(received,['secretary'])
  await queue.click()
  await office.locator('.parish-attention a[href="/orthodox/'+request.id+'"]').click()
  const decision = office.getByLabel('Processing decision')
  await decision.selectOption('request_information')
  const question = 'Can we confirm the spelling for the memorial?'
  await office.getByLabel(/^Question for the family/).fill(question)
  await office.getByLabel(/^Administrative triage notes/).fill('Private desk review')
  await family.goto(base+'/my-parish')
  await button(family,'I can’t make it').first().click()
  const questionLink = family.locator('.member-question-callout')
  assert.equal(await questionLink.count(),0)
  const seen = stateReads(family)
  await posted(office,'orthodox.reviewRequest','Save administrative triage')
  await changed(family)
  assert.deepEqual(seen,[])
  await button(family,'Go back').click()
  await questionLink.waitFor()
  assert.deepEqual(seen,['parishioner'])
  await questionLink.click()
  const details = family.locator('details').filter({hasText:question})
  await details.locator(':scope > summary').click()
  assert.doesNotMatch(await family.locator('body').innerText(),/Private desk review|Row 5|Plot 9/)
  const count = received.length
  await office.evaluate(() => {window.signals.length=0})
  await family.getByLabel(/^Your reply/).fill('Yes, please use Irene.')
  await posted(family,'orthodox.replyRequest','Submit reply')
  await changed(office)
  assert.equal(received.length,count,'The office detail editor must stay quiet.')
  await office.goto(base+'/parish')
  await office.getByRole('link',{name:/Review reply/}).click()
  await office.getByText('Yes, please use Irene.',{exact:true}).waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS visible family and office handoff, role-specific checks, private reply and undisturbed search, confirmation and editor')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
