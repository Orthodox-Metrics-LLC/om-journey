// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-ministry-access-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_MINISTRY_ACCESS_PORT || 5471)
const base = 'http://127.0.0.1:' + port
let browser, server, release
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const context = await browser.newContext({reducedMotion:'reduce'})
  const open = async (role,path,width) => {
    const page = await context.newPage()
    await page.setViewportSize({width,height:width === 320 ? 660 : 860})
    page.setDefaultTimeout(20000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
    await page.goto(base + path)
    await page.getByLabel('ChMS role preview').waitFor()
    return page
  }
  const roster = '/ministries/m001/volunteers'
  const leader = 'ministry_leader'
  const update = async (payload,commandId) => {
    const response = await fetch(base+'/api/chms/command',{method:'POST',
      headers:{'Content-Type':'application/json','X-OM-Demo-Role':'administrator'},
      body:JSON.stringify({action:'ministries.update',payload:{id:'m001',...payload},commandId})})
    assert.equal(response.status,200)
  }
  await update({announcement:'Fictional team rehearsal',documentReferences:[{label:'Choir folder',reference:'private-choir-folder'}]},'add-team-notes')
  const team = await open(leader,roster,320)
  const editor = await open(leader,'/communications/compose',390)
  // p003 can read their own team's documents but cannot manage the ministry.
  const reader = await open('secretary','/ministries/m001/details',360)
  await reader.getByText('private-choir-folder',{exact:true}).waitFor()
  await reader.getByText(/Fictional team rehearsal/).waitFor()
  const admin = await open('administrator',roster,1300)
  const button = (page,name) => page.getByRole('button',{name,exact:true})
  const volunteer = page => page.locator('.md-volunteer').filter({hasText:'Volunteer v003'})
  const act = async (action,trigger) => {
    const response = admin.waitForResponse(r => r.url() === base + '/api/chms/command' && r.request().postDataJSON().action === action)
    await trigger.click()
    const reply = await response
    assert.equal(reply.status(),200,(await reply.json()).error)
  }
  const title = editor.getByLabel(/^Title/)
  await title.fill('Unsaved choir update')
  await button(editor,'Preview eligible audience').click()
  await editor.locator('.cd-checked').waitFor()
  await team.getByLabel('Roster status').selectOption('active')
  await button(volunteer(team),'Edit availability').click()
  const availability = volunteer(team).locator('textarea')
  await availability.fill('Unsaved availability for this volunteer')
  for (const page of [team,admin]) {
    await volunteer(page).locator('summary').click()
    await button(volunteer(page),'Make inactive').click()
    await page.getByRole('dialog',{name:'Make membership inactive?'}).waitFor()
  }
  // A successful write in another window invalidates this exact confirmation.
  await act('ministries.roster',button(admin,'Make membership inactive'))
  await team.getByText(/This membership changed/).waitFor()
  await reader.getByText('private-choir-folder',{exact:true}).waitFor({state:'detached'})
  assert.doesNotMatch(await reader.locator('.md-desk').innerText(),/Fictional team rehearsal/)
  assert.equal(await team.getByRole('dialog').count(),0)
  assert.equal(await availability.inputValue(),'Unsaved availability for this volunteer')
  assert.equal(await team.getByLabel('Roster status').inputValue(),'active')
  assert.equal(await team.getByText(/Open availability edits remain/).count(),1)
  assert.ok(await team.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await editor.getByText('Parish records have changed. Check the audience again.',{exact:true}).waitFor()
  assert.equal(await title.inputValue(),'Unsaved choir update')
  assert.equal(await editor.locator('.cd-checked').count(),0)
  // A held response in the composing tab must not swallow a leadership change.
  const held = new Promise(resolve => {release = resolve})
  let checked
  const saved = new Promise(resolve => {checked = resolve})
  await editor.route('**/api/chms/command', async route => {
    const response = await route.fetch()
    checked()
    await held
    await route.fulfill({response})
  })
  await button(editor,'Preview eligible audience').click()
  let timeout
  try {
    await Promise.race([saved,new Promise((_,reject) => {
      timeout = setTimeout(() => reject(new Error('No pending audience preview to test')),20000)
    })])
  } finally { clearTimeout(timeout) }
  await admin.getByRole('link',{name:'Team details',exact:true}).click()
  await admin.getByLabel(/^Leader/).selectOption('p003')
  await act('ministries.update',button(admin,'Save ministry details'))
  await team.getByText('Ministry unavailable',{exact:true}).waitFor()
  assert.equal(await team.locator('.md-volunteer').count(),0)
  release()
  await editor.getByText(/Team messaging is unavailable/).waitFor()
  assert.equal(await editor.locator('.cd-checked').count(),0)
  assert.equal(await button(editor,'Compose').count(),0)
  // Independent sessions cannot broadcast, so recheck on return as well.
  await update({leaderPersonId:'p006'},'restore-team')
  await team.evaluate(() => window.dispatchEvent(new Event('focus')))
  await volunteer(team).waitFor()
  assert.equal(await team.locator('.md-volunteer textarea').count(),0)
  assert.deepEqual(errors,[])
  console.log('Team access passed across four tabs with private documents, an open confirmation, an availability draft and a delayed audience response.')
} finally {
  release?.()
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
