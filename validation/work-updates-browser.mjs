// Test cross-session updates using a disposable demo with a second actor.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-work-updates-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_UPDATES_TEST_PORT || 5326)
const base = 'http://127.0.0.1:' + port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:1350,height:880},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','secretary'))
  const request = await page.context().request
  let counter = 0
  const question = async () => {
    counter++
    const result = await request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':'parishioner','X-OM-Tenant':'1'},
      data:{commandId:'sync-question-'+counter,action:'workflows.submit',
        payload:{formId:'form-office-inquiry',personId:'p009',data:{question:'Private question about choir '+counter}}},
    })
    assert.equal(result.status(),200)
    return (await result.json()).result.record.id
  }
  const nextRead = status => page.waitForResponse(response =>
    response.url() === base+'/api/chms/state' && response.status() === status)
  const go = path => page.locator('#primary-sidebar a[href="'+path+'"]').click()
  const btn = name => page.getByRole('button',{name,exact:true})
  const event = name => page.evaluate(name => {
    const target = name === 'visibilitychange' ? document : window
    target.dispatchEvent(new Event(name))
  },name)
  const watch = page.locator('.parish-attention')
  const total = () => watch.locator('.parish-tabs button').filter({hasText:'Requests'}).locator('span')
  const countIs = async value => page.waitForFunction(value =>
    document.querySelector('.parish-attention .parish-tabs button span')?.textContent === String(value),value)
  await page.goto(base+'/parish')
  await watch.waitFor()
  await Promise.all([nextRead(304),event('visibilitychange')])
  const initial = Number(await total().textContent())
  assert.ok(initial > 0)
  const first = await question()
  await Promise.all([nextRead(200),go('/forms')])
  await page.locator('#intake-'+first).waitFor()
  const search = page.getByLabel('Search requests',{exact:true})
  await search.fill(first)
  await question()
  await Promise.all([nextRead(200),event('visibilitychange')])
  assert.equal(await search.inputValue(),first)
  await question()
  await Promise.all([nextRead(200),go('/parish')])
  await countIs(initial+3)
  const waiting = watch.locator('a[href^="/forms/"]').filter({hasText:'Parish office question'})
  const references = await waiting.allInnerTexts()
  assert.equal(new Set(references).size,3)
  for (const reference of references) assert.match(reference,/Peter Iris009.*#\d+.*Nov 4/)
  assert.doesNotMatch(await watch.innerText(),/Private question about choir/)
  await question()
  await btn('Refresh parish work').click()
  await countIs(initial+4)
  await page.getByText('Parish work is up to date.',{exact:true}).waitFor({state:'attached'})
  await page.setViewportSize({width:320,height:640})
  const offline = page.getByText('Updates paused',{exact:true})
  await page.route('**/api/chms/state',route => route.abort('failed'),{times:1})
  await event('visibilitychange')
  await offline.waitFor()
  assert.equal(Number(await total().textContent()),initial+4)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await question()
  await btn('Check again').click()
  await countIs(initial+5)
  assert.equal(await offline.count(),0)
  await event('offline')
  await offline.waitFor()
  await Promise.all([nextRead(304),event('online')])
  await offline.waitFor({state:'hidden'})
  // A visit to a request detail is deliberately quiet. Its editor owns its
  // draft and verifies the current decision when saving.
  await page.setViewportSize({width:1350,height:880})
  await go('/forms')
  await page.locator('#intake-'+first).click()
  await page.waitForURL(base + '/forms/'+first)
  await page.locator('.iq-top h1').waitFor()
  const stateReads = []
  page.on('request',req => { if(req.url().endsWith('/api/chms/state')) stateReads.push(req.url()) })
  await event('visibilitychange')
  await event('online')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.deepEqual(stateReads,[])
  assert.deepEqual(errors,[])
  console.log('PASS Queue refresh on entry, tab return, reconnect and manual check, stale state, search retention and quiet editors')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
