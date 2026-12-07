import { expect, type Page } from '@playwright/test'
import * as Y from 'yjs'
import { lineEnd, newNote, row, settle, shareWith, signIn, test, typeAtEnd, uid } from './helpers'

// The editor's text without remote caret name labels, which linger for 5 s after another device edits.
const bodyText = (page: Page) =>
  page.locator('.editor-body').evaluate((el) => {
    const clone = el.cloneNode(true) as HTMLElement
    for (const label of clone.querySelectorAll('.collaboration-carets__caret')) label.remove()
    return clone.textContent ?? ''
  })

test('History shows an older version read-only, and Restore brings it back for everyone on the note', async ({
  browser,
}) => {
  const b = `bob-${uid()}`
  const [bob, alice] = await Promise.all([signIn(browser, b), signIn(browser, `alice-${uid()}`)])
  await newNote(alice, 'Groceries', 'milk')
  await shareWith(alice, b)
  await row(bob, 'Groceries').click()
  await expect.poll(() => bodyText(bob)).toBe('milk')

  const history = `/api/docs/${alice.url().split('/n/')[1]}/history`
  const { rows } = await (await alice.request.get(history)).json()
  const [before, at] = rows.at(-1)
  await typeAtEnd(alice, ' eggs')
  await expect.poll(() => bodyText(bob)).toBe('milk eggs')

  // Versions a minute apart would take a minute to write, so the rows up to `before` read as one minute five minutes ago.
  await alice.route(`**${history}`, async (route) => {
    const response = await route.fetch()
    const earlier = new Date(Date.parse(at) - 5 * 60_000).toISOString()
    const { rows } = await response.json()
    const json = { rows: rows.map(([seq, at, update]: [number, string, string]) => [seq, seq <= before ? earlier : at, update]) }
    await route.fulfill({ response, json })
  })

  await alice.getByRole('button', { name: 'More' }).click()
  await alice.getByRole('button', { name: 'History' }).click()
  const versions = alice.getByRole('group', { name: 'Versions' }).getByRole('button')
  await expect(versions.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(alice.locator('.editor-body')).toHaveText('milk eggs')
  await versions.last().click()
  await expect(alice.locator('.editor-body')).toHaveText('milk')
  await expect(alice.locator('.editor-body')).toHaveAttribute('contenteditable', 'false')

  await alice.getByRole('button', { name: 'Restore' }).click()
  await expect(alice.getByRole('group', { name: 'Versions' })).toHaveCount(0)
  await expect.poll(() => bodyText(alice)).toBe('milk')
  await expect(alice.locator('.editor-body')).toHaveAttribute('contenteditable', 'true')
  await expect.poll(() => bodyText(bob)).toBe('milk')

  await alice.context().setOffline(true)
  await expect(alice.locator('main').getByRole('img', { name: 'Offline' })).toBeVisible()
  await alice.getByRole('button', { name: 'More' }).click()
  await alice.getByRole('button', { name: 'History' }).click()
  await expect(alice.getByText('History needs a connection.')).toBeVisible()
  await alice.getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(() => bodyText(alice)).toBe('milk')
})

test('History opens a version at this device’s cursor, or at its end, and back at a version where it was scrolled', async ({
  browser,
}) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  const addLines = (from: number, to: number) =>
    page.locator('.editor-body').evaluate(
      (el, [start, end]) => {
        const { editor } = el as HTMLElement & { editor: import('@tiptap/react').Editor }
        const content = Array.from({ length: end - start + 1 }, (_, i) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: `line ${start + i}` }],
        }))
        if (start === 1) editor.commands.setContent(content)
        else editor.commands.insertContentAt(editor.state.doc.content.size, content)
      },
      [from, to] as const,
    )
  await newNote(page, 'Long')
  await page.keyboard.press('Enter')
  await expect(page.locator('.editor-body')).toBeFocused()
  await addLines(1, 40)
  // Another device of hers shows what has reached the server.
  const other = await signIn(browser, name)
  await row(other, 'Long').click()
  const line = (p: Page, n: number) => p.locator('.editor-body p').getByText(`line ${n}`, { exact: true })
  await expect(line(other, 40)).toBeAttached()
  const history = `/api/docs/${page.url().split('/n/')[1]}/history`
  const { rows } = await (await page.request.get(history)).json()
  const [before, at] = rows.at(-1)
  await addLines(41, 80)
  await expect(line(other, 80)).toBeAttached()
  await line(page, 60).click()

  await page.route(`**${history}`, async (route) => {
    const response = await route.fetch()
    const earlier = new Date(Date.parse(at) - 5 * 60_000).toISOString()
    const { rows } = await response.json()
    const json = { rows: rows.map(([seq, at, update]: [number, string, string]) => [seq, seq <= before ? earlier : at, update]) }
    await route.fulfill({ response, json })
  })
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  const versions = page.getByRole('group', { name: 'Versions' }).getByRole('button')
  await expect(line(page, 60)).toBeInViewport()
  await expect(line(page, 80)).not.toBeInViewport()

  await versions.last().click()
  await expect(line(page, 60)).toHaveCount(0)
  await expect(line(page, 40)).toBeInViewport()
  await expect(line(page, 1)).not.toBeInViewport()
  await page.locator('.editor-body').evaluate((body) => (body.parentElement!.scrollTop = 0))
  await versions.first().click()
  await expect(line(page, 60)).toBeInViewport()
  await versions.last().click()
  await expect(line(page, 1)).toBeInViewport()
})

