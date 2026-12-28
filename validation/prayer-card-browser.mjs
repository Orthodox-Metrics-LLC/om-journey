// One temporary household, two actors. Print is intercepted inside Chromium.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-prayer-card-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.OM_PRAYER_CARD_TEST_PORT || 5469)
const base = 'http://127.0.0.1:' + port
const address = '/my-parish/family/prayer-card'
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:790},reducedMotion:'reduce'})
  page.setDefaultTimeout(16000)
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{
    if (r.url().includes('PrivateExtra') || r.postData()?.includes('PrivateExtra')) errors.push('Typed names left the browser')
    if (r.url().endsWith('/api/chms/command') && r.postDataJSON()?.action !== 'operations.syncCatalog') {
      errors.push('A private card must not submit a command')
    }
  })
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
    localStorage.setItem('omj-theme','dark')
    window.sheets = []
    window.print = () => {
      const sheet = document.querySelector('body > .prayer-sheet[data-verified]')
      if (!sheet) throw new Error('Print did not verify this sheet')
      window.sheets.push(sheet.cloneNode(true))
      window.dispatchEvent(new Event('afterprint'))
    }
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const render = button('Print card')
  const choices = page.locator('.prayer-person')
  const textareas = page.locator('.prayer-extra textarea')
  const count = () => page.evaluate(() => window.sheets.length)
  const fits = async () => {
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1))
    assert.ok(await page.locator('.prayer-leaf, .prayer-columns section').evaluateAll(list =>
      list.every(n => n.scrollWidth <= n.clientWidth + 1)))
  }
  async function noPrivatePrint() {
    await page.emulateMedia({media:'print'})
    const text = await page.locator('body').innerText()
    assert.doesNotMatch(text,/Iris009|PrivateExtra|Irene|Peter|family|prayer name/i)
    await page.emulateMedia({media:'screen'})
  }
  // Capture the exact verified sheet. Print media must exclude the workspace,
  // and a one-card household must not use a second, blank sheet of paper.
  async function verifyPaper(index, expectedPages) {
    await page.evaluate(i=>{ document.body.append(window.sheets[i].cloneNode(true)) },index)
    await page.emulateMedia({media:'print'})
    const text = await page.locator('body').innerText()
    assert.match(text,/For the living/)
    assert.doesNotMatch(text,/Iris009|Edit names|My parish|Search parish|My household|Church name/i)
    await page.emulateMedia({media:null})
    const file = await page.pdf({format:'Letter'})
    assert.equal(file.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,expectedPages)
    await page.evaluate(()=>document.querySelector('body > .prayer-sheet').remove())
  }
  await page.goto(base+'/my-parish/family')
  await page.getByRole('link',{name:'Prepare a prayer card'}).click()
  await page.waitForURL(base+address)
  await render.waitFor()
  assert.ok(await render.isDisabled())
  assert.equal(await choices.count(),3)
  await button('Include all').press('Enter')
  assert.deepEqual(await page.locator('.prayer-columns li').allInnerTexts(),['Peter','Irene','Irene'])
  const prayerName = page.getByRole('combobox',{name:'Prayer name for Peter Iris009, living'})
  await prayerName.selectOption({index:1})
  const selected = await prayerName.inputValue()
  assert.notEqual(selected,'Peter')
  await page.locator('.prayer-extra summary').press('Enter')
  await textareas.first().fill('X'.repeat(61))
  assert.ok(await render.isDisabled())
  await textareas.first().fill('PrivateExtra, Θεόδωρος\nAnna, Anna')
  await textareas.last().fill('Γεώργιος')
  await button('Preview card').click()
  assert.ok(await page.locator('.prayer-preview').evaluate(node=>document.activeElement===node))
  await fits()
  await noPrivatePrint()
  await render.press('Enter')
  await page.waitForFunction(()=>window.sheets.length===1)
  assert.equal(await page.locator('body > .prayer-sheet').count(),0)
  await verifyPaper(0,1)
  const proof = await page.evaluate(() => {
    const copy = window.sheets[0]
    return { text:copy.textContent, columns:Array.from(copy.querySelectorAll('section'),c =>
      Array.from(c.querySelectorAll('li'),n=>n.textContent)) }
  })
  assert.deepEqual(proof.columns,[[selected,'Irene','PrivateExtra','Θεόδωρος','Anna','Anna'],['Irene','Γεώργιος']])
  assert.doesNotMatch(proof.text,/Iris009|FICTIONAL-OMR|p129|202-555|@|Born|November/)
  assert.ok(await page.evaluate(()=> !JSON.stringify([localStorage,sessionStorage,history.state,location.href]).includes('PrivateExtra')))
  await noPrivatePrint()

  await button('Edit names').click()
  assert.ok(await page.locator('.prayer-builder').evaluate(node=>document.activeElement===node))
  await page.setViewportSize({width:1366,height:900})
  await button('Switch to light mode').click()
  await textareas.first().fill(Array.from({length:25},(_,i)=>'Name '+i).join(','))
  await render.click()
  await page.waitForFunction(()=>window.sheets.length===2)
  await verifyPaper(1,3)
  assert.equal(await page.evaluate(()=>window.sheets[1].querySelectorAll('.prayer-leaf').length),3)
  await fits()
  const state = '**/api/chms/state'
  await page.route(state,route=>route.fulfill({status:503,body:'offline'}))
  await render.click()
  await page.getByText(/couldn’t verify your household/).waitFor()
  assert.equal(await count(),2)
  await page.unroute(state)

  const update = await page.request.post(base+'/api/chms/command',{
    headers:{'X-OM-Demo-Role':'secretary'},
    data:{commandId:'prayer-update',action:'people.savePerson',payload:{id:'p249',firstName:'Revised'}}
  })
  assert.ok(update.ok(),(await update.json()).error)
  await render.click()
  await button('Review household').waitFor()
  assert.ok(await render.isDisabled())
  assert.equal(await count(),2)
  assert.doesNotMatch(await page.locator('.prayer-preview').innerText(),/Irene/)
  await button('Review household').click()
  assert.match(await choices.last().innerText(),/Revised/)
  assert.equal(await page.locator('.prayer-person input:checked').count(),0)
  assert.equal(await textareas.last().inputValue(),'Γεώργιος')
  // A second change while the card is open must hide obsolete selected
  // household names before a print attempt. Typed names stay in memory.
  await choices.last().locator('input[type=checkbox]').check()
  const move = await page.request.post(base+'/api/chms/command',{
    headers:{'X-OM-Demo-Role':'secretary'},
    data:{commandId:'prayer-move',action:'people.savePerson',payload:{id:'p249',householdId:'h002'}}
  })
  assert.ok(move.ok(),(await move.json()).error)
  await page.evaluate(() => {
    const changes = new BroadcastChannel('om-journey:reference-changed')
    changes.postMessage('refresh')
    changes.close()
  })
  await button('Review household').waitFor()
  assert.ok(await render.isDisabled())
  assert.doesNotMatch(await page.locator('.prayer-preview').innerText(),/Revised/)
  await button('Review household').click()
  assert.equal(await textareas.last().inputValue(),'Γεώργιος')
  assert.doesNotMatch((await choices.allInnerTexts()).join(' '),/Revised/)
  page.once('dialog',d=>d.dismiss())
  await page.locator('.prayer-tools a').click()
  assert.equal(page.url(),base+address)
  page.once('dialog',d=>d.accept())
  await page.locator('.prayer-tools a').click()
  await page.locator('.mf-roster').waitFor()
  await page.goBack()
  await render.waitFor()
  assert.ok(await render.isDisabled())
  await page.locator('.prayer-extra summary').click()
  assert.equal(await textareas.last().inputValue(),'')
  await page.getByLabel('ChMS role preview').selectOption('secretary')
  await page.locator('.prayer-card-page').waitFor({state:'detached'})
  await page.goto(base+address)
  assert.equal(await page.getByLabel('ChMS role preview').inputValue(),'secretary')
  await page.locator('.mf-roster').waitFor()
  assert.equal(await page.locator('.prayer-card-page,.mf-card-link').count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS names on both sides, small and wide cards, three printed leaves, stale and private print, clearing and role change')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
