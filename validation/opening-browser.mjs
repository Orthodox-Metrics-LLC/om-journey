// Run from a private deep link. Failed reads may return gateway text,
// an old role or no response at all. None can fill in a missing workspace.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-open-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_OPENING_TEST_PORT || 5642)
const base = 'http://127.0.0.1:' + port
let server,browser,release
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror',e => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('omj-theme','dark')
    sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  let mode='html',stalled=0
  const held = new Promise(resolve => {release=resolve})
  await page.route(base+'/api/chms/state',async route => {
    const result = mode
    if (result === 'ok') return route.continue()
    if (result === 'html') return route.fulfill({status:200,contentType:'text/html',body:'<p>INTERNAL_SAMPLE</p>'})
    if (result === 'offline') return route.abort('internetdisconnected')
    if (result === 'server') return route.fulfill({status:503,json:{error:'INTERNAL_SAMPLE'}})
    const response = await route.fetch()
    const json = await response.json()
    if (result === 'incomplete') delete json.state.collections.people
    if (result === 'identity') json.context.role = 'administrator'
    if (result === 'stalled') { stalled++; await held }
    await route.fulfill({response,json}).catch(error => { if (result !== 'stalled') throw error })
  })
  const retry = page.getByRole('button',{name:'Try again'})
  const opening = page.locator('.parish-opening')
  const screen = async title => {
    await opening.getByRole('heading',{name:title,exact:true}).waitFor({timeout:30000})
    assert.equal(await page.locator('.workspace,.member-area,.sidebar').count(),0)
    assert.doesNotMatch(await opening.innerText(),/Iris009|INTERNAL_SAMPLE|Unexpected token|Failed to fetch|FICTIONAL-OMR/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const path = '/my-parish/family'
  await page.goto(base+path)
  await screen('We couldn’t open your parish')
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
  await page.getByText('Demo setup',{exact:true}).press('Enter')
  await opening.getByText(/standalone copy/).waitFor()
  await screen('We couldn’t open your parish')
  mode='offline'
  await page.context().setOffline(true)
  await retry.press('Enter')
  await screen('You’re offline')
  mode='incomplete'
  await page.context().setOffline(false)
  await screen('We couldn’t verify your access')
  mode='server'
  await retry.click()
  await screen('We couldn’t reach your parish')
  mode='ok'
  await retry.click()
  await page.locator('.member-area').waitFor()
  assert.equal(page.url(),base+path)
  await page.getByRole('button',{name:'Switch to light mode'}).click()
  await page.setViewportSize({width:1366,height:850})
  mode='identity'
  await page.getByLabel('ChMS role preview').selectOption('priest')
  await screen('We couldn’t verify your access')
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light')
  mode='stalled'
  await retry.press('Enter')
  await opening.getByText(/Still connecting/).waitFor()
  assert.equal(await retry.count(),0)
  assert.equal(await opening.locator('.opening-progress').evaluate(el => getComputedStyle(el,'::before').animationName),'none')
  await screen('The parish is taking a while to respond')
  assert.equal(stalled,1)
  mode='ok'
  await retry.press('Enter')
  await page.getByLabel('ChMS role preview').waitFor()
  release()
  assert.equal(await page.getByLabel('ChMS role preview').inputValue(),'priest')
  assert.equal(await opening.count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS opening, offline recovery, stale or malformed data, role change, timeout and keyboard retry')
} finally {
  release?.()
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
