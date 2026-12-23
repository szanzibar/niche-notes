import { expect, type Browser, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/react'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { lineEnd, lineStart, newNote, row, settle, signIn, test, typeAtEnd, uid } from './helpers'

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const body = (page: Page) => page.locator('.editor-body')
const links = (page: Page) => body(page).locator('a')
const open = (page: Page) => page.getByTitle('Open link')
const address = (page: Page) => page.getByLabel('Link address')
const linkText = (page: Page) => page.getByLabel('Link text')
const card = (page: Page) => page.locator('[data-link-card]')

const RECIPE = 'https://kimchi.example/recipe'
const html = (head: string) => `<!doctype html><html><head>${head}</head><body></body></html>`
const PICTURE = `${RECIPE}.png`
// A small teal square.
let PNG: Buffer
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 200
    const paper = canvas.getContext('2d')!
    paper.fillStyle = 'teal'
    paper.fillRect(0, 0, 200, 200)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  PNG = Buffer.from(base64, 'base64')
  await page.close()
})
const pages = (): Record<string, string | Buffer> => ({
  [RECIPE]: html(
    `<title>ignored</title><meta property="og:title" content="Napa   kimchi for Monday"><meta property="og:description" content="Salt, wait, rinse."><meta property="og:image" content="/recipe.png">`,
  ),
  [PICTURE]: PNG,
})
const TITLE = 'Napa kimchi for Monday'

// Stands in for the server's page reader. `gate` holds every answer back until it resolves.
async function web(page: Page, served = pages(), gate?: Promise<void>) {
  await page.route('**/api/page?**', async (route) => {
    const url = new URL(route.request().url()).searchParams.get('url')!
    await gate
    const found = served[url]
    if (found === undefined) return route.fulfill({ status: 422 })
    await route.fulfill({
      body: found,
      headers: {
        'content-type': 'application/octet-stream',
        'x-page-type': typeof found === 'string' ? 'text/html; charset=utf-8' : 'image/png',
        'x-page-url': url,
      },
    })
  })
}

