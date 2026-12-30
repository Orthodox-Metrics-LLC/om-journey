import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

// Only the speech transcript and model proposal are simulated. Saving uses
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
  await page.goto('http://127.0.0.1:5198/parish')
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Open OMBrain conversation').click()
  const panel = page.getByRole('region', { name: 'OMBrain conversation' })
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
