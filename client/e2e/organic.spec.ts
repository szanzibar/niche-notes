import { expect, type Page } from '@playwright/test'
import { lineEnd, newNote, phoneOnly, signIn, test, uid } from './helpers'

const plant = (page: Page) => page.locator('[data-plant]')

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

test('a tick grows the plant by how long since the last one, in any theme, and unticking takes nothing back', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Groceries', ['Oat milk', 'Eggs', 'Bananas'])
  const boxes = page.locator('.editor-body [role=checkbox]')

  // The first tick after a quiet time is 3 steps, and the Confetti theme has no plant to show it on.
  await boxes.nth(0).click()
  await chooseTheme(page, 'Organic')
  await expect(plant(page)).toHaveAttribute('data-step', '3')

  // Another within 10 minutes is 1 step.
  await boxes.nth(1).click()
  await expect(plant(page)).toHaveAttribute('data-step', '4')
  await boxes.nth(1).click()
  await boxes.nth(0).click()
  await expect(boxes.nth(0)).not.toBeChecked()
  await expect(plant(page)).toHaveAttribute('data-step', '4')
  await boxes.nth(0).click()
  await expect(boxes.nth(0)).toBeChecked()
  await expect(plant(page)).toHaveAttribute('data-step', '4')

  // A tick 11 hours after the last is 2 steps.
  await page.clock.install()
  await page.clock.fastForward('11:00:00')
  await boxes.nth(2).click()
  await expect(plant(page)).toHaveAttribute('data-step', '6')
})

test('the same task grows the plant once every 10 minutes, and another task still grows it, even with the same text', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Groceries', ['Oat milk', 'Oat milk'])
  await chooseTheme(page, 'Organic')
  await page.clock.install()
  const boxes = page.locator('.editor-body [role=checkbox]')

  await boxes.nth(0).click()
  await expect(plant(page)).toHaveAttribute('data-step', '3')
  await expect(page.locator('.plant-burst')).toHaveCount(1)
  await boxes.nth(0).click()
  await boxes.nth(0).click()
  await expect(boxes.nth(0)).toBeChecked()
  await expect(plant(page)).toHaveAttribute('data-step', '3')
  await expect(page.locator('.plant-burst')).toHaveCount(1)

  await boxes.nth(1).click()
  await expect(plant(page)).toHaveAttribute('data-step', '4')

  // Over 10 minutes later the same task counts again, as 2 steps.
  await page.clock.fastForward('10:30')
  await boxes.nth(0).click()
  await boxes.nth(0).click()
  await expect(plant(page)).toHaveAttribute('data-step', '6')
})

test('watering grows the plant once, then waits 10 minutes', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.clock.install()
  await taskNote(page, 'Groceries', ['Oat milk'])
  await chooseTheme(page, 'Organic')
  await expect(plant(page)).toHaveAttribute('data-step', '0')

  await page.getByRole('button', { name: 'Water the plant' }).click()
  await expect(plant(page)).toHaveAttribute('data-step', '1')
  await expect(page.locator('.plant-rain')).toHaveCount(1)
  await page.getByRole('button', { name: 'Water the plant' }).click()
  await expect(plant(page)).toHaveAttribute('data-step', '1')

  await page.clock.fastForward('09:30')
  await page.getByRole('button', { name: 'Water the plant' }).click()
  await expect(plant(page)).toHaveAttribute('data-step', '1')
  await page.clock.fastForward('00:40')
  await page.getByRole('button', { name: 'Water the plant' }).click()
  await expect(plant(page)).toHaveAttribute('data-step', '2')
})

test('the plant shows in the notes the Plant setting names', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Groceries', ['Oat milk'])
  await newNote(page, 'Poem', 'Roses are red')
  await chooseTheme(page, 'Organic')
  const open = (title: string) => page.locator('aside').getByRole('button', { name: new RegExp(`^${title}`) }).click()
  const choose = async (name: string) => {
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name, exact: true }).click()
    await page.getByRole('button', { name: 'Close' }).click()
  }

  await expect(plant(page)).toHaveCount(0)
  await open('Groceries')
  await expect(plant(page)).toHaveCount(1)

  await choose('All notes')
  await expect(plant(page)).toHaveCount(1)
  await open('Poem')
  await expect(plant(page)).toHaveCount(1)

  await choose('Hide')
  await expect(plant(page)).toHaveCount(0)
  await open('Groceries')
  await expect(plant(page)).toHaveCount(0)

  await choose('Task notes')
  await expect(plant(page)).toHaveCount(1)
  await open('Poem')
  await expect(plant(page)).toHaveCount(0)
})

test('the plant is Organic only, and its setting shows only there', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Groceries', ['Oat milk'])
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Task notes')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(plant(page)).toHaveCount(0)
})

