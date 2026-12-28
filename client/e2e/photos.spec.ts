import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Editor } from '@tiptap/react'
import { newNote, phoneOnly, row, settle, shareWith, signIn, test, typeAtEnd, uid } from './helpers'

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

async function picture(page: Page, width = 800, height = 600) {
  const base64 = await page.evaluate(
    ([width, height]) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const paper = canvas.getContext('2d')!
      paper.fillStyle = 'teal'
      paper.fillRect(0, 0, width, height)
      paper.fillStyle = 'gold'
      paper.fillRect(width / 4, height / 4, width / 2, height / 2)
      return canvas.toDataURL('image/png').split(',')[1]
    },
    [width, height],
  )
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }
}

async function choose(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, press: () => Promise<void>) {
  const chooser = page.waitForEvent('filechooser')
  await press()
  await (await chooser).setFiles(file)
}
const addPhoto = async (page: Page, width?: number, height?: number) =>
  choose(page, await picture(page, width, height), () => tool(page, 'Photo').click())

// Files on the clipboard, or dropped onto an element, the way another app hands them over.
async function hand(page: Page, how: 'paste' | 'drop', target: Locator, html = '') {
  const { buffer } = await picture(page)
  await target.evaluate(
    (el, { how, base64, html }) => {
      const data = new DataTransfer()
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'photo.png', { type: 'image/png' }))
      if (html) data.setData('text/html', html)
      const { left, top, width, height } = el.getBoundingClientRect()
      const at = { clientX: left + width / 2, clientY: top + height / 2, bubbles: true, cancelable: true }
      el.dispatchEvent(how === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, ...at }) : new DragEvent('drop', { dataTransfer: data, ...at }))
    },
    { how, base64: buffer.toString('base64'), html },
  )
}

test('on a phone, Photo takes or chooses a photo for the task the cursor is on, and typing goes on', async ({ browser }) => {
  phoneOnly()
  const page = await phone(browser)
  await newNote(page, 'Groceries', 'milk')
  await tool(page, 'Task list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('gochugaru')
  await tool(page, 'Photo').click()
  await choose(page, await picture(page, 3000, 4000), () => tool(page, 'Choose photo').click())
  await drawn(onTask(page, 'gochugaru'))
  // Shrunk to 1600 on its longer side, and shown uncropped underneath the task's line.
  expect(await onTask(page, 'gochugaru').evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1200, 1600])
  const box = (await onTask(page, 'gochugaru').boundingBox())!
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([96, 128])
  await expect(page.locator('input[type=file]')).not.toHaveAttribute('capture')
  // A tap beside the photo still writes on the task.
  await page.touchscreen.tap(box.x + box.width + 20, box.y + 10)
  await page.keyboard.insertText(' flakes')
  await expect(body(page).locator('li').nth(1)).toHaveText('gochugaru flakes')

  await page.keyboard.press('Enter')
  await page.keyboard.insertText('eggs')
  await expect(body(page).locator('li')).toHaveText(['milk', 'gochugaru flakes', 'eggs'])
  await expect(body(page).locator('.photo')).toHaveCount(1)

  await tool(page, 'Photo').click()
  await choose(page, await picture(page), () => tool(page, 'Take photo').click())
  await drawn(onTask(page, 'eggs'))
  await expect(page.locator('input[type=file]')).toHaveAttribute('capture')
})

test('a photo is one step to undo, moves and goes with its task, and a new one takes its place', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await tool(page, 'Task list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('gochugaru')
  await addPhoto(page)
  await drawn(onTask(page, 'gochugaru'))
  await tool(page, 'Undo').click()
  await expect(body(page).locator('.photo')).toHaveCount(0)
  await expect(body(page).locator('li')).toHaveText(['milk', 'gochugaru'])
  await tool(page, 'Redo').click()
  await drawn(onTask(page, 'gochugaru'))

  const id = () => body(page).evaluate((el) => {
    const ids: string[] = []
    ;(el as HTMLElement & { editor: Editor }).editor.state.doc.descendants((node) => void (node.attrs.photo && ids.push(node.attrs.photo)))
    return ids.join()
  })
  const first = await id()
  await addPhoto(page, 600, 900)
  await expect.poll(id).not.toBe(first)
  await expect(body(page).locator('.photo')).toHaveCount(1)

  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expect(body(page).locator('li')).toHaveText(['gochugaru', 'milk'])
  await drawn(onTask(page, 'gochugaru'))
  await tool(page, 'Indent').click()
  await body(page).locator('li', { hasText: 'gochugaru' }).locator('label').click()
  await expect(body(page).locator('li', { hasText: 'gochugaru' })).toHaveAttribute('data-checked', 'true')
  await drawn(onTask(page, 'gochugaru'))
})