async function start(browser: Browser, title: string, text = '') {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await web(page)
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

test('an address the form inserts alone is its own text and gets a card', async ({ browser }) => {
  const page = await start(browser, 'Bare')
  await tool(page, 'Link').click()
  await address(page).fill(RECIPE)
  await page.keyboard.press('Enter')
  await expect(links(page)).toHaveText(TITLE)
  await expect(links(page)).toHaveAttribute('href', RECIPE)
  await expect(card(page)).toHaveCount(1)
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
  await paste(page, RECIPE)
  await expect(links(page)).toHaveText(TITLE)
  await page.keyboard.press('Enter')
  await page.keyboard.type('https://a.example/2026-12-31 ')
  await page.keyboard.press('Enter')
  await expect(body(page).locator('.due-chip')).toHaveCount(0)
  await expect(links(page).first()).toHaveText(TITLE)
})

test('a pasted link to one of our notes takes its title', async ({ browser }) => {
  const page = await start(browser, 'Target', 'alpha')
  const target = page.url()
  await newNote(page, 'Source')
  await page.keyboard.press('Enter')
  await paste(page, target)
  await expect(links(page)).toHaveText('Target')
  await expect(links(page)).toHaveAttribute('href', target)
  await expect(card(page)).toHaveCount(0)
})

test('a pasted address gets a card and the page’s name, and Undo brings the address back', async ({ browser }) => {
  const page = await start(browser, 'Paste')
  await paste(page, RECIPE)
  await expect(links(page)).toHaveText(TITLE)
  await expect(card(page)).toContainText('kimchi.example')
  // The line reads as the title, so the card says what the page is about.
  await expect(card(page).locator('a')).toContainText('Salt, wait, rinse.')
  await expect(card(page)).not.toContainText('Napa')
  await expect(card(page).locator('img')).toBeVisible()
  await expect(card(page).locator('a')).toHaveAttribute('href', RECIPE)

  const [line, box] = [(await links(page).boundingBox())!, (await card(page).boundingBox())!]
  expect(box.y).toBeGreaterThanOrEqual(line.y + line.height - 2)

  await tool(page, 'Undo').click()
  await expect(links(page)).toHaveText(RECIPE)
  await expect(card(page).locator('a')).toContainText(TITLE)

  // The box covers none of the card: below it on the first line, above the link anywhere else.
  const clear = () =>
    expect
      .poll(async () => {
        const [box, below] = [(await open(page).boundingBox())!, (await card(page).boundingBox())!]
        return box.y >= below.y + below.height || box.y + box.height <= below.y
      })
      .toBe(true)
  await links(page).click()
  await expect(open(page)).toBeVisible()
  await clear()
  await step(page, lineStart)
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
  await links(page).click()
  await clear()
  await expect.poll(async () => (await open(page).boundingBox())!.y).toBeLessThan((await links(page).boundingBox())!.y)

  await tool(page, 'Remove preview').click()
  await expect(card(page)).toHaveCount(0)
  await links(page).click()
  await tool(page, 'Show preview').click()
  await expect(card(page)).toHaveCount(1)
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

test('a site that turns us away gets a card with its name, its icon and the words in the address', async ({ browser }) => {
  const page = await start(browser, 'Bots')
  await web(page, {
    'https://www.amazon.de/dp/1': html('<title>Amazon.de</title>'),
    'https://www.etsy.com/favicon.ico': PNG,
  })
  await paste(page, 'https://www.etsy.com/listing/123/blue-kimchi-jar?ref=1')
  await expect(links(page)).toHaveText('Blue kimchi jar')
  await expect(links(page)).toHaveAttribute('href', 'https://www.etsy.com/listing/123/blue-kimchi-jar?ref=1')
  // The line already says the words.
  await expect(card(page)).toHaveText('etsy.com')
  await expect(card(page).locator('img')).toBeVisible()

  // An address without words stays as pasted.
  await step(page, lineEnd)
  await page.keyboard.press('Enter')
  await paste(page, 'https://www.amazon.de/dp/1')
  await expect(card(page)).toHaveCount(2)
  await expect(card(page).last()).toHaveText('amazon.de')
  await expect(links(page).last()).toHaveText('https://www.amazon.de/dp/1')
})

test('offline, a link stays as pasted and can get its card later', async ({ browser }) => {
  const page = await start(browser, 'Offline')
  await page.route('**/api/page?**', (route) => route.abort())
  const tried = page.waitForRequest('**/api/page?**')
  await paste(page, RECIPE)
  await tried
  await links(page).click()
  await tool(page, 'Show preview').click()
  await expect(page.getByText('No preview.')).toBeVisible()
  await expect(links(page)).toHaveText(RECIPE)
  await page.unroute('**/api/page?**')
  await web(page)
  await tool(page, 'Show preview').click()
  await expect(card(page)).toHaveCount(1)
})

for (const list of [true, false]) {
  test(`paste, Enter at once, and typing goes on as the card arrives, in a ${list ? 'task' : 'paragraph'}`, async ({
    browser,
  }) => {
    const page = await start(browser, 'Race')
    let answer = () => {}
    await web(page, pages(), new Promise<void>((resolve) => (answer = resolve)))
    if (list) await tool(page, 'Task list').click()
    await paste(page, RECIPE)
    await page.keyboard.press('Enter')
    await page.keyboard.type('rice')
    answer()
    await expect(card(page)).toHaveCount(1)
    await expect(links(page)).toHaveText(TITLE)
    await page.keyboard.type(' and nori')
    await page.keyboard.press('Enter')
    await page.keyboard.type('tofu')
    const lines = body(page).locator('p').filter({ hasText: /./ })
    await expect(lines).toHaveText([TITLE, 'rice and nori', 'tofu'])
    await expect(links(page)).toHaveAttribute('href', RECIPE)
  })
}

// A keyboard's paste button, like Gboard's, puts the whole address in as one insertion, with no paste event.
for (const list of [true, false]) {
  test(`an address the keyboard inserts whole is a link with a card at once, in a ${list ? 'task' : 'paragraph'}`, async ({
    browser,
  }) => {
    const page = await start(browser, 'Chip')
    let answer = () => {}
    await web(page, pages(), new Promise<void>((resolve) => (answer = resolve)))
    if (list) await tool(page, 'Task list').click()
    await page.keyboard.insertText(RECIPE)
    await expect(links(page)).toHaveAttribute('href', RECIPE)
    await page.keyboard.press('Enter')
    await page.keyboard.type('rice')
    answer()
    await expect(card(page)).toHaveCount(1)
    await expect(links(page)).toHaveText(TITLE)
    await page.keyboard.type(' and nori')
    await expect(body(page).locator('p').filter({ hasText: /./ })).toHaveText([TITLE, 'rice and nori'])

    // A space typed right after one stays out of the link.
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('https://a.example/one')
    await page.keyboard.type(' more')
    await expect(links(page).last()).toHaveText('https://a.example/one')
    await tool(page, 'Undo').click()
  })
}

test('changing only the address of a link that reads as it changes the text too', async ({ browser }) => {
  const page = await start(browser, 'Readdress')
  await page.keyboard.type('https://a.example/one ')
  await step(page, 'ArrowLeft', 2)
  await tool(page, 'Link').click()
  await address(page).fill(RECIPE)
  await page.keyboard.press('Enter')
  await expect(links(page)).toHaveText(TITLE)
  await expect(links(page)).toHaveAttribute('href', RECIPE)
  await expect(card(page)).toHaveCount(1)

  // A link with its own text keeps it.
  await tool(page, 'Link').click()
  await address(page).fill('tiptap.dev')
  await page.keyboard.press('Enter')
  await expect(links(page)).toHaveText(TITLE)
  await expect(links(page)).toHaveAttribute('href', 'https://tiptap.dev')
})

test('selecting all of a note that is only a carded link raises no error', async ({ browser }) => {
  const page = await start(browser, 'All')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await paste(page, RECIPE)
  await expect(card(page)).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+a')
  await expect(tool(page, 'Link')).toHaveClass(/bg-accent/)
  await settle(page)
  expect(errors).toEqual([])
})

test('others with the note see the card, and a read-only guest can’t remove it', async ({ browser }) => {
  const name = `alice-${uid()}`
  const alice = await signIn(browser, name)
  await web(alice)
  await newNote(alice, 'Shared')
  await alice.keyboard.press('Enter')
  await paste(alice, RECIPE)
  await expect(card(alice)).toHaveCount(1)

  const second = await signIn(browser, name)
  await row(second, 'Shared').click()
  await expect(card(second)).toContainText('kimchi.example')
  await expect(card(second).locator('img')).toBeVisible()

  const note = alice.url().split('/n/')[1]
  await alice.getByRole('button', { name: 'Share', exact: true }).click()
  await alice.getByRole('button', { name: 'New read link' }).click()
  await expect.poll(async () => (await (await alice.request.get(`/api/docs/${note}/links`)).json()).links.length).toBe(1)
  const { links: shared } = await (await alice.request.get(`/api/docs/${note}/links`)).json()
  const guest = await (await browser.newContext()).newPage()
  await guest.goto(`/s/${shared[0].token}`)
  await expect(card(guest)).toContainText('kimchi.example')
  await expect(tool(guest, 'Remove preview')).toHaveCount(0)
})

test('folded and hidden lines leave no card behind, and a task’s photo sits above its card', async ({ browser }) => {
  const page = await start(browser, 'Lists')
  await tool(page, 'Task list').click()
  await page.keyboard.insertText('Dinner')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await paste(page, RECIPE)
  await expect(card(page)).toHaveCount(1)

  const chooser = page.waitForEvent('filechooser')
  await tool(page, 'Photo').click()
  if (await page.getByRole('button', { name: 'Choose photo' }).isVisible()) await tool(page, 'Choose photo').click()
  await (await chooser).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG })
  const photo = body(page).locator('.task-photo')
  await expect(photo).toBeVisible()
  await expect
    .poll(async () => {
      const [picture, below] = [(await photo.boundingBox())!, (await card(page).boundingBox())!]
      return below.y - (picture.y + picture.height)
    })
    .toBeGreaterThanOrEqual(0)
  const text = (await links(page).boundingBox())!
  expect((await photo.boundingBox())!.y).toBeGreaterThanOrEqual(text.y + text.height - 2)

  const chevron = body(page).locator('li', { hasText: 'Dinner' }).first().locator('.line-fold').first()
  await chevron.click()
  await expect(card(page)).toHaveCount(0)
  await chevron.click()
  await expect(card(page)).toHaveCount(1)

  await body(page).getByRole('checkbox').nth(1).click()
  await expect(card(page)).toHaveClass(/opacity-50/)
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0, { timeout: 10_000 })
})

