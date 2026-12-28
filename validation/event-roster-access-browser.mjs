// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-roster-access-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_EVENT_ROSTER_ACCESS_PORT || 5479)
const base = 'http://127.0.0.1:' + port
let browser, server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const context = await browser.newContext({reducedMotion:'reduce'})
  const open = async (role,path,width) => {
    const page = await context.newPage()
    await page.setViewportSize({width,height:width === 320 ? 568 : 860})
    page.setDefaultTimeout(20000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
    await page.goto(base + path)
    await page.locator('.ev-roster').waitFor()
    return page
  }
  const guests = '/events/e010/guests', desk = '/events/e010/check-in'
  const stateURL = base + '/api/chms/state'
  const other = await open('secretary',desk,1280)
  const view = await open('operations',guests,390)
  const download = view.getByRole('button',{name:'Export authorized roster'})
  const stale = view.getByText(/The view changed/)
  const party = view.locator('.ev-guest').filter({hasText:'reg0033'})
  const moves = []
  view.on('download',file => moves.push(file.suggestedFilename()))
  const csv = async () => {
    const file = view.waitForEvent('download')
    await download.click()
    return readFile(await (await file).path(),'utf8')
  }
  const move = async householdId => {
    const response = await fetch(base + '/api/chms/command',{method:'POST',
      headers:{'Content-Type':'application/json','X-OM-Demo-Role':'secretary'},
      body:JSON.stringify({action:'people.savePerson',payload:{id:'p241',householdId},commandId:'move-'+householdId})})
    assert.equal(response.status,200)
  }
  // Hold an actual successful response so the selection or authorization can
  // change before the old response comes back to the operator.
  const delay = async (page,url,start,change) => {
    let release,received,timeout
    const hold = new Promise(resolve => {release = resolve})
    const read = new Promise(resolve => {received = resolve})
    await page.route(url,async route => {
      const response = await route.fetch()
      received(response.status())
      await hold
      await route.fulfill({response}).catch(error => {if (!route.request().failure()) throw error})
    },{times:1})
    try {
      await start()
      const status = await Promise.race([read,new Promise((_,reject) => {
        timeout = setTimeout(() => reject(new Error('Missing delayed roster response')),20000)
      })])
      assert.ok(status === 200 || status === 304)
      await change()
    } finally { clearTimeout(timeout); release() }
  }
  assert.match(await csv(),/p001;p121;p241/)
  // Another session can move a participant without a same-browser broadcast.
  await move('h010')
  await download.click()
  await stale.waitFor()
  await party.getByText('Review participants').waitFor()
  assert.equal(moves.length,1)
  const masked = await csv()
  assert.match(masked,/reg0033[^\n]+Review participants/)
  assert.doesNotMatch(masked,/p001|h001|p121|p241/)
  assert.match(masked,/p002/)
  const redacted = (await (await fetch(stateURL,{headers:{'X-OM-Demo-Role':'operations'}})).json()).state.collections.registrations.find(row => row.id === 'reg0033')
  await move('h001')
  await view.evaluate(() => window.dispatchEvent(new Event('focus')))
  await party.getByText('Alexis Alder001').waitFor()
  // Equivalent revision, different authorized fields, as after a service restore.
  await view.route(stateURL,async route => {
    const latest = await (await fetch(stateURL,{headers:{'X-OM-Demo-Role':'operations'}})).json()
    latest.state.collections.registrations = latest.state.collections.registrations.map(row => row.id === redacted.id ? redacted : row)
    await route.fulfill({status:200,json:latest})
  },{times:1})
  await download.click()
  await party.getByText('Review participants').waitFor()
  await stale.waitFor()
  assert.equal(moves.length,2)
  await view.reload()
  await party.getByText('Alexis Alder001').waitFor()
  await view.route(stateURL,route => route.fulfill({status:503,json:{error:'Offline'}}),{times:1})
  await download.click()
  await view.getByText(/Could not check the current roster/).waitFor()
  assert.equal(moves.length,2)
  await view.setViewportSize({width:320,height:568})
  const search = view.getByLabel('Find a guest')
  await delay(view,stateURL,() => download.click(),() => search.fill('Mira'))
  await stale.waitFor()
  assert.equal(moves.length,2)
  assert.equal(await search.inputValue(),'Mira')
  assert.ok(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const check = (page,first) => page.getByRole('button',{name:new RegExp('^Check in [0-9]+ · '+first)})
  const undo = page => page.getByRole('button',{name:'Undo check-in',exact:true})
  // A cross-tab check-in interrupts the pending download and refreshes in place.
  await delay(view,stateURL,() => download.click(),async () => {
    await check(other,'Mira').click()
    await undo(other).waitFor()
    await view.locator('.ev-guest').getByText(/checked in/i).waitFor()
  })
  await stale.waitFor()
  assert.equal(moves.length,2)
  assert.equal(await search.inputValue(),'Mira')
  await search.fill('')
  assert.match(await csv(),/reg0034[^\n]+checked_in/)
  await view.goto(base + desk)
  await view.getByText('5 to arrive').waitFor()
  // An update reaching a desk with a check-in in flight waits for its
  // receipt, then reconciles counts without removing the operator's undo.
  await delay(view,base + '/api/chms/command',() => check(view,'Nicholas').click(),async () => {
    await undo(other).click()
    await other.getByText(/Check-in undone/).waitFor()
  })
  await undo(view).waitFor()
  await check(view,'Mira').waitFor()
  await view.getByText('5 to arrive').waitFor()
  await undo(view).click()
  await view.getByText('6 to arrive').waitFor()
  await view.goto(base + guests)
  await download.waitFor()
  const role = view.getByLabel('ChMS role preview')
  await delay(view,stateURL,() => download.click(),async () => {
    await role.selectOption('parishioner')
    await view.waitForURL(base+'/parish')
  })
  assert.equal(await role.inputValue(),'parishioner')
  assert.equal(await download.count(),0)
  assert.equal(moves.length,3)
  assert.deepEqual(errors,[])
  console.log('Event roster verification passed for moves, stale reads, offline, changed selection, a second desk, in-flight undo and role switches.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