test('outside a task list a photo is a block of its own, and never splits a list', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Recipe', '- flour\nwater')
  await page.keyboard.press('ArrowUp')
  await settle(page)
  await addPhoto(page)
  await drawn(block(page))
  expect(await blocks(page)).toEqual(['bulletList:flourwater', 'photo:', 'paragraph:'])

  // On an empty line too the photo goes below, and the keys type on that line at once.
  await page.keyboard.press('ControlOrMeta+End')
  await settle(page)
  await addPhoto(page)
  await expect(block(page)).toHaveCount(2)
  await page.keyboard.type('Mix it.')
  expect(await blocks(page)).toEqual(['bulletList:flourwater', 'photo:', 'paragraph:Mix it.', 'photo:', 'paragraph:'])

  // A second photo from the same line goes after the first.
  const ids = () => body(page).evaluate((el) => (el as HTMLElement & { editor: Editor }).editor.state.doc.content.content.map((node) => node.attrs.photo).filter(Boolean))
  const before = await ids()
  await addPhoto(page)
  await expect(block(page)).toHaveCount(3)
  expect((await ids()).slice(0, 2)).toEqual(before)
  expect(await blocks(page)).toEqual(['bulletList:flourwater', 'photo:', 'paragraph:Mix it.', 'photo:', 'photo:', 'paragraph:'])

  // The keyboard alone selects a photo and deletes it.
  await page.keyboard.press('ArrowUp')
  await expect(body(page).locator('.ProseMirror-selectednode')).toHaveCount(1)
  await page.keyboard.press('Backspace')
  await expect(block(page)).toHaveCount(2)
})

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
  const zoomed = async () => (await width()) / fits
  await photo.click()
  await expect.poll(zoomed).toBeCloseTo(2.5, 1)
  // Dragged far past its end, the photo stops at its edge.
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.mouse.move(4000, 400, { steps: 4 })
  await page.mouse.up()
  expect(Math.abs((await photo.boundingBox())!.x)).toBeLessThan(2)
  await page.mouse.click(640, 450)
  await expect.poll(zoomed).toBeCloseTo(6, 1)
  await page.mouse.click(640, 450)
  await expect.poll(width).toBe(fits)
  await page.mouse.wheel(0, -300)
  await expect.poll(zoomed).toBeGreaterThan(1.5)
  await page.mouse.wheel(0, 3000)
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
  await drawn(photo)
  await page.mouse.click(20, 450)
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
  await tool(page, 'Photo').click()
  await choose(page, await picture(page), () => tool(page, 'Choose photo').click())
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

