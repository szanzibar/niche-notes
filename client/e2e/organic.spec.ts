import { expect, type Page } from '@playwright/test'
import * as Y from 'yjs'
import { beeVisit } from '../src/organic/bees'
import { lineCenter, rng } from '../src/organic/noise'
import { moonPhase, SPECIES, tallSvg, VINES, vineSvg } from '../src/organic/plants'
import { lineEnd, newNote, phoneOnly, row, settle, signIn, test, uid } from './helpers'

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

async function setSteps(page: Page, steps: number) {
  const doc = new Y.Doc()
  doc.getMap('settings').set('plant:seed', { steps, tick: 0 })
  const bytes = [...Y.encodeStateAsUpdate(doc)]
  await page.evaluate(
    (update) =>
      new Promise<void>((resolve) => {
        const userId = JSON.parse(localStorage.getItem('session')!).user.id as string
        const open = indexedDB.open('niche-notes')
        open.onsuccess = () => {
          const tx = open.result.transaction('updates', 'readwrite')
          tx.objectStore('updates').add({ doc: userId, seq: null, update: new Uint8Array(update) })
          tx.oncomplete = () => resolve()
        }
      }),
    bytes,
  )
  await page.reload()
  await expect(page.getByPlaceholder('Search notes')).toBeVisible()
}

async function devicePlant(page: Page) {
  const { device, rows } = await page.evaluate(
    () =>
      new Promise<{ device: string | null; rows: number[][] }>((resolve) => {
        const userId = JSON.parse(localStorage.getItem('session')!).user.id as string
        const open = indexedDB.open('niche-notes')
        open.onsuccess = () => {
          const req = open.result.transaction('updates').objectStore('updates').index('doc').getAll(userId)
          req.onsuccess = () =>
            resolve({
              device: localStorage.getItem('device'),
              rows: (req.result as { update: Uint8Array }[]).map((r) => [...r.update]),
            })
        }
      }),
  )
  const doc = new Y.Doc()
  for (const r of rows) Y.applyUpdate(doc, new Uint8Array(r))
  return device ? (doc.getMap('settings').get(`plant:${device}`) as { steps: number; tick: number; water?: number } | undefined) : undefined
}

test('ticking a task in Organic adds steps to plant:<device>, and repeating the same line within 10 minutes adds nothing', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk', 'Eggs'])
  const boxes = page.locator('.editor-body [role=checkbox]')

  await boxes.nth(0).click()
  await expect.poll(async () => (await devicePlant(page))?.steps).toBe(3)

  await boxes.nth(1).click()
  await expect.poll(async () => (await devicePlant(page))?.steps).toBe(4)

  // Unticking and ticking the same line again within 10 minutes adds nothing.
  await boxes.nth(0).click()
  await expect(boxes.nth(0)).not.toBeChecked()
  await boxes.nth(0).click()
  await expect(boxes.nth(0)).toBeChecked()
  expect((await devicePlant(page))?.steps).toBe(4)
})

test('a vine life shows a taller header with a pass-through band, and respects the Plant setting', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await taskNote(page, 'Groceries', ['Oat milk'])
  await newNote(page, 'Poem', 'Roses are red')
  await row(page, 'Groceries').click()
  const title = page.getByPlaceholder('Title')
  await expect(title).toHaveValue('Groceries')
  const confettiHeight = (await page.locator('.note-header').boundingBox())!.height

  await chooseTheme(page, 'Organic')
  const band = page.locator('.vine-band')
  await expect(band).toBeVisible()
  const organicHeight = (await page.locator('.note-header').boundingBox())!.height
  expect(organicHeight).toBeGreaterThan(confettiHeight)

  const [titleBox, bandBox] = await Promise.all([title.boundingBox(), band.boundingBox()])
  const x = titleBox!.x + titleBox!.width / 2
  const y = Math.max(bandBox!.y + 4, titleBox!.y + titleBox!.height / 2)
  expect(y).toBeGreaterThanOrEqual(bandBox!.y)
  expect(y).toBeLessThan(titleBox!.y + titleBox!.height)
  expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('placeholder'), [x, y])).toBe('Title')

  // A note without tasks shows no band until Plant is All notes.
  await row(page, 'Poem').click()
  await expect(title).toHaveValue('Poem')
  await expect(band).toHaveCount(0)
  await chooseTheme(page, 'All notes')
  await expect(band).toBeVisible()

  // Hide removes both the band and the season tick.
  await row(page, 'Groceries').click()
  await expect(title).toHaveValue('Groceries')
  await page.locator('.editor-body [role=checkbox]').first().click()
  await expect(band).toBeVisible()
  await chooseTheme(page, 'Hide')
  await expect(band).toHaveCount(0)
  const tickMask = await page.locator('.editor-body [role=checkbox]').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--tick-mask').trim())
  expect(tickMask).not.toBe('none')
})

