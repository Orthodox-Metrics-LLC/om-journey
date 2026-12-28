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
  assert.deepEqual(errors,[])
  console.log('PASS explicit sharing, small screen, private print, retry, hidden ID and cross-tab withdrawal with a delayed response')
} finally {
  release?.()
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
