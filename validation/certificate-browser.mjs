// Fictional local references only. A handoff may launch a form, never an
// ID disclosure, certificate issuance or an automatic service submission.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-certificate-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'parish.json')
const port = Number(process.env.OM_CERTIFICATE_TEST_PORT || 5321)
const origin = 'http://127.0.0.1:' + port
const service = origin + '/my-parish/requests/service'
const check = origin + '/api/chms/reference/certificate'
let browser, server
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server:{ host:'127.0.0.1', port, hmr:false, strictPort:true } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'}) })
  const context = await browser.newContext({ viewport:{width:320,height:740}, reducedMotion:'reduce', serviceWorkers:'block' })
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort())
  const page = await context.newPage(), office = await context.newPage()
  const errors = [], submitted = [], disclosures = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url().endsWith('/api/chms/reference')) disclosures.push(request.url())
    if (request.url().endsWith('/api/chms/command')) submitted.push(request.postDataJSON())
  })
  await office.goto(origin + '/api/chms/health')
  const command = (action,payload) => office.evaluate(async ([action,payload]) => {
    const response = await fetch('/api/chms/command', { method:'POST', headers:{
      'X-OM-Demo-Role':'priest','Content-Type':'application/json',
    }, body:JSON.stringify({ action,payload,commandId:crypto.randomUUID() }) })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error)
    return body.result.record.id
  }, [action,payload])
  const link = { personId:'p249', recordSystem:'OM Records', type:'baptism', visibleToFamily:true,
    authorizationReason:'Fictional verified household', externalId:'FICTIONAL-OMR-COPY-CHILD' }
  const childKey = await command('orthodox.linkReference',link)
  await command('orthodox.linkReference',{...link, type:'chrismation', externalId:'FICTIONAL-OMR-OTHER'})
  await command('orthodox.linkReference',{...link, visibleToFamily:false, externalId:'FICTIONAL-OMR-NOT-SHARED'})
  const button = name => page.getByRole('button',{name, exact:typeof name === 'string'})
  const shared = page.locator('.reference-desk')
  const copy = button(/^Request a copy/)
  const card = id => shared.locator('.reference-person').filter({ has:page.locator('a[href="/people/'+id+'"]') })
  const child = card('p249').getByRole('button',{name:/^Request a copy/})
  const form = page.locator('.mr-service-request')
  const applicant = form.getByLabel('Family applicant')
  const date = form.getByLabel('Preferred date')
  const notes = form.getByLabel('Request details')
  const fits = async node => assert.ok(await node.evaluate(el =>
    document.documentElement.scrollWidth <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1))
  const inspect = async id => {
    await page.waitForURL(service)
    await form.getByRole('heading',{name:'Certificate',exact:true}).waitFor()
    assert.equal(await applicant.inputValue(),id)
    assert.equal(await date.inputValue(),'')
    assert.equal(await notes.inputValue(),'')
    assert.match(await form.innerText(),/No certificate is issued/)
    await fits(form)
    const data = await page.evaluate(() => JSON.stringify([location.href, history.state, localStorage, sessionStorage, document.body.innerText]))
    for (const key of [childKey,'sr-demo-001',link.externalId,'FICTIONAL-OMR-REF-009']) assert.ok(!data.includes(key))
    assert.equal(submitted.length,0)
    assert.equal(disclosures.length,0)
  }
  await page.goto(origin + '/api/chms/health')
  await page.evaluate(() => sessionStorage.setItem('omj-chms-demo-role','parishioner'))
  await page.goto(origin + '/people/p009')
  await copy.waitFor()
  await fits(page.locator('.profile-records'))
  await copy.click()
  await inspect('p009')
  await page.goBack()
  await copy.waitFor()
  await page.goForward()
  await button('Certificate').waitFor()
  assert.equal(await applicant.count(),0)

  await page.goto(origin + '/orthodox/references')
  await child.waitFor()
  assert.equal(await copy.count(),2)
  assert.equal(await card('p249').getByRole('button',{name:/^Request a copy/}).count(),1)
  assert.doesNotMatch(await shared.innerText(),/FICTIONAL-OMR|Priest only|Fictional verified household/)
  await button('Switch to dark mode').click()
  await fits(shared)
  await page.emulateMedia({media:'print'})
  assert.ok(!await shared.isVisible())
  await page.emulateMedia({media:'screen'})

  // A route guard can veto even a freshly verified launch. Another trip to
  // the service chooser must never pick up the cancelled handoff.
  await page.evaluate(() => window.addEventListener('omj:before-route', event => {
    event.preventDefault()
    document.body.dataset.vetoed = 'yes'
  }, {once:true}))
  await child.click()
  await page.waitForFunction(() => document.body.dataset.vetoed === 'yes')
  assert.equal(page.url(),origin + '/orthodox/references')
  await page.evaluate(() => {
    const index = history.state?.omjRouteIndex ?? 0
    history.pushState({ omjRouteIndex:index + 1, scrollY:0 }, '', '/my-parish/requests/service')
    dispatchEvent(new Event('omj:route-pushed'))
  })
  await button('Certificate').waitFor()
  assert.equal(await applicant.count(),0)
  await page.goBack()
  await child.waitFor()

  // Even a still-valid grant cannot silently launch from an old profile.
  await command('people.savePerson',{ id:'p249', firstName:'Helena' })
  await child.click()
  await card('p249').getByRole('alert').waitFor()
  assert.match(await card('p249').innerText(), /Helena/)
  assert.equal(page.url(),origin + '/orthodox/references')

  // The grant check returns only the applicant and a generic service type.
  const checked = page.waitForResponse(check)
  await child.click()
  const response = await checked
  assert.equal(response.headers()['cache-control'],'no-store')
  const start = await response.json()
  assert.deepEqual(start, { demo:true, role:'parishioner', tenantId:'1', personId:'p249', type:'certificate', revision:start.revision })
  assert.ok(Number.isSafeInteger(start.revision))
  await inspect('p249')
  await date.fill('2026-12-02')
  await notes.fill('Please help with a fictional baptismal certificate.')
  await button('Review request').click()
  await button('Submit parish request').waitFor()
  assert.equal(submitted.length,0)
  await button('Submit parish request').click()
  await page.waitForURL('**/my-parish/requests/family/*')
  assert.equal(submitted.length,1)
  assert.equal(submitted[0].action,'orthodox.submitRequest')
  assert.deepEqual(submitted[0].payload, {personId:'p249',type:'certificate',requestedDate:'2026-12-02',
    names:'',notes:'Please help with a fictional baptismal certificate.'})
  await page.goto(service)
  await button('Certificate').waitFor()

  // Withdrawal in another tab, without a broadcast. The stale card cannot
  // open a form and disappears when the grant check refreshes the household.
  await page.goto(origin + '/orthodox/references')
  await child.waitFor()
  await command('orthodox.revokeReference',{id:childKey,reason:'Fictional authorization withdrawn'})
  const denied = page.waitForResponse(check)
  await child.click()
  assert.equal((await denied).status(),404)
  await child.waitFor({state:'hidden'})
  assert.doesNotMatch(await card('p249').innerText(), /Baptism|FICTIONAL/)
  assert.equal(page.url(),origin + '/orthodox/references')

  // A delayed response that predates a broadcast cannot navigate either.
  const hold = Promise.withResolvers(), reply = Promise.withResolvers(), done = Promise.withResolvers()
  const timeout = setTimeout(() => hold.reject(new Error('The certificate check did not start')), 30_000)
  await page.route(check, async route => {
    const response = await route.fetch()
    hold.resolve(response.status())
    await reply.promise
    try { await route.fulfill({response}) } finally { done.resolve() }
  }, { times:1 })
  try {
    await copy.click()
    assert.equal(await hold.promise,200)
    await command('orthodox.revokeReference',{id:'sr-demo-001',reason:'End own fictional grant'})
    await office.evaluate(() => {
      const channel = new BroadcastChannel('om-journey:reference-changed')
      channel.postMessage('refresh')
      channel.close()
    })
    await copy.waitFor({state:'hidden'})
  } finally {
    clearTimeout(timeout)
    reply.resolve()
  }
  await done.promise
  assert.equal(page.url(),origin + '/orthodox/references')
  await page.reload()
  await shared.waitFor()
  assert.equal(page.url(),origin + '/orthodox/references')
  assert.equal(await copy.count(),0)
  assert.equal(submitted.length,1)
  assert.equal(disclosures.length,0)
  assert.deepEqual(errors,[])
  console.log('PASS private certificate handoff, household child, explicit review, route veto, grant withdrawal, dark and narrow layouts')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
