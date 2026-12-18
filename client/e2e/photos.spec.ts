import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/react'
import { newNote, phoneOnly, row, shareWith, signIn, test, typeAtEnd, uid } from './helpers'

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const body = (page: Page) => page.locator('.editor-body')
const onTask = (page: Page, text: string) => body(page).locator('li', { hasText: text }).locator('.photo')
const block = (page: Page) => body(page).locator('.photo-block > .photo')
const blocks = (page: Page) =>
  body(page).evaluate((el) =>
    (el as HTMLElement & { editor: Editor }).editor.state.doc.content.content.map((node) => `${node.type.name}:${node.textContent}`),
  )
const viewer = (page: Page) => page.getByRole('dialog')
// Both kinds are drawn from the bytes in the note, so a picture with a size arrived whole.
const drawn = (photo: Locator) => expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)

async function phone(browser: Browser) {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto(`/auth/login?as=alice-${uid()}`)
  await expect(page.getByPlaceholder('Search notes')).toBeVisible()
  return page
}

// Straight into the note, as another device's edit brings a photo: the task at the cursor gets it, or else it goes below
// the cursor's block.
const addPhoto = (page: Page, width = 800, height = 600) =>
  body(page).evaluate(
    async (el, [width, height]) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const paper = canvas.getContext('2d')!
      paper.fillStyle = 'teal'
      paper.fillRect(0, 0, width, height)
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg'))
      const { state, view } = (el as HTMLElement & { editor: Editor }).editor
      const { doc } = state.plugins.find((plugin) => plugin.spec.key?.key?.startsWith('y-sync'))!.getState(state)
      const id = crypto.randomUUID()
      doc.getMap('photos').set(id, { jpeg: new Uint8Array(await jpeg!.arrayBuffer()), width, height })
      const { $from } = state.selection
      const onTask = $from.depth > 1 && $from.node(-1).type.name === 'taskItem'
      view.dispatch(
        onTask
          ? state.tr.setNodeAttribute($from.before(-1), 'photo', id)
          : state.tr.insert($from.after(1), state.schema.nodes.photo.create({ photo: id })),
      )
    },
    [width, height],
  )

test('a photo dragged by its handle moves, and shows in the picture that follows the mouse', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  const missing: string[] = []
  page.on('requestfailed', (request) => missing.push(request.url()))
  await newNote(page, 'Trip', 'One')
  await addPhoto(page)
  await drawn(block(page))
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText('Two')
  await block(page).hover()
  const handle = (await page.locator('.drag-handle').boundingBox())!
  const to = (await body(page).locator('p', { hasText: 'Two' }).boundingBox())!
  const [x0, y0, x1, y1] = [handle.x + handle.width / 2, handle.y + handle.height / 2, to.x + 60, to.y + to.height / 2]
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  for (let step = 1; step <= 6; step++) await page.mouse.move(x0 + ((x1 - x0) * step) / 6, y0 + ((y1 - y0) * step) / 6)
  await page.mouse.move(x1 + 1, y1)
  await page.mouse.up()
  // A line to write on always follows a photo at the end.
  await expect.poll(() => blocks(page)).toEqual(['paragraph:One', 'paragraph:Two', 'photo:', 'paragraph:'])
  await drawn(block(page))
  expect(missing).toEqual([])
})

test('a tap opens a photo over the screen, where it zooms, downloads and is removed, and Back goes to the note', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'gochugaru')
  await tool(page, 'Task list').click()
  await addPhoto(page, 1600, 1200)
  await onTask(page, 'gochugaru').click()
  await expect(viewer(page).getByRole('heading', { name: 'gochugaru' })).toBeVisible()
  await expect(viewer(page)).toBeFocused()
  const photo = viewer(page).getByRole('img', { name: 'Photo' })
  const width = async () => Math.round((await photo.boundingBox())!.width)
  await drawn(photo)
  const fits = await width()
  await photo.click()
  await expect.poll(async () => (await width()) / fits).toBeCloseTo(3, 1)
  // Dragged far past its end, the photo stops at its edge.
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.mouse.move(4000, 400, { steps: 4 })
  await page.mouse.up()
  expect(Math.abs((await photo.boundingBox())!.x)).toBeLessThan(2)
  await photo.click({ position: { x: 900, y: 900 } })
  await expect.poll(width).toBe(fits)

  const picked = page.waitForEvent('download')
  await viewer(page).getByRole('button', { name: 'Download' }).click()
  const download = await picked
  expect(download.suggestedFilename()).toBe('Groceries.jpg')
  const file = Buffer.concat(await (await download.createReadStream()).toArray())
  expect(file.subarray(0, 3).toString('hex')).toBe('ffd8ff')

  const note = page.url()
  await page.goBack()
  await expect(viewer(page)).toHaveCount(0)
  expect(page.url()).toBe(note)
  await expect(body(page)).toContainText('gochugaru')

  await onTask(page, 'gochugaru').click()
  await viewer(page).getByRole('button', { name: 'Close' }).click()
  await expect(viewer(page)).toHaveCount(0)
  await onTask(page, 'gochugaru').click()
  await viewer(page).getByRole('button', { name: 'Remove photo' }).click()
  await expect(viewer(page)).toHaveCount(0)
  await expect(body(page).locator('.photo')).toHaveCount(0)
  await tool(page, 'Undo').click()
  await drawn(onTask(page, 'gochugaru'))
  expect(page.url()).toBe(note)
})

