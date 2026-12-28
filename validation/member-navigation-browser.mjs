// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-member-navigation-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_MEMBER_NAV_TEST_PORT || 5392)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', {name, exact:true})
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
  }
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  await page.goto(base + '/parish')
  await heading('Welcome, Peter').waitFor()
  const area = page.locator('.member-area')
  assert.doesNotMatch(await area.innerText(),/\$|fictional direct message|p009 only/i)
  const nav = page.getByRole('navigation',{name:'Main navigation'})
  const member = page.getByRole('navigation',{name:'My parish',exact:true})
  const jump = (name,root=area) => root.getByRole('link',{name,exact:true})
  const active = async name => {
    assert.equal(await nav.locator('[aria-current=page]').count(),1)
    assert.equal(await jump(name,nav).getAttribute('aria-current'),'page')
  }
  await page.keyboard.press('Control+k')
  const workspaceSearch = page.getByLabel('Search workspaces')
  await workspaceSearch.fill('calendar')
  const results = page.locator('.workspace-search-results')
  for (const name of ['My plans','Browse events','Church dates']) {
    await results.getByText(name,{exact:true}).waitFor()
  }
  await page.keyboard.press('Escape')
  const card = area.locator('.member-unread')
  assert.match(await card.innerText(),/2 unread\s*1 personal message · 1 announcement/)
  assert.equal(await jump('All events').getAttribute('href'),'/events')
  assert.equal(await jump('Church dates').getAttribute('href'),'/orthodox/calendar')
  assert.equal(await jump('View my plans').getAttribute('href'),'/my-parish/events')
  await jump('All events').click()
  await heading('Parish calendar').waitFor()
  await active('Browse events')
  await jump('Published forms',nav).click()
  await heading('Other parish forms').waitFor()
  assert.equal(new URL(page.url()).pathname,'/my-parish/requests/forms')
  await active('Published forms')
  await jump('Shared records',nav).click()
  await heading('Family records').waitFor()
  await active('Shared records')
  assert.equal(await member.locator('[aria-current]').count(),0)
  assert.equal(await page.locator('.worship-mobile-sections,.chms-section-tabs').count(),0)
  await jump('Message preferences',nav).click()
  await heading('Message preferences').waitFor()
  await active('Message preferences')
  assert.equal(await member.locator('[aria-current]').count(),0)
  await jump('Return to inbox').click()
  await heading('Parish inbox').waitFor()
  await field('Search inbox').fill('fictional direct')
  assert.equal(await area.locator('.member-letter').count(),1)
  await command('communications.markRead',button('Mark as read'))
  await button('Unread only').click()
  await area.getByText('No unread messages match this search.').waitFor()
  await button('Clear search').click()
  assert.equal(await area.locator('.member-letter').count(),1)
  await jump('Home',member).click()
  await card.getByText('1 unread').waitFor()
  assert.match(await card.innerText(),/1 announcement/)
  await page.goto(base+'/communications/inbox')
  await page.locator('.cd-inbox').getByText('1 unread',{exact:true}).waitFor()
  await page.locator('.cd-inbox select').selectOption('unread')
  assert.equal(await page.locator('.cd-item').count(),1)
  await page.locator('.cd-item summary').click()
  await command('communications.markRead',button('Mark message read'))
  await page.locator('.cd-inbox').getByText('0 unread',{exact:true}).waitFor()
  await page.setViewportSize({width:320,height:780})
  await page.goto(base+'/parish')
  await heading('Welcome, Peter').waitFor()
  assert.equal(await card.count(),0)
  assert.equal(await member.locator('a[href="/my-parish/inbox"] b').count(),0)
  await button('Switch to dark mode').click()
  for (const [item,title] of [['Published forms','Other parish forms'],['Message preferences','Message preferences'],['Shared records','Family records'],['My plans','Calendar & events']]) {
    await button('Open navigation').click()
    const resource = jump(item,nav)
    if (!await resource.isVisible()) await nav.locator('summary').filter({hasText:'Parish resources'}).click()
    await resource.click()
    await heading(title).waitFor()
    await fits()
    assert.equal(await button('Open navigation').getAttribute('aria-expanded'),'false')
  }
  assert.deepEqual(errors,[])
  console.log('PASS Personal plans, parish events, forms, shared records, member preferences and consistent unread messages on desktop and mobile')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
