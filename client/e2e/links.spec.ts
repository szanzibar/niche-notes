import { expect, type Browser, type Page } from '@playwright/test'
import { lineEnd, lineStart, newNote, row, settle, signIn, test, uid } from './helpers'

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const body = (page: Page) => page.locator('.editor-body')
const links = (page: Page) => body(page).locator('a')
const open = (page: Page) => page.getByTitle('Open link')
const address = (page: Page) => page.getByLabel('Link address')
const linkText = (page: Page) => page.getByLabel('Link text')

async function start(browser: Browser, title: string, text = '') {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await newNote(page, title, text)
  if (!text) await page.keyboard.press('Enter')
  await expect(body(page)).toBeFocused()
  return page
}

const paste = (page: Page, text: string) =>
  body(page).evaluate((el, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, text)

const step = async (page: Page, key: string, times = 1) => {
  for (let i = 0; i < times; i++) await page.keyboard.press(key)
  await settle(page)
}

test('the Link form has a text and an address, and keeps a text’s other marks', async ({ browser }) => {
  const page = await start(browser, 'Form')
  await tool(page, 'Link').click()
  await linkText(page).fill('the docs')
  await address(page).fill('tiptap.dev')
  await page.keyboard.press('Enter')
  await expect(links(page)).toHaveText('the docs')
  await expect(links(page)).toHaveAttribute('href', 'https://tiptap.dev')

  // ProseMirror undoes a move to the note's start just after the editor gets focus back.
  await page.waitForTimeout(250)
  await step(page, lineStart)
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowRight')
  await settle(page)
  await tool(page, 'Bold').click()
  await expect(body(page).locator('strong')).toHaveText('the docs')
  await step(page, 'ArrowLeft')
  await step(page, 'ArrowRight', 2)
  await tool(page, 'Link').click()
  await expect(linkText(page)).toHaveValue('the docs')
  await expect(address(page)).toHaveValue('https://tiptap.dev')
  await address(page).fill('https://prosemirror.net')
  await tool(page, 'Apply link').click()
  await expect(links(page)).toHaveAttribute('href', 'https://prosemirror.net')
  await expect(body(page).locator('strong')).toHaveText('the docs')

  await tool(page, 'Link').click()
  await linkText(page).fill('manual')
  await page.keyboard.press('Enter')
  await expect(body(page).locator('strong')).toHaveText('manual')
  await expect(links(page)).toHaveText('manual')

  // Selected text outside a link only needs an address.
  await step(page, lineEnd)
  await page.keyboard.type(' more')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft')
  await tool(page, 'Link').click()
  await expect(address(page)).toBeVisible()
  await expect(linkText(page)).toHaveCount(0)
})

test('a link that reads as its address follows the text once the cursor leaves, and the box is never behind', async ({
  browser,
}) => {
  const page = await start(browser, 'Follow')
  await page.keyboard.type('https://a.example/one ')
  await expect(links(page)).toHaveAttribute('href', 'https://a.example/one')

  await step(page, 'ArrowLeft')
  await step(page, 'Backspace', 3)
  await page.keyboard.type('two,')
  await step(page, 'ArrowLeft', 2)
  // The box has the new address while the link still has the old one.
  await expect(open(page)).toHaveAttribute('href', 'https://a.example/two')
  await expect(links(page)).toHaveAttribute('href', 'https://a.example/one')
  await step(page, lineEnd)
  await page.keyboard.press('Enter')
  await expect(links(page)).toHaveAttribute('href', 'https://a.example/two')

  // Words in place of the address keep it.
  await step(page, 'ArrowUp')
  await step(page, lineStart)
  await step(page, 'ArrowRight')
  for (let i = 1; i < 'https://a.example/two,'.length; i++) await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.type('lick')
  await step(page, 'ArrowDown')
  await expect(links(page)).toHaveText('hlick')
  await expect(links(page)).toHaveAttribute('href', 'https://a.example/two')

  // A link whose text already differed is left alone, even when the text becomes an address.
  await step(page, lineStart)
  await tool(page, 'Link').click()
  await linkText(page).fill('https://b.example')
  await address(page).fill('https://c.example')
  await page.keyboard.press('Enter')
  await step(page, lineEnd)
  await page.keyboard.type('/x ')
  await expect(links(page).last()).toHaveText('https://b.example/x')
  await expect(links(page).last()).toHaveAttribute('href', 'https://c.example')
})

test('an address backed down and retyped as a name keeps going where it did', async ({ browser }) => {
  const page = await start(browser, 'Name')
  await page.keyboard.type('https://a.example/one ')
  await step(page, 'ArrowLeft')
  await step(page, 'Backspace', 'ttps://a.example/one'.length)
  await page.keyboard.type('ere')
  await step(page, 'ArrowRight')
  await page.keyboard.type('done')
  await expect(links(page)).toHaveText('here')
  await expect(links(page)).toHaveAttribute('href', 'https://a.example/one')
})

test('a note closed with the cursor still in an edited address keeps the new one', async ({ browser }) => {
  const page = await start(browser, 'Closing')
  await page.keyboard.type('https://a.example/one ')
  await step(page, 'ArrowLeft')
  await page.keyboard.type('s')
  await newNote(page, 'Other')
  await row(page, 'Closing').click()
  await expect(links(page)).toHaveAttribute('href', 'https://a.example/ones')
})

test('a link’s text never becomes a task’s date', async ({ browser }) => {
  const page = await start(browser, 'Dates')
  await tool(page, 'Task list').click()
  await tool(page, 'Link').click()
  await linkText(page).fill('Monday')
  await address(page).fill('tiptap.dev')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('https://a.example/2026-12-31 ')
  await page.keyboard.press('Enter')
  await expect(body(page).locator('.due-chip')).toHaveCount(0)
  await expect(links(page).first()).toHaveText('Monday')
})

test('a pasted link to one of our notes takes its title', async ({ browser }) => {
  const page = await start(browser, 'Target', 'alpha')
  const target = page.url()
  await newNote(page, 'Source')
  await page.keyboard.press('Enter')
  await paste(page, target)
  await expect(links(page)).toHaveText('Target')
  await expect(links(page)).toHaveAttribute('href', target)
})

test('Copy link copies the address and Edit link opens the form', async ({ browser }) => {
  test.skip(test.info().project.use.browserName === 'webkit', 'reads the clipboard')
  const page = await start(browser, 'Box')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await tool(page, 'Link').click()
  await linkText(page).fill('docs')
  await address(page).fill('tiptap.dev')
  await page.keyboard.press('Enter')
  await step(page, 'ArrowLeft')
  await tool(page, 'Copy link').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://tiptap.dev')
  await tool(page, 'Edit link').click()
  await expect(open(page)).toBeHidden()
  await expect(linkText(page)).toHaveValue('docs')
  await expect(address(page)).toHaveValue('https://tiptap.dev')
})