test('a tall life shows the plant box with no band and reserves right padding minus 4 px', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await setSteps(page, 100)

  await expect(page.locator('.plant-box')).toBeVisible()
  await expect(page.locator('.vine-band')).toHaveCount(0)
  const { boxWidth, paddingRight } = await page.evaluate(() => ({
    boxWidth: document.querySelector('.plant-box')!.getBoundingClientRect().width,
    paddingRight: parseFloat(getComputedStyle(document.querySelector('.editor-body')!).paddingRight),
  }))
  expect(Math.abs(paddingRight - (boxWidth - 4))).toBeLessThan(0.5)
})

test('tapping a vine waters it once every 15 minutes without covering the title or header buttons', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await page.reload()
  await expect(page.locator('.vine-band')).toBeVisible()

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const hits = await page.evaluate(() => {
      const hit = (el: Element | null) => {
        if (!el) return null
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) return null
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return el.contains(at)
      }
      const header = document.querySelector('.note-header')!
      return {
        title: hit(header.querySelector('input[placeholder="Title"]')),
        back: hit(header.querySelector('button[aria-label="Back"]')),
        share: hit(header.querySelector('button[aria-label="Share"]')),
        more: hit(header.querySelector('button[aria-label="More"]')),
      }
    })
    expect(hits.title).toBe(true)
    expect(hits.share).toBe(true)
    expect(hits.more).toBe(true)
    if (width === 390) expect(hits.back).toBe(true)
  }

  const water = page.getByRole('button', { name: 'Water the plant' })
  await water.click()
  await expect(page.locator('.plant-float')).toBeVisible()
  await expect(page.locator('.plant-glow')).toBeVisible()
  // It rains over the whole vine.
  expect(await page.locator('.plant-rain').boundingBox()).toEqual(await page.locator('.vine-band').boundingBox())
  await expect.poll(async () => (await devicePlant(page))?.steps).toBe(1)
  await expect(page.locator('.plant-float')).toHaveCount(0)
  await expect(page.locator('.plant-rain')).toHaveCount(0)

  // A second tap right away rains again but adds nothing.
  await water.click()
  await expect(page.locator('.plant-rain')).toBeVisible()
  await expect(page.locator('.plant-float')).toHaveCount(0)
  expect((await devicePlant(page))?.steps).toBe(1)
})

test('tapping anywhere along a tall plant waters it', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await setSteps(page, 100)
  await expect(page.locator('.plant-box')).toBeVisible()

  // High up the plant, well above its foot.
  const box = (await page.locator('.plant-box').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 96)
  await expect(page.locator('.plant-float')).toBeVisible()
  expect(await page.locator('.plant-rain').boundingBox()).toEqual(box)
  await expect.poll(async () => (await devicePlant(page))?.steps).toBe(1)
})