test('two fingers zoom a photo', async ({ browser }) => {
  phoneOnly()
  const page = await phone(browser)
  await newNote(page, 'Trip')
  await page.keyboard.press('Enter')
  await addPhoto(page)
  await block(page).tap()
  const photo = viewer(page).getByRole('img', { name: 'Photo' })
  await drawn(photo)
  const before = (await photo.boundingBox())!.width
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x, y: 450, id })) })
  await touch('touchStart', 170)
  await touch('touchStart', 170, 220)
  await touch('touchMove', 145, 245)
  await touch('touchMove', 120, 270)
  await touch('touchEnd')
  await expect.poll(async () => (await photo.boundingBox())!.width / before).toBeCloseTo(3, 1)
})

test('a photo added offline reaches everyone on the note, and a read link shows it without Remove', async ({ browser }) => {
  const b = `bob-${uid()}`
  const [bob, alice] = await Promise.all([signIn(browser, b), signIn(browser, `alice-${uid()}`)])
  await newNote(alice, 'Groceries', 'gochugaru')
  await tool(alice, 'Task list').click()
  await shareWith(alice, b)
  await row(bob, 'Groceries').click()
  await expect(body(bob)).toContainText('gochugaru')

  await alice.context().setOffline(true)
  await expect(alice.locator('main').getByRole('img', { name: 'Offline' })).toBeVisible()
  await body(alice).locator('li p').click()
  await addPhoto(alice)
  await drawn(onTask(alice, 'gochugaru'))
  await typeAtEnd(bob, ' flakes')
  await alice.context().setOffline(false)
  await drawn(onTask(bob, 'gochugaru'))
  await expect(body(alice)).toContainText('gochugaru flakes')
  await drawn(onTask(alice, 'gochugaru'))

  await alice.getByRole('button', { name: /^Shared with/ }).click()
  await alice.getByRole('button', { name: 'New read link' }).click()
  const links = async () => (await (await alice.request.get(`/api/docs/${alice.url().split('/n/')[1]}/links`)).json()).links
  await expect.poll(async () => (await links()).length).toBe(1)
  const guest = await (await browser.newContext()).newPage()
  await guest.goto(`/s/${(await links())[0].token}`)
  await onTask(guest, 'gochugaru').click()
  await expect(viewer(guest).getByRole('button', { name: 'Download' })).toBeVisible()
  await expect(viewer(guest).getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
})

test('History shows and restores a removed photo, and Export writes photos into the Markdown', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'gochugaru')
  await tool(page, 'Task list').click()
  await addPhoto(page)
  await drawn(onTask(page, 'gochugaru'))

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Export note' }).click()
  const picked = page.waitForEvent('download')
  await row(page, 'Groceries').click()
  const markdown = Buffer.concat(await (await (await picked).createReadStream()).toArray()).toString()
  expect(markdown).toMatch(/^- \[ \] gochugaru !\[\]\(data:image\/jpeg;base64,\/9j\/[\w+/=]+\)$/)

  const history = `/api/docs/${page.url().split('/n/')[1]}/history`
  await expect.poll(async () => (await (await page.request.get(history)).json()).rows.length).toBeGreaterThan(2)
  const { rows } = await (await page.request.get(history)).json()
  const [before, at] = rows.at(-1)
  await onTask(page, 'gochugaru').click()
  await viewer(page).getByRole('button', { name: 'Remove photo' }).click()
  await expect(body(page).locator('.photo')).toHaveCount(0)
  await page.route(`**${history}`, async (route) => {
    const response = await route.fetch()
    const earlier = new Date(Date.parse(at) - 5 * 60_000).toISOString()
    const { rows } = await response.json()
    await route.fulfill({ response, json: { rows: rows.map(([seq, at, update]: [number, string, string]) => [seq, seq <= before ? earlier : at, update]) } })
  })
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await page.getByRole('group', { name: 'Versions' }).getByRole('button').last().click()
  await onTask(page, 'gochugaru').click()
  await expect(viewer(page).getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
  await viewer(page).getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(body(page)).toHaveAttribute('contenteditable', 'true')
  await drawn(onTask(page, 'gochugaru'))
})
