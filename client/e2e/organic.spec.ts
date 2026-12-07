import { expect, type Page } from '@playwright/test'
import { lineEnd, newNote, settle, signIn, test, uid } from './helpers'

async function chooseTheme(page: Page, name: string) {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
}

// A note whose lines are all tasks.
async function taskNote(page: Page, title: string, tasks: string[]) {
  await newNote(page, title)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Task list' }).click()
  for (const [i, task] of tasks.entries()) {
    await page.keyboard.insertText(task)
    if (i < tasks.length - 1) await page.keyboard.press('Enter')
  }
}

test("Recent, Trash and Due rows wear their own note color, not the open note's", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Alpha', ['Milk tomorrow'])
  await newNote(page, 'Beta')
  await newNote(page, 'Gamma')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await chooseTheme(page, 'Organic')

  const colors = (list: string) =>
    page.locator(`${list} [data-row]`).evaluateAll((rows) =>
      rows.map((r) => {
        const note = document.createElement('i')
        note.style.color = (r as HTMLElement).style.getPropertyValue('--note')
        return [note.style.color, (r.querySelector('[data-stripe]') as HTMLElement).style.backgroundColor]
      }),
    )
  const own = (pairs: string[][]) => pairs.length > 0 && pairs.every(([note, stripe]) => note !== '' && note === stripe)

  await page.getByRole('button', { name: 'Recent', exact: true }).click()
  await expect.poll(async () => own(await colors('[aria-label="Recent"]'))).toBe(true)
  await page.getByRole('button', { name: 'Recent', exact: true }).click()
  await page.getByRole('button', { name: /^Trash \(/ }).click()
  await expect.poll(async () => own(await colors('aside section:has([data-section-label])'))).toBe(true)
  await page.getByRole('button', { name: /^Trash \(/ }).click()
  await page.getByRole('button', { name: /^Due \(/ }).click()
  await expect.poll(async () => own(await colors('[aria-label="Tomorrow"]'))).toBe(true)
})

test("a nested note's row color starts at its indent", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Parent')
  await page.getByRole('button', { name: 'New note inside' }).click()
  await expect(page.getByPlaceholder('Title')).toBeFocused()
  await page.keyboard.type('Child')
  await chooseTheme(page, 'Organic')

  const left = (title: string) =>
    page.locator('[data-row][data-sk]', { hasText: title }).evaluate((row) => getComputedStyle(row, '::before').left)
  await expect.poll(() => left('Parent')).toBe('0px')
  await expect.poll(() => left('Child')).toBe('16px')
})

test("in dark, a row that isn't open keeps its color solid, since a see-through one goes grey over the page", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Garden')
  await newNote(page, 'Taxes')
  await chooseTheme(page, 'Organic')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()

  const fill = () =>
    page.locator('[data-row][data-sk]', { hasText: 'Garden' }).evaluate((row) => getComputedStyle(row, '::before').backgroundColor)
  await expect.poll(fill).toMatch(/^oklch\([^/]+\)$/)
})

test("the editor bar keeps no scrollbar under Organic's own scrollbars", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Bar', 'text')
  await chooseTheme(page, 'Organic')
  // Headless Chromium draws no scrollbars, so the style is what we can check.
  expect(await page.locator('[data-tools]').evaluate((row) => getComputedStyle(row).scrollbarWidth)).toBe('none')
})

test('a code block has no box around each of its lines, and inline code keeps its box', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Snippets', 'x')
  await chooseTheme(page, 'Organic')
  await page.evaluate(() =>
    (document.querySelector('.ProseMirror') as unknown as { editor: { commands: { setContent: (html: string) => void } } }).editor.commands.setContent(
      '<pre><code>oven: 180\ntime: 8 min</code></pre><p>Use <code>1 tsp</code> of it</p>',
    ),
  )
  const border = (selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el).borderTopWidth)
  expect(await border('.editor-body pre code')).toBe('0px')
  expect(await border('.editor-body p code')).not.toBe('0px')
})

