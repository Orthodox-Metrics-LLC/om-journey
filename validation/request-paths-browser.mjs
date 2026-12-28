// The family can choose a different audience without moving a single answer.
// Only a disposable parish and its fictional actors are used.
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-request-paths-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_REQUEST_PATHS_TEST_PORT || 5378)
const base = 'http://127.0.0.1:' + port
const hub = base+'/my-parish/requests'
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:690},serviceWorkers:'block',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  await page.route('**/*',r => r.request().url().startsWith(base+'/') ? r.continue() : r.abort())
  const errors = []
  page.on('pageerror',reason => errors.push(reason.message))
  page.on('request',r => { if (r.url().endsWith('/api/chms/command')) errors.push('Unexpected submission') })
  const field = label => page.getByLabel(new RegExp('^'+label))
  const button = name => page.getByRole('button',{name,exact:true})
  const link = name => page.getByRole('link',{name,exact:true})
  const shared = page.getByRole('group',{name:'Shared request'})
  const privateForm = page.getByRole('group',{name:'Private preparation form'})
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1))
  const beforeTyping = async (guide,first) => {
    await guide.waitFor()
    await page.waitForFunction(node => node === document.activeElement,await guide.elementHandle())
    const box = await guide.boundingBox()
    assert.ok(box && box.y >= 0 && box.y+box.height <= 690)
    assert.ok((await first.boundingBox()).y >= box.y+box.height)
    await fits()
  }
  const switchPath = async (target,accept) => {
    let asked = ''
    page.once('dialog',async d => { asked=d.message(); await (accept ? d.accept() : d.dismiss()) })
    await target.click()
    assert.match(asked,/Discard your unsaved/)
  }
  const clean = async () => assert.ok(await page.evaluate(() =>
    !/DEMO-PRIVATE|DEMO-FAMILY|p249|2026-12-12/.test(JSON.stringify([location.href,history.state,localStorage,sessionStorage]))))
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  await page.goto(hub)
  await page.getByRole('link',{name:/Request a service.*certificates/}).click()
  await button('Memorial').click()
  await beforeTyping(shared,field('Family applicant'))
  assert.match(await shared.innerText(),/household.*secretary.*administrator.*priest/)
  const memorial = link('Private memorial form')
  await field('Family applicant').selectOption('p249')
  await field('Preferred date').fill('2026-12-12')
  await field('Names to remember').fill('DEMO-FAMILY')
  await switchPath(memorial,false)
  assert.equal(page.url(),hub+'/service')
  assert.equal(await field('Names to remember').inputValue(),'DEMO-FAMILY')
  await switchPath(memorial,true)
  await beforeTyping(privateForm,field('Family applicant'))
  assert.equal(page.url(),hub+'/forms')
  assert.match(await privateForm.innerText(),/Only you, the priest and parish administrators/)
  assert.match(await privateForm.innerText(),/does not book a date/)
  assert.equal(await field('Parish form').inputValue(),'form-memorial')
  assert.equal(await field('Family applicant').inputValue(),'p009')
  assert.equal(await field('Name of the departed').inputValue(),'')
  assert.equal(await field('Requested date').inputValue(),'')
  await clean()
  await button('Switch to dark mode').click()
  await field('Name of the departed').fill('DEMO-PRIVATE')
  await field('Requested date').fill('2026-12-12')
  const request = link('Request a memorial date')
  await switchPath(request,false)
  assert.equal(page.url(),hub+'/forms')
  assert.equal(await field('Name of the departed').inputValue(),'DEMO-PRIVATE')
  await switchPath(request,true)
  await beforeTyping(shared,field('Family applicant'))
  assert.equal(await field('Names to remember').inputValue(),'')
  assert.equal(await field('Preferred date').inputValue(),'')
  await clean()

  await page.setViewportSize({width:390,height:820})
  await button('Change service').click()
  await button('Marriage preparation').click()
  await link('Private preparation form').click()
  await privateForm.waitFor()
  assert.equal(await field('Parish form').inputValue(),'form-baptism-wedding')
  assert.equal(await field('Preparation').first().inputValue(),'')
  await link('Meet about baptism').click()
  await page.getByRole('heading',{name:'Baptism preparation',exact:true}).waitFor()
  await link('Private preparation form').click()
  await link('Meet about marriage').click()
  await page.getByRole('heading',{name:'Marriage preparation',exact:true}).waitFor()
  await fits()
  await page.reload()
  await button('Certificate').click()
  await shared.waitFor()
  assert.equal(await shared.getByRole('link').count(),0)
  await fits()

  const archived = await page.request.post(base+'/api/chms/command',{headers:{'X-OM-Demo-Role':'administrator'},
    data:{action:'workflows.setFormStatus',payload:{id:'form-memorial',status:'archived'},commandId:'archived-private-template'}})
  assert.equal(archived.status(),200)
  await page.goto(hub+'/service')
  await button('Memorial').click()
  await shared.waitFor()
  assert.equal(await memorial.count(),0)
  await page.evaluate(() => sessionStorage.setItem('omj-chms-demo-role','treasurer'))
  await page.goto(hub+'/forms')
  await field('Parish form').selectOption('form-baptism-wedding')
  await privateForm.waitFor()
  assert.equal(await privateForm.getByRole('link').count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS Audience before typing, fresh request paths, draft cancellation, role checks, unpublished forms and reload')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
