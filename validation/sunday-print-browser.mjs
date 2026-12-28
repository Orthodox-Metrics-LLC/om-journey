// Two users, one isolated fictional parish. Nothing leaves localhost.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-sunday-print-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_SUNDAY_PRINT_TEST_PORT || 5345)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:810},reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const command = async (action,payload) => {
    const response = await page.request.post(base+'/api/chms/command', {
      headers:{'X-OM-Demo-Role':'priest'}, data:{action,payload,commandId:action+'-'+payload.id},
    })
    assert.ok(response.ok(),action+' failed with HTTP '+response.status())
  }
  await page.addInitScript(() => {
    localStorage.setItem('omj-theme','dark')
    window.papers = []
    window.print = () => {
      const paper = document.querySelector('.sunday-paper[data-verified]')
      window.papers.push({text:paper?.textContent,links:paper?.querySelectorAll('a').length})
      window.dispatchEvent(new Event('afterprint'))
      if (document.querySelector('.sunday-paper[data-verified]')) window.papers.push({text:'Still authorized after printing'})
    }
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const print = button('Print service plan')
  const details = page.getByLabel('Include private details')
  const rolePicker = page.getByLabel('ChMS role preview')
  const sunday = base+'/parish/sunday/2026-11-08'
  const projection = '**/api/chms/state'
  const count = () => page.evaluate(() => window.papers.length)
  const native = async () => {
    await page.emulateMedia({media:'print'})
    const text = await page.locator('body').innerText()
    assert.match(text,/choose Print service plan/)
    assert.doesNotMatch(text,/Divine Liturgy|Fictional|Memorial|Iris009|Choir|Dale004|Sunday school/)
    await page.emulateMedia({media:'screen'})
  }
  const open = async role => {
    if (role) {
      const read = page.waitForResponse(r => r.url().endsWith('/api/chms/state') && r.request().headers()['x-om-demo-role'] === role)
      await rolePicker.selectOption(role)
      await read
    }
    await page.goto(sunday)
    await print.waitFor()
    assert.equal(await rolePicker.inputValue(),role || 'administrator')
    assert.ok(!await details.isChecked())
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1))
  }
  const copy = async (personal = true) => {
    const before = await count()
    if (personal) await details.check()
    await print.press('Enter')
    await page.waitForFunction(n => window.papers.length === n+1,before)
    await page.locator('.sunday-paper[data-verified]').waitFor({state:'detached'})
    const {text,links} = await page.evaluate(() => window.papers.at(-1))
    assert.equal(links,0)
    assert.ok(await print.evaluate(node => node === document.activeElement))
    assert.ok(!await details.isChecked())
    assert.match(text,/Divine Liturgy/)
    assert.doesNotMatch(text,/Private note|@|202-555|wr-demo|p009|Awaiting confirmation/)
    return text
  }

  await command('orthodox.reviewRequest',{id:'wr-demo-001',expectedHistoryLength:1,decision:'approve',scheduleDate:'2026-11-08',notes:'Private note'})
  await open()
  await details.check()
  await native()
  await page.route(projection,route => route.fulfill({status:503,json:{error:'Unavailable'}}),{times:1})
  await print.click()
  await page.getByText(/couldn’t verify and print/).waitFor()
  assert.ok(!await details.isChecked())
  assert.equal(await count(),0)
  const staff = await copy()
  assert.match(staff,/Memorial · Peter Iris009/)
  assert.match(staff,/Choir.*Peter Iris009/)
  assert.match(staff,/Altar server.*Dale004/)
  await native()
  const handout = await copy(false)
  assert.doesNotMatch(handout,/Iris009|Memorial|Choir|Service team|Dale004/)

  await open('parishioner')
  const member = await copy()
  assert.match(member,/Personal copy.*Your assignments.*Choir/)
  assert.doesNotMatch(member,/Memorial|Service team|Altar server|Dale004/)
  await open('ministry_leader')
  const leader = await copy()
  assert.match(leader,/Service team.*Choir/)
  assert.doesNotMatch(leader,/Memorial|Altar server|Dale004/)

  await open('administrator')
  await details.check()
  // Another user changes the plan while the old page remains on screen.
  await command('orthodox.cancelRequest',{id:'wr-demo-001',expectedHistoryLength:2,notes:'Private note'})
  await command('ministries.respond',{id:'as001',response:'cancel',expectedResponseVersion:0,expectedPersonId:'p009',expectedStatus:'pending'})
  await command('people.savePerson',{id:'p004',status:'inactive'})
  await native()
  await print.click()
  await page.getByText(/The plan changed/).waitFor()
  assert.equal(await count(),0)
  assert.ok(!await details.isChecked())
  const revised = await copy()
  assert.doesNotMatch(revised,/Memorial|Choir|Peter Iris009|Dale004/)
  assert.match(revised,/Altar server.*Review coverage/)

  // No stale print authorization may follow a change of day or role.
  const interrupt = async leave => {
    let release
    const blocked = new Promise(resolve => { release = resolve })
    await page.route(projection, async route => {
      await blocked
      await route.continue().catch(() => {})
    }, {times:1})
    const pending = page.waitForRequest(projection)
    await details.check()
    await print.click()
    const read = await pending
    const cancelled = page.waitForEvent('requestfailed',request => request === read)
    try { await leave() } finally { release() }
    await cancelled
    assert.equal(await count(),1)
  }
  await interrupt(async () => {
    await button('Next Sunday').click()
    await page.getByText('Sunday, November 15, 2026').waitFor()
  })
  assert.ok(!await details.isChecked())
  await native()
  await interrupt(async () => {
    await rolePicker.selectOption('parishioner')
    await page.waitForURL(base+'/parish')
    await page.locator('.parish-sunday').waitFor({state:'detached'})
  })
  assert.deepEqual(errors,[])
  console.log('PASS Sunday print privacy, offline retry, cancellation, inactive roster, role scope and interrupted verification')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