test("a parent task's count sits right after its text on the same row", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Produce', 'Bananas'])
  await page.keyboard.press('Tab')
  const count = page.locator('.editor-body .line-meta > .task-count')
  await expect(count).toHaveAttribute('data-label', '0/1')

  await expect
    .poll(() =>
      page.evaluate(() => {
        const p = [...document.querySelectorAll('.editor-body li > div > p')].find((el) => el.textContent === 'Produce')!
        const range = document.createRange()
        range.selectNodeContents(p)
        const row = [...range.getClientRects()].at(-1)!
        const box = p.closest('li')!.querySelector(':scope > .line-meta > .task-count')!.getBoundingClientRect()
        return {
          rightOfText: box.left >= row.right && box.left - row.right <= 20,
          withinRow: box.top >= row.top && box.bottom <= row.bottom,
        }
      }),
    )
    .toEqual({ rightOfText: true, withinRow: true })
})

test("the caret on a parent task's line shows", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', [...Array(30).fill('Oat milk'), 'Produce and the big bag of groceries', 'Bananas'])
  await page.keyboard.press('Tab')
  await page.setViewportSize({ width: 412, height: 800 })
  const text = page.locator('.editor-body li > div > p').filter({ hasText: 'Produce' })
  await text.click()
  await page.keyboard.press(lineEnd)
  await settle(page)
  // The paragraph spans the line, so the caret is looked for at the end of its last row of text.
  const box = await text.evaluate((p) => {
    const words = document.createRange()
    words.selectNodeContents(p)
    return [...words.getClientRects()].at(-1)!.toJSON()
  })
  // A color nothing else on the page wears. The caret blinks, so one of a few shots holds it.
  await page.addStyleTag({ content: '.editor-body { caret-color: #ff00ff !important }' })
  await expect
    .poll(async () => {
      const shot = await page.screenshot({ caret: 'initial', clip: { x: box.x + box.width - 4, y: box.y, width: 10, height: box.height } })
      return page.evaluate(
        async (png) => {
          const img = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))]))
          const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')!
          ctx.drawImage(img, 0, 0)
          const px = ctx.getImageData(0, 0, img.width, img.height).data
          for (let i = 0; i < px.length; i += 4) if (Math.hypot(px[i] - 255, px[i + 1], px[i + 2] - 255) < 30) return true
          return false
        },
        shot.toString('base64'),
      )
    })
    .toBe(true)
})

test('the pressed search filter choice keeps its colors under the pointer and after a reopen', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await page.getByPlaceholder('Search notes').fill('milk')
  const filters = page.getByRole('button', { name: 'Search filters' })
  const include = page.getByRole('button', { name: 'Include checked tasks' })
  const colors = () => include.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])
  await filters.click()
  await include.click()
  await expect(include).toHaveAttribute('aria-pressed', 'true')
  const hovered = await colors()
  await filters.click()
  await expect(include).toBeHidden()
  await filters.click()
  expect(await colors()).toEqual(hovered)
  // No note is open, so the accent is coral.
  expect(hovered).toEqual(['rgb(255, 79, 59)', 'rgb(255, 255, 255)'])
})

test("checked lines' leaves sit on the strike at different places, none on some or a short line, and two on a long one", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  const lines = ['Oat milk and honey', 'Eggs from the farm', 'Bananas, pears, apples and plums from the stall', 'Bread from the baker', 'Tea']
  await taskNote(page, 'Groceries', lines)
  await chooseTheme(page, 'Organic')
  const boxes = page.locator('.editor-body [role=checkbox]')
  for (let i = 0; i < lines.length; i++) await boxes.nth(i).click()
  await expect(page.locator('.editor-body li[data-checked="true"]')).toHaveCount(lines.length)
  const leaves = () =>
    page.locator('.editor-body li > div > p').evaluateAll((ps) =>
      ps.map((p) => {
        const style = getComputedStyle(p)
        const sizes = style.backgroundSize.split(', ')
        return { at: style.backgroundPosition.split(', ')[0], shown: sizes.filter((size) => size !== '0px 0px').length }
      }),
    )
  await expect.poll(async () => (await leaves()).map((leaf) => leaf.shown)).toEqual([1, 1, 2, 0, 0])
  const [first, second] = await leaves()
  expect(first.at).not.toBe(second.at)
})

test('a checked line that wraps is struck under each row of its text alone', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Errands', ['Pick up the photo prints from the pharmacy counter and the good sponges with the scrubby side '.repeat(3)])
  await chooseTheme(page, 'Organic')
  await page.locator('.editor-body [role=checkbox]').click()
  const rows = await page.locator('.editor-body li > div > p').evaluate((p) => [...p.getClientRects()].map((row) => Math.round(row.width)))
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.at(-1)).toBeLessThan(rows[0])
})

