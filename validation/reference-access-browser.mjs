// Two views of the same fictional parish. No live credentials or register.
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-reference-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'parish.json')
const port = Number(process.env.OM_REFERENCE_TEST_PORT || 5236)
const base = 'http://127.0.0.1:' + port
let browser, server, release
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,hmr:false,strictPort:true}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const session = await browser.newContext({viewport:{width:350,height:780},reducedMotion:'reduce'})
  const errors = []
  const open = async (role,path) => {
    const page = await session.newPage()
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(role => sessionStorage.setItem('omj-chms-demo-role',role),role)
    await page.goto(base+path)
    await page.locator('.reference-desk').waitFor()
    return page
  }
  const button = (owner,name) => owner.getByRole('button',{name,exact:typeof name === 'string'})
  const row = (page,name) => page.locator('.reference-person li').filter({hasText:name})
  const fits = async target => assert.ok(await target.evaluate(n => n.scrollWidth <= n.clientWidth+1))
  const priest = await open('priest','/orthodox/references/p009')
  await fits(priest.locator('.reference-desk'))
  assert.doesNotMatch(await priest.locator('.reference-desk').textContent(),/FICTIONAL-OMR|priest-approved/)
  await button(priest,'Link a reference').click()
  const dialog = priest.getByRole('dialog')
  await fits(dialog)
  assert.equal(await dialog.getByLabel('Parish person').inputValue(),'p009')
  await dialog.getByLabel('Reference type').selectOption('chrismation')
  await button(dialog,'Generate sample').click()
  const id = await dialog.getByLabel('Fictional identifier').inputValue()
  assert.equal(await dialog.getByLabel('Who can see this link?').inputValue(),'private')
  await dialog.getByLabel('Priest authorization reason').fill('Private authorization note for the example.')
  await dialog.getByRole('checkbox').check()
  await dialog.getByLabel('Who can see this link?').selectOption('household')
  assert.equal(await dialog.getByRole('checkbox').isChecked(),false)
  const authorize = button(dialog,'Authorize and link reference')
  assert.ok(await authorize.isDisabled())
  await dialog.getByRole('checkbox').check()
  await authorize.click()
  await dialog.waitFor({state:'hidden'})
  const shared = row(priest,'Chrismation')
  await button(shared,/Show ID/).click()
  await shared.getByText(id).waitFor()
  await shared.getByText(/Private authorization note/).waitFor()
  await priest.emulateMedia({media:'print'})
  assert.doesNotMatch(await priest.locator('body').innerText(),/FICTIONAL-OMR|authorization note|Chrismation/)
  await priest.emulateMedia({media:'screen'})
  const member = await open('parishioner','/orthodox/references')
  await member.setViewportSize({width:320,height:730})
  await button(member,'Switch to dark mode').click()
  await fits(member.locator('.reference-desk'))
  assert.equal(await button(member,'Revoke access').count(),0)
  assert.equal(await button(member,'Link a reference').count(),0)
  assert.doesNotMatch(await member.locator('.reference-desk').textContent(),/FICTIONAL-OMR|authorization note|Priest only/)
  const copy = row(member,'Chrismation')
  await member.route('**/api/chms/reference',r => r.fulfill({status:503}),{times:1})
  await button(copy,/Show ID/).click()
  await copy.getByRole('alert').waitFor()
  assert.ok(!(await copy.innerText()).includes(id))
  await button(copy,/Show ID/).click()
  await copy.getByText(id).waitFor()
  assert.doesNotMatch(await copy.innerText(),/authorization note/)
  await member.evaluate(() => window.dispatchEvent(new Event('blur')))
  await copy.getByText(id).waitFor({state:'hidden'})
  assert.ok(!member.url().includes(id))
  // A delayed response issued before revocation cannot reopen a withdrawn ID.
  let captured
  const held = new Promise(resolve => {captured=resolve})
  const wait = new Promise(resolve => {release=resolve})
  await member.route('**/api/chms/reference',async route => {
    const response = await route.fetch()
    captured(response.status())
    await wait
    await route.fulfill({response}).catch(() => {})
  },{times:1})
  await button(copy,/Show ID/).click()
  assert.equal(await held,200)
  await button(shared,'Revoke access').click()
  await dialog.getByLabel('Revocation reason').fill('Fictional withdrawal')
  await dialog.getByRole('checkbox').check()
  await button(dialog,'Revoke reference access').click()
  await copy.waitFor({state:'hidden'})
  release()
  await button(priest,/Revoked · 1/).click()
  await row(priest,'Chrismation').waitFor()
  assert.equal(await button(row(priest,'Chrismation'),/Show ID/).count(),0)
  assert.ok(!(await member.locator('body').innerText()).includes(id))
  await member.reload()
  await row(member,'Baptism').waitFor()
  assert.equal(await row(member,'Chrismation').count(),0)
  // Simulate another office session without a BroadcastChannel. A route
  // change must not display a cached family grant, even if the check fails.
  const act = async (action,payload) => {
    const response = await session.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':'priest'},data:{action,payload,commandId:crypto.randomUUID()},
    })
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  const child = await act('orthodox.linkReference',{
    personId:'p249',type:'chrismation',recordSystem:'OM Records',visibleToFamily:true,
    externalId:'FICTIONAL-OMR-CHILD-RECHECK',authorizationReason:'Fictional grant for a separate parishioner',
  })
  await member.setViewportSize({width:1280,height:850})
  await member.goto(base+'/my-parish/requests/service')
  await member.getByRole('heading',{name:'Request a service'}).waitFor()
  await act('orthodox.revokeReference',{id:'sr-demo-001',reason:'End fictional permission before opening the desk'})
  const blocked = member.getByText(/couldn’t verify your shared records/)
  const desk = member.locator('.reference-desk')
  const pending = Promise.withResolvers()
  release = pending.resolve
  const offline = async route => {
    await pending.promise
    await route.fulfill({status:503}).catch(() => {})
  }
  await member.route('**/api/chms/state',offline)
  await member.locator('#primary-sidebar a[href="/orthodox/references"]').click()
  await desk.getByText('Checking shared records…').waitFor()
  const concealed = async () => {
    assert.equal(await member.locator('.reference-person').count(),0)
    assert.doesNotMatch(await desk.innerText(),/Iris009|Baptism|Chrismation|FICTIONAL-OMR|Request a copy|Show ID/)
  }
  await concealed()
  release()
  await blocked.waitFor()
  await member.unroute('**/api/chms/state',offline)
  await concealed()
  await button(desk,'Check again').click()
  await copy.waitFor()
  assert.equal(await row(member,'Baptism').count(),0)
  assert.doesNotMatch(await desk.innerText(),/Peter Iris009/)
  // An access denial must also conceal the list during offline recovery.
  await member.route('**/api/chms/reference',route => route.fulfill({status:403}),{times:1})
  await member.route('**/api/chms/state',route => route.abort(),{times:1})
  await button(copy,/Show ID/).click()
  await blocked.waitFor()
  await concealed()
  await button(desk,'Check again').click()
  await copy.waitFor()
  await act('orthodox.revokeReference',{id:child.id,reason:'Withdraw while this page is open'})
  const denied = member.waitForResponse(base+'/api/chms/reference')
  await button(copy,/Show ID/).click()
  assert.equal((await denied).status(),404)
  await desk.getByRole('heading',{name:'No active references'}).waitFor()
  await concealed()
  assert.deepEqual(errors,[])
  console.log('PASS explicit sharing, small screen, private print, retry, hidden ID, cross-tab withdrawal and offline recovery on arrival and denied disclosure')
} finally {
  release?.()
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
