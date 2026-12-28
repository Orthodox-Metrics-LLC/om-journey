// Disposable parish, no communication or live directory data.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'
import { createServer } from 'vite'

const { createState } = await tsImport('../src/chms/core.ts', import.meta.url)
const { CHMS_MODULES } = await tsImport('../src/chms/registry.ts', import.meta.url)
const state = createState(CHMS_MODULES)
// A real title can coincide with an office shortcut. Keep both choices.
state.collections.events.find(event => event.status === 'published' && event.id !== 'e025').title = 'New Family'
const runtime = await mkdtemp(join(tmpdir(), 'journey-command-search-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_COMMAND_SEARCH_PORT || 5454)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  await writeFile(process.env.OM_CHMS_STORAGE_PATH, JSON.stringify(state))
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1366, height: 780 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(18000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (request.url() === base + '/api/chms/command' && request.postDataJSON().action !== 'operations.syncCatalog') {
      errors.push('Opening search results must not submit a command')
      return route.abort()
    }
    return route.continue()
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const search = page.getByLabel('Search workspaces', { exact: true })
  const dialog = page.locator('.workspace-search-dialog[open]')
  const results = dialog.locator('.workspace-search-results li > button')
  const press = key => page.keyboard.press(key)
  const focused = node => node === document.activeElement
  const find = async query => {
    await press('Control+k')
    await search.fill(query)
    await results.first().waitFor()
  }
  const home = page.locator('.parish-home')
  const visit = async path => {
    await press('Enter')
    await page.waitForURL(base + path)
    await page.locator('main h1:visible').first().waitFor()
    await page.goBack()
    await home.waitFor()
  }
  await page.goto(base + '/parish')
  await home.waitFor()
  for (const [query, label, path] of [
    ['Where can I find a grave?', 'Find a grave', '/remembrance'],
    ['How do I check in a walk-in?', 'Check in a walk-in', '/events/e010/check-in'],
    ['new event', 'Create event', '/events/new'],
    ['New Year parish fellowship', 'New Year parish fellowship', '/events/e025'],
    ['add a member', 'Welcome a family', '/people/welcome'],
    ['import', 'Import & merge', '/people/import'],
    ['compose a message', 'Compose a message', '/communications/compose'],
    ['church dates', 'Church dates', '/orthodox/calendar'],
  ]) {
    await find(query)
    assert.equal(await results.first().locator('strong').innerText(), label)
    await visit(path)
  }

  await find('new family')
  assert.deepEqual(await results.locator('strong').allTextContents(), ['Welcome a family', 'New Family'])
  await press('Enter')
  assert.ok(await results.first().evaluate(focused))
  assert.equal(page.url(), base + '/parish')
  await visit('/people/welcome')

  await find('Anna Cedar043')
  const groups = await results.locator('small').allTextContents()
  assert.deepEqual(groups, ['People · Gabriel · Born 1981', 'People · Gabriel · Born 2015'])
  await press('Enter')
  assert.ok(await results.first().evaluate(focused))
  await press('ArrowDown')
  assert.ok(await results.nth(1).evaluate(focused))
  await visit('/people/p283')

  await page.setViewportSize({ width: 320, height: 700 })
  await button('Search parish').click()
  await search.fill('directory')
  await results.first().click()
  await page.waitForURL(base + '/people')
  const field = page.locator('.family-directory input[type="search"]')
  await field.fill('Anna Cedar043')
  const adult = button('Anna Cedar043 Born 1981')
  const child = button('Anna Cedar043 Born 2015')
  for (const entry of [adult, child]) await entry.waitFor()
  await button('Compact rows').click()
  for (const entry of [adult, child]) {
    await entry.locator('.family-profile-hint').waitFor()
    assert.ok(await entry.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await adult.click()
  await page.waitForURL(base + '/people/p163')
  await page.locator('.family-profile').waitFor()
  await page.goBack()
  await page.locator('.family-directory .family-person:focus').waitFor()
  assert.ok(await adult.evaluate(focused))
  assert.equal(await field.inputValue(), 'Anna Cedar043')
  await button('Search parish').click()
  await search.fill('Anna Cedar043')
  assert.deepEqual(await results.locator('small').allTextContents(), groups)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  await page.goto(base + '/parish')
  await home.waitFor()
  await page.getByLabel('ChMS role preview').selectOption('maintenance')
  await button('Assigned work').waitFor()
  await button('Search parish').click()
  for (const query of ['new event', 'add a member', 'import people', 'Anna Cedar043', 'directory', 'compose a message']) {
    await search.fill(query)
    await dialog.getByText('No matching workspace', { exact: true }).waitFor()
    await press('Enter')
    assert.equal(page.url(), base + '/parish')
  }
  await search.fill('New Year parish fellowship')
  await results.first().waitFor()
  assert.equal(await results.first().locator('strong').innerText(), 'New Year parish fellowship')
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.getByLabel('ChMS role preview').selectOption('parishioner')
  await page.locator('.member-area').waitFor()
  await page.setViewportSize({width:320,height:640})
  await button('Search parish').click()
  const guide = button('How do I…?')
  await search.fill('Irene')
  await guide.click()
  await guide.click()
  assert.equal(await search.inputValue(),'Irene')
  await guide.click()
  assert.equal(await search.inputValue(),'How do I ')
  assert.ok(await search.evaluate(focused))
  await results.getByText('Find a giving receipt').waitFor()
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth+1))
  await search.fill('How do I find a grave?')
  await results.getByText('Ask the parish office').waitFor()
  assert.doesNotMatch(await dialog.innerText(),/Open Remembrance|Cedar043|Iris009/)
  await press('Enter')
  await page.waitForURL(base+'/my-parish/requests/contact')
  const question = page.getByLabel(/^Your question/)
  await question.waitFor()
  assert.equal(await question.inputValue(),'')
  assert.equal(await page.locator('.mr-records-topic').count(),0)
  await page.goBack()
  await page.locator('.member-area').waitFor()
  await button('Search parish').click()
  await search.fill('How do I read someone else’s private record?')
  await button('All common tasks').click()
  assert.ok(await search.evaluate(focused))
  await search.fill('Where is my service request?')
  await results.getByText('Track a service request').waitFor()
  assert.equal(await results.count(),1)
  await press('Enter')
  await page.waitForURL(base+'/my-parish/requests')
  await page.getByRole('heading',{name:'Family requests'}).waitFor()
  assert.equal(await page.locator('.service-choices').count(),0)
  await page.goBack()
  await page.locator('.member-area').waitFor()
  await button('Search parish').click()
  await search.fill('Where is my donation receipt?')
  await results.getByText('Find a giving receipt').waitFor()
  await press('Enter')
  await page.getByRole('heading',{name:'My giving history'}).waitFor()
  assert.equal(page.url(),base+'/my-parish/giving')
  await page.goBack()
  await page.locator('.member-area').waitFor()
  for (const [query,title,id] of [
    ['How do I register my family?', 'Family registration', 'form-new-member'],
    ['I’m visiting', 'Visitor welcome', 'form-visitor'],
    ['I’m new here', 'New to the parish?', ''],
  ]) {
    await find(query)
    await results.getByText(title,{exact:true}).waitFor()
    await press('Enter')
    await page.waitForURL(base+'/my-parish/requests/forms')
    const form = page.getByLabel('Parish form',{exact:true})
    await form.waitFor()
    assert.equal(await form.inputValue(),id)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.goBack()
    await page.locator('.member-area').waitFor()
  }
  for (const [query, label, type] of [
    ['How do I get a copy of my baptismal certificate?','Certificate','certificate'],
    ['baptism certificate','Certificate','certificate'],
    ['baptism','Baptism preparation','baptism_preparation'],
    ['memorial service','Memorial','memorial'],
  ]) {
    await find(query)
    await results.filter({hasText:label}).first().waitFor()
    assert.equal(await results.first().locator('strong').innerText(),label)
    await press('Enter')
    await page.locator('.service-guide[data-service="'+type+'"]').waitFor()
    assert.equal(page.url(),base+'/my-parish/requests/service')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (type !== 'memorial') {
      await page.goBack()
      await page.locator('.member-area').waitFor()
    }
  }
  const names = page.getByLabel('Names to remember')
  await names.fill('Fictional Martha')
  await find('wedding')
  await results.getByText('Return to request',{exact:true}).waitFor()
  await press('Enter')
  await dialog.waitFor({state:'hidden'})
  assert.equal(await names.inputValue(),'Fictional Martha')

  // Refusing a navigation keeps the search and draft. A second, approved
  // choice opens a fresh private card with no memorial names copied across.
  await find('prayer card')
  page.once('dialog',d=>d.dismiss())
  await press('Enter')
  await dialog.waitFor()
  assert.equal(await names.inputValue(),'Fictional Martha')
  page.once('dialog',d=>d.accept())
  await results.getByText('Prayer card',{exact:true}).click()
  await page.locator('.prayer-card-page').waitFor()
  assert.equal(page.url(),base+'/my-parish/family/prayer-card')
  assert.doesNotMatch(await page.locator('.prayer-card-page').innerText(),/Fictional Martha/)
  await page.goBack()
  await page.locator('.service-choices').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS command search, exact title collisions, office-only hints, compact phone rows and keyboard return')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