test("the tree's buttons that are on sit in a circle of the note's color, like a chosen tool", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Old list')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await newNote(page, 'Groceries')
  await chooseTheme(page, 'Organic')
  const trash = page.getByRole('button', { name: 'Trash (1)' })
  const fill = () => trash.evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(await fill()).toBe('rgba(0, 0, 0, 0)')
  await trash.click()
  const tool = page.getByRole('button', { name: 'Task list' })
  await tool.click()
  await expect(tool).toHaveAttribute('aria-pressed', 'true')
  expect(await fill()).toBe(await tool.evaluate((el) => getComputedStyle(el).backgroundColor))
})

test("typing in Organic leaves the editor bar's hand-drawn icons in place, since drawing them again re-styles the page", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Milk'])
  await page.evaluate(() => {
    const w = window as { added?: number }
    w.added = 0
    new MutationObserver((records) => records.forEach((r) => (w.added! += r.addedNodes.length))).observe(document.querySelector('[data-toolbar]')!, { childList: true, subtree: true })
  })
  await page.keyboard.type(' and eggs')
  await expect(page.locator('.editor-body li p')).toHaveText('Milk and eggs')
  expect(await page.evaluate(() => (window as { added?: number }).added)).toBe(0)
})

test('wrapped links and links on checked tasks keep their wave on every row and follow light and dark', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Links', 'x')
  await chooseTheme(page, 'Organic')
  await page.evaluate(() =>
    (document.querySelector('.ProseMirror') as unknown as { editor: { commands: { setContent: (html: string) => void } } }).editor.commands.setContent(
      '<p>Read <a href="https://example.com">this long link that wraps across more than one line on a phone screen</a> today</p>' +
        '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Done <a href="https://example.com">a link inside a checked task that also wraps to a second line</a></p></li></ul>',
    ),
  )
  await page.setViewportSize({ width: 390, height: 800 })

  const inspect = () =>
    page.locator('.editor-body a').evaluateAll((links) =>
      links.map((a) => ({
        rows: a.getClientRects().length,
        bg: getComputedStyle(a).backgroundImage,
        after: getComputedStyle(a, '::after').content,
        pStrike: getComputedStyle(a.closest('p')!).textDecorationLine,
      })),
    )

  await expect.poll(async () => (await inspect()).every((l) => l.rows > 1 && l.bg.includes('data:image/svg+xml') && l.after === 'none')).toBe(true)
  const [plain, checked] = await inspect()
  expect(checked.pStrike).toContain('line-through')
  expect(plain.bg).toContain('%232257d6')
  expect(checked.bg).toContain('%232257d6')

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect.poll(async () => (await inspect()).every((l) => l.bg.includes('%239db8ff'))).toBe(true)
})

test("Organic's note header matches the tree header's height and never scrolls off the top when the keyboard opens", async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  const lines = Array.from({ length: 24 }, (_, i) => `Task ${i + 1}`)
  await taskNote(page, 'Long list', lines)

  for (const density of ['compact', 'default', 'large']) {
    await page.evaluate((d) => document.documentElement.setAttribute('data-density', d), density)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const tree = document.querySelector('aside > header')!
          const note = document.querySelector('.note-header')!
          const before = getComputedStyle(note, '::before')
          return {
            diff: tree.getBoundingClientRect().bottom - note.getBoundingClientRect().bottom,
            bottomInset: parseFloat(before.bottom),
            mainScroll: document.querySelector('main')!.scrollTop,
          }
        }),
      )
      .toEqual({ diff: 0, bottomInset: 1, mainScroll: 0 })
  }

  // Nothing can scroll the note's pane, so the keyboard opening never pushes its header off the top.
  await page.evaluate(() => document.documentElement.setAttribute('data-density', 'default'))
  await page.setViewportSize({ width: 412, height: 915 })
  await page.getByRole('button', { name: 'Back' }).click()
  await page.locator('aside').getByRole('button', { name: 'Long list' }).click()
  await expect(page.locator('.note-header')).toBeVisible()
  await page.setViewportSize({ width: 412, height: 480 })
  await expect
    .poll(() =>
      page.evaluate(() => {
        const main = document.querySelector('main')!
        main.scrollTop = 100
        return { top: document.querySelector('.note-header')!.getBoundingClientRect().top, mainScroll: main.scrollTop }
      }),
    )
    .toEqual({ top: 0, mainScroll: 0 })
})