test('a finger or a wheel on a tall plant scrolls the note, and a tap waters it', async ({ browser }) => {
  phoneOnly()
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 700 } })
  const page = await context.newPage()
  await page.goto(`/auth/login?as=alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await setSteps(page, 100)
  await taskNote(page, 'Groceries', Array.from({ length: 40 }, (_, n) => `Task ${n + 1}`))
  // The plant shows once the note opens with tasks.
  await page.reload()
  await expect(page.locator('.plant-box')).toBeVisible()
  const note = page.locator('[data-body]')
  const scrolled = () => note.evaluate((el) => el.scrollTop)
  await note.locator('.ProseMirror').blur()

  const box = (await page.locator('.plant-box').boundingBox())!
  const x = box.x + box.width / 2
  const cdp = await context.newCDPSession(page)
  const touch = (type: string, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', box.y + 400)
  for (let step = 1; step <= 6; step++) await touch('touchMove', box.y + 400 - step * 30)
  await page.waitForTimeout(100)
  await touch('touchEnd')
  await expect.poll(scrolled).toBeGreaterThan(0)
  await expect(page.locator('.plant-rain')).toHaveCount(0)
  expect(await devicePlant(page)).toBeUndefined()

  await note.evaluate((el) => el.scrollTo(0, 0))
  await page.mouse.move(x, box.y + 300)
  await page.mouse.wheel(0, 200)
  await expect.poll(scrolled).toBeGreaterThan(0)

  await page.touchscreen.tap(x, box.y + 300)
  await expect(page.locator('.plant-rain')).toBeVisible()
  await expect(page.locator('.plant-float')).toBeVisible()
  await expect.poll(async () => (await devicePlant(page))?.steps).toBe(1)
  await expect(note.locator('.ProseMirror')).not.toBeFocused()
})

test('a tall plant stays put while the keyboard opens, and redraws when the window or the phone turns', async ({ browser }) => {
  phoneOnly()
  for (const phone of [true, false]) {
    const context = await browser.newContext({
      ...(phone ? { hasTouch: true, isMobile: true } : {}),
      viewport: { width: 390, height: 844 },
    })
    const page = await context.newPage()
    await page.goto(`/auth/login?as=alice-${uid()}`)
    await chooseTheme(page, 'Organic')
    await setSteps(page, 100)
    await taskNote(page, 'Groceries', ['Oat milk'])
    await page.reload()
    const plant = page.locator('.plant-box > img')
    await expect(plant).toBeVisible()
    const before = (await plant.boundingBox())!
    const fits = async () => {
      const [img, box] = await Promise.all([plant.boundingBox(), page.locator('.plant-box').boundingBox()])
      return img!.height === box!.height && img!.y === box!.y
    }

    // The keyboard shortens the page by its height.
    await page.setViewportSize({ width: 390, height: 500 })
    await expect.poll(fits).toBe(!phone)
    if (phone) expect(await plant.boundingBox()).toEqual(before)

    await page.setViewportSize({ width: 844, height: 390 })
    await expect.poll(fits).toBe(true)
    await context.close()
  }
})

test('a plant appears when a note gets its first task and stays after the task is deleted', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await setSteps(page, 100)
  await newNote(page, 'Fresh')
  await page.keyboard.press('Enter')
  await expect(page.locator('.editor-body')).toBeFocused()
  await expect(page.locator('.plant-box')).toHaveCount(0)

  await page.keyboard.type('[] milk')
  await expect(page.locator('.editor-body [role=checkbox]')).toHaveCount(1)
  await expect(page.locator('.plant-box')).toBeVisible()

  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await expect(page.locator('.editor-body [role=checkbox]')).toHaveCount(0)
  await expect(page.locator('.plant-box')).toBeVisible()
})

test('ticking past a life boundary starts the next species while the note is open', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk', 'Eggs'])
  await newNote(page, 'Other', 'plain')
  await row(page, 'Groceries').click()
  await expect(page.getByPlaceholder('Title')).toHaveValue('Groceries')
  await setSteps(page, 99)
  await row(page, 'Groceries').click()
  await expect(page.locator('.vine-band')).toBeVisible()
  await expect(page.locator('.plant-box')).toHaveCount(0)

  await page.locator('.editor-body [role=checkbox]').first().click()
  await expect(page.locator('.plant-box')).toBeVisible()
  await expect(page.locator('.vine-band')).toHaveCount(0)
})

test('growth from a tick glows the plant and floats how many steps it grew, without rain', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await expect(page.locator('.vine-band')).toBeVisible()
  await expect(page.locator('.plant-rain')).toHaveCount(0)

  await page.locator('.editor-body [role=checkbox]').first().click()
  await expect(page.locator('.vine-band.plant-glow')).toBeVisible()
  await expect(page.locator('.plant-float')).toHaveText('+3')
  await expect(page.locator('.plant-rain')).toHaveCount(0)
  await expect(page.locator('.plant-float')).toHaveCount(0)
  await expect(page.locator('.plant-glow')).toHaveCount(0)
})

test('a blooming plant has bees by day and fireflies by night, all inside its margin and under no tap', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await setSteps(page, 560)
  const bees = page.locator('.plant-bee')
  const flies = page.locator('.plant-fly')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(bees).toHaveCount(2)
  await expect(bees.first()).toBeVisible()
  await expect(flies.first()).toBeHidden()
  const column = (await page.locator('.plant-box').boundingBox())!
  // Over the plant a tap waters it or reaches one of its creatures.
  await expect
    .poll(() =>
      bees.evaluateAll((els) =>
        els.some((el) => {
          const box = el.getBoundingClientRect()
          return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.plant-water')
        }),
      ),
    )
    .toBe(true)

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(bees).toHaveCount(0)
  await expect(flies).toHaveCount(4)
  await expect(flies.first()).toBeVisible()

  // A tapped firefly darts off instead of watering, and the others blink back.
  await flies.first().click({ force: true })
  await expect(flies.first()).toHaveClass(/darting/)
  await expect(page.locator('.plant-bugs.replying')).toHaveCount(1)
  await expect(page.locator('.plant-rain')).toHaveCount(0)
  await expect(page.locator('.plant-bugs.replying')).toHaveCount(0)
  const dot = (await flies.first().locator('i').boundingBox())!
  expect(dot.x + dot.width).toBeLessThan(column.x)
  await expect(flies.nth(1)).not.toHaveClass(/darting/)

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(bees.first()).toBeVisible()
})

test('a bee flies in from outside, explores the whole plant, sits down on flowers and flies out', () => {
  const r = rng(1)
  for (const [w, h, { blooms, stem }] of [
    [58, 800, tallSvg('hollyhock', 45, 58, 800, 'a:5', '#ee8888')],
    [58, 800, tallSvg('hollyhock', 60, 58, 800, 'a:5', '#ee8888')],
    [1400, 72, vineSvg('pea', 60, 1400, [60, 300], 'a:0', '#ee8888')],
    [390, 72, { ...vineSvg('glory', 48, 390, [60, 300], 'a:2', '#ee8888'), blooms: [{ x: 0.3, y: 0.5 }] }],
  ] as const) {
    const [along, length] = w < h ? [1, h] : [0, w]
    const reached: number[] = []
    let landings = 0
    let fastest = 0
    for (let visit = 0; visit < 100; visit++) {
      const flights = beeVisit(blooms, stem, w, h, r)
      const paths = flights.map((f) => f.frames.map((k) => [...String(k.transform).matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]))))
      const inside = ([x, y]: number[]) => x >= 0 && x <= w && y >= 0 && y <= h
      // It crosses the edge once on its way in and once on its way out.
      const inOrOut = paths.flat().map(inside)
      expect(inOrOut[0]).toBe(false)
      expect(inOrOut.filter((v, i) => i && v !== inOrOut[i - 1])).toEqual([true, false])
      for (const path of paths.slice(0, -1)) {
        const [x, y] = path.at(-1)!
        expect(Math.min(...blooms.map((b) => Math.hypot(b.x * w - x, b.y * h - y)))).toBeLessThan(8)
        landings++
      }
      for (const [i, f] of flights.entries())
        for (let k = 1; k < paths[i].length; k++) {
          const s = ((Number(f.frames[k].offset) - Number(f.frames[k - 1].offset)) * f.ms) / 1000
          const px = Math.hypot(paths[i][k][0] - paths[i][k - 1][0], paths[i][k][1] - paths[i][k - 1][1])
          if (s) fastest = Math.max(fastest, px / s)
        }
      reached.push(...paths.flat().filter(inside).map((p) => p[along]))
    }
    expect(landings).toBeGreaterThan(100)
    expect(fastest).toBeLessThan(130)
    // Every tenth of the stem gets its share of bees, flowers or not.
    const ends = stem.map((p) => (along ? p.y : p.x) * length)
    const [from, to] = [Math.min(...ends), Math.max(...ends)]
    for (let tenth = 0; tenth < 10; tenth++) {
      const start = from + ((to - from) * tenth) / 10
      expect(reached.filter((v) => v >= start && v < start + (to - from) / 10).length / reached.length).toBeGreaterThan(0.02)
    }
  }
})

test('a bee keeps its wings still where it sits, leaves the plant and comes back', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.emulateMedia({ colorScheme: 'light' })
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk', 'Bread'])
  await page.clock.install()
  await setSteps(page, 560)
  const bees = page.locator('.plant-bee')
  await expect(bees.first()).toBeVisible()
  const flapping = await bees.first().evaluate((el) => [...el.querySelectorAll('i')].map((wing) => wing.getAnimations().length))
  expect(flapping).toEqual([1, 1])

  // Each turn ends the flights under way and then the rests.
  let rested = false
  await expect(async () => {
    const sitting = await page.evaluate(async () => {
      document.querySelectorAll('.plant-bee').forEach((bee) => bee.getAnimations({ subtree: true }).forEach((a) => a.finish()))
      await new Promise(requestAnimationFrame)
      return [...document.querySelectorAll('.plant-bee')].some((bee) => !bee.getAnimations({ subtree: true }).length)
    })
    rested ||= sitting
    if (await bees.count()) await page.clock.fastForward(1000)
    expect(rested).toBe(true)
    expect(await bees.count()).toBe(0)
  }).toPass({ intervals: [20] })

  await page.clock.fastForward(12_000)
  await expect(bees.first()).toBeVisible()
})

test("a vine's fireflies stay below the title, so a tap there still edits it", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.emulateMedia({ colorScheme: 'dark' })
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await setSteps(page, 260)
  await expect(page.locator('.plant-fly')).toHaveCount(4)
  const title = (await page.getByPlaceholder('Title').boundingBox())!
  // Each one's tap target reaches 12px past its glow, and it roams 6px up from where it starts.
  for (const fly of await page.locator('.plant-fly').all()) {
    const top = await fly.evaluate((el) => el.getBoundingClientRect().top - new DOMMatrix(getComputedStyle(el).transform).f)
    expect(top - 6 - 12).toBeGreaterThanOrEqual(title.y + title.height)
  }
})

test('a snail sits on the plant, stays put when the plant grows, and hides in its shell when tapped', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk', 'Bread'])
  await setSteps(page, 560)
  const snail = page.locator('.plant-snail')
  await expect(snail).toBeVisible()
  const column = (await page.locator('.plant-box').boundingBox())!
  const before = (await snail.boundingBox())!
  expect(before.x + before.width / 2).toBeGreaterThan(column.x)
  expect(before.x + before.width / 2).toBeLessThan(column.x + column.width)

  await page.locator('.editor-body [role=checkbox]').first().click()
  await expect(page.locator('.plant-glow')).toBeVisible()
  expect(await snail.boundingBox()).toEqual(before)

  // A tap tucks it into its shell instead of watering, and it comes back out.
  await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
  await expect(page.locator('.plant-snail-hiding')).toHaveCount(1)
  await expect(page.locator('.plant-rain')).toHaveCount(0)
  await expect(page.locator('.plant-snail-hiding')).toHaveCount(0)
})

test("tonight's moon matches real lunar dates and hangs behind a tall plant in dark mode only", async ({ browser }) => {
  expect(Math.abs(moonPhase(new Date('2026-06-30T00:57:00Z')) - 0.5)).toBeLessThan(1 / 29.53)
  const newP = moonPhase(new Date('2026-01-18T19:52:00Z'))
  expect(Math.min(newP, 1 - newP)).toBeLessThan(1 / 29.53)

  const page = await signIn(browser, `alice-${uid()}`)
  await page.clock.setFixedTime(new Date('2026-06-30T00:57:00Z'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  const moon = page.locator('.plant-moon')
  await expect(page.locator('.vine-band')).toBeVisible()
  await expect(moon).toHaveCount(0)

  await setSteps(page, 160)
  await expect(moon).toBeVisible()
  await expect(moon.locator('.lit')).toBeVisible()
  const column = (await page.locator('.plant-box').boundingBox())!
  const box = (await moon.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(column.x)
  expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(moon).toBeHidden()

  await page.clock.setFixedTime(new Date('2026-01-18T19:52:00Z'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(moon).toBeVisible()
  await expect(moon.locator('.lit')).toHaveCount(0)
})

test("the bottom bar's twig matches across days of one month and changes between January and July", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await newNote(page, 'Plain', 'Just text')
  const twigOn = async (month: number, day: number) => {
    await page.clock.setFixedTime(new Date(2026, month, day, 12))
    await page.reload()
    await expect(page.locator('[data-toolbar][data-sk="over"]')).toBeVisible()
    return page.locator('[data-toolbar]').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--sk-deco'))
  }
  const janEarly = await twigOn(0, 3)
  const janLate = await twigOn(0, 28)
  const jul = await twigOn(6, 15)
  expect(janEarly).toContain('data:image/svg+xml')
  expect(janEarly).toBe(janLate)
  expect(jul).not.toBe(janEarly)
})

test('ticking the last task brings a ladybug onto the plant, and Uncheck all sends it away', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Packing', ['Passport', 'Charger'])
  await setSteps(page, 560)
  const boxes = page.locator('.editor-body [role=checkbox]')
  const bug = page.locator('.plant-ladybug')

  await boxes.nth(0).click()
  await expect(bug).toHaveCount(0)

  await boxes.nth(1).click()
  await expect(bug).toHaveCount(1)
  await expect(bug).not.toHaveClass(/arriving/)
  const column = (await page.locator('.plant-box').boundingBox())!
  const box = (await bug.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  expect(x).toBeGreaterThan(column.x)
  expect(x).toBeLessThan(column.x + column.width)
  expect(y).toBeGreaterThan(column.y)
  expect(y).toBeLessThan(column.y + column.height)

  // A tap makes it flutter instead of watering, and it stays.
  await page.mouse.click(x, y)
  await expect(page.locator('.plant-ladybug.fluttering')).toHaveCount(1)
  await expect(page.locator('.plant-rain')).toHaveCount(0)
  await expect(page.locator('.plant-ladybug.fluttering')).toHaveCount(0)
  await expect(bug).toHaveCount(1)

  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Uncheck all' }).click()
  await expect(bug).toHaveCount(0)
})

test("an old redwood's owl blinks slowly when tapped", async ({ browser }) => {
  expect(tallSvg('redwood', 79, 64, 700, 'a', '#2E7D5B').owl).toBeUndefined()
  const { svg, owl } = tallSvg('redwood', 85, 64, 700, 'a', '#2E7D5B')
  const at = (v: number) => Math.round(v * 10) / 10
  expect(svg).toContain(`translate(${at(owl!.x * 64)} ${at(owl!.y * 700)})`)

  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await setSteps(page, 185)
  const lids = page.locator('.plant-owl')
  const column = (await page.locator('.plant-box').boundingBox())!
  const box = (await lids.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  expect(x).toBeGreaterThan(column.x)
  expect(x).toBeLessThan(column.x + column.width)

  await page.mouse.click(x, y)
  await expect(lids.locator('.blinking')).toHaveCount(1)
  await expect(page.locator('.plant-rain')).toHaveCount(0)
  await expect(lids.locator('.blinking')).toHaveCount(0)
})

test('a checked box in a planted note draws its season tick from a data URI with no mask', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await taskNote(page, 'Groceries', ['Oat milk'])
  await newNote(page, 'Other', 'plain')
  await row(page, 'Groceries').click()

  const box = page.locator('.editor-body [role=checkbox]').first()
  await box.click()
  await expect(box).toBeChecked()
  const vars = await box.evaluate((el) => {
    const s = getComputedStyle(el)
    return { mask: s.getPropertyValue('--tick-mask').trim(), ink: s.getPropertyValue('--tick-ink').trim() }
  })
  expect(vars.mask).toBe('none')
  expect(vars.ink).toContain('data:image/svg+xml')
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

  await page.getByPlaceholder('Search notes').focus()
  await expect.poll(async () => own(await colors('[aria-label="Recent"]'))).toBe(true)
  await page.getByRole('button', { name: 'Clear search' }).click()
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
  await expect.poll(fill).toMatch(/^rgb\([^/]+\)$/)
})

test("the open note's row keeps its ring at the edge and its fill a gap inside", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Garden')
  await chooseTheme(page, 'Organic')
  const mask = (name: string) =>
    page.locator('[data-row][data-active]').evaluate((row, n) => decodeURIComponent(row.style.getPropertyValue(`--sk-${n}`)), name)
  await expect.poll(() => mask('fill')).toContain('translate(6 6)')
  expect(await mask('ink')).toContain('translate(2 2)')
})

test("the editor bar keeps no scrollbar under Organic's own scrollbars", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Bar', 'text')
  await chooseTheme(page, 'Organic')
  // Headless Chromium draws no scrollbars, so the style is what we can check.
  expect(await page.locator('[data-tools]').evaluate((row) => getComputedStyle(row).scrollbarWidth)).toBe('none')
})

test('Organic draws a hand-drawn divider before every toolbar group after the first', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Bar', 'text')
  await chooseTheme(page, 'Organic')
  const dividers = await page.locator('[data-tools] > * + *').evaluateAll((groups) =>
    groups.map((el) => {
      const s = getComputedStyle(el, '::before')
      const mask = s.maskImage !== 'none' ? s.maskImage : s.getPropertyValue('-webkit-mask-image')
      return { mask: mask !== '' && mask !== 'none', height: parseFloat(s.height) }
    }),
  )
  expect(dividers.length).toBeGreaterThan(0)
  for (const d of dividers) {
    expect(d.mask).toBe(true)
    expect(d.height).toBeGreaterThan(0)
  }
})

test('Organic draws a code block in pen lines and inline code in a solid box', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Snippets', 'x')
  await chooseTheme(page, 'Organic')
  await page.evaluate(() =>
    (document.querySelector('.ProseMirror') as unknown as { editor: { commands: { setContent: (html: string) => void } } }).editor.commands.setContent(
      '<pre><code>oven: 180\ntime: 8 min</code></pre><p>Use <code>1 tsp</code> of it</p>',
    ),
  )
  const pre = page.locator('.editor-body pre')
  expect(await pre.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px')
  const ends = lineCenter(200, 'rule', 1).c
  expect(ends[0].x).toBe(-3)
  expect(ends.at(-1)!.x).toBeGreaterThanOrEqual(200)
  expect(await pre.evaluate((el) => getComputedStyle(el, '::after').content)).not.toBe('none')
  expect(await pre.evaluate((el) => getComputedStyle(el, '::after').maskImage)).toContain('svg')
  expect(await page.locator('.editor-body pre code').evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px')
  const inline = page.locator('.editor-body p code')
  expect(await inline.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid')
  expect(await inline.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth))).toBeGreaterThan(0)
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

test('links and links on checked tasks are underlined with a wave in the link color, light and dark', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Links', 'x')
  await chooseTheme(page, 'Organic')
  await page.evaluate(() =>
    (document.querySelector('.ProseMirror') as unknown as { editor: { commands: { setContent: (html: string) => void } } }).editor.commands.setContent(
      '<p>Read <a href="https://example.com">this link</a> today</p>' +
        '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Done <a href="https://example.com">a link in a checked task</a></p></li></ul>',
    ),
  )
  const inspect = () =>
    page.locator('.editor-body a').evaluateAll((links) =>
      links.map((a) => ({ style: getComputedStyle(a).textDecorationStyle, color: getComputedStyle(a).color })),
    )
  await expect.poll(inspect).toEqual(Array(2).fill({ style: 'wavy', color: 'rgb(34, 87, 214)' }))

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect.poll(inspect).toEqual(Array(2).fill({ style: 'wavy', color: 'rgb(157, 184, 255)' }))
})

test("Organic's note header matches the tree header's height and never scrolls off the top when the keyboard opens", async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  // A vine makes the header taller than the tree's.
  await chooseTheme(page, 'Hide')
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

test("the note header's sketched fill grows to match its height when a vine appears", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await chooseTheme(page, 'Organic')
  await newNote(page, 'Fresh', 'Plain text')
  await expect(page.locator('.vine-band')).toHaveCount(0)

  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Task list' }).click()
  await page.keyboard.insertText('Oat milk')
  await expect(page.locator('.vine-band')).toBeVisible()

  const expected = await page.locator('.note-header').evaluate((el) => (el as HTMLElement).offsetHeight + 6 - 1)
  await expect
    .poll(() =>
      page.locator('.note-header').evaluate((el) => {
        const fill = decodeURIComponent(getComputedStyle(el).getPropertyValue('--sk-fill'))
        return Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(fill)?.[1])
      }),
    )
    .toBe(expected)
})

for (const species of SPECIES) {
  test(`the ${species} grows a little each step, with no step changing under a quarter or over three times the pixels of a usual one`, async ({ page }) => {
    const [w, h] = VINES.has(species) ? [312, 72] : [45, 700]
    const lives = ['a:0', 'b:3', 'n4:1'].map((seed) =>
      Array.from({ length: 100 }, (_, step) =>
        (VINES.has(species) ? vineSvg(species, step, w, [53, 193], seed, '#2E7D5B') : tallSvg(species, step, w, h, seed, '#2E7D5B')).svg,
      ),
    )
    const changed = await page.evaluate(
      async ({ lives, w, h }) => {
        const canvas = new OffscreenCanvas(w, h)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        const totals = Array<number>(99).fill(0)
        for (const svgs of lives) {
          let prev: Uint8ClampedArray | null = null
          for (const [step, svg] of svgs.entries()) {
            const img = new Image()
            img.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
            await img.decode()
            ctx.fillStyle = '#fffdf8'
            ctx.fillRect(0, 0, w, h)
            ctx.drawImage(img, 0, 0)
            const px = ctx.getImageData(0, 0, w, h).data
            if (prev)
              for (let i = 0; i < px.length; i += 4)
                if (Math.max(Math.abs(px[i] - prev[i]), Math.abs(px[i + 1] - prev[i + 1]), Math.abs(px[i + 2] - prev[i + 2])) > 16)
                  totals[step - 1]++
            prev = px
          }
        }
        return totals
      },
      { lives, w, h },
    )
    const median = [...changed].sort((a, b) => a - b)[49]
    expect(Math.max(...changed), species).toBeLessThan(3 * median)
    // A seedling a few pixels across can't change a quarter of a grown plant's usual step, so the floor starts at step 5.
    expect(Math.min(...changed.slice(4)), species).toBeGreaterThanOrEqual(Math.max(40, median / 4))
  })
}