test('a trashed note still shows its cards, with nothing to remove them', async ({ browser }) => {
  const page = await start(browser, 'Trashed')
  await paste(page, RECIPE)
  await expect(card(page)).toHaveCount(1)
  const url = page.url()
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await page.goto(url)
  await expect(page.getByRole('button', { name: 'Restore' }).first()).toBeVisible()
  await expect(card(page)).toContainText('kimchi.example')
  await expect(tool(page, 'Remove preview')).toHaveCount(0)
  await typeAtEnd(page, 'x')
  await expect(links(page)).toHaveText(TITLE)
})

test('leaving a note with cards and coming back draws them again, without an error', async ({ browser }) => {
  const page = await start(browser, 'Leaving')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await paste(page, RECIPE)
  await expect(card(page)).toHaveCount(1)
  await newNote(page, 'Elsewhere')
  await expect(card(page)).toHaveCount(0)
  await row(page, 'Leaving').click()
  await expect(card(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await expect(card(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(card(page)).toHaveCount(1)
  expect(errors).toEqual([])
})

test('the box covers no card under a first line that wraps', async ({ browser }) => {
  const page = await start(browser, 'Wrapped')
  await page.setViewportSize({ width: 390, height: 844 })
  const long = 'A very long title about salting, waiting, rinsing and packing a whole winter of napa cabbage'
  await web(page, { [RECIPE]: html(`<title>${long}</title>`) })
  await paste(page, RECIPE)
  await expect(card(page)).toHaveCount(1)
  await links(page).click({ position: { x: 20, y: 8 } })
  await expect(open(page)).toBeVisible()
  await expect
    .poll(async () => (await open(page).boundingBox())!.y - (await card(page).boundingBox())!.y - (await card(page).boundingBox())!.height)
    .toBeGreaterThanOrEqual(0)
})

test('links on one line get cards side by side, which wrap on a narrow note', async ({ browser }) => {
  const page = await start(browser, 'Several')
  await page.setViewportSize({ width: 1100, height: 800 })
  const addresses = ['one', 'two', 'three'].map((name) => `https://${name}.example/`)
  await web(page, Object.fromEntries(addresses.map((address, i) => [address, html(`<title>Shop number ${i + 1}</title>`)])))
  await tool(page, 'Task list').click()
  for (const address of [...addresses, addresses[0]]) {
    await paste(page, address)
    await page.keyboard.type(' ')
  }
  await page.keyboard.press('Enter')
  await page.keyboard.type('after')
  // The same address twice on a line has one card.
  await expect(card(page)).toHaveCount(3)
  const boxes = () => Promise.all([0, 1, 2].map(async (i) => (await card(page).nth(i).boundingBox())!))
  // Every card sits between the line's text and the next line.
  const clear = async () => {
    const all = await boxes()
    const text = (await links(page).last().boundingBox())!
    const after = (await body(page).locator('li', { hasText: 'after' }).boundingBox())!
    expect(Math.min(...all.map((box) => box.y))).toBeGreaterThanOrEqual(text.y + text.height - 2)
    expect(Math.max(...all.map((box) => box.y + box.height))).toBeLessThanOrEqual(after.y)
    return all
  }
  let [a, b, c] = await clear()
  expect(b.y).toBe(a.y)
  expect(b.x).toBeGreaterThan(a.x + a.width)
  expect(c.x).toBe(a.x)
  expect(c.y).toBeGreaterThan(a.y + a.height)

  // A task's photo sits between its text and its cards.
  await links(page).first().click()
  const chooser = page.waitForEvent('filechooser')
  await tool(page, 'Photo').click()
  await (await chooser).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG })
  const photo = body(page).locator('.task-photo')
  await expect(photo).toBeVisible()
  ;[a] = await clear()
  const picture = (await photo.boundingBox())!
  const text = (await links(page).last().boundingBox())!
  expect(picture.y).toBeGreaterThanOrEqual(text.y + text.height - 2)
  expect(picture.y + picture.height).toBeLessThanOrEqual(a.y)

  await page.setViewportSize({ width: 1700, height: 800 })
  ;[a, b, c] = await clear()
  expect([b.y, c.y]).toEqual([a.y, a.y])

  await page.setViewportSize({ width: 390, height: 844 })
  ;[a, b, c] = await clear()
  expect([b.x, c.x]).toEqual([a.x, a.x])
  expect(c.y).toBeGreaterThan(b.y)
  expect(b.y).toBeGreaterThan(a.y)

  await tool(page, 'Remove preview').first().click()
  await expect(card(page)).toHaveCount(2)
  await expect(card(page).first()).toContainText('two.example')
})

test('links an AI agent adds get their cards once someone has the note open, and a removed one stays away', async ({
  browser,
}) => {
  const page = await start(browser, 'Agent', '# Shops')
  await web(page, { ...pages(), 'https://b.example/': html('<title>Bakery</title>'), 'https://c.example/': html('<title>Cafe</title>') })
  const note = page.url().split('/n/')[1]
  const token = crypto.randomUUID()
  // The server knows the note once it has synced.
  await expect.poll(async () => (await page.request.post(`/api/docs/${note}/links`, { data: { token, read_only: false } })).ok()).toBe(true)
  const folder = test.info().outputPath()
  mkdirSync(folder, { recursive: true })
  const agent = (...args: string[]) =>
    execFileSync('node', [resolve('scripts/note.mjs'), `${test.info().project.use.baseURL}/s/${token}`, ...args], {
      cwd: folder,
      encoding: 'utf8',
    })

  // Added while nobody has the note open.
  await newNote(page, 'Elsewhere')
  agent('add', `[Kimchi](${RECIPE}) and https://b.example/`)
  await row(page, 'Agent').click()
  await expect(card(page)).toHaveCount(2)
  await expect(links(page)).toHaveText(['Kimchi', 'https://b.example/'])
  await expect(card(page).first()).toContainText(TITLE)

  // Added while it is open.
  agent('bullet', 'Shops', 'Try https://c.example/')
  await expect(card(page)).toHaveCount(3)
  agent('rewrite', 'Try', `Try [this](${RECIPE})`)
  await expect(body(page).locator('li a')).toHaveAttribute('href', RECIPE)
  await expect(card(page).first()).toContainText(TITLE)

  // Ticking a plain line keeps its links.
  agent('check', 'Kimchi')
  await expect(body(page).locator('li[data-checked=true] a')).toHaveText(['Kimchi', 'https://b.example/'])

  await tool(page, 'Remove preview').first().click()
  await expect(card(page)).toHaveCount(1)
  await row(page, 'Elsewhere').click()
  await row(page, 'Agent').click()
  await expect(card(page)).toHaveCount(1)
  await settle(page)
  await expect(card(page)).toContainText('Bakery')
})

// Writes straight into the note's `previews`, as another editor's own program can.
const writePreviews = (page: Page, previews: Record<string, unknown>) =>
  body(page).evaluate((el, previews) => {
    const { extensions } = (el as HTMLElement & { editor: Editor }).editor.extensionManager
    const note = extensions.find((e) => e.name === 'collaboration')!.options.document
    note.transact(() => Object.entries(previews).forEach(([href, preview]) => note.getMap('previews').set(href, preview)))
  }, previews)

test('an open note reads only so many of the addresses its editors ask for', async ({ browser }) => {
  const page = await start(browser, 'Flood')
  let asked = 0
  await page.route('**/api/page?**', (route) => {
    const url = new URL(new URL(route.request().url()).searchParams.get('url')!)
    if (url.pathname === '/') asked++
    return route.fulfill({ status: 422 })
  })
  await writePreviews(page, Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`https://s${i}.example/`, null])))
  await expect.poll(() => asked).toBe(20)
  await page.waitForTimeout(500)
  expect(asked).toBe(20)
})

test('a preview that makes no sense draws no card, and the note stays', async ({ browser }) => {
  const page = await start(browser, 'Nonsense')
  await paste(page, RECIPE)
  await expect(card(page)).toHaveCount(1)
  for (const nonsense of [{ title: { a: 1 }, site: 'a' }, { title: 'T', site: 'a', image: 5 }, 5]) {
    await writePreviews(page, { [RECIPE]: nonsense })
    await expect(card(page)).toHaveCount(0)
    await expect(links(page)).toHaveText(TITLE)
  }
})