test('a photo is pasted and dropped, and comes along when its task is pasted into another note', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await tool(page, 'Task list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('gochugaru')
  await hand(page, 'paste', body(page), '<img src="https://example.com/a.png">')
  await drawn(onTask(page, 'gochugaru'))
  await hand(page, 'drop', body(page).locator('li p', { hasText: 'milk' }))
  await drawn(onTask(page, 'milk'))

  // Text from an office app comes with a picture of itself, and only the text is wanted.
  await page.keyboard.press('ControlOrMeta+End')
  await settle(page)
  await hand(page, 'paste', body(page), '<p>from a document</p>')
  await expect(body(page)).toContainText('from a document')
  await expect(body(page).locator('.photo')).toHaveCount(2)

  const copied = await body(page).evaluate((el) => {
    const { editor } = el as HTMLElement & { editor: Editor }
    return editor.view.serializeForClipboard(editor.state.doc.slice(0, editor.state.doc.firstChild!.nodeSize)).dom.innerHTML
  })
  await newNote(page, 'Next week')
  await page.keyboard.press('Enter')
  await expect(body(page)).toBeFocused()
  const paste = (html: string) =>
    body(page).evaluate((el, html) => {
      const data = new DataTransfer()
      data.setData('text/html', html)
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, html)
  await paste(copied)
  await drawn(onTask(page, 'milk'))
  await drawn(onTask(page, 'gochugaru'))

  // This app has never seen the picture behind this one, so nothing empty goes in for it.
  const before = await blocks(page)
  await paste('<div data-photo="elsewhere"></div>')
  expect(await blocks(page)).toEqual(before)
})

test('a file that is no photo says so', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await choose(page, { name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('not a photo') }, () => tool(page, 'Photo').click())
  await expect(page.getByText("This photo can't be opened.")).toBeVisible()
  await expect(body(page).locator('.photo')).toHaveCount(0)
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

test('a block photo resizes from its corner, undoes, resets on double-click, syncs, and hides its handle when read-only', async ({ browser }) => {
  const b = `bob-${uid()}`
  const [bob, alice] = await Promise.all([signIn(browser, b), signIn(browser, `alice-${uid()}`)])
  await newNote(alice, 'Trip', 'One')
  await addPhoto(alice, 800, 600)
  await drawn(block(alice))
  await shareWith(alice, b)
  await row(bob, 'Trip').click()
  await drawn(block(bob))

  const handle = body(alice).locator('.photo-resize')
  const box = async (page: Page) => (await block(page).boundingBox())!
  const initial = await box(alice)

  const dragCorner = async (dx: number, dy: number, cancel = false) => {
    await block(alice).hover()
    await expect(handle).toBeVisible()
    const h = (await handle.boundingBox())!
    const [x0, y0] = [h.x + h.width / 2, h.y + h.height / 2]
    await alice.mouse.move(x0, y0)
    await alice.mouse.down()
    await alice.mouse.move(x0 + dx, y0 + dy, { steps: 5 })
    if (cancel) await alice.keyboard.press('Escape')
    await alice.mouse.up()
  }

  // Shrink, keeping aspect ratio and without opening the viewer.
  await dragCorner(-150, 0)
  await expect(viewer(alice)).toHaveCount(0)
  const smaller = await box(alice)
  expect(smaller.width).toBeCloseTo(initial.width - 150, -1)
  expect(smaller.width / smaller.height).toBeCloseTo(4 / 3, 1)

  // Grow larger than the default size, and sync to another device.
  await dragCorner(250, 180)
  const wider = await box(alice)
  expect(wider.width).toBeGreaterThan(initial.width + 50)
  expect(wider.width / wider.height).toBeCloseTo(4 / 3, 1)
  await expect.poll(async () => (await box(bob)).width).toBeCloseTo(wider.width, -1)

  // Escape cancels a drag in progress.
  await dragCorner(-200, 0, true)
  expect((await box(alice)).width).toBeCloseTo(wider.width, -1)

  // Clamps at minimum width when dragged far left.
  await dragCorner(-2000, 0)
  expect((await box(alice)).width).toBeCloseTo(96, -1)

  // Undo and Redo step through resizes.
  await tool(alice, 'Undo').click()
  await expect.poll(async () => (await box(alice)).width).toBeCloseTo(wider.width, -1)
  await tool(alice, 'Redo').click()
  await expect.poll(async () => (await box(alice)).width).toBeCloseTo(96, -1)

  // Double-clicking the handle resets to the default size.
  await block(alice).hover()
  await handle.dblclick()
  await expect.poll(async () => (await box(alice)).width).toBeCloseTo(initial.width, -1)

  // Set a custom width and verify a read-only link renders it without a handle.
  await dragCorner(-140, 0)
  const custom = await box(alice)
  await alice.getByRole('button', { name: /^Shared with/ }).click()
  await alice.getByRole('button', { name: 'New read link' }).click()
  const links = async () => (await (await alice.request.get(`/api/docs/${alice.url().split('/n/')[1]}/links`)).json()).links
  await expect.poll(async () => (await links()).length).toBe(1)
  const guest = await (await browser.newContext()).newPage()
  await guest.goto(`/s/${(await links())[0].token}`)
  await drawn(block(guest))
  expect((await box(guest)).width).toBeCloseTo(custom.width, -1)
  await expect(body(guest).locator('.photo-resize')).toBeHidden()
})

test('on a phone, dragging the corner resizes a photo while tapping it still opens the viewer', async ({ browser }) => {
  phoneOnly()
  const page = await phone(browser)
  await newNote(page, 'Trip')
  await page.keyboard.press('Enter')
  await tool(page, 'Photo').click()
  await choose(page, await picture(page, 800, 600), () => tool(page, 'Choose photo').click())
  await drawn(block(page))

  const handle = body(page).locator('.photo-resize')
  await expect(handle).toBeVisible()
  await expect(handle).toHaveCSS('opacity', '1')
  const before = (await block(page).boundingBox())!
  const h = (await handle.boundingBox())!
  const [x0, y0] = [h.x + h.width / 2, h.y + h.height / 2]
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y: y!, id: 0 }] })
  await touch('touchStart', x0, y0)
  await touch('touchMove', x0 - 60, y0 - 45)
  await touch('touchMove', x0 - 110, y0 - 80)
  await touch('touchEnd')

  await expect(viewer(page)).toHaveCount(0)
  const after = (await block(page).boundingBox())!
  expect(after.width).toBeCloseTo(before.width - 110, -1)
  expect(after.width / after.height).toBeCloseTo(4 / 3, 1)

  // Double-tapping the handle (even with slight finger drift) resets the photo without letting touch reach the editor.
  const h2 = (await handle.boundingBox())!
  const [x1, y1] = [h2.x + h2.width / 2, h2.y + h2.height / 2]
  const selBefore = await body(page).evaluate((el) => {
    const { selection } = (el as HTMLElement & { editor: Editor }).editor.state
    let touchReachedEditor = false
    el.addEventListener('touchstart', () => (touchReachedEditor = true), { once: true })
    ;(window as unknown as { touchReachedEditor: () => boolean }).touchReachedEditor = () => touchReachedEditor
    return [selection.from, selection.to]
  })
  await touch('touchStart', x1, y1)
  await touch('touchMove', x1 + 4, y1 + 2)
  await touch('touchEnd')
  await touch('touchStart', x1, y1)
  await touch('touchEnd')
  await expect.poll(async () => (await block(page).boundingBox())!.width).toBeCloseTo(before.width, -1)
  expect(await page.evaluate(() => (window as unknown as { touchReachedEditor: () => boolean }).touchReachedEditor())).toBe(false)
  expect(
    await body(page).evaluate((el) => {
      const { selection } = (el as HTMLElement & { editor: Editor }).editor.state
      return [selection.from, selection.to]
    }),
  ).toEqual(selBefore)

  await block(page).tap()
  await expect(viewer(page)).toBeVisible()
})

