// Exercise only a temporary, fictional directory. No browser storage or live data.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'
import { createServer } from 'vite'

const { createState } = await tsImport('../src/chms/core.ts', import.meta.url)
const { CHMS_MODULES } = await tsImport('../src/chms/registry.ts', import.meta.url)
const state = createState(CHMS_MODULES)
const { people, households } = state.collections
const surname = 'Dimitriadis-Konstantinopoulou'
for (let family = 0; family < 700; family++) {
  const householdId = 'h' + (1000 + family)
  const memberIds = []
  for (let index = 0; index < 3; index++) {
    const n = family * 3 + index
    const id = 'p' + (1000 + n)
    people.push({ ...people[0], id, householdId, directoryVisible: n === 0, directoryContactVisible: false,
      firstName: n < 10 ? 'Alexándra' : n === 2099 ? 'Aaa' : 'Eirini ' + n,
      lastName: surname, phone: n === 0 ? '(646) 555-0176' : '', email: 'directory.' + n + '@example.invalid',
      customFields: { district: n % 2 ? 'Northgroup' : 'Southgroup' },
    })
    memberIds.push(id)
  }
  households.push({ ...households[0], id: householdId, memberIds, anchorPersonId: memberIds[0],
    name: surname + ' household ' + family, address: family + ' Fictional Way' })
}

