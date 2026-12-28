// Two independent clients of an isolated parish. Direct writes simulate an
// office change without relying on this browser receiving a broadcast.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { captureVisitPrint } from './visit-print.mjs'

const runtime = await mkdtemp(join(tmpdir(),'journey-visit-safety-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_VISIT_SAFETY_PORT || 5347)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const session = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'})
  await session.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  const page = await session.newPage()
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role','priest')
    window.__calls = 0
    window.print = () => { window.__calls++ }
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const dialog = page.locator('dialog.rem-preview')
  const print = 'Print visit sheet'
  const sources = '**/api/chms/remembrance'
  const visit = sources + '/visit'
  let serial = 0
  const command = async (action,payload) => {
    const res = await session.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':'priest','X-OM-Tenant':'1'},
      data:{action,payload,commandId:'safety-'+(++serial)},
    })
    const body = await res.json()
    assert.equal(res.status(),200,body.error)
    return body.result.record
  }
  const day = '2026-11-08'
  const schedule = async (personId,departedPersonId,names) => {
    const request = await command('orthodox.submitRequest',{personId,departedPersonId,expectedHouseholdId:personId === 'p163' ? 'h043' : 'h009',type:'memorial',requestedDate:day,names})
    return command('orthodox.reviewRequest',{
      id:request.id,decision:'approve',notes:'Private schedule reason',scheduleDate:day,expectedHistoryLength:request.history.length,
    })
  }
  const holdResponse = async (url,action) => {
    await button(print).waitFor()
    const release = Promise.withResolvers()
    const started = Promise.withResolvers()
    await page.route(url,async route => {
      const response = await route.fetch()
      started.resolve()
      await release.promise
      await route.fulfill({response}).catch(() => {}) // intentionally aborted on hide
    },{times:1})
    await button(print).click()
    const timer = setTimeout(() => started.reject(new Error('No visit check reached '+url)),20000)
    try {
      await started.promise
      await action()
    } finally {
      clearTimeout(timer)
      release.resolve()
    }
  }
  const names = /Nikolai|Maria|Nicholas|Irene|St\. George|Holy Cross|Cedar|Buried|Confirmed memorial|Plot 9/
  const hidden = async label => {
    await button(label).waitFor()
    assert.doesNotMatch(await dialog.innerText(),names)
    assert.equal(await page.evaluate(() => window.__calls),0)
    await page.emulateMedia({media:'print'})
    assert.equal(await page.locator('.rem-print-only .rem-paper').count(),0)
    assert.doesNotMatch(await page.locator('body').innerText(),names)
    await page.emulateMedia({media:'screen'})
  }
  const retry = async label => {
    const refreshed = page.waitForResponse(sources)
    await button('Check again').click()
    await refreshed
    await button(label).click()
  }
  const link = await command('orthodox.linkReference',{
    personId:'p043',recordSystem:'OM Records',type:'burial',externalId:'FICTIONAL-OMR-FUNERAL-24',
    authorizationReason:'Private approval reason',visibleToFamily:false,
  })
  const request = await schedule('p163','p043',['Nikolai','Maria'])
  await schedule('p009','p129',['Ruth','contact@example.invalid'])
  // A pasted contact withholds the entire submitted group on both visit
  // paths. It does not remove the verified stop, date, or a different group.
  const checkNames = async () => {
    await dialog.getByText('Check names with the parish office').waitFor()
    const preview = await dialog.innerText()
    const copy = await captureVisitPrint(page)
    for (const text of [preview,copy]) {
      assert.match(text,/Irene Iris009/)
      assert.match(text,/St\. George.*Plot 9/)
      assert.match(text,/Check names with the parish office · Confirmed memorial · November 8/)
      assert.doesNotMatch(text,/Ruth|contact@|example\.invalid/)
    }
    await button('Close').click()
    return copy
  }
  await page.goto(base+'/remembrance/p129')
  await button('Preview visit sheet').click()
  await checkNames()
  await page.goto(base+'/parish/sunday/'+day)
  await button('Review cemetery visits').click()
  await button('Preview 2 stops').click()
  assert.match(await checkNames(),/Nikolai, Maria/)
  await page.getByRole('checkbox',{name:/Irene/}).uncheck()
  await button('Preview 1 stop').click()
  await button(print).waitFor()
  const sunday = await captureVisitPrint(page)
  assert.match(sunday,/Nikolai, Maria/)
  assert.match(sunday,/Confirmed memorial · November 8/)
  assert.match(sunday,/Buried October 5/)
  assert.doesNotMatch(sunday,/Irene|Private|FICTIONAL-OMR/)

  // Withdraw after the fresh locations were served but before committing
  // the print. The final check against the current parish revision must fail.
  const conflict = page.waitForResponse(visit)
  await holdResponse(sources,() => command('orthodox.cancelRequest',{
    id:request.id,notes:'New instructions',expectedHistoryLength:request.history.length,
  }))
  assert.equal((await conflict).status(),409)
  await hidden('Check again')
  await button('Check again').click()
  await dialog.getByText(/Close this sheet and review/).waitFor()
  await button('Close').click()

  // Manual visits are still possible without a Sunday service, but the
  // register link cannot survive a withdrawal in the office.
  await page.goto(base+'/remembrance/p043')
  await button('Preview visit sheet').click()
  await dialog.getByText(/Buried October 5/).waitFor()
  await command('orthodox.revokeReference',{id:link.id,reason:'Retire this approval'})
  await button('Start visit').click()
  await hidden('Check again')
  await retry('Show visit sheet')
  await button(print).waitFor()
  assert.doesNotMatch(await dialog.innerText(),/Buried|Nikolai|Confirmed memorial/)
  const manual = await captureVisitPrint(page)
  assert.match(manual,/Nicholas Cedar/)
  assert.doesNotMatch(manual,/Buried|Private|FICTIONAL-OMR|Nikolai|Confirmed memorial/)

  await button('Start visit').click()
  await button('Hide names').click()
  await hidden('Resume visit')
  await page.route(sources,async route => {
    const response = await route.fetch()
    const json = await response.json()
    const plan = json.entries.find(row => row.personId === 'p043').grave.plan
    plan.outlines[plan.focus].x += 5
    await route.fulfill({response,json})
  },{times:1})
  await button('Resume visit').click()
  await hidden('Check again')
  assert.match(await dialog.innerText(),/visit details changed/)
  await retry('Resume visit')
  await button('Hide names').waitFor()
  await session.setOffline(true)
  await hidden('Check again')
  await button('Check again').click()
  await hidden('Check again')
  await session.setOffline(false)
  await retry('Resume visit')
  await button('Visit sheet').click()
  await button(print).waitFor()

  // Even a valid result in flight loses its authority on departure.
  await holdResponse(visit,() => page.evaluate(() => window.dispatchEvent(new Event('pagehide'))))
  await hidden('Show visit sheet')
  await button('Show visit sheet').click()
  await button(print).waitFor()
  await holdResponse(visit,async () => {
    const refresh = page.waitForResponse(sources)
    await page.evaluate(() => {
      const channel = new BroadcastChannel('om-journey:reference-changed')
      channel.postMessage('refresh')
      channel.close()
    })
    await refresh
  })
  await hidden('Show visit sheet')
  await button('Show visit sheet').click()
  await holdResponse(visit,() => page.evaluate(() => window.dispatchEvent(new Event('beforeprint'))))
  await hidden('Show visit sheet')
  await button('Show visit sheet').click()
  await button(print).waitFor()
  await page.route(visit,route => route.abort(),{times:1})
  await button('Continue visit').click()
  await hidden('Check again')
  await retry('Show visit sheet')

  // Simulate a print cancellation without afterprint and a second native
  // print. Neither case should leave a printable tree behind.
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'))
      window.__visible = !!document.querySelector('.rem-print-only .rem-paper')
      window.dispatchEvent(new Event('beforeprint'))
      window.__second = !!document.querySelector('.rem-print-only .rem-paper')
    }
  })
  await button(print).click()
  await page.waitForFunction(() => typeof window.__second === 'boolean')
  assert.deepEqual(await page.evaluate(() => [window.__visible,window.__second]),[true,false])
  await page.evaluate(() => { window.print = () => { window.__calls++ } })
  await button(print).click()
  await page.waitForFunction(() => window.__calls === 1)
  assert.equal(await page.locator('.rem-print-only .rem-paper').count(),0)
  await button('Close').click()
  await page.emulateMedia({media:'print'})
  assert.doesNotMatch(await page.locator('body').innerText(),names)
  assert.deepEqual(errors,[])
  console.log('PASS one-use visit printing, concurrent Sunday cancellation, burial revocation, corrected markers and offline recovery')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
