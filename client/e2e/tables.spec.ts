import { expect, type Page } from '@playwright/test'
import { lineEnd, newNote, row, settle, signIn, test, uid } from './helpers'

const cells = (page: Page) =>
  page
    .locator('.editor-body table tr')
    .evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.textContent)))

test('on a phone, Return fills a table cell by cell, adds a row at the end, and leaves on an empty row', async ({
  browser,
}) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  const name = `alice-${uid()}`
  await page.goto(`/auth/login?as=${name}`)
  await newNote(page, 'Espresso log')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add row' })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Task list' })).toBeDisabled()

  for (const text of ['Date', 'Dose', 'Yield', 'Mon', '18g', '36g', 'Tue', '18g', '40g']) {
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.press('Enter')
  await page.keyboard.type('Tasty')
  expect(await cells(page)).toEqual([
    ['Date', 'Dose', 'Yield'],
    ['Mon', '18g', '36g'],
    ['Tue', '18g', '40g'],
  ])
  await expect(page.locator('.editor-body .tableWrapper + p')).toHaveText('Tasty')
  await expect(page.getByRole('button', { name: 'Add row' })).toHaveCount(0)

  // Back in the table, its tools scroll into view from the start of the bar.
  await page.getByRole('button', { name: 'Task list' }).locator('xpath=../..').evaluate((bar) => (bar.scrollLeft = 0))
  await page.locator('.editor-body td').filter({ hasText: '40g' }).click()
  await expect(page.getByRole('button', { name: 'Add row' })).toBeInViewport()
})

test('the table tools add and delete rows and columns, and another device sees the table', async ({ browser }) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await newNote(page, 'Grind chart')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await page.keyboard.type('Beans')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Grind')

  // Each tool acts at the cursor: here the second column of the first row.
  await page.getByRole('button', { name: 'Add column' }).click()
  await page.getByRole('button', { name: 'Add row' }).click()
  expect(await cells(page)).toEqual([
    ['Beans', 'Grind', '', ''],
    ['', '', '', ''],
    ['', '', '', ''],
  ])
  await page.getByRole('button', { name: 'Delete column' }).click()
  await page.getByRole('button', { name: 'Delete row' }).click()
  expect(await cells(page)).toEqual([
    ['', '', ''],
    ['', '', ''],
  ])
  await page.keyboard.type('Ethiopia')

  const other = await signIn(browser, name)
  await other.getByText('Grind chart').click()
  await expect(other.locator('.editor-body table')).toContainText('Ethiopia')

  await page.locator('.editor-body td').first().click()
  await page.getByRole('button', { name: 'Delete table' }).click()
  await expect(other.locator('.editor-body table')).toHaveCount(0)
})

test("Organic draws a table's lines in pen, and a table that fits doesn't scroll", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Organic', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await newNote(page, 'Swimming', 'Lengths')
  await page.getByRole('button', { name: 'Table', exact: true }).click()

  const wrapper = page.locator('.editor-body .tableWrapper')
  await expect(wrapper).toBeVisible()
  expect(await wrapper.locator('td').first().evaluate((el) => getComputedStyle(el, '::after').maskImage)).toContain('svg')
  expect(await wrapper.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0])
})

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const cell = (page: Page, row: number, column: number) => page.locator('.editor-body tr').nth(row).locator('td, th').nth(column)
const result = (page: Page, row: number, column: number) =>
  cell(page, row, column)
    .locator('p')
    .evaluate((p) => getComputedStyle(p, '::before').content.replace(/^"|"$/g, ''))