const runtime = await mkdtemp(join(tmpdir(), 'journey-directory-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_DIRECTORY_SCALE_PORT || 5273)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  await writeFile(process.env.OM_CHMS_STORAGE_PATH, JSON.stringify(state))
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(18000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url().endsWith('/api/chms/command') && request.postDataJSON()?.action !== 'operations.syncCatalog') {
      errors.push('Viewing and switching drafts must not submit a command')
    }
  })
  const field = name => page.getByLabel(name, { exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const rows = page.locator('.family-directory tbody tr')
  const search = page.locator('.family-search input')
  const find = field('Find a person or household')
  const fits = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    assert.ok(await page.locator('.record-pages:visible').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1)))
  }
  async function roundTrip(item, back) {
    await item.scrollIntoViewIfNeeded()
    await item.focus()
    const previous = await item.evaluate(node => [node.querySelector('strong').textContent, window.scrollY])
    await page.keyboard.press('Enter')
    await page.locator('.family-person-header h1').waitFor()
    assert.equal(await page.locator('.family-person-header h1').innerText(), previous[0])
    if (back) await page.goBack()
    else await button('Close profile').click()
    await page.waitForFunction(({ label, y }) => document.activeElement?.querySelector('strong')?.textContent === label && Math.abs(window.scrollY - y) < 3,
      { label: previous[0], y: previous[1] })
    assert.ok(await item.evaluate(node => document.activeElement === node))
  }

  await page.goto(base + '/people')
  await search.waitFor()
  assert.equal(await rows.count(), 25)
  assert.ok((await field('Rows per page').boundingBox()).y < 900)
  await page.setViewportSize({ width: 320, height: 720 })
  await page.evaluate(() => document.fonts.ready)
  const namePosition = await rows.first().locator('strong').boundingBox()
  assert.ok(namePosition.y > 75 && namePosition.y < 530, 'Show a name on the first phone screen')
  assert.ok((await rows.nth(1).locator('strong').boundingBox()).y < 690)
  await button('Filters').click()
  await field('Membership status').selectOption('visitor')
  await field('Membership status').waitFor()
  await button('Clear filters').click()
  await button('Filters').click()
  await page.locator('.family-exports summary').press('Enter')
  await button('Export filtered CSV').waitFor()
  await fits()
  await page.locator('.family-exports summary').press('Enter')
  await page.setViewportSize({ width: 1440, height: 900 })
  await button('Next').press('Enter')
  assert.equal(await field('People page').inputValue(), '1')
  await roundTrip(rows.nth(18).locator('.family-person'), true)
  await roundTrip(rows.nth(15).locator('.family-person'), false)
  assert.equal(await field('People page').inputValue(), '1')

  await button('Person').click()
  assert.equal(await field('People page').inputValue(), '0')
  assert.equal(await rows.first().locator('strong').innerText(), 'Aaa ' + surname)
  await field('Rows per page').selectOption('50')
  await search.fill('Northgroup')
  await field('People page').selectOption('17')
  assert.equal(await rows.count(), 50)
  await search.fill('Southgroup')
  await page.waitForFunction(() => document.querySelector('[aria-label="People page"]')?.value === '0')
  await page.locator('.family-exports summary').click()
  const download = page.waitForEvent('download')
  await button('Export filtered CSV').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  assert.equal(csv.trim().split(/\r?\n/).length, 1051)
  assert.ok(csv.includes('directory.2098@example.invalid') && !csv.includes('directory.2099@example.invalid'))
  await page.locator('.family-exports summary').click()

  for (const width of [800, 560, 390, 320]) {
    await page.setViewportSize({ width, height: 740 })
    const rowsPerPage = await field('Rows per page').boundingBox()
    const compact = await button('Compact rows').boundingBox()
    assert.ok(rowsPerPage.x + rowsPerPage.width <= compact.x, 'Page and density controls overlap at ' + width)
    await fits()
  }
  await button('Switch to dark mode').click()
  await search.fill('')
  await fits()
  await button('Next page of people').click()
  await page.locator('.record-pages:focus').waitFor()
  await roundTrip(rows.nth(4).locator('.family-person'), true)
  await search.fill('+1 646.555.0176')
  assert.equal(await rows.count(), 1)
  assert.equal(await rows.first().locator('strong').innerText(), 'Alexándra ' + surname)
  await fits()
  await button('Households').click()
  const homes = page.locator('.family-homes > section')
  assert.equal(await homes.count(), 12)
  assert.equal(await homes.getByRole('heading', { level: 2 }).count(), 12)
  await button('Next').click()
  await roundTrip(homes.nth(3).locator('.family-person').first(), false)
  assert.equal(await field('Households page').inputValue(), '1')
  await field('Find a household').fill('6465550176')
  assert.equal(await homes.count(), 1)
  await fits()

  await button('Register a family').click()
  await button('Find existing').click()
  await find.fill('6465550176')
  const contacts = page.locator('.welcome-contact')
  assert.equal(await contacts.count(), 1)
  await find.fill('Dimitriadis Alexandra')
  assert.equal(await contacts.count(), 8)
  await button('Next').click()
  assert.equal(await contacts.count(), 2)
  await fits()

  await button('New household').click()
  const first = page.getByLabel(/^First name/).first()
  const last = page.getByLabel(/^Last name/).first()
  await first.fill('Anna')
  await last.fill('Fictional')
  await button('Add child').click()
  const child = page.locator('.welcome-member').getByLabel(/^First name/)
  await child.fill('Mary')
  await button('Find existing').click()
  await find.fill('6465550176')
  await button('Use household').click()
  const dialog = page.getByRole('dialog', { name: 'Review family relationships' })
  await dialog.waitFor()
  assert.ok((await dialog.innerText()).includes('Alexándra ' + surname))
  assert.ok((await dialog.innerText()).includes('Child · Mary Fictional'))
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
  await button('Keep current draft').click()
  assert.equal(await first.inputValue(), 'Anna')
  assert.equal(await last.inputValue(), 'Fictional')
  assert.equal(await child.inputValue(), 'Mary')
  await first.fill('Alexandra')
  await last.fill(surname)
  await page.locator('.welcome-find-matches').click()
  await page.waitForFunction(() => {
    const target = document.activeElement
    const box = target.getBoundingClientRect()
    return target.closest('.welcome-matches') && box.top >= 72 && box.bottom <= innerHeight
  })
  await page.keyboard.press('Enter')
  await button('Use this contact').click()
  assert.equal(await child.inputValue(), 'Mary')
  await button('Update household').waitFor()
  await fits()

  page.once('dialog', prompt => prompt.accept())
  await button('Cancel').click()
  await search.waitFor()
  await field('ChMS role preview').selectOption('parishioner')
  await page.getByRole('heading', { name: /Welcome, Peter/ }).waitFor()
  await page.goto(base + '/people')
  const directory = page.getByRole('searchbox', { name: 'Search the parish directory' })
  const listings = page.getByRole('list', { name: 'Directory results' }).getByRole('listitem')
  await directory.fill('6465550176')
  assert.equal(await listings.count(), 0)
  await directory.fill(surname)
  assert.equal(await listings.count(), 1)
  assert.doesNotMatch(await listings.innerText(), /646|example.invalid/)
  assert.equal(await button('Register a family').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS 2,400 people and 820 households, full-list sort and export, paged return focus, private phone search, duplicate review and draft protection')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
