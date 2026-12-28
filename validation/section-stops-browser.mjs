// A multi-stop visit in an isolated fictional parish. No contact or register
// information is required to go from the plan to one of the selected graves.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-stops-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.OM_SECTION_STOPS_PORT || 5472)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:740},reducedMotion:'reduce'})
  page.setDefaultTimeout(15500)
  const errors = [], commands = []
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role','secretary')
    localStorage.setItem('omj-theme','dark')
  })
  const button = name=>page.getByRole('button',{name,exact:true})
  const guarded = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  const leave = async (action,accept=false) => {
    const question = page.waitForEvent('dialog').then(async dialog => {
      await (accept ? dialog.accept() : dialog.dismiss())
      return dialog.message()
    })
    const [prompt] = await Promise.all([question,action()])
    assert.match(prompt,/clear the visit marks/)
  }
  await page.goto(base+'/parish')
  await button('Open navigation').click()
  await page.getByRole('link',{name:'Remembrance',exact:true}).click()
  for (const name of ['Nicholas Cedar043','Irene Iris009']) {
    await page.getByRole('checkbox',{name:'Add '+name+' to visit sheet'}).check()
  }
  await button('Visit sheet (2)').click()
  await button('Start visit').click()
  const walk = page.getByRole('dialog',{name:'Cemetery visit'})
  await walk.waitFor()
  assert.equal(await guarded(),false)
  page.on('request',req=>{ if(req.method()==='POST') commands.push(req.url()) })
  const all = button('All stops and section map')
  await all.press('Enter')
  const drawing = walk.getByRole('group',{name:'St. George stop map'})
  const pins = drawing.getByRole('button')
  await drawing.waitFor()
  assert.equal(await pins.count(),2)
  assert.doesNotMatch(await drawing.evaluate(el=>el.outerHTML),/markerId|register|p043|p129|FICTIONAL|Nicholas|Irene|personId/)
  const fit = async () => {
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await walk.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    const map = await drawing.boundingBox()
    const points = []
    for (const pin of await pins.all()) {
      const box = await pin.boundingBox()
      assert.ok(box.width>=40 && box.height>=40)
      assert.ok(box.x>=map.x && box.x+box.width<=map.x+map.width)
      assert.ok(box.y>=map.y && box.y+box.height<=map.y+map.height)
      points.push(box)
    }
    assert.ok(points[0].x+points[0].width < points[1].x)
  }
  await fit()
  await pins.last().press('Enter')
  await walk.getByRole('heading',{name:'Irene Iris009'}).waitFor()
  assert.ok(await walk.getByRole('heading',{name:'Irene Iris009'}).evaluate(el=>document.activeElement===el))
  await button('Mark visited').click()
  await walk.getByRole('heading',{name:'Nicholas Cedar043'}).waitFor()
  await all.click()
  assert.match(await pins.last().getAttribute('aria-label'),/visited/)
  assert.doesNotMatch(await pins.first().getAttribute('aria-label'),/visited/)
  // Browser Back traverses the parish route even with a native dialog open.
  await page.setViewportSize({width:320,height:568})
  assert.equal(await guarded(),true)
  await leave(() => page.goBack())
  await page.waitForURL(base+'/remembrance')
  assert.match(await pins.last().getAttribute('aria-label'),/visited/)
  await button('Hide names').click()
  await leave(() => page.goBack())
  await page.waitForURL(base+'/remembrance')
  assert.equal(await pins.count(),0)
  assert.doesNotMatch(await walk.innerText(),/Iris009|Cedar043|George|Plot|Section entrance/)
  await button('Resume visit').click()
  await drawing.waitFor()
  // A withdrawal in another tab must still cover the visit without consent.
  await page.evaluate(() => {
    const channel = new BroadcastChannel('om-journey:reference-changed')
    channel.postMessage('refresh')
    channel.close()
  })
  await button('Resume visit').waitFor()
  assert.doesNotMatch(await walk.innerText(),/Iris009|Cedar043|George|Plot|Section entrance/)
  await button('Resume visit').click()
  await drawing.waitFor()
  assert.match(await pins.last().getAttribute('aria-label'),/visited/)
  await page.setViewportSize({width:1280,height:920})
  await page.evaluate(()=>document.documentElement.dataset.theme='light')
  await fit()
  await pins.last().click()
  await button('Undo visit').click()
  await all.click()
  assert.doesNotMatch(await pins.last().getAttribute('aria-label'),/visited/)
  assert.equal(await guarded(),false)
  await page.emulateMedia({media:'print'})
  assert.doesNotMatch(await page.locator('body').innerText(),/Iris009|Cedar043|St. George|Section entrance/)
  await page.emulateMedia({media:null})
  await button('Close visit').click()
  await walk.waitFor({state:'hidden'})
  await page.setViewportSize({width:390,height:844})
  await button('Visit sheet (2)').click()
  await button('Start visit').click()
  await button('Mark visited').click()
  await walk.getByText('1 of 2 visited').waitFor()
  await leave(() => page.goBack(),true)
  await page.waitForURL(base+'/parish')
  await walk.waitFor({state:'detached'})
  assert.equal(await guarded(),false)
  await page.goForward()
  await button('Preview visit sheet').waitFor()
  assert.equal(await page.getByRole('checkbox',{checked:true}).count(),0)
  assert.equal(await walk.count(),0)

  // Back from a profile to All names keeps the Remembrance page mounted.
  const singleStop = async () => {
    await page.locator('a[href="/remembrance/p043"]').click()
    await button('Preview visit sheet').click()
    await button('Start visit').click()
    await button('Mark visited').click()
    await walk.getByText('1 of 1 visited').waitFor()
  }
  await singleStop()
  await leave(() => page.goBack(),true)
  await page.waitForURL(base+'/remembrance')
  await walk.waitFor({state:'detached'})
  assert.equal(await guarded(),false)
  await singleStop()
  const role = page.locator('select[aria-label="ChMS role preview"]')
  await leave(() => role.selectOption('parishioner'),true)
  await walk.waitFor({state:'detached'})
  await role.waitFor()
  assert.equal(await role.inputValue(),'parishioner')
  assert.equal(await page.locator('.rem-print-only').count(),0)
  assert.equal(await guarded(),false)
  assert.deepEqual(commands,[])
  assert.deepEqual(errors,[])
  console.log('PASS selected section stops, keyboard and touch, Back and unload protection, undo, hidden names, print privacy and responsive targets')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
