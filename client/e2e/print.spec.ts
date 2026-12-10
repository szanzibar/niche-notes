import { expect } from '@playwright/test'
import { newNote, signIn, test, uid } from './helpers'

test('Print in the note menu closes the menu and calls window.print', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await page.evaluate(() => {
    const w = window as unknown as { printCalls: number }
    w.printCalls = 0
    window.print = () => {
      w.printCalls++
    }
  })

  await page.getByRole('button', { name: 'More' }).click()
  const print = page.getByRole('button', { name: 'Print', exact: true })
  await expect(print).toBeVisible()
  await print.click()
  await expect(print).toBeHidden()
  expect(await page.evaluate(() => (window as unknown as { printCalls: number }).printCalls)).toBe(1)
})

test('Print hides in the Android and Mac apps, and shows in the Linux app', async ({ browser }) => {
  for (const [ua, platform, shown] of [
    ['Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36', 'Linux armv8l', false],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', false],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64', true],
  ] as const) {
    const page = await signIn(browser, `alice-${uid()}`)
    await page.addInitScript(
      ({ ua, platform }) => {
        Object.assign(window, { nicheNotesApp: { version: 1 } })
        Object.defineProperty(navigator, 'userAgent', { get: () => ua })
        Object.defineProperty(navigator, 'platform', { get: () => platform })
      },
      { ua, platform },
    )
    await page.reload()
    await newNote(page, 'Check')
    await page.getByRole('button', { name: 'More' }).click()
    await expect(page.getByRole('button', { name: 'Pin' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toHaveCount(shown ? 1 : 0)
  }
})

test('print media prints only the unclipped note in light colors', async ({ browser, browserName }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  const body = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join('\n')
  await newNote(page, 'Long note', body)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Dark' }).click()
  await page.getByRole('button', { name: 'Close' }).click()

  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('aside')).toBeHidden()
  await expect(page.locator('[data-toolbar]')).toBeHidden()
  await expect(page.getByRole('button', { name: 'More' })).toBeHidden()
  await expect(page.getByPlaceholder('Title')).toBeVisible()
  await expect(page.locator('.editor-body p', { hasText: /^Line 60$/ })).toBeVisible()

  const clipped = await page.locator('[data-body]').evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
  expect(clipped.scroll).toBe(clipped.client)

  const ink = await page.locator('.editor-body').evaluate((el) => getComputedStyle(el).color)
  expect(ink).toBe('rgb(17, 17, 17)')

  if (browserName === 'chromium') {
    for (const look of ['Organic', 'Retro 95']) {
      await page.emulateMedia({ media: 'screen' })
      await page.getByRole('button', { name: 'Settings' }).click()
      await page.getByRole('button', { name: look }).click()
      await page.getByRole('button', { name: 'Close' }).click()
      await page.emulateMedia({ media: null })
      const pdf = await page.pdf()
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
      expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    }
  }
})
