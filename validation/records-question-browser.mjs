// A family asks an ordinary office question without transferring a record.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-records-question-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_RECORDS_QUESTION_PORT || 5349)
const base = 'http://127.0.0.1:' + port
const contact = base+'/my-parish/requests/contact', desk = base+'/orthodox/references'
let browser, server
try {
  server = await createServer({ cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,hmr:false,strictPort:true} })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const session = await browser.newContext({viewport:{width:320,height:720}, reducedMotion:'reduce',serviceWorkers:'block'})
  await session.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  const errors = [], saves = [], disclosures = []
  const tab = async role => {
    const page = await session.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    return page
  }
  const page = await tab('parishioner')
  page.on('request',request => {
    if (request.url().includes('/api/chms/reference') || request.headers()['x-om-reference']) disclosures.push(request.url())
    if (request.url().endsWith('/api/chms/command')) saves.push(request.postDataJSON())
  })
  let serial = 0
  const act = async (action,payload) => {
    const res = await session.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':'priest'},data:{commandId:'topic-'+(++serial),action,payload},
    })
    const data = await res.json()
    assert.equal(res.status(),200,data.error)
    return data.result.record
  }
  const grant = {personId:'p249',type:'chrismation',recordSystem:'OM Records',visibleToFamily:true,
    externalId:'FICTIONAL-OMR-CHILD-QUESTION',authorizationReason:'Private priest reason'}
  const child = await act('orthodox.linkReference',grant)
  await act('orthodox.linkReference',{...grant,externalId:'FICTIONAL-OMR-PRIVATE',visibleToFamily:false})
  const snapshot = async () => JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8'))
  const profile = (await snapshot()).collections.people.find(row => row.id === grant.personId)
  const button = (name,root = page) => root.getByRole('button',{name,exact:typeof name === 'string'})
  const ask = root => button(/^Ask about this record/,root)
  const card = page.locator('.reference-person').filter({has:page.locator('a[href="/people/p249"]')})
  const topic = page.getByRole('checkbox',{name:/Add “Church records”/})
  const question = page.getByLabel(/^Your question/)
  const editor = page.locator('.mr-editor')
  const submit = button('Submit question')
  const fits = async root => assert.ok(await root.evaluate(node =>
    document.documentElement.scrollWidth <= innerWidth+1 && node.scrollWidth <= node.clientWidth+1))
  const independent = text => {
    for (const value of [child.id,grant.personId,profile.birthDate,grant.externalId,grant.authorizationReason,
      'sr-demo-001','Theodora','FICTIONAL-OMR','Chrismation','chrismation','OM Cemetery','St. George']) {
      if (value) assert.ok(!text.includes(value),'Unexpected card data: '+value)
    }
  }
  const blank = async fromRecords => {
    await question.waitFor()
    assert.equal(await topic.count(),Number(fromRecords))
    if (fromRecords) {
      assert.equal(page.url(),contact)
      await editor.locator('.mr-records-topic h3:focus').waitFor()
      assert.equal(await topic.isChecked(),false)
      assert.match(await editor.innerText(),/secretary, administrator and priest/)
      assert.match(await editor.innerText(),/No record is attached/)
    }
    assert.equal(await question.inputValue(),'')
    independent(await editor.innerText())
    independent(await page.evaluate(() => JSON.stringify([history.state,sessionStorage,localStorage])))
    await fits(editor)
  }
  await page.goto(desk)
  await ask(card).waitFor()
  assert.equal(await ask(page).count(),2)
  assert.equal(await button(/^Request a copy/,card).count(),0)
  assert.equal(await button(/^Request a copy/).count(),1)
  await fits(card)
  await act('people.savePerson',{id:'p249',firstName:'Theodora'})
  await ask(card).click()
  await page.getByText(/Parish details changed/).waitFor()
  assert.equal(page.url(),desk)
  await page.route('**/api/chms/state',r => r.abort(),{times:1})
  await ask(card).click()
  await card.getByRole('alert').waitFor()
  assert.equal(page.url(),desk)

  // Neither a cancelled route nor a URL/history value can supply a topic.
  await page.evaluate(() => window.addEventListener('omj:before-route',e => {
    e.preventDefault()
    document.body.dataset.veto = 'yes'
  },{once:true}))
  await ask(card).click()
  await page.waitForFunction(() => document.body.dataset.veto)
  await page.evaluate(() => {
    history.pushState({kind:'records-question',omjRouteIndex:1},'','/my-parish/requests/contact?kind=records-question')
    window.dispatchEvent(new Event('omj:route-pushed'))
  })
  await blank(false)
  await page.goBack()
  await ask(card).press('Enter')
  await blank(true)
  await page.goBack()
  await ask(card).waitFor()
  await page.goForward()
  await blank(false)
  assert.deepEqual(disclosures,[])
  assert.deepEqual(saves,[])

  // Previously revealed IDs are hidden again, never sent with a question.
  await page.goto(base+'/people/p249')
  const links = page.locator('.profile-records')
  await button(/^Show ID/,links).click()
  await links.getByText(grant.externalId).waitFor()
  await fits(links)
  await ask(links).click()
  await blank(true)
  await button('Switch to dark mode').click()
  await question.fill('x'.repeat(1499))
  await topic.check()
  assert.ok(await submit.isDisabled())
  assert.equal((await question.inputValue()).length,1499)
  await question.fill('   ')
  await submit.click()
  await editor.getByText('Write a question for the parish office.').waitFor()
  assert.equal(disclosures.length,1)
  assert.deepEqual(saves,[])
  const body = 'How can I arrange a time to speak with someone?'
  const expected = 'Church records\n\n'+body
  await question.fill(body)
  await fits(editor)
  await submit.click()
  await editor.getByText('Your question is with the parish office').waitFor()
  assert.equal(saves.length,1)
  assert.equal(saves[0].action,'workflows.submit')
  assert.deepEqual(saves[0].payload,{formId:'form-office-inquiry',personId:'p009',data:{question:expected}})
  const saved = await snapshot()
  const request = saved.collections.submissions.find(row => row.data.question === expected)
  const run = saved.collections.workflowRuns.find(row => row.id === request.workflowRunId)
  independent(JSON.stringify([saves,request,run,saved.audit.at(-1)]))
  assert.doesNotMatch(JSON.stringify(run.notifications),/Church records|speak with someone/)
  assert.equal(request.relatedRecordId,'')
  assert.equal(request.relatedCollection,'')
  const office = await tab('secretary')
  await office.setViewportSize({width:1280,height:860})
  await office.goto(base+'/forms?inbox=questions')
  await office.locator('#intake-'+request.id).click()
  await office.locator('.iq-answers').getByText(expected).waitFor()
  independent(await office.locator('.iq-answers').innerText())
  const reply = 'Please visit after the morning service.'
  await office.getByLabel(/^Reply visible to requester/).fill(reply)
  await button('Reply and close',office).click()
  await button('Back to request queue',office).waitFor()
  await page.goto(base+'/my-parish/requests')
  await page.locator('.mr-submission').filter({hasText:body}).getByText(reply,{exact:false}).waitFor()

  // Direct staff actions do not broadcast. A stale open card still has
  // to fail closed on the next click, without a second disclosure.
  await page.goto(desk)
  await ask(card).waitFor()
  await act('orthodox.revokeReference',{id:child.id,reason:'Fictional withdrawal'})
  await ask(card).click()
  await card.waitFor({state:'detached'})
  await page.getByText(/Parish details changed/).waitFor()
  assert.equal(page.url(),desk)
  assert.equal(saves.length,1)
  assert.equal(disclosures.length,1)
  // The checked label is the only possible prefix. With it left off,
  // the office receives the operator's text verbatim and no hidden subject.
  await ask(page).click()
  await blank(true)
  const plain = 'What are the usual office hours?'
  await question.fill(plain)
  await submit.click()
  await editor.getByText('Your question is with the parish office').waitFor()
  assert.deepEqual(saves.at(-1).payload,{formId:'form-office-inquiry',personId:'p009',data:{question:plain}})

  // An office revocation invalidates a still-pending handoff, even if the
  // browser had already received an earlier approval from the demo server.
  await page.goto(desk)
  await ask(page).waitFor()
  const hold = Promise.withResolvers(), release = Promise.withResolvers()
  await page.route('**/api/chms/state',async route => {
    const response = await route.fetch()
    hold.resolve()
    await release.promise
    await route.fulfill({response}).catch(() => {})
  },{times:1})
  await ask(page).click()
  const timer = setTimeout(() => hold.reject(new Error('No check for the shared list')),15000)
  try {
    await hold.promise
    await act('orthodox.revokeReference',{id:'sr-demo-001',reason:'Fictional withdrawal'})
    await page.evaluate(() => {
      const channel = new BroadcastChannel('om-journey:reference-changed')
      channel.postMessage('refresh')
      channel.close()
    })
    await ask(page).waitFor({state:'detached'})
  } finally {
    clearTimeout(timer)
    release.resolve()
  }
  assert.equal(page.url(),desk)
  assert.equal(saves.length,2)
  assert.equal(disclosures.length,1)
  const priest = await tab('priest')
  await priest.goto(desk)
  await button('Link a reference',priest).waitFor()
  assert.equal(await ask(priest).count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS Explicit public topic, blank office form, family grant recheck, no record disclosure, office reply and revoked access')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