test('text runs over the plant at its full width, and a tap beside the text waters the plant', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  const line = 'Pick up the photo prints from the pharmacy counter and the good sponges with the scrubby green side'
  await taskNote(page, 'Errands', [...Array(12).fill(line), 'Milk', 'Eggs'])
  await chooseTheme(page, 'Organic')
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(plant(page)).toBeVisible()
  const lines = page.locator('.editor-body > ul > li')
  const widths = await lines.evaluateAll((lis) => lis.slice(0, 12).map((li) => li.getBoundingClientRect().width))
  expect(new Set(widths).size).toBe(1)

  // A long line scrolled over the plant is on top of it.
  const water = (await page.getByRole('button', { name: 'Water the plant' }).boundingBox())!
  const text = lines.nth(4).locator('p')
  await text.evaluate((p, y) => p.closest('[data-body]')!.scrollBy(0, p.getBoundingClientRect().top - y), water.y + water.height / 2)
  const box = (await text.boundingBox())!
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('p') != null, [water.x + water.width / 2, box.y + 4])).toBe(true)
  await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/over-390.png` : undefined })

  // Short lines leave the plant to a tap.
  await page.locator('[data-body]').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await page.getByRole('button', { name: 'Water the plant' }).click()
  await expect(plant(page)).toHaveAttribute('data-step', '1')
})

test('the plant sits under a dialog and its dimmer', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Groceries', ['Oat milk'])
  await chooseTheme(page, 'Organic')
  await expect(plant(page)).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()
  const z = (selector: string) => page.locator(selector).evaluate((el) => Number(getComputedStyle(el).zIndex))
  expect(await z('[data-overlay]')).toBeGreaterThan(await z('[data-plant]'))
  expect(await z('[data-window]')).toBeGreaterThan(await z('[data-plant]'))
})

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

test('on a phone the plant stays up with the keyboard, near the edge, and the line being typed stays in view', async ({ browser }) => {
  phoneOnly()
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.goto(`/auth/login?as=alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  const lines = Array.from({ length: 14 }, (_, i) => `Errand ${i} with enough words to wrap beside the plant`)
  await taskNote(page, 'Errands', lines)
  await page.locator('.editor-body li').filter({ hasText: 'Errand 9 ' }).locator('p').click()
  await page.keyboard.press('End')

  // About where a phone's keyboard leaves the page.
  await page.setViewportSize({ width: 412, height: 480 })
  await expect(plant(page)).toHaveCSS('opacity', '1')
  await page.keyboard.type(' and more')
  await expect
    .poll(() =>
      page.evaluate(() => {
        const caret = getSelection()!.getRangeAt(0).getBoundingClientRect()
        const seen = document.querySelector('[data-body]')!.getBoundingClientRect()
        return caret.top >= seen.top && caret.bottom <= seen.bottom
      }),
    )
    .toBe(true)

  const edge = await page.evaluate(() => {
    const svg = document.querySelector<SVGSVGElement>('.plant-pot > svg')!
    const box = svg.getBBox()
    const scale = svg.getScreenCTM()!
    return { gap: innerWidth - (scale.a * (box.x + box.width) + scale.e), wide: document.documentElement.scrollWidth - innerWidth }
  })
  expect(edge.gap).toBeGreaterThanOrEqual(0)
  expect(edge.gap).toBeLessThan(6)
  expect(edge.wide).toBe(0)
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

test("a parent task's count follows its text on its own line, above the tasks under it", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Produce', 'Bananas'])
  await page.keyboard.press('Tab')
  const count = page.locator('.editor-body .task-count')
  await expect(count).toHaveAttribute('data-label', '0/1')

  const text = (line: string) => page.locator('.editor-body li > div > p').filter({ hasText: line }).boundingBox()
  const parent = (await text('Produce'))!
  const child = (await text('Bananas'))!
  const box = (await count.boundingBox())!
  expect(box.x).toBeGreaterThan(parent.x + parent.width - 1)
  expect(box.y + box.height / 2).toBeGreaterThan(parent.y)
  expect(box.y + box.height / 2).toBeLessThan(child.y)
})

test("the caret on a parent task's line shows over the plant", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', [...Array(30).fill('Oat milk'), 'Produce and the big bag of groceries', 'Bananas'])
  await page.keyboard.press('Tab')
  await page.setViewportSize({ width: 412, height: 800 })
  const text = page.locator('.editor-body li > div > p').filter({ hasText: 'Produce' })
  await text.click()
  await page.keyboard.press(lineEnd)
  const pot = (await plant(page).boundingBox())!
  await text.evaluate((p, y) => p.closest('[data-body]')!.scrollBy(0, p.getBoundingClientRect().top - y), pot.y + pot.height - 30)
  const box = (await text.boundingBox())!
  expect(box.x + box.width).toBeGreaterThan(pot.x)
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

test('watering the plant while the keyboard drops keeps the +1 over the plant', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.clock.install()
  await page.setViewportSize({ width: 412, height: 480 })
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await expect(plant(page)).toBeVisible()

  // Tapping the plant drops the keyboard (viewport grows back to full height) before +1 appears at 900ms.
  await page.getByRole('button', { name: 'Water the plant' }).click()
  await page.setViewportSize({ width: 412, height: 915 })
  await page.clock.fastForward(950)

  const plus = page.locator('[data-plant] .plant-float')
  await expect(plus).toHaveText('+1')
  const [plantBox, plusBox] = await Promise.all([plant(page).boundingBox(), plus.boundingBox()])
  expect(plusBox!.y).toBeGreaterThanOrEqual(plantBox!.y)
  expect(plusBox!.y).toBeLessThan(plantBox!.y + plantBox!.height)
})