// A table with a header row, pasted the way a phone's clipboard brings it.
async function pasteTable(page: Page, rows: string[][]) {
  const markdown = [rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map((row) => `| ${row.join(' | ')} |`).join('\n')
  await page.locator('.editor-body').evaluate((el, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, markdown)
  await expect(page.locator('.editor-body tr')).toHaveCount(rows.length)
}

async function pick(page: Page, row: number, column: number, name: string) {
  await cell(page, row, column).click()
  await settle(page)
  await tool(page, 'Calculate').click()
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click()
}

test('a cell above the rows sums its column as rows are added, on every device and in an export', async ({ browser }) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await newNote(page, 'Charging log', 'Car')
  await pasteTable(page, [
    ['Date', 'kW'],
    ['Total', ''],
    ['Average', ''],
    ['26.12.26', '14'],
    ['28.12.26', '44'],
  ])
  await cell(page, 1, 1).click()
  await settle(page)
  await tool(page, 'Calculate').click()
  await expect(page.getByRole('button', { name: 'Sum 58' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Average 29' })).toBeVisible()
  await page.getByRole('button', { name: 'Sum 58' }).click()
  await expect(tool(page, 'Calculate')).toHaveAttribute('aria-pressed', 'true')
  expect(await result(page, 1, 1)).toBe('58')
  await pick(page, 2, 1, 'Average')
  expect(await result(page, 2, 1)).toBe('29')

  // Return at the end adds a row, and the results follow what is typed into it.
  await cell(page, 4, 1).click()
  await settle(page)
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Enter')
  await page.keyboard.type('30.12.26')
  await page.keyboard.press('Enter')
  await page.keyboard.type('10.5')
  expect(await result(page, 1, 1)).toBe('68.5')
  expect(await result(page, 2, 1)).toBe('22.83')

  const other = await signIn(browser, name)
  await row(other, 'Charging log').click()
  await expect.poll(() => result(other, 1, 1)).toBe('68.5')
  await cell(other, 3, 1).click()
  await settle(other)
  await other.keyboard.press(lineEnd)
  await other.keyboard.type('0')
  await expect.poll(() => result(page, 1, 1)).toBe('194.5')

  await tool(page, 'Settings').click()
  await tool(page, 'Export note').click()
  const picked = page.waitForEvent('download')
  await row(page, 'Charging log').click()
  const file = Buffer.concat(await (await (await picked).createReadStream()).toArray()).toString()
  expect(file).toMatch(/\| Total +\| 194\.5 +\|/)
})

test('a result goes away with Backspace or a second pick, Undo brings it back, and typed text shows in its place', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Costs', 'House')
  await pasteTable(page, [['What', 'Cost'], ['Paint', '€12.50'], ['Brush', '€7.50'], ['Total', '20']])

  // The cell's own number stays out of its result, which takes the unit the others share.
  await pick(page, 3, 1, 'Sum')
  expect(await result(page, 3, 1)).toBe('€20.00')
  await expect(cell(page, 3, 1)).toHaveText('')
  // Undo merges edits made within half a second of each other.
  await page.waitForTimeout(600)
  await page.keyboard.press('Backspace')
  expect(await result(page, 3, 1)).toBe('none')
  await tool(page, 'Undo').click()
  await expect.poll(() => result(page, 3, 1)).toBe('€20.00')

  await pick(page, 3, 1, 'Sum')
  expect(await result(page, 3, 1)).toBe('none')

  await pick(page, 3, 1, 'Sum')
  await page.keyboard.type('20')
  await expect(cell(page, 3, 1)).toHaveText('20')
  expect(await result(page, 3, 1)).toBe('none')
  for (const _ of '20') await page.keyboard.press('Backspace')
  expect(await result(page, 3, 1)).toBe('€20.00')

  // Return in a last row that holds only a result adds a row instead of removing it.
  await cell(page, 3, 0).click()
  await settle(page)
  await page.keyboard.press(lineEnd)
  for (const _ of 'Total') await page.keyboard.press('Backspace')
  await cell(page, 3, 1).click()
  await settle(page)
  await page.keyboard.press('Enter')
  await expect(page.locator('.editor-body tr')).toHaveCount(5)
  expect(await result(page, 3, 1)).toBe('€20.00')

  // A line break is text too, so Backspace takes it before the result.
  await cell(page, 3, 1).click()
  await settle(page)
  await page.keyboard.press('Shift+Enter')
  expect(await result(page, 3, 1)).toBe('none')
  await page.keyboard.press('Backspace')
  expect(await result(page, 3, 1)).toBe('€20.00')

  // Backspace over several selected cells takes their results along.
  await cell(page, 3, 1).click()
  await settle(page)
  await page.keyboard.press('Shift+ArrowUp')
  await expect(page.locator('.editor-body .selectedCell')).toHaveCount(2)
  await page.keyboard.press('Backspace')
  await expect(cell(page, 2, 1)).toHaveText('')
  expect(await result(page, 3, 1)).toBe('none')
})

for (const [locale, values, total] of [
  ['en-US', ['1,200', '14.532', '-0.032', '.5', '26.12.26', '10:30', 'soon'], '1,215.000'],
  ['de-DE', ['1.200', '14,532', '-0,032', ',5', '26.12.26', '10:30', 'bald'], '1.215,000'],
  ['en-US', ['14 kWh', '1.234,5 kWh', '1,000,000 kWh'], '1,001,248.5 kWh'],
  ['en-US', ['-€5', '€2'], '-€3'],
  ['en-US', ['3 eggs', '2 rolls'], '5'],
  ['en-US', [`0.${'1'.repeat(101)}`, '9'.repeat(309), '5'], '5'],
  ['en-US', ['soon'], '–'],
] as const) {
  test(`in ${locale}, ${values.join(' and ')} sum to ${total}`, async ({ browser }) => {
    const context = await browser.newContext({ locale })
    const page = await context.newPage()
    await page.goto(`/auth/login?as=alice-${uid()}`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByPlaceholder('Search notes')).toBeVisible()
    await newNote(page, 'Numbers', 'Numbers')
    await pasteTable(page, [['2026', 'Count'], ['x', 'Total'], ...values.map((value) => ['x', value])])
    await pick(page, 1, 1, 'Sum')
    expect(await result(page, 1, 1)).toBe(total)
  })
}