test('resizing a photo near the bottom of a long note keeps the top of the note still in both directions', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n')
  await newNote(page, 'Trip', lines)
  await addPhoto(page, 800, 600)
  await drawn(block(page))

  await page.evaluate(() => {
    const scroller = document.querySelector('[data-body]')!
    scroller.scrollTop = scroller.scrollHeight
  })
  const position = () =>
    page.evaluate(() => ({
      scrollTop: Math.round(document.querySelector('[data-body]')!.scrollTop),
      top: Math.round(document.querySelector('.photo-block')!.getBoundingClientRect().top),
    }))
  const before = await position()

  const handle = body(page).locator('.photo-resize')
  const drag = async (dx: number, dy: number) => {
    await block(page).hover()
    const h = (await handle.boundingBox())!
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 + dx, h.y + h.height / 2 + dy, { steps: 5 })
    expect(await position()).toEqual(before)
    await page.mouse.up()
    expect(await position()).toEqual(before)
  }

  // Shrinking, shrinking again, and growing all leave the top of the photo and note fixed.
  await drag(-150, -110)
  await drag(-80, -60)
  await drag(280, 210)
  await drag(-160, -120)

  // Scrolling back up releases the held scroll floor cleanly.
  await page.evaluate(() => {
    document.querySelector('[data-body]')!.scrollTop = 0
  })
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLElement>('.editor-body')!.style.minHeight)).toBe('')
})