test('a wheel or a chevron scrolls a long row of versions sideways, and never up and down under Retro’s taller tab', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Retro 95' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  const history = `/api/docs/${page.url().split('/n/')[1]}/history`
  await page.route(`**${history}`, async (route) => {
    const response = await route.fetch()
    const { rows } = await response.json()
    const doc = new Y.Doc()
    for (const [, , update] of rows) Y.applyUpdate(doc, Buffer.from(update, 'base64'))
    const last: number = rows.at(-1)[0]
    const base = Date.now() - 41 * 3_600_000
    const initial = rows.map(([seq, , update]: [number, string, string]) => [seq, new Date(base).toISOString(), update])
    const hours = Array.from({ length: 40 }, (_, i) => {
      const sv = Y.encodeStateVector(doc)
      doc.getMap('meta').set('title', `Groceries ${i}`)
      return [
        last + i + 1,
        new Date(base + (i + 1) * 3_600_000).toISOString(),
        Buffer.from(Y.encodeStateAsUpdate(doc, sv)).toString('base64'),
      ]
    })
    await route.fulfill({ response, json: { rows: [...initial, ...hours] } })
  })
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  const versions = page.getByRole('group', { name: 'Versions' })
  const left = page.getByRole('button', { name: 'Scroll versions left' })
  await expect(left).toBeHidden()
  await page.getByRole('button', { name: 'Scroll versions right' }).click()
  await expect(left).toBeVisible()
  const scrolled = await versions.evaluate((el) => el.scrollLeft)
  expect(scrolled).toBeGreaterThan(0)
  await versions.hover()
  await page.mouse.wheel(0, 400)
  await expect.poll(() => versions.evaluate((el) => el.scrollLeft)).toBeGreaterThan(scrolled)
  expect(await versions.evaluate((el) => el.scrollTop)).toBe(0)
})

