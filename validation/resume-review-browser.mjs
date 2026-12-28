// The parish is disposable. Only the demo API creates these review pairs.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-resume-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.OM_RESUME_REVIEW_TEST_PORT || 5481)
const base = 'http://127.0.0.1:'+port
const requestId = 'wr-demo-007', path = base+'/orthodox/'+requestId
const desk = base+'/orthodox/references/p009'
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const session = await browser.newContext({viewport:{width:1280,height:880},reducedMotion:'reduce',serviceWorkers:'block'})
  await session.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  const page = await session.newPage()
  page.setDefaultTimeout(30000)
  const errors = [], previews = [], keys = []
  page.on('pageerror',error => errors.push(error.message))
  page.on('request',request => {
    if (request.url() === base+'/api/chms/register-preview') previews.push(request.headers())
    if (request.url() === base+'/api/chms/reference') keys.push(request.headers())
  })
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','priest')
  })
  let version = 1
  async function command(name,payload,role='priest') {
    const res = await session.request.post(base+'/api/chms/command',{headers:{'X-OM-Demo-Role':role},
      data:{action:'orthodox.'+name,payload,commandId:'resume-'+version}})
    const data = await res.json()
    assert.equal(res.status(),200,data.error)
    version = data.state.revision
    return data.result.record
  }
  const review = (personId,id,request=requestId,outcome='reviewed') =>
    command('reviewReference',{id,personId,requestId:request,outcome,expectedRevision:version})
  await review('p009','sr-demo-001',requestId,'follow_up')
  const asked = await command('reviewRequest',{id:requestId,decision:'request_information',question:'Please confirm the spelling.',
    notes:'Private office check.',expectedHistoryLength:1})
  await command('replyRequest',{id:requestId,questionId:asked.correspondence[0].id,message:'The spelling is correct.'},'parishioner')
  const other = await command('submitRequest',{type:'certificate',personId:'p009',requestedDate:'2026-11-18'},'parishioner')
  await review('p009','sr-demo-001',other.id)
  const refs = {}
  for (const personId of ['p249','p009']) {
    const ref = await command('linkReference',{personId,type:'baptism',requestId,recordSystem:'OM Records',visibleToFamily:false,
      externalId:'FICTIONAL-DEMO-'+personId,authorizationReason:'Private demo link.'})
    refs[personId] = ref.id
    await review(personId,ref.id)
  }
  const button = name => page.getByRole('button',{name,exact:true})
  const region = page.getByRole('region',{name:'Private reference review'})
  const saved = page.getByRole('list',{name:'Saved reviews for this request'})
  const resume = saved.getByRole('button',{name:/^Resume review/})
  const first = saved.getByRole('button',{name:/Resume review.*Peter Iris009.*1 of 2/})
  const second = saved.getByRole('button',{name:/Resume review.*Peter Iris009.*2 of 2/})
  const hasFocus = node => node.evaluate(element => document.activeElement === element)
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.goto(path)
  await page.getByText('The family replied',{exact:true}).waitFor()
  await button('Review OM Records').click()
  await saved.waitFor()
  assert.equal(await resume.count(),3)
  assert.equal(previews.length,0)
  assert.equal(await page.getByLabel('Person named on the record').inputValue(),'')
  assert.doesNotMatch(await saved.innerText(),/Needs clarification|Reference reviewed|FICTIONAL|1977/)
  await first.focus()
  await page.keyboard.press('Enter')
  await region.getByText(/Last review · Needs clarification/).waitFor()
  assert.equal(previews.length,1)
  assert.equal(previews[0]['x-om-reference'],'sr-demo-001')
  assert.ok(await hasFocus(region))
  await page.keyboard.press('Escape')
  await saved.locator('button:focus').waitFor()
  assert.ok(await hasFocus(first))
  await page.getByLabel('Person named on the record').selectOption('p009')
  await page.getByRole('link',{name:'Manage or revoke references'}).click()
  await page.waitForURL(desk)
  const target = page.getByRole('link',{name:/Saved review.*Nov 10, 2026.*2 of 2/})
  await target.waitFor()
  assert.equal(await page.getByRole('link',{name:/Saved review/}).count(),3)
  assert.equal(await page.getByRole('link',{name:'Related request'}).count(),0)
  assert.doesNotMatch(await page.locator('.reference-desk').innerText(),/Needs clarification|1977|FICTIONAL|Private office check/)
  assert.equal(await target.getAttribute('href'),'/orthodox/'+requestId)
  await page.setViewportSize({width:320,height:740})
  await button('Switch to dark mode').click()
  await fits()
  await page.evaluate(() => window.addEventListener('omj:before-route',event => event.preventDefault(),{once:true}))
  await target.click()
  assert.equal(page.url(),desk)
  await target.click()
  await page.waitForURL(path)
  await saved.locator('button:focus').waitFor()
  assert.ok(await hasFocus(second))
  // Never land with only a button showing under the sticky phone navigation.
  assert.ok(await second.evaluate(node => {
    const label = node.closest('li').querySelector('strong')
    const box = label.getBoundingClientRect()
    return document.elementFromPoint(box.left+1,box.top+box.height/2) === label
  }))
  assert.equal(previews.length,1,'desk navigation never opens the register')
  assert.equal(await page.getByLabel('Person named on the record').inputValue(),'')
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([history.state,localStorage,sessionStorage])),/FICTIONAL-|sr-demo-001|reviewedFor|referenceId|linkId/)
  await page.keyboard.press('Enter')
  await region.getByText('Last review · Reference reviewed').waitFor()
  assert.equal(previews.at(-1)['x-om-reference'],refs.p009)
  await fits()
  await page.emulateMedia({media:'print'})
  assert.doesNotMatch(await page.locator('body').innerText(),/Saved reviews|Last review|Reference reviewed|Resume review/)
  await page.emulateMedia({media:'screen'})
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await region.waitFor({state:'hidden'})
  await page.getByRole('link',{name:'Back to OM Records'}).click()
  await page.waitForURL(desk)
  await page.locator('.reference-saved a:focus').waitFor()
  assert.ok(await hasFocus(target))
  await page.getByRole('link',{name:/Saved review.*Nov 18, 2026/}).click()
  await page.waitForURL(base+'/orthodox/'+other.id)
  await saved.locator('button:focus').waitFor()
  assert.equal(previews.length,2)
  assert.equal(await resume.count(),1)
  await page.goBack()
  await page.waitForURL(desk)
  await page.goForward()
  await page.waitForURL(base+'/orthodox/'+other.id)
  await saved.waitFor()
  assert.equal(previews.length,2)
  await page.goto(path)
  await saved.waitFor()
  await command('revokeReference',{id:refs.p249,reason:'Withdraw the fictional link.'})
  await resume.nth(1).click()
  await saved.getByRole('alert').waitFor()
  assert.equal(previews.at(-1)['x-om-reference'],refs.p249)
  assert.equal(await region.count(),0)
  await button('Refresh view').click()
  await page.waitForFunction(() => document.querySelectorAll('.rr-saved li').length === 2)
  await fits()
  await page.getByLabel('ChMS role preview').selectOption('secretary')
  await page.locator('.parish-home').waitFor()
  await page.goto(path)
  await page.getByLabel('Processing decision').waitFor()
  assert.equal(await saved.count(),0)
  assert.equal(await button('Review OM Records').count(),0)
  await page.goto(desk)
  await page.locator('.reference-desk').waitFor()
  assert.equal(await page.locator('.reference-saved').count(),0)
  assert.equal(keys.length,0)
  assert.deepEqual(errors,[])
  console.log('PASS saved reviews for multiple subjects and requests, desk focus, private return, keyboard, print, blur and withdrawal')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
