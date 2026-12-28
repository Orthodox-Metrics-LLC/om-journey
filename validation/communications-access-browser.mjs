// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-communications-access-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_COMMUNICATIONS_ACCESS_PORT || 5469)
const base = 'http://127.0.0.1:' + port
let browser, server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const open = async (role,path,width) => {
    const page = await browser.newPage({ viewport:{width,height:width === 320 ? 568 : 812}, timezoneId:'Asia/Tokyo', reducedMotion:'reduce' })
    page.setDefaultTimeout(20000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
    await page.goto(base + path)
    await page.getByLabel('ChMS role preview').waitFor()
    return page
  }
  let seq = 0
  const command = async (role,action,payload) => {
    const response = await fetch(base + '/api/chms/command',{
      headers:{'Content-Type':'application/json','X-OM-Demo-Role':role},method:'POST',
      body:JSON.stringify({action, payload, commandId:'notice-test-' + ++seq}),
    })
    const data = await response.json()
    assert.equal(response.status,200,data.error)
    return data.result
  }
  const button = (page,name) => page.getByRole('button',{name,exact:true})
  const exportCsv = async (page,name) => {
    const file = page.waitForEvent('download')
    await button(page,name).click()
    return readFile(await (await file).path(),'utf8')
  }
  const leader = 'ministry_leader', csv = 'Export visible history CSV', team = 'Export this ministry'
  const choir = { channel:'ministry_announcement', audienceKind:'ministry', audienceId:'m001' }
  const draft = await command(leader,'communications.compose',{ ...choir, title:'Fictional choir',body:'Rehearsal for the fictional parish.' })
  const id = draft.record.id
  const checked = await command(leader,'communications.preview',choir)
  const sent = await command(leader,'communications.send',{ id,reviewId:checked.reviewId })
  assert.equal(sent.deliveredCount,5)
  const history = await open(leader,'/communications/history',320)
  assert.match(await exportCsv(history,csv),/p009/)
  const privateData = []
  const check = page => page.on('download',download => privateData.push(download.suggestedFilename()))
  check(history)
  // A change in another session without a broadcast still invalidates the old export.
  await command('secretary','people.savePerson',{id:'p009',status:'inactive',reason:'Fictional move'})
  await button(history,csv).click()
  await history.getByText('The view changed.',{exact:false}).waitFor()
  await history.getByText(/4 of 4 visible records/).waitFor()
  assert.deepEqual(privateData,[])
  const roster = await open(leader,'/ministries/m001/volunteers',1130)
  const editor = await open(leader,'/communications/compose',390)
  await button(roster,team).waitFor()
  await button(editor,'Preview eligible audience').click()
  await editor.locator('.cd-checked').waitFor()
  // CheckWork compares whole revisions. Refresh both other windows after this preview.
  await Promise.all([history.reload(),roster.reload()])
  await button(roster,team).waitFor()
  await button(history,csv).waitFor()
  check(roster)
  await command('administrator','ministries.update',{id:'m001',leaderPersonId:'p003'})
  await button(roster,team).click()
  await roster.getByText('Ministry unavailable',{exact:true}).waitFor()
  await button(history,csv).click()
  await history.getByText(/Team messaging is unavailable/).waitFor()
  await editor.evaluate(() => window.dispatchEvent(new Event('focus')))
  await editor.getByText(/Team messaging is unavailable/).waitFor()
  assert.equal(await editor.locator('.cd-checked').count(),0)
  assert.equal(await button(editor,'Compose').count(),0)
  assert.equal(await button(history,csv).count(),0)
  assert.equal(await button(roster,team).count(),0)
  assert.deepEqual(privateData,[])
  await editor.goto(base + '/communications/team/m001/compose')
  await editor.getByText('Team unavailable',{exact:true}).waitFor()
  const office = await open('secretary','/communications/history',1280)
  const archive = await exportCsv(office,csv)
  assert.equal(archive.split('\n').filter(line => line.includes(id)).length,5)
  assert.deepEqual(errors,[])
  console.log('Current team access passed for stale roster exports, history, editor, deep links and retained office records.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
