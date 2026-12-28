// Two role previews share a disposable local parish. No external delivery.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-office-inbox-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_OFFICE_INBOX_TEST_PORT || 5350)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const open = async (role,path) => {
    const tab = await browser.newPage({viewport:{width:320,height:800},reducedMotion:'reduce'})
    tab.setDefaultTimeout(15000)
    tab.on('pageerror',error => errors.push(error.message))
    await tab.addInitScript(value => {
      if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role', value)
    },role)
    await tab.goto(base+path)
    return tab
  }
  const office = await open('secretary','/communications')
  const inbox = office.locator('.cd-inbox')
  const link = inbox.getByRole('link',{name:/open office question/})
  const unread = inbox.locator('.chms-count')
  const baseline = await unread.innerText()
  const commandLog = []
  office.on('request',request => {
    if (request.url().endsWith('/api/chms/command')) {
      const action = request.postDataJSON().action
      if (/^(workflows|communications)\./.test(action)) commandLog.push(action)
    }
  })
  const fits = async () => {
    await office.evaluate(() => document.fonts.ready)
    assert.ok(await office.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1))
  }
  const button = name => office.getByRole('button',{name,exact:true})
  const refresh = () => office.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const commit = async (tab,action,button) => {
    const request = tab.waitForResponse(r => r.url().endsWith('/api/chms/command') && r.request().postDataJSON().action === action)
    await button.click()
    const response = await request
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  let sequence = 0
  const act = async (role,action,payload) => {
    const response = await office.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':role},data:{commandId:'office-inbox-'+ ++sequence,action,payload},
    })
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  assert.equal(await link.count(),0)
  const member = await open('parishioner','/my-parish/requests/contact')
  const question = 'Which entrance should I use with a pushchair?'
  const reply = 'The north door has step-free access.'
  await member.getByLabel(/^Your question/).fill(question)
  const request = await commit(member,'workflows.submit',member.getByRole('button',{name:'Submit question'}))
  await refresh()
  await link.getByText('1 open office question',{exact:true}).waitFor()
  assert.equal(await link.getAttribute('href'),'/forms?inbox=questions')
  assert.equal(await unread.innerText(),baseline)
  assert.doesNotMatch(await inbox.innerText(),/pushchair/)
  assert.doesNotMatch(await link.innerText(),/Peter|Iris009|p009|h009|sub\d+/)
  await fits()

  const another = question => act('parishioner','workflows.submit',{formId:'form-office-inquiry',personId:'p009',data:{question}})
  const priest = await another('A different private matter')
  await act('administrator','workflows.assign',{id:priest.id,assigneeRole:'priest'})
  const follow = await another('A private follow-up')
  await act('secretary','workflows.review',{id:follow.id,decision:'approve',expectedHistoryLength:1,reason:'We are checking the details.'})
  await button('Switch to dark mode').click()
  await office.route('**/api/chms/state',route => route.abort('failed'),{times:1})
  await refresh()
  await button('Check again').click()
  await link.getByText('2 open office questions',{exact:true}).waitFor()
  assert.equal(await unread.innerText(),baseline)
  assert.doesNotMatch(await inbox.innerText(),/different private|private follow|pushchair/)
  await fits()
  await link.press('Enter')
  const target = base+'/forms?inbox=questions'
  await office.waitForURL(target)
  const row = id => office.locator('#intake-'+id)
  const checkQueue = async () => {
    await row(request.id).waitFor()
    await row(follow.id).waitFor()
    assert.equal(await office.locator('.iq-list li').count(),2)
    assert.equal(await row(priest.id).count(),0)
    await office.getByRole('heading',{name:'Assigned to your role'}).waitFor()
    assert.match(await office.locator('#intake-queue-status').innerText(),/2 open questions/)
    const first = await row(request.id).boundingBox()
    assert.ok(first && first.y + first.height < 800)
    assert.doesNotMatch(await office.locator('.iq-list').innerText(),/pushchair|private follow/)
    await fits()
  }
  await checkQueue()
  await office.reload()
  await checkQueue()
  assert.deepEqual(commandLog,[])
  await row(request.id).click()
  await office.waitForURL(base+'/forms/'+request.id)
  await office.locator('.iq-answers').getByText(question).waitFor()
  await office.reload()
  await office.locator('.iq-answers').getByText(question).waitFor()
  await office.goBack()
  await checkQueue()
  await row(request.id).click()
  await office.getByLabel(/^Reply visible to requester/).fill(reply)
  await commit(office,'workflows.review',button('Reply and close'))
  await button('Back to request queue').click()
  await office.waitForURL(target)
  await row(follow.id).waitFor()
  assert.equal(await row(request.id).count(),0)
  await act('secretary','workflows.complete',{id:follow.id,expectedHistoryLength:2,notes:'The follow-up is complete.'})
  await refresh()
  await office.getByText('No open questions assigned to your role').waitFor()
  await office.getByRole('link',{name:'Back to Inbox'}).click()
  await inbox.waitFor()
  assert.equal(await link.count(),0)
  assert.equal(await unread.innerText(),baseline)
  assert.deepEqual(commandLog,['workflows.review'])
  await member.goto(base+'/my-parish/requests')
  await member.locator('.mr-submission').filter({hasText:question}).getByText(reply).waitFor()

  const asRole = async role => {
    const ready = office.waitForResponse(r => r.url().endsWith('/api/chms/state') && r.request().headers()['x-om-demo-role'] === role)
    await office.getByLabel('ChMS role preview').selectOption(role)
    await ready
    await office.goto(base+'/communications/inbox')
    await inbox.waitFor()
  }
  await office.setViewportSize({width:1260,height:880})
  await asRole('priest')
  await link.getByText('1 open office question',{exact:true}).waitFor()
  await link.click()
  await row(priest.id).waitFor()
  assert.equal(await office.locator('.iq-list li').count(),1)
  await button('Clear filters').click()
  await office.waitForURL(base+'/forms')
  assert.equal(await office.getByLabel('Form type filter').inputValue(),'')
  await office.reload()
  await row(request.id).waitFor()
  assert.equal(await office.getByRole('link',{name:'Back to Inbox'}).count(),0)
  for (const role of ['administrator','ministry_leader','operations','parishioner']) {
    await asRole(role)
    assert.equal(await link.count(),0)
    assert.doesNotMatch(await inbox.innerText(),/pushchair|different private|private follow|north door/)
  }
  await office.goto(target)
  await office.locator('.iq-list').waitFor()
  assert.equal(await office.getByRole('link',{name:'Back to Inbox'}).count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS Office Inbox assignment counts, stale refresh, role filters, private reply and unchanged notification receipts')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
