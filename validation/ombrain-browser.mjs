import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

// The guide, speech transcript and model proposal are simulated. Saving uses
// the real isolated application command handler and fictional local store.
const root = await mkdtemp(join(tmpdir(), 'journey-operator-'))
process.env.OM_CHMS_STORAGE_PATH = join(root, 'state.json')
let browser, server
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 5198, strictPort: true } })
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  let writes = 0
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/api/chms/command') &&
        req.postData()?.includes('people.createFamily')) writes++
  })
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { queueMicrotask(() => this.onresult?.({ results: [[{ transcript: 'Change first name to Nina' }]] })) }
      abort() {}
    }
  })
  await page.route('**/api/chms/ombrain/plan', async route => {
    const turn = route.request().postDataJSON()
    const fields = turn.draft ? { firstName: 'Nina' } :
      { firstName: 'Tina', lastName: 'Example', householdName: 'Example test household' }
    await route.fulfill({ json: { kind: 'draft', actionId: 'people.createFamily', fields, message: 'Review the draft.' } })
  })
  const guideTurns = []
  await page.route('**/api/chms/ombrain/guide', async route => {
    const req = route.request()
    if (req.method() === 'GET') return route.fulfill({ json: { enabled: true } })
    assert.equal(req.headers()['x-om-journey-guide'], '1')
    guideTurns.push(req.postDataJSON())
    return route.fulfill({ json: { product: 'journey', revision: 1,
      lessons: [{ id: 'preview-start', goal: 'Explore the preview' }] } })
  })
  let catalogReads = 0
  page.on('request', req => { if (req.url().endsWith('/api/chms/actions')) catalogReads++ })
  const button = name => page.getByRole('button', { name, exact: true })
  // The closed launcher keeps its own place in the header at every size.
  for (const width of [320, 390, 768, 861, 1024, 1181, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/parish', '/overview']) {
      await page.goto('http://127.0.0.1:5198' + path)
      await button('Open OMBrain conversation').waitFor()
      const layout = await page.evaluate(() => {
        const box = el => el.getBoundingClientRect()
        const header = document.querySelector('.topbar')
        const items = [...header.children].map(box).filter(b => b.width).sort((a, b) => a.left - b.left)
        const operator = box(header.querySelector('.om-operator'))
        return {
          inside: operator.top >= box(header).top && operator.bottom <= box(header).bottom,
          apart: items.every((b, i) => b.left >= 0 && b.right <= innerWidth && (!i || b.left >= items[i - 1].right - 1)),
          fits: document.documentElement.scrollWidth <= innerWidth + 1,
        }
      })
      assert.deepEqual(layout, { inside: true, apart: true, fits: true }, path + ' at ' + width)
    }
  }
  assert.equal(catalogReads, 0, 'Actions load only after OMBrain is opened')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://127.0.0.1:5198/parish')
  await button('Open OMBrain conversation').click()
  const panel = page.getByRole('region', { name: 'OMBrain conversation' })
  await panel.getByRole('menuitem', { name: 'Register a new family', exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Guide me' }).click()
  const guide = page.getByRole('dialog', { name: 'OM Journey guide' })
  await guide.getByRole('button', { name: 'Explore the preview' }).waitFor()
  assert.deepEqual(guideTurns, [{ action: 'start' }])
  await guide.getByRole('button', { name: 'Close', exact: true }).click()
  assert.equal(writes, 0)
  await panel.getByLabel('Ask OMBrain').fill('Create the Example test household for Tina Example')
  await button('Send').click()
  const first = panel.locator('input[name=firstName]')
  assert.equal(await first.inputValue(), 'Tina')
  await button('Use microphone').click()
  await panel.getByText('Change first name to Nina').waitFor()
  await page.waitForFunction(() => document.querySelector('input[name=firstName]')?.value === 'Nina')
  assert.equal(writes, 0)
  const box = await panel.boundingBox()
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0)
  await button('Save in local demo').click()
  await panel.locator('.omo-receipt').waitFor({ timeout: 10000 })
  assert.equal(writes, 1)
  assert.deepEqual(errors, [])
  console.log('PASS compiled mobile preview, typed request, simulated correction and one confirmed native save')
} finally {
  await browser?.close()
  await server?.close()
  await rm(root, { recursive: true, force: true })
}
