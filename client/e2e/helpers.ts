import { test as base, expect, type Browser, type Locator, type Page } from '@playwright/test'

// Every window a test opens closes when it ends, since a suite's worth of open ones slows the tests after them.
// Its links never make the server read the real web. A test that wants a page routes its own.
export const test = base.extend<{ closeWindows: void }>({
  browser: [
    async ({ browser }, use) => {
      const open = browser.newContext.bind(browser)
      browser.newContext = async (options) => {
        const context = await open(options)
        await context.route('**/api/page?**', (route) => route.abort())
        return context
      }
      await use(browser)
    },
    { scope: 'worker' },
  ],
  closeWindows: [
    async ({ browser }, use) => {
      await use()
      await Promise.all(browser.contexts().map((context) => context.close()))
    },
    { auto: true },
  ],
})

// A flow of the phone alone: a finger, which Chrome DevTools drives here, or a widget. Safari's engine is in the
// suite for the Mac app, which has neither.
export const phoneOnly = () => test.skip(test.info().project.use.browserName === 'webkit', 'a flow of the phone alone')

// The words the page paints with a CSS highlight, such as the ones marked as a date.
export const highlighted = (page: Page, name: 'typed-words' | 'find-match' | 'find-current') =>
  expect.poll(() => page.evaluate((name) => [...(CSS.highlights.get(name) ?? [])].map((range) => range.toString()).join(''), name))
export const typedWords = (page: Page) => highlighted(page, 'typed-words')

export const uid = () => Math.random().toString(36).slice(2, 8)

// Home and End scroll the page on a Mac in Safari's engine, and ⌘ with an arrow moves the cursor in every engine there.
const mac = process.platform === 'darwin'
export const lineStart = mac ? 'Meta+ArrowLeft' : 'Home'
export const lineEnd = mac ? 'Meta+ArrowRight' : 'End'

// The dev login capitalizes the name the same way.
export const display = (name: string) => name[0].toUpperCase() + name.slice(1).toLowerCase()

// Each call is its own browser profile, so several people can be signed in at once.
export async function signIn(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage()
  await page.goto(`/auth/login?as=${name}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByPlaceholder('Search notes')).toBeVisible()
  return page
}

export async function newNote(page: Page, title: string, body?: string) {
  await page.getByRole('button', { name: 'New note', exact: true }).click()
  const titleInput = page.getByPlaceholder('Title')
  await expect(titleInput).toBeFocused()
  await titleInput.fill(title)
  if (body) {
    await page.keyboard.press('Enter')
    await expect(page.locator('.editor-body')).toBeFocused()
    // TipTap markdown input rules (e.g. "# ", "- ", "[] ") fire on keystrokes; plain text inserts in one step.
    const lines = body.split('\n')
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) await page.keyboard.press('Enter')
      if (!lines[i]) continue
      if (/^(#{1,6}|[>*-]|\d+\.|\[\])\s/.test(lines[i])) await page.keyboard.type(lines[i])
      else await page.keyboard.insertText(lines[i])
    }
  }
}

export const row = (page: Page, title: string) =>
  page.locator('aside').getByRole('button', { name: new RegExp(`^${title}(\\s|$)`) })

export async function shareWith(page: Page, name: string) {
  await page.getByRole('button', { name: /^Share$|^Shared with/ }).click()
  const person = page.getByRole('listitem').filter({ hasText: display(name) })
  const field = page.getByRole('searchbox', { name: 'Search people' })
  await field.or(person).first().waitFor()
  if (await field.isVisible()) await field.fill(display(name))
  await person.getByRole('button').click()
  await page.getByRole('button', { name: 'Close' }).click()
}

export async function typeAtEnd(page: Page, text: string) {
  await page.locator('.editor-body').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(text)
}

// `edge` picks the drop zone: the top or bottom 30% of a row means "next to it", the middle "inside".
// With `check`, looks at the tree while the note is still held over its landing place.
export async function drag(
  page: Page,
  source: Locator,
  target: Locator,
  edge: 'top' | 'middle' | 'bottom' = 'middle',
  check?: () => Promise<void>,
) {
  const from = (await source.boundingBox())!
  const to = (await target.boundingBox())!
  const y = edge === 'top' ? to.y + to.height * 0.12 : edge === 'bottom' ? to.y + to.height * 0.88 : to.y + to.height / 2
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 2 })
  await page.mouse.move(to.x + to.width / 2, y, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2 + 1, y, { steps: 1 })
  await check?.()
  await page.mouse.up()
  // dnd-kit swallows a click that lands within a few ms of the drop.
  await page.waitForTimeout(60)
}

export const rowTitles = (page: Page) =>
  page.locator('aside [aria-roledescription="draggable"] > span:first-child').allTextContents()

// Chromium tells ProseMirror of a click or a caret move on the next frame, so a key sent at once acts where the caret was.
export const settle = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

// Rows in the local update log, how many the server has not acknowledged yet, the catch-up cursor, and the titles the
// next launch starts with.
export const localRows = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ total: number; unsent: number; cursor: unknown; titles: unknown[] }>((resolve) => {
        const open = indexedDB.open('niche-notes')
        open.onsuccess = () => {
          const tx = open.result.transaction(['updates', 'kv', 'docs'])
          const all = tx.objectStore('updates').getAll()
          const cursor = tx.objectStore('kv').get('cursor')
          const docs = tx.objectStore('docs').getAll()
          tx.oncomplete = () => {
            const rows = all.result as { seq: number | null }[]
            resolve({
              total: rows.length,
              unsent: rows.filter((r) => r.seq == null).length,
              cursor: cursor.result?.value,
              titles: docs.result.map((doc: { meta?: { title?: string } }) => doc.meta?.title),
            })
          }
        }
      }),
  )
