// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-requests-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_MEMBER_REQUESTS_TEST_PORT || 5278)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', {name, exact:true})
  const link = name => page.getByRole('link', {name})
  const open = async section => page.getByRole('navigation',{name:'My parish',exact:true}).getByRole('link',{name:section,exact:true}).click()
  const field = name => page.getByLabel(new RegExp('^'+name+'(?: \\*)?$'))
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const size = await page.evaluate(() => [document.documentElement.scrollWidth,window.innerWidth])
    assert.ok(size[0] <= size[1],page.url() + ' is ' + size[0] + 'px wide at ' + size[1] + 'px')
  }
  const command = async (name,element) => {
    const posted = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === name)
    await element.click()
    const response = await posted
    assert.equal(response.status(),200,(await response.json()).error)
    return (await response.json()).result
  }
  const download = async element => {
    const file = page.waitForEvent('download')
    await element.click()
    return readFile(await (await file).path(),'utf8')
  }
  const role = page.getByLabel('ChMS role preview')
  const changeRole = async (name, path) => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === name)
    await role.selectOption(name)
    await ready
    await page.goto(base + path)
    assert.equal(await role.inputValue(),name)
  }
  const keepDraft = async action => {
    let message
    page.once('dialog',async dialog => { message = dialog.message(); await dialog.dismiss() })
    await action()
    assert.match(message ?? '', /unsaved/)
  }
  const store = async () => JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8')).collections
  await page.goto(base + '/parish')
  await changeRole('parishioner','/my-parish/requests')
  await heading('Family requests').waitFor()
  const families = page.locator('.mr-family')
  const forms = page.locator('.mr-submission')
  assert.match(await families.filter({hasText:'Memorial'}).locator('summary').innerText(),/Requested for Nov 8, 2026/)
  assert.match(await forms.filter({hasText:'Memorial request'}).innerText(),/Requested for Nov 14, 2026/)
  await fits()
  await link(/Contact the parish/).click()
  await field('Your question').waitFor()
  assert.equal(await field('Visit date').count(),0)
  assert.equal(await field('Interest').count(),0)
  const question = 'Where does the family coffee hour meet after Divine Liturgy?'
  await field('Your question').fill(question)
  await keepDraft(() => open('Home'))
  assert.equal(await field('Your question').inputValue(),question)
  await fits()

  const before = await store()
  const routePattern = '**/api/chms/command'
  const keys = []
  await page.route(routePattern,async route => {
    keys.push(route.request().postDataJSON().commandId)
    if (keys.length === 1) {
      await route.fetch()
      return route.fulfill({status:503,json:{error:'Saved response interrupted. Please retry.'}})
    }
    await route.continue()
  })
  await button('Submit question').click()
  await page.locator('.mr-editor').getByText('Saved response interrupted. Please retry.').waitFor()
  const request = await command('workflows.submit',button('Submit question'))
  await page.unroute(routePattern)
  assert.equal(keys.length,2)
  assert.equal(keys[0],keys[1])
  const after = await store()
  assert.equal(after.submissions.length,before.submissions.length + 1)
  assert.equal(after.workflowRuns.length,before.workflowRuns.length + 1)
  assert.equal(after.messages.length,before.messages.length)
  assert.equal(request.record.formType,'office-inquiry')
  assert.deepEqual(request.record.data,{question})
  await link(/View my request/).click()
  await heading('Waiting for the parish office').waitFor()
  const path = '/forms/' + request.record.id
  assert.ok(page.url().endsWith(path))
  await fits()

  await changeRole('treasurer',path)
  await heading('Request unavailable').waitFor()
  assert.ok(!(await page.locator('body').innerText()).includes(question))
  await page.setViewportSize({width:1300,height:900})
  await changeRole('secretary',path)
  await heading('Answer the question').waitFor()
  const staffOnly = 'Fictional internal office routing note'
  const answer = 'Everyone is welcome in the parish hall after the service.'
  assert.equal(await field('Note visibility').inputValue(),'staff')
  await field('Follow-up note').fill(staffOnly)
  await command('workflows.note',button('Add persistent note'))
  await page.getByText(staffOnly).waitFor()
  await field('Reply visible to requester').fill(answer)
  await fits()
  await command('workflows.review',button('Reply and close'))
  await page.locator('.iq-details[data-closed=true]').waitFor()
  assert.equal((await store()).messages.length,before.messages.length)

  await page.setViewportSize({width:320,height:810})
  await changeRole('parishioner','/my-parish/requests')
  await button('Switch to dark mode').click()
  const inquiry = forms.filter({hasText:question})
  await inquiry.waitFor()
  assert.ok((await inquiry.innerText()).includes(answer))
  assert.ok(!(await page.locator('body').innerText()).includes(staffOnly))
  await fits()
  await inquiry.getByRole('link').click()
  await page.locator('.iq-result').getByText(answer).waitFor()
  assert.ok(!(await page.locator('body').innerText()).includes(staffOnly))
  await link(/My parish requests/).click()
  await link(/Parish forms/).click()
  await field('Parish form').selectOption('form-visitor')
  assert.equal(await field('First name').inputValue(),'Peter')
  await field('Interest').selectOption('Learning about Orthodoxy')
  await keepDraft(() => field('Parish form').selectOption('form-volunteer'))
  assert.equal(await field('Parish form').inputValue(),'form-visitor')
  await page.getByLabel('How may we help?', {exact:true}).fill('A fictional visit.')
  await command('workflows.submit',button('Submit form for parish review'))
  await link(/View my request/).waitFor()
  await open('Requests')
  await link(/Request a service/).click()
  await field('Request type').selectOption('house_blessing')
  await field('Preferred date').fill('2026-12-03')
  await button('Review request').click()
  assert.ok(await heading('Review your request').evaluate(node => node === document.activeElement))
  await button('Edit request').click()
  assert.ok(await field('Request type').evaluate(node => node === document.activeElement))
  assert.equal(await field('Preferred date').inputValue(),'2026-12-03')
  await button('Review request').click()
  await command('orthodox.submitRequest',button('Submit parish request'))
  await heading('Family requests').waitFor()
  await open('Serve')
  await command('ministries.respond',button('I can serve').first())
  await open('Events')
  const services = page.getByRole('region',{name:'Private family services'})
  await services.waitFor()
  assert.equal(await services.getByRole('link').count(),1)
  assert.match(await services.innerText(),/November 12, 2026/)
  assert.doesNotMatch(await services.innerText(),/December 3|Memorial|Requested/)
  await fits()
  await page.emulateMedia({media:'print'})
  assert.ok(!await services.isVisible())
  await page.emulateMedia({media:'screen'})
  const personal = await download(page.getByRole('button',{name:/Download my schedule/}))
  await page.getByText('Download the parish calendar').click()
  const parish = await download(button('Download all upcoming events'))
  for (const file of [personal,parish]) {
    assert.match(file,/Divine Liturgy/)
    assert.doesNotMatch(file,/House blessing|house_blessing|wr-demo-002|Fictional departed|office-inquiry|coffee hour meet/i)
  }
  await services.getByRole('link').click()
  const focused = page.locator('.mr-family[open]')
  await focused.waitFor()
  assert.match(await focused.innerText(),/Scheduled for Nov 12, 2026/)
  assert.ok(await focused.locator('summary').evaluate(node => node === document.activeElement))
  await fits()
  assert.deepEqual(errors,[])
  console.log('Member requests passed with office reply, role checks, retry, protected drafts, review focus and private service dates outside calendar files.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
