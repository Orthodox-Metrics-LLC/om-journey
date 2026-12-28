import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-decision-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'parish.json')
const port = Number(process.env.CHMS_SERVICE_UPDATES_PORT || 5684)
const base = 'http://127.0.0.1:'+port
let browser,server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const context = await browser.newContext({reducedMotion:'reduce',isMobile:true,hasTouch:true,viewport:{width:360,height:823}})
  const errors = []
  const open = async (role,path) => {
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    await page.addInitScript(role => {
      sessionStorage.setItem('omj-chms-demo-role',role)
      localStorage.setItem('omj-theme','dark')
      window.messages = []
      window.watcher = new BroadcastChannel('om-journey:parish-work')
      window.watcher.onmessage = event => window.messages.push(event.data)
    },role)
    page.on('pageerror',error => errors.push(error.message))
    await page.goto(base+path)
    return page
  }
  const certificate = '/my-parish/requests/family/wr-demo-007'
  const family = await open('parishioner',certificate)
  const home = await open('parishioner','/my-parish')
  const priest = await open('priest','/orthodox/wr-demo-007')
  const button = (parent,name) => parent.getByRole('button',{name,exact:true})
  const card = page => page.locator('.member-updates').getByRole('link',{name:/Your service request has an update/})
  const detail = family.locator('.mr-family[open]')
  const decision = priest.getByLabel('Processing decision')
  const save = async choice => {
    const asking = choice === 'request_information'
    await decision.selectOption(choice)
    if (asking) await priest.getByLabel(/^Question for the family/).fill('What date should we consider?')
    await priest.getByLabel(asking ? /^Administrative triage notes/ : /^Review reason/).fill('Private review text')
    await button(priest,asking ? 'Post question in My Parish' : 'Save priest decision').tap()
    await priest.locator('.wr-next:focus').waitFor()
  }
  await detail.getByRole('link',{name:'Withdraw request'}).waitFor()
  await home.locator('.member-area').waitFor()
  assert.equal(await card(home).count(),0)
  await save('reject')
  await detail.getByText('Not approved',{exact:true}).waitFor()
  assert.equal(await detail.getByRole('link',{name:'Withdraw request'}).count(),0)
  await card(home).waitFor()
  assert.equal(await card(home).getAttribute('href'),certificate)
  assert.doesNotMatch(await card(home).innerText(),/rejected|certificate|Peter|Iris009|wr-demo|Private review/i)
  await card(home).tap()
  await home.locator('.mr-family[open]').getByText('Not approved',{exact:true}).waitFor()
  await button(home.locator('.mr-family[open]'),'Mark update read').tap()
  await home.getByText('Updates marked as read.',{exact:true}).waitFor()
  await card(family).waitFor({state:'hidden'})
  assert.equal(await family.locator('.mr-family[open]').count(),1)
  const posts = []
  home.on('request',request => { if (request.url() === base+'/api/chms/command') posts.push(request.postDataJSON().action) })
  await home.getByRole('link',{name:/Ask about next steps/}).tap()
  assert.equal(await home.getByLabel(/^Your question/).inputValue(),'')
  assert.doesNotMatch(await home.locator('.mr-editor').innerText(),/wr-demo|certificate|Private review text/i)
  assert.deepEqual(posts,[])
  // A saved question can be overtaken by a staff decision while the family edits.
  await priest.goto(base+'/orthodox/wr-demo-001')
  await family.goto(base+'/my-parish/requests/family/wr-demo-001')
  await detail.getByRole('link',{name:'Withdraw request'}).waitFor()
  await save('request_information')
  const editor = detail.locator('textarea')
  await editor.fill('Please check Sunday afternoon.')
  await family.evaluate(() => window.messages.length = 0)
  const stateReads = []
  family.on('request',request => { if (request.url() === base+'/api/chms/state') stateReads.push(request.url()) })
  await priest.reload()
  await save('approve')
  await family.waitForFunction(() => window.messages.length > 0)
  await family.waitForTimeout(450)
  assert.equal(await editor.inputValue(),'Please check Sunday afternoon.')
  assert.deepEqual(stateReads,[])
  await editor.fill('')
  await detail.getByText('Approved',{exact:true}).waitFor()
  assert.equal(await editor.count(),0)
  // A separate staff member schedules the approved service while the
  // household is still acknowledging the approval. Only the approval was seen.
  let scheduled = false
  await family.route('**/api/chms/command',async route => {
    const data = route.request().postDataJSON()
    if (data.action === 'orthodox.readNotification' && !scheduled) {
      const response = await context.request.post(base+'/api/chms/command',{
        headers:{'X-OM-Demo-Role':'priest'},
        data:{commandId:'schedule-while-reading',action:'orthodox.reviewRequest',
          payload:{id:'wr-demo-001',decision:'schedule',expectedHistoryLength:3,
            notes:'Private review text',scheduleDate:'2026-11-15'}},
      })
      assert.equal(response.status(),200,await response.text())
      scheduled = true
    }
    await route.continue()
  })
  await button(detail,'Mark update read').tap()
  await detail.getByText('Scheduled',{exact:true}).waitFor()
  await detail.getByText(/Another update arrived/).waitFor()
  assert.ok(scheduled)
  await card(family).waitFor()
  await button(detail,'Mark update read').tap()
  await detail.getByText('Updates marked as read.',{exact:true}).waitFor()
  await card(family).waitFor({state:'hidden'})
  assert.doesNotMatch(await family.locator('main').innerText(),/Private review text/)
  assert.equal(await family.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),true)
  assert.deepEqual(errors,[])
  console.log('PASS Family sees a current decision, follows a neutral alert, acknowledges only reviewed updates and retains an unsent reply on touch screens')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
