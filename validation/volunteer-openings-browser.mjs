// Exercise two role projections backed by a single disposable fictional parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-openings-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_OPENINGS_TEST_PORT || 5329)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server:{host:'127.0.0.1', port, strictPort:true, hmr:false} })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'}) })
  const errors = []
  const open = async (role, route, width) => {
    const page = await browser.newPage({viewport:{width,height:840}, timezoneId:'America/Los_Angeles', reducedMotion:'reduce'})
    page.setDefaultTimeout(20000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role', value), role)
    await page.goto(base + route)
    return page
  }
  const button = (area,name) => area.getByRole('button',{name,exact:true})
  const fits = async page => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url())
  }
  let sequence = 0
  async function command(page, action, payload, status=200) {
    const response = await page.request.post(base + '/api/chms/command', {
      headers:{'X-OM-Demo-Role':await page.evaluate(() => sessionStorage.getItem('omj-chms-demo-role'))},
      data:{action,payload,commandId:'openings-' + ++sequence},
    })
    const data = await response.json()
    assert.equal(response.status(),status,data.error)
    return data
  }
  const posted = async (page,action,control) => {
    const pending = page.waitForResponse(r => r.url().endsWith('/api/chms/command') && r.request().postDataJSON().action === action)
    await control.click()
    const response = await pending, data = await response.json()
    assert.ok(response.ok(), data.error || action)
    return data.result
  }
  const go = async (page,route) => { await page.goto(base + route); await page.getByLabel('ChMS role preview').waitFor() }
  const staff = await open('administrator','/ministries/m007',1300)
  await command(staff,'ministries.update',{id:'m007',announcement:'Meet in the kitchen behind the hall.'})
  await button(staff,'Post an opening').click()
  await staff.getByLabel('Public event').selectOption('e018')
  await staff.getByRole('textbox',{name:'Role',exact:true}).fill('Welcome table host')
  await staff.getByLabel(/What’s involved/).fill('Help visitors find their seats. First-timers welcome.')
  await fits(staff)
  staff.once('dialog',event => event.dismiss())
  await staff.getByRole('link',{name:'Volunteers',exact:true}).click()
  assert.equal(await staff.getByRole('textbox',{name:'Role',exact:true}).inputValue(),'Welcome table host')
  const postedRole = await posted(staff,'ministries.openRole',button(staff,'Post opening'))
  const opening = postedRole.openingId
  assert.ok(opening)
  await staff.locator('.op-vacancy').getByText('1 place open').waitFor()
  await fits(staff)
  await staff.getByRole('link',{name:'Team details'}).click()
  await staff.getByRole('link',{name:/Message the team/}).click()
  await staff.getByLabel('Audience reference').waitFor()
  assert.equal(await staff.getByLabel('Audience reference').inputValue(),'m007')
  assert.equal(await staff.getByRole('combobox',{name:'Audience',exact:true}).inputValue(),'ministry')
  await go(staff,'/communications/team/missing/compose')
  await staff.getByText('Team unavailable').waitFor()
  assert.equal(await staff.getByLabel('Audience reference').count(),0)

  const member = await open('parishioner','/ministries/m007',320)
  await button(member,'Offer to help').waitFor()
  assert.equal(await member.getByText(/behind the hall/).count(),0)
  assert.equal(await button(member,'Export this ministry').count(),0)
  await fits(member)
  await go(member,'/my-parish/serve')
  await button(member,'Switch to dark mode').click()
  const search = member.getByLabel('Search ministries')
  await search.fill('sing')
  await member.locator('.member-team-match').filter({hasText:'Choir'}).waitFor()
  await search.fill('welcome table')
  const listing = member.locator('.op-role').filter({hasText:'Welcome table host'})
  await listing.getByText('Thanksgiving parish supper').waitFor()
  await search.fill('Thanksgiving parish supper')
  assert.match(await member.locator('.member-count').innerText(), /1 opening · 1 ministry/)
  await member.getByText('Regular volunteering',{exact:true}).waitFor()
  assert.equal(await member.getByText(/No ministries match/).count(),0)
  assert.match(await listing.innerText(),/Nov 22.*1:00 PM/)
  await fits(member)
  await button(listing,'I can help').click()
  const dialog = member.getByRole('dialog')
  await dialog.getByText(/join this ministry/).waitFor()
  await member.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.equal(await button(listing,'I can help').evaluate(node => node === document.activeElement),true)
  await button(listing,'I can help').click()
  await dialog.getByLabel(/Note to the leader/).fill('I can greet visitors at the door.')
  await fits(member)
  const offer = await posted(member,'ministries.apply',button(dialog,'Submit offer'))
  assert.equal(offer.record.openingId,opening)
  await dialog.waitFor({state:'hidden'})
  await listing.getByText(/Awaiting review/).waitFor()
  await member.locator('[data-application="m007"]').getByText('I can greet visitors at the door.').waitFor()
  await fits(member)

  // The one-service note does not block a separate regular application from
  // either workspace. Return to the precise card even with two offers on file.
  await button(member,'Offer to help').waitFor()
  await go(member,'/ministries/m007')
  await button(member,'Offer to help').click()
  await member.getByLabel(/Availability and service interests/).waitFor()
  await go(staff,'/ministries/m007/applications')
  await staff.getByLabel(/^Applicant/).locator('option[value="p009"]').waitFor({state:'attached'})
  await go(member,'/my-parish/serve')
  await search.fill('Hospitality')
  await button(member,'Offer to help').click()
  await member.getByLabel(/When can you help/).fill('First Sunday of each month.')
  const general = await posted(member,'ministries.apply',button(member,'Submit ministry application'))
  const focused = id => member.waitForFunction(id => {
    const card = document.activeElement
    const rect = card.getBoundingClientRect()
    return card.dataset.applicationId === id && rect.top > 60 && rect.top < innerHeight
  },id)
  await focused(general.record.id)
  await listing.getByRole('link',{name:/Awaiting review/}).click()
  await focused(offer.record.id)
  assert.equal(await search.inputValue(),'Hospitality')
  await member.locator('.member-team-match').click()
  await focused(general.record.id)
  await go(member,'/ministries/m007')
  await listing.getByRole('link',{name:/Awaiting review/}).click()
  await focused(offer.record.id)
  assert.equal(new URL(member.url()).pathname,'/my-parish/serve')
  await fits(member)

  await staff.setViewportSize({width:360,height:810})
  await go(staff,'/ministries/m007/openings')
  const vacancy = staff.locator('.op-vacancy')
  await vacancy.getByText('1 place open').waitFor()
  await fits(staff)
  await vacancy.getByRole('link',{name:/Review 1 offer/}).click()
  await staff.getByText('I can greet visitors at the door.').waitFor()
  await staff.getByText('For Nov 22 only',{exact:true}).waitFor()
  await fits(staff)
  const approved = await posted(staff,'ministries.reviewApplication',button(staff,'Approve & invite'))
  assert.ok(approved.record.assignmentId)
  await staff.getByRole('link',{name:/View service assignment/}).click()
  await staff.waitForURL('**/assignments/' + approved.record.assignmentId)
  await go(staff,'/ministries/m007/openings')
  await vacancy.getByText(/0 confirmed · 1 invited/).waitFor()
  await member.reload()
  const duty = member.locator('.member-duty').filter({hasText:'Welcome table host'})
  await button(duty,'I can serve').waitFor()
  assert.equal(await listing.count(),0)
  await member.getByText(/behind the hall/).waitFor()
  const availability = member.locator('[data-team="m007"] .member-availability')
  assert.match(await availability.innerText(),/No regular availability shared/)
  assert.doesNotMatch(await availability.innerText(),/greet visitors/)
  await fits(member)
  const accepted = await posted(member,'ministries.respond',button(duty,'I can serve'))
  assert.equal(accepted.record.status,'accepted')
  await staff.reload()
  await vacancy.getByText(/1 confirmed · 0 invited/).waitFor()
  await button(vacancy,'Close opening').click()
  await posted(staff,'ministries.closeRole',button(staff.getByRole('dialog'),'Close opening'))
  await staff.getByText('Closed openings (1)').waitFor()
  await go(staff,'/ministries/m007/applications')
  await posted(staff,'ministries.reviewApplication',button(staff,'Approve availability'))
  await member.reload()
  await availability.getByText(/First Sunday of each month/).waitFor()
  await duty.getByText(/Need cover/).waitFor()
  await fits(member)
  assert.deepEqual(errors,[])
  console.log('PASS Volunteer openings, private roster note, safe team draft, member offer, approval, acceptance and continued assignment after closing.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
