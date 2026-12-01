import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { newNote, row, shareWith, signIn, test, uid } from './helpers'

const accent = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
const stripe = (page: Page, title: string) => row(page, title).locator('..').locator('span[style*="background"]')
const textColor = (el: Locator) => el.evaluate((node) => getComputedStyle(node).color)

async function pick(page: Page, color: string) {
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Color', exact: true }).click()
  await page.getByRole('button', { name: color, exact: true }).click()
  await page.keyboard.press('Escape')
}

const phone = async (browser: Browser, name: string) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto(`/auth/login?as=${name}`)
  await expect(page.getByPlaceholder('Search notes')).toBeVisible()
  return page
}

test('every note gets a color the app wears while it is open, and a picked color wins', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Garden')
  await newNote(page, 'Groceries')

  await expect(stripe(page, 'Garden')).toHaveCount(1)
  await expect(stripe(page, 'Groceries')).toHaveCount(1)
  const own = await stripe(page, 'Groceries').evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(page.locator('main > header')).toHaveCSS('background-color', own)

  // Settings has no global theme or color scheme picker.
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Color scheme', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Coral' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Close' }).click()

  // A bright color puts black text on its fill, and a strong color puts white.
  await pick(page, 'Yellow')
  await expect.poll(() => accent(page)).toBe('#FFD23F')
  await expect(page.locator('main > header')).toHaveCSS('color', 'rgb(17, 17, 17)')
  await pick(page, 'Coral')
  await expect.poll(() => accent(page)).toBe('#FF4F3B')
  await expect(page.locator('main > header')).toHaveCSS('color', 'rgb(255, 255, 255)')

  await pick(page, 'Lime')
  await expect.poll(() => accent(page)).toBe('#B5E853')
  await expect(stripe(page, 'Groceries')).toHaveCSS('background-color', 'rgb(181, 232, 83)')

  // Switching to another note wears that note's own color, and Automatic restores Groceries's id color.
  const garden = await stripe(page, 'Garden').evaluate((el) => getComputedStyle(el).backgroundColor)
  await row(page, 'Garden').click()
  await expect(page.locator('main > header')).toHaveCSS('background-color', garden)
  await row(page, 'Groceries').click()
  await pick(page, 'Automatic color')
  await expect(page.locator('main > header')).toHaveCSS('background-color', own)
})

test("a note's color is its viewer's own, so a shared note shows each person their colors", async ({ browser }) => {
  const name = `bob-${uid()}`
  const [alice] = await Promise.all([signIn(browser, `alice-${uid()}`), signIn(browser, name)])
  await newNote(alice, 'Party')
  await shareWith(alice, name)
  const auto = await accent(alice)
  const picked = auto === '#B5E853' ? { name: 'Blue', hex: '#2F6BFF' } : { name: 'Lime', hex: '#B5E853' }
  await pick(alice, picked.name)
  await expect.poll(() => accent(alice)).toBe(picked.hex)

  const bob = await signIn(browser, name)
  await row(bob, 'Party').click()
  await expect(bob.getByPlaceholder('Title')).toHaveValue('Party')
  expect(await accent(bob)).toBe(auto)
  await expect(stripe(bob, 'Party')).toHaveCount(1)
})

test('with no note open, the app wears the last note opened on the device, or the top note, or coral when empty', async ({
  browser,
}) => {
  const name = `alice-${uid()}`
  const page = await phone(browser, name)
  await expect.poll(() => accent(page)).toBe('#FF4F3B')

  await newNote(page, 'Older')
  await pick(page, 'Yellow')
  await page.getByRole('button', { name: 'Back' }).click()
  await newNote(page, 'Newer')
  await pick(page, 'Sky')
  await page.getByRole('button', { name: 'Back' }).click()

  await row(page, 'Older').click()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect.poll(() => accent(page)).toBe('#FFD23F')

  const fresh = await phone(browser, name)
  await expect.poll(() => accent(fresh)).toBe('#6CC6FF')

  // Trashing the last opened note falls back to the next existing note instead of staying on the trashed one.
  await row(page, 'Older').click()
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await expect.poll(() => accent(page)).toBe('#6CC6FF')
})

test('symbols on inactive notes wear their own color, while the active row keeps its text color', async ({ browser }) => {
  const bob = `bob-${uid()}`
  const [alice] = await Promise.all([signIn(browser, `alice-${uid()}`), signIn(browser, bob)])

  const make = async (title: string, color: string) => {
    await newNote(alice, title)
    await pick(alice, color)
    await shareWith(alice, bob)
    await alice.getByRole('button', { name: 'More' }).click()
    await alice.getByRole('button', { name: 'Pin', exact: true }).click()
    await row(alice, title).locator('..').getByRole('button', { name: 'New note inside' }).click()
    await expect(alice.getByPlaceholder('Title')).toBeFocused()
    await alice.getByPlaceholder('Title').fill(`Child ${title}`)
  }

  await make('First', 'Blue')
  await make('Second', 'Yellow')
  await make('Third', 'Green')
  await row(alice, 'Third').click()

  const symbols = (title: string) => {
    const line = row(alice, title).locator('..')
    return {
      grip: line.locator('> span[aria-hidden]'),
      chevron: line.getByRole('button', { name: 'Collapse' }),
      pin: row(alice, title).locator('svg').first(),
      share: row(alice, title).getByRole('img', { name: 'Shared' }),
      plus: line.getByRole('button', { name: 'New note inside' }),
    }
  }

  const colors = async (title: string) => {
    const s = symbols(title)
    const [grip, chevron, pin, share, plus] = await Promise.all([
      textColor(s.grip),
      textColor(s.chevron),
      textColor(s.pin),
      textColor(s.share),
      textColor(s.plus),
    ])
    return { grip, chevron, pin, share, plus }
  }

  const first = await colors('First')
  const second = await colors('Second')
  const third = await colors('Third')

  // Inactive rows color all of their symbols in their own note's ink, not the active note's or plain ink.
  expect(new Set(Object.values(first)).size).toBe(1)
  expect(new Set(Object.values(second)).size).toBe(1)
  expect(first.pin).not.toBe(second.pin)
  expect(first.pin).not.toBe('rgb(17, 17, 17)')
  expect(first.pin).not.toBe('rgb(255, 255, 255)')
  expect(second.pin).not.toBe('rgb(17, 17, 17)')
  expect(second.pin).not.toBe('rgb(255, 255, 255)')

  // The active row (Green, white on-accent) keeps its symbols legible on the filled accent.
  expect([third.chevron, third.pin, third.share, third.plus]).toEqual([
    'rgb(255, 255, 255)',
    'rgb(255, 255, 255)',
    'rgb(255, 255, 255)',
    'rgb(255, 255, 255)',
  ])

  // Selecting Yellow switches its symbols to black on-accent and gives Green its own ink on all symbols.
  await row(alice, 'Second').click()
  await expect(row(alice, 'Second')).toHaveAttribute('aria-current', 'page')
  const activeSecond = await colors('Second')
  const inactiveThird = await colors('Third')
  expect([activeSecond.chevron, activeSecond.pin, activeSecond.share, activeSecond.plus]).toEqual([
    'rgb(17, 17, 17)',
    'rgb(17, 17, 17)',
    'rgb(17, 17, 17)',
    'rgb(17, 17, 17)',
  ])
  expect(new Set(Object.values(inactiveThird)).size).toBe(1)
  expect(inactiveThird.pin).not.toBe(first.pin)
  expect(inactiveThird.pin).not.toBe(second.pin)
})
