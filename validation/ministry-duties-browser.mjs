// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-ministry-duties-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_MINISTRY_DUTIES_PORT || 5462)
const base = 'http://127.0.0.1:' + port
const duty = '/ministries/m001/assignments/as001'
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
    await page.locator('.md-desk').waitFor()
    return page
  }
  const button = (page,name) => page.getByRole('button',{name,exact:typeof name === 'string'})
  const link = (page,name) => page.getByRole('link',{name,exact:typeof name === 'string'})
  const fits = async page => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),page.url())
  }
  const inView = async target => {
    await target.waitFor()
    assert.ok(await target.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      return bounds.y >= 70 && bounds.bottom <= innerHeight && bounds.height >= 44
    }), 'The next action is visible without scrolling')
  }
  const save = async (page,label,version,from,to) => {
    const response = page.waitForResponse(r => r.url() === base + '/api/chms/command' && r.request().postDataJSON().action === 'ministries.respond')
    await button(page,label).click()
    const reply = await response
    const sent = reply.request().postDataJSON().payload
    assert.equal(sent.expectedResponseVersion,version)
    assert.equal(sent.expectedStatus,from)
    const data = await reply.json()
    assert.ok(reply.ok(),data.error)
    assert.equal(data.result.record.status,to)
    return data.result.record
  }
  const roster = async page => {
    await link(page,'Ministry roster').press('Enter')
    await page.waitForURL(base + '/ministries/m001/volunteers')
    await page.locator('.md-volunteer').first().waitFor()
    assert.equal(await page.locator('.md-volunteer').count(),5)
    await fits(page)
  }

  const leader = await open('ministry_leader','/ministries',320)
  const reply = link(leader,/Record reply for Peter/)
  await fits(leader)
  await inView(reply)
  assert.equal(await leader.getByLabel('Open a ministry').count(),0)
  assert.equal(await link(leader,'Full schedule').getAttribute('href'),'/ministries/m001')
  const nav = leader.getByRole('navigation',{name:'Ministry sections'})
  for (const [name,tab] of [['Volunteers','volunteers'],['Applications','applications'],['Openings','openings'],['Team details','details']]) {
    assert.equal(await link(nav,new RegExp('^'+name)).getAttribute('href'),'/ministries/m001/'+tab)
  }
  assert.ok((await button(leader,'Export authorized records').boundingBox()).y > (await nav.boundingBox()).y)
  await button(leader,'Find & filter').press('Enter')
  const search = leader.getByLabel('Find an assignment')
  await leader.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Find an assignment')
  await search.fill('fictional mismatch')
  await leader.getByText('No matching assignments').waitFor()
  await button(leader,'Clear filters').click()
  await button(leader,'Hide filters').click()
  await reply.press('Enter')
  await leader.waitForURL(base + duty)
  await roster(leader)
  await leader.goto(base + duty)
  await button(leader,'Record decline').click()
  await save(leader,'Save response',0,'pending','declined')
  await leader.goto(base + '/ministries')
  await leader.setViewportSize({width:390,height:812})
  await button(leader,'Switch to dark mode').click()
  await inView(link(leader,/Find cover for Peter/))
  await link(leader,/Find cover for Peter/).click()
  const picker = leader.getByLabel('Replacement volunteer')
  const assign = button(leader,'Assign replacement')
  const note = leader.locator('.md-cover-choice')
  assert.ok(await assign.isDisabled())
  await picker.selectOption('p002')
  assert.match(await note.innerText(),/Weekends with advance notice/)
  await picker.selectOption('p003')
  assert.doesNotMatch(await note.innerText(),/Weekends with advance notice/)
  assert.match(await note.innerText(),/please confirm one week ahead/)
  assert.match(await note.innerText(),/4 days away/)
  assert.equal(await assign.getAttribute('aria-describedby'),await note.locator('..').getAttribute('id'))
  for (const width of [320,1320]) {
    await leader.setViewportSize({width,height:812})
    await fits(leader)
    const area = await note.boundingBox()
    assert.ok(area.y >= (await picker.boundingBox()).y && area.y + area.height <= (await assign.boundingBox()).y)
  }
  const result = await save(leader,'Assign replacement',1,'declined','substituted')
  assert.equal(result.substitutePersonId,'p003')
  await leader.getByText('Replacement awaiting reply',{exact:true}).waitFor()
  await leader.goto(base + '/ministries')
  await button(leader,/1 replacement awaiting reply/).click()
  assert.equal(await leader.locator('.md-duty').count(),1)
  await fits(leader)
  await link(leader,/Record reply for/).click()
  await button(leader,'Record acceptance').click()
  await save(leader,'Save response',0,'pending','accepted')
  await leader.goto(base + '/ministries')
  await leader.getByLabel('Schedule range').selectOption('future')
  const shifts = leader.locator('.md-duty')
  await leader.getByRole('heading',{name:'Replies & cover'}).waitFor()
  assert.match(await shifts.first().innerText(),/Record reply/)
  assert.match(await shifts.last().innerText(),/Accepted/i)
  assert.equal(await shifts.count(),3)
  assert.equal(await button(leader,/replacement awaiting reply/).count(),0)
  await leader.close()

  const office = await open('administrator',duty,1320)
  await roster(office)
  await office.close()
  const member = await open('parishioner',duty,320)
  await member.getByText('Duty reassigned').waitFor()
  assert.equal(await link(member,/Open replacement|Ministry roster/).count(),0)
  assert.equal(await member.getByLabel('Replacement volunteer').count(),0)
  assert.equal(await member.locator('.md-cover-choice').count(),0)
  await link(member,'My ministries').press('Enter')
  await member.waitForURL(base + '/my-parish/serve#my-ministries')
  await member.waitForFunction(() => document.activeElement?.id === 'my-ministries')
  await fits(member)
  const heading = member.getByRole('heading',{name:'My ministries'})
  const top = (await heading.boundingBox()).y
  assert.ok(top >= 70 && top <= 480,'My ministries is clear of the fixed top bar')
  assert.equal(await member.locator('#my-ministries [data-team]').count(),1)
  assert.equal(await member.locator('#my-ministries [data-team="m001"]').count(),1)
  assert.deepEqual(errors,[])
  console.log('PASS One-team action priority, scoped roster, selected replacement availability, response review and member focus on phone and desktop.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
