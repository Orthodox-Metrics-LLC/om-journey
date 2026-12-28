// Isolated parish, with a simulated native print dialog. No external delivery.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-priest-names-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_COMMEMORATIONS_PORT || 5482)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:670},reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  const errors = [], writes = []
  page.on('pageerror',error => errors.push(error.message))
  await page.route('**/*',route => {
    const r = route.request()
    if (new URL(r.url()).origin !== base) return route.abort()
    if (r.url() === base+'/api/chms/command' && r.postDataJSON().action !== 'operations.syncCatalog') writes.push(r.postDataJSON().action)
    return route.continue()
  })
  let serial = 0
  async function command(action,payload,role='priest') {
    const res = await page.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':role},data:{action,payload,commandId:'prayers-'+(++serial)}
    })
    const result = await res.json()
    assert.equal(res.status(),200,result.error)
    return result.result.record
  }
  const day = '2026-11-08'
  const schedule = id => command('orthodox.reviewRequest',{
    id,expectedHistoryLength:1,decision:'approve',scheduleDate:day,notes:'Private priest note'
  })
  await schedule('wr-demo-001')
  const submit = names => command('orthodox.submitRequest',{
    personId:'p009',type:'memorial',requestedDate:day,notes:'Family comment',names
  }, 'parishioner')
  const another = await submit(['Μαρία','Fictional departed Anna','Nikolai'])
  await schedule(another.id)
  const held = await submit(['Ruth','contact@example.invalid'])
  await schedule(held.id)
  await page.addInitScript(() => {
    localStorage.setItem('omj-theme','dark')
    window.papers = []
    window.print = () => {
      const sheet = document.querySelector('.sunday-paper[data-verified]')
      window.papers.push(sheet?.cloneNode(true))
      window.dispatchEvent(new Event('afterprint'))
    }
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const reveal = button('Review prayer names')
  const list = page.getByRole('region',{name:'Memorial prayer sheet'})
  const copies = () => page.evaluate(() => window.papers.length)
  const getText = () => page.evaluate(() => window.papers.at(-1).textContent)
  const route = '**/api/chms/state'
  const open = async role => {
    await page.evaluate(role => sessionStorage.setItem('omj-chms-demo-role',role),role)
    await page.goto(base+'/parish/sunday/'+day)
    await button('Print service plan').waitFor()
  }
  const show = async () => {
    await reveal.press('Enter')
    await list.waitFor()
    assert.doesNotMatch(await list.innerText(),/Iris009|contact@|Ruth|priest note|Family comment|wr-demo|Cemetery|p009/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1))
  }
  await page.goto(base+'/parish')
  for (const role of ['administrator','secretary','parishioner']) {
    await open(role)
    assert.equal(await reveal.count(),0)
  }
  await open('priest')
  await page.route(route,r => r.abort('connectionfailed'))
  await reveal.click()
  await page.getByText(/Couldn’t check the latest requests/).waitFor()
  assert.equal(await list.count(),0)
  await page.unroute(route)
  await show()
  const print = button('Print 5 names')
  await print.waitFor()
  assert.deepEqual(await list.locator('li').allTextContents(),[
    'Fictional departed Anna','Fictional departed Peter','Μαρία','Fictional departed Anna','Nikolai'
  ])
  assert.equal(await list.getByRole('link').getAttribute('href'),'/orthodox/'+held.id)
  await page.emulateMedia({media:'print'})
  const native = await page.locator('body').innerText()
  assert.match(native,/choose Print service plan/)
  assert.doesNotMatch(native,/Fictional departed|Μαρία|Nikolai|Iris009|Memorial/)
  await page.emulateMedia({media:'screen'})
  const details = page.getByLabel('Include private details')
  await details.check()
  await print.press('Enter')
  await page.waitForFunction(() => window.papers.length === 1)
  await page.waitForFunction(() => document.activeElement?.textContent === 'Review prayer names')
  const text = await getText()
  assert.match(text,/For the departed.*Μαρία.*Nikolai.*Partial list/)
  assert.doesNotMatch(text,/choir|Iris009|Divine Liturgy|Private priest note|Family comment|wr-demo|@|Ruth|Peter Iris|Cemetery/i)
  assert.equal(await page.evaluate(() => window.papers[0].querySelectorAll('a').length),0)
  assert.equal(await details.isChecked(),false)
  assert.equal(await list.count(),0)
  await show()
  await button('Print service plan').click()
  await page.waitForFunction(() => window.papers.length === 2)
  assert.match(await getText(),/Divine Liturgy/)
  assert.doesNotMatch(await getText(),/Fictional departed|Μαρία|Nikolai/)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await list.waitFor({state:'detached'})
  await page.setViewportSize({width:1366,height:900})
  await button('Switch to light mode').click()
  await show()
  await page.route(route,r => r.fulfill({status:503,json:{error:'No service'}}))
  await print.click()
  await list.waitFor({state:'detached'})
  assert.equal(await copies(),2)
  await page.unroute(route)
  await show()
  await command('orthodox.cancelRequest',{id:'wr-demo-001',expectedHistoryLength:2,notes:'Cancelled by priest'})
  await print.click()
  await list.waitFor({state:'detached'})
  assert.equal(await copies(),2)
  await show()
  await button('Print 3 names').waitFor()
  assert.doesNotMatch(await list.innerText(),/Fictional departed Peter/)
  await button('Next Sunday').click()
  await list.waitFor({state:'detached'})
  assert.equal(await reveal.count(),0)
  assert.ok(await page.evaluate(() => !/Μαρία|Nikolai|Fictional departed/.test(JSON.stringify([history.state,location.href,sessionStorage,localStorage]))))
  assert.deepEqual(errors,[])
  assert.deepEqual(writes,[])
  console.log('PASS clergy prayer names, private print, cancelled requests, unavailable checks, role boundaries and Sunday change')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
