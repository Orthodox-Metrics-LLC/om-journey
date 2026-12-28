import assert from 'node:assert/strict'

// Exercise the real app button. Capture the print media tree synchronously
// during its one authorized call instead of opening a system print dialog.
export async function captureVisitPrint(page) {
  await page.emulateMedia({media:'print'})
  assert.equal(await page.locator('.rem-print-only .rem-paper').count(),0)
  assert.doesNotMatch(await page.locator('body').innerText(),/Confirmed memorial|OM Records · Reposed|Holy Cross|St\. George/)
  await page.emulateMedia({media:'screen'})
  await page.evaluate(() => {
    window.__visitOriginal = window.print
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'))
      window.__visitPrint = document.body.innerText
      window.dispatchEvent(new Event('afterprint'))
    }
  })
  try {
    await page.route('**/api/chms/remembrance/visit', async route => {
      const response = await route.fetch()
      await page.emulateMedia({media:'print'})
      await route.fulfill({response})
    },{times:1})
    await page.getByRole('button',{name:'Print visit sheet',exact:true}).click()
    await page.waitForFunction(() => typeof window.__visitPrint === 'string')
    const text = await page.evaluate(() => window.__visitPrint)
    assert.equal(await page.locator('.rem-print-only .rem-paper').count(),0)
    assert.doesNotMatch(await page.locator('body').innerText(),/Confirmed memorial|OM Records · Reposed|Holy Cross|St\. George/)
    return text
  } finally {
    await page.emulateMedia({media:'screen'})
    await page.evaluate(() => {
      window.print = window.__visitOriginal
      delete window.__visitOriginal
      delete window.__visitPrint
    })
  }
}