test('History collapses identical neighboring versions to the earliest one, and keeps a real revert', async ({
  browser,
}) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await newNote(page, 'Groceries', 'milk')
  await page.getByRole('button', { name: 'Task list', exact: true }).click()
  const other = await signIn(browser, name)
  await row(other, 'Groceries').click()
  await expect(other.locator('.editor-body ul[data-type="taskList"] li')).toHaveText('milk')

  const history = `/api/docs/${page.url().split('/n/')[1]}/history`
  const lastSeq = async () => ((await (await page.request.get(history)).json()).rows.at(-1) as [number])[0]
  const s1 = await lastSeq()

  // An invisible metadata write in a later minute collapses into the version before it.
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(lastSeq).toBeGreaterThan(s1)
  const s2 = await lastSeq()

  // A visible edit, then a revert back to the original text (A -> B -> A).
  await page.locator('.editor-body li p').click()
  await page.keyboard.press(lineEnd)
  await settle(page)
  await page.keyboard.insertText(' eggs')
  await expect.poll(() => bodyText(other)).toBe('milk eggs')
  const s3 = await lastSeq()

  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
  await expect.poll(() => bodyText(other)).toBe('milk')

  const base = Date.parse('2026-01-10T06:00:00.000Z')
  const at = (minute: number) => new Date(base + minute * 60_000).toISOString()
  await page.route(`**${history}`, async (route) => {
    const response = await route.fetch()
    const { rows } = await response.json()
    const doc = new Y.Doc()
    for (const [, , update] of rows) Y.applyUpdate(doc, Buffer.from(update, 'base64'))
    const last: number = rows.at(-1)[0]

    // Invisible fold id and assignedBy attributes, then an edit-and-revert in a later minute.
    const sv1 = Y.encodeStateVector(doc)
    const item = doc.getXmlFragment('content').querySelectorAll('taskItem')[0] as Y.XmlElement
    item.setAttribute('id', 'fold-1')
    item.setAttribute('assignedBy', 'someone')
    const attrs = [last + 1, at(20), Buffer.from(Y.encodeStateAsUpdate(doc, sv1)).toString('base64')]

    const sv2 = Y.encodeStateVector(doc)
    const text = (item.get(0) as Y.XmlElement).get(0) as Y.XmlText
    text.insert(text.length, ' x')
    text.delete(text.length - 2, 2)
    const reverted = [last + 2, at(25), Buffer.from(Y.encodeStateAsUpdate(doc, sv2)).toString('base64')]

    const stamped = rows.map(([seq, , update]: [number, string, string]) => [
      seq,
      at(seq <= s1 ? 0 : seq <= s2 ? 5 : seq <= s3 ? 10 : 15),
      update,
    ])
    await route.fulfill({ response, json: { rows: [...stamped, attrs, reverted] } })
  })

  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  const versions = page.getByRole('group', { name: 'Versions' }).getByRole('button')
  await expect(versions).toHaveCount(3)

  await expect(page.locator('.editor-body')).toHaveText('milk')
  await versions.nth(1).click()
  await expect(page.locator('.editor-body')).toHaveText('milk eggs')
  await versions.nth(2).click()
  await expect(page.locator('.editor-body')).toHaveText('milk')

  // Identical runs keep their earliest timestamp (+0m, not +5m; +15m, not +20m/+25m).
  const expected = await page.evaluate(
    (times) =>
      times.map((t) => {
        const d = new Date(t)
        const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
        return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`
      }),
    [at(15), at(10), at(0)],
  )
  await expect(versions).toHaveText(expected)
})

test('Restore never brings back an assignment alert', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await page.getByRole('button', { name: 'Task list', exact: true }).click()
  const history = `/api/docs/${page.url().split('/n/')[1]}/history`
  // Wait for the task list update to reach the server before reading history.
  await expect
    .poll(async () => {
      const { rows } = await (await page.request.get(history)).json()
      const doc = new Y.Doc()
      for (const [, , update] of rows) Y.applyUpdate(doc, Buffer.from(update, 'base64'))
      return doc.getXmlFragment('content').querySelectorAll('taskItem').length
    })
    .toBe(1)

  // Assigned along with a new word, then the server takes `assignedBy` off again, which shows nothing.
  await page.route(`**${history}`, async (route) => {
    const response = await route.fetch()
    const { rows } = await response.json()
    const doc = new Y.Doc()
    for (const [, , update] of rows) Y.applyUpdate(doc, Buffer.from(update, 'base64'))
    const last: number = rows.at(-1)[0]
    const item = doc.getXmlFragment('content').querySelectorAll('taskItem')[0] as Y.XmlElement
    const sv1 = Y.encodeStateVector(doc)
    item.setAttribute('assignedBy', 'someone')
    ;((item.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(4, ' eggs')
    const assigned = [last + 1, '2026-01-10T06:05:00.000Z', Buffer.from(Y.encodeStateAsUpdate(doc, sv1)).toString('base64')]
    const sv2 = Y.encodeStateVector(doc)
    item.removeAttribute('assignedBy')
    const taken = [last + 2, '2026-01-10T06:10:00.000Z', Buffer.from(Y.encodeStateAsUpdate(doc, sv2)).toString('base64')]
    await route.fulfill({ response, json: { rows: [...rows, assigned, taken] } })
  })

  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.locator('.editor-body')).toHaveText('milk eggs')
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.locator('.editor-body')).toHaveText('milk eggs')
  const assignedBy = await page.evaluate(() => {
    const editor = (document.querySelector('.editor-body') as HTMLElement & { editor: import('@tiptap/react').Editor }).editor
    let found: unknown = 'missing'
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'taskItem') found = node.attrs.assignedBy
    })
    return found
  })
  expect(assignedBy).toBeNull()
})

test('under Retro, Restore and Cancel sit in a row at the bottom of the window, not in the title bar', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Retro 95' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  const restore = page.getByRole('button', { name: 'Restore' })
  const cancel = page.getByRole('button', { name: 'Cancel' })
  await expect(restore).toBeVisible()
  const body = (await page.locator('[data-body]').boundingBox())!
  const [r, c] = [(await restore.boundingBox())!, (await cancel.boundingBox())!]
  expect(r.y).toBeGreaterThanOrEqual(body.y + body.height)
  expect(c.y).toBe(r.y)
  expect(c.x).toBeGreaterThan(r.x)
})