test('a task photo sits uncropped under its line, resizes from its corner, pushes lines below, and syncs', async ({ browser }) => {
  const b = `bob-${uid()}`
  const [bob, alice] = await Promise.all([signIn(browser, b), signIn(browser, `alice-${uid()}`)])
  await newNote(alice, 'Groceries', 'gochugaru')
  await tool(alice, 'Task list').click()
  await alice.keyboard.press('Enter')
  await alice.keyboard.insertText('eggs')
  await body(alice).locator('li p', { hasText: 'gochugaru' }).click()
  await addPhoto(alice, 800, 600)
  await drawn(onTask(alice, 'gochugaru'))
  await shareWith(alice, b)
  await row(bob, 'Groceries').click()
  await drawn(onTask(bob, 'gochugaru'))

  const photo = (page: Page) => onTask(page, 'gochugaru')
  const taskText = body(alice).locator('li p', { hasText: 'gochugaru' })
  const nextTask = body(alice).locator('li p', { hasText: 'eggs' })
  const initial = (await photo(alice).boundingBox())!
  // 4:3 landscape fits uncropped in 8rem (128x96) underneath the line, above the next task.
  expect([Math.round(initial.width), Math.round(initial.height)]).toEqual([128, 96])
  expect(initial.y).toBeGreaterThan((await taskText.boundingBox())!.y)
  expect((await nextTask.boundingBox())!.y).toBeGreaterThanOrEqual(initial.y + initial.height)

  const handle = body(alice).locator('li', { hasText: 'gochugaru' }).locator('.photo-resize')
  await photo(alice).hover()
  await expect(handle).toBeVisible()
  const h = (await handle.boundingBox())!
  await alice.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await alice.mouse.down()
  await alice.mouse.move(h.x + h.width / 2 + 160, h.y + h.height / 2 + 120, { steps: 5 })
  await alice.mouse.up()

  await expect(viewer(alice)).toHaveCount(0)
  const wider = (await photo(alice).boundingBox())!
  expect(wider.width).toBeCloseTo(initial.width + 160, -1)
  expect(wider.width / wider.height).toBeCloseTo(4 / 3, 1)
  // Growing the photo pushes the task below it down so nothing overlaps.
  expect((await nextTask.boundingBox())!.y).toBeGreaterThanOrEqual(wider.y + wider.height)
  // Syncs to Bob.
  await expect.poll(async () => (await photo(bob).boundingBox())!.width).toBeCloseTo(wider.width, -1)

  // Moving the task keeps its resized width, and Undo/double-click work as on block photos.
  await body(alice).locator('li p', { hasText: 'gochugaru' }).click()
  await alice.keyboard.press('Alt+Shift+ArrowDown')
  await expect(body(alice).locator('li')).toHaveText(['eggs', 'gochugaru'])
  expect((await photo(alice).boundingBox())!.width).toBeCloseTo(wider.width, -1)

  await photo(alice).hover()
  await handle.dblclick()
  await expect.poll(async () => (await photo(alice).boundingBox())!.width).toBeCloseTo(initial.width, -1)

  // Replacing the task's photo resets any custom width to the new photo's default.
  await photo(alice).hover()
  const h2 = (await handle.boundingBox())!
  await alice.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2)
  await alice.mouse.down()
  await alice.mouse.move(h2.x + h2.width / 2 + 140, h2.y + h2.height / 2 + 100, { steps: 4 })
  await alice.mouse.up()
  await expect.poll(async () => (await photo(alice).boundingBox())!.width).toBeGreaterThan(220)
  await addPhoto(alice, 600, 900)
  await expect.poll(async () => Math.round((await photo(alice).boundingBox())?.width ?? 0)).toBe(85)
})

test('an AI agent gets the note’s photos as files', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Garden', 'tomatoes')
  await addPhoto(page)
  await drawn(block(page))
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('soil')
  await tool(page, 'Task list').click()
  await addPhoto(page)
  await drawn(onTask(page, 'soil'))
  const token = crypto.randomUUID()
  const note = page.url().split('/n/')[1]
  // The server knows the note once it has synced.
  await expect.poll(async () => (await page.request.post(`/api/docs/${note}/links`, { data: { token, read_only: true } })).ok()).toBe(true)
  const folder = test.info().outputPath()
  mkdirSync(folder, { recursive: true })
  const show = () =>
    execFileSync('node', [resolve('scripts/note.mjs'), `${test.info().project.use.baseURL}/s/${token}`, 'show'], {
      cwd: folder,
      encoding: 'utf8',
    })
  await expect.poll(show).toMatch(/tomatoes\n+!\[\]\(\S+\.jpg\)[^]*- \[ \] soil !\[\]\(\S+\.jpg\)/)
  for (const [, file] of show().matchAll(/!\[\]\((\S+)\)/g)) {
    expect(readFileSync(file).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]))
  }
})
