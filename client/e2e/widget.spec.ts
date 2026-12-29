import { expect, type Page } from '@playwright/test'
import { lineEnd, localRows, newNote, phoneOnly, row, settle, signIn, test, uid } from './helpers'

// Desktop Chromium can't open the Android app, so the hand-off shows up as a failed request.
const handOff = async (page: Page) => {
  const request = await page.waitForEvent('requestfailed', (r) => r.url().startsWith('intent://'))
  return new URL(request.url().replace('intent://', 'https://')).searchParams
}

test('the widget picker is the tree: choosing a note hands it to the app instead of opening it', async ({ browser }) => {
  phoneOnly()
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  const groceries = page.url().split('/n/')[1]
  await newNote(page, 'Chores')
  const chores = page.url().split('/n/')[1]

  await page.addInitScript(() => Object.assign(window, { nicheNotesApp: { version: 0 } }))
  await page.goto('/widget/7')
  await expect(page.getByText('Tap a note to show it in the widget')).toBeVisible()
  const fromRow = handOff(page)
  await row(page, 'Groceries').click()
  expect(Object.fromEntries(await fromRow)).toEqual({ id: '7', note: groceries, title: 'Groceries', token: expect.any(String) })
  await expect(page.locator('.editor-body')).toHaveCount(0)

  const fromSearch = handOff(page)
  await page.getByPlaceholder('Search notes').fill('chor')
  await page.keyboard.press('Enter')
  expect((await fromSearch).get('note')).toBe(chores)

  await page.context().setOffline(true)
  await expect(page.getByText('Connect to the internet to add the widget')).toBeVisible()
})

test('a widget reads its note as lines with the token from the hand-off, without a session', async ({
  browser,
  request,
}) => {
  phoneOnly()
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'milk')
  await page.getByRole('button', { name: 'Task list', exact: true }).click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('eggs')
  await page.getByRole('button', { name: 'Indent', exact: true }).click()
  await page.getByRole('button', { name: 'Bullet list', exact: true }).click()
  await page.locator('.editor-body [role=checkbox]').click()

  const color = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
  const ink =
    (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim())) === '#111'
      ? '#111111'
      : '#FFFFFF'

  await page.addInitScript(() => Object.assign(window, { nicheNotesApp: { version: 0 } }))
  await page.goto('/widget/7')
  const picked = handOff(page)
  await row(page, 'Groceries').click()
  const headers = { authorization: `Bearer ${(await picked).get('token')}` }
  await expect
    .poll(async () => (await request.get('/api/widget', { headers })).json())
    .toEqual({
      title: 'Groceries',
      color,
      ink,
      look: null,
      plant: null,
      rows: [
        { line: 'milk', text: 'milk', depth: 0, checked: true },
        { line: '• eggs', text: 'eggs', depth: 1 },
      ],
    })
})

test('the notes widget gets all the notes as the tree shows them, with nothing to pick', async ({ browser, request }) => {
  phoneOnly()
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Chores')
  const chores = page.url().split('/n/')[1]
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Pin', exact: true }).click()
  await newNote(page, 'Groceries')
  const groceries = page.url().split('/n/')[1]
  // Wait for the new note's updates to be acknowledged before leaving the page.
  await expect.poll(() => localRows(page)).toMatchObject({ unsent: 0 })

  await page.addInitScript(() => Object.assign(window, { nicheNotesApp: { version: 0 } }))
  const picked = handOff(page)
  await page.goto('/widget/7?tree')
  const query = await picked
  await expect(page.getByText('Tap a note to show it in the widget')).toHaveCount(0)
  expect(Object.fromEntries(query)).toEqual({ id: '7', note: 'tree', title: 'Notes', token: expect.any(String) })
  const headers = { authorization: `Bearer ${query.get('token')}` }
  await expect
    .poll(async () => (await (await request.get('/api/widget', { headers })).json()).rows)
    .toEqual([
      { line: 'Chores', depth: 0, note: chores },
      { line: 'Groceries', depth: 0, note: groceries },
    ])
})

test('the widget picker does not mint or hand off a token outside the app', async ({ browser }) => {
  phoneOnly()
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries')
  const leaked: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/widget_token') || r.url().startsWith('intent://')) leaked.push(r.url())
  })

  await page.goto('/widget/7?tree')
  await expect(row(page, 'Groceries')).toBeVisible()
  await row(page, 'Groceries').click()
  await page.waitForTimeout(200)
  expect(leaked).toEqual([])
})

test('a Due widget reads the dated lines with the app\'s sign-in, its box ticks one the way Done does, and it folds the app\'s sections', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Chores', 'Milk')
  const chores = page.url().split('/n/')[1]
  await page.getByRole('button', { name: 'Task list', exact: true }).click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('pay rent today')
  await page.keyboard.press('Enter')
  await page.keyboard.type('water plants every day')
  await page.keyboard.press('Enter')

  const day = (offset: number) => {
    const date = new Date()
    date.setDate(date.getDate() + offset)
    return date.toLocaleDateString('sv')
  }
  const rows = async () => (await (await page.request.get(`/api/widget/due?today=${day(0)}`)).json()).rows
  await expect
    .poll(rows)
    .toEqual([
      { note: chores, title: 'Chores', text: 'pay rent', due: day(0), next: null },
      { note: chores, title: 'Chores', text: 'water plants', due: day(0), next: day(1) },
    ])

  // The box sends what the row says.
  for (const [text, change] of [
    ['pay rent', { checked: true }],
    ['water plants', { move_to: day(1), done: true }],
  ] as const) {
    const done = await page.request.patch(`/api/docs/${chores}/line`, { data: { due: day(0), text, ...change } })
    expect(done.status()).toBe(204)
  }
  await expect.poll(rows).toEqual([{ note: chores, title: 'Chores', text: 'water plants', due: day(1), next: day(2) }])

  // A fold from the widget folds the app's Due list too, while it is open.
  await page.goto('/')
  await page.getByRole('button', { name: /^Due \(/ }).click()
  const tomorrow = page.getByRole('button', { name: /^Tomorrow/ })
  await expect(tomorrow).toHaveAttribute('aria-expanded', 'true')
  const fold = await page.request.patch('/api/widget/due', { data: { section: 'Tomorrow', collapsed: true } })
  expect(fold.status()).toBe(204)
  await expect(tomorrow).toHaveAttribute('aria-expanded', 'false')
  expect((await (await page.request.get(`/api/widget/due?today=${day(0)}`)).json()).collapsed).toEqual(['Tomorrow'])
})

test('a tap on a line in a widget opens the note at that line, over the list, and asks for the keyboard', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  // What the focused line looked like when the page asked for the keyboard, and Chrome's way to hand a link to the
  // running app.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'virtualKeyboard', {
      value: { show: () => ((window as unknown as { asked: string }).asked = document.activeElement!.outerHTML.slice(0, 200)) },
    })
    Object.defineProperty(window, 'launchQueue', {
      value: { setConsumer: (consumer: unknown) => Object.assign(window, { launch: consumer }) },
    })
  })
  await newNote(page, 'Trip', 'Passport')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Bullet list', exact: true }).click()
  await page.keyboard.type('Charger')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Socks')
  const note = page.url()
  // The widget opens a note this device saved long ago.
  const saved = (id: string) =>
    new Promise<boolean>((resolve) => {
      indexedDB.open('niche-notes').onsuccess = (e) => {
        const rows = (e.target as IDBOpenDBRequest).result.transaction('updates').objectStore('updates').getAll()
        rows.onsuccess = () => resolve(rows.result.filter((row) => row.doc === id).every((row) => row.seq != null))
      }
    })
  await expect.poll(() => page.evaluate(saved, note.split('/n/')[1])).toBe(true)

  for (const [line, typed] of [
    ['Charger', 'Charger!'],
    ['Passport', 'Passport!'],
  ]) {
    // A widget names the note as /?n=<id>, so Chrome hands the link to the open page.
    await page.goto(`/?${new URLSearchParams({ n: note.split('/n/')[1], line })}`)
    await expect(page.locator('.editor-body')).toBeFocused()
    expect(await page.evaluate(() => (window as unknown as { asked: string }).asked)).toContain('virtualkeyboardpolicy="manual"')
    await expect(page.locator('.editor-body')).not.toHaveAttribute('virtualkeyboardpolicy')
    await page.keyboard.type('!')
    await expect(page.locator('.editor-body p').getByText(typed, { exact: true })).toBeVisible()
  }

  // A tap on another line, with the note still open in the running app, goes to that line and asks again.
  await page.evaluate(
    (targetURL) => {
      const app = window as unknown as { asked: string; launch(params: { targetURL: string }): void }
      app.asked = ''
      app.launch({ targetURL })
    },
    `${new URL('/', note)}?${new URLSearchParams({ n: note.split('/n/')[1], line: 'Socks' })}`,
  )
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked: string }).asked)).toContain('manual')
  await page.keyboard.type('!')
  await expect(page.locator('.editor-body p').getByText('Socks!', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
})

test('a widget line edited since opens the note at its cursor, in the middle, and again once a keyboard shortens the page', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Long', 'line 1')
  for (let i = 2; i <= 40; i++) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(`line ${i}`)
  }
  const id = page.url().split('/n/')[1]
  const saved = () => page.evaluate((id) => localStorage.getItem(`cursor:${id}`), id)
  const typed = await saved()
  await page.locator('.editor-body p').getByText('line 30', { exact: true }).click()
  await expect.poll(saved).not.toBe(typed)
  // The test types faster than the device stores, and the note would open without its last lines.
  await expect.poll(() => localRows(page)).toMatchObject({ unsent: 0 })
  await page.goto(`/?${new URLSearchParams({ n: id, line: 'line 30 as it read before' })}`)
  await expect(page.locator('.editor-body')).toBeFocused()
  // Where the cursor's line sits in the note's view, from 0 at its top to 1 at its bottom.
  const cursor = () =>
    page.evaluate(() => {
      const line = getSelection()!.anchorNode!.parentElement!.closest('p')!.getBoundingClientRect()
      const view = document.querySelector('.editor-body')!.closest('.overflow-y-auto')!.getBoundingClientRect()
      return Math.round(((line.top + line.height / 2 - view.top) / view.height) * 10) / 10
    })
  await expect.poll(cursor).toBeLessThanOrEqual(0.6)
  expect(await cursor()).toBeGreaterThanOrEqual(0.4)

  // The keyboard a widget raises comes up just after the note opens.
  await page.setViewportSize({ width: 1280, height: 360 })
  await expect.poll(cursor).toBeLessThanOrEqual(0.6)
  expect(await cursor()).toBeGreaterThanOrEqual(0.4)
})

test('tapping an empty or repeated line in a widget opens the note at that exact line', async ({ browser, request }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'launchQueue', {
      value: { setConsumer: (consumer: unknown) => Object.assign(window, { launch: consumer }) },
    })
  })
  await newNote(page, 'List', 'milk')
  const id = page.url().split('/n/')[1]
  await page.getByRole('button', { name: 'Task list', exact: true }).click()
  for (const text of ['x', 'milk', 'y', 'bread']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(text)
  }
  for (const placeholder of ['x', 'y']) {
    await page.locator('.editor-body p', { hasText: new RegExp(`^${placeholder}$`) }).click()
    await settle(page)
    await page.keyboard.press(lineEnd)
    await settle(page)
    await page.keyboard.press('Backspace')
  }
  await expect(page.locator('.editor-body li p')).toHaveText(['milk', '', 'milk', '', 'bread'])

  const { token } = (await (await page.request.get(`/api/docs/${id}/widget_token`)).json()) as { token: string }
  const headers = { authorization: `Bearer ${token}` }
  const rows = async () => (await (await request.get('/api/widget', { headers })).json()).rows
  await expect.poll(rows).toEqual([
    { line: 'milk', text: 'milk', depth: 0, checked: false },
    { line: '', text: '', depth: 0, checked: false },
    { line: 'milk', text: 'milk', depth: 0, checked: false, at: 1 },
    { line: '', text: '', depth: 0, checked: false, at: 1 },
    { line: 'bread', text: 'bread', depth: 0, checked: false },
  ])

  await page.goto(`/?${new URLSearchParams({ n: id, line: '', at: '1' })}`)
  await expect(page.locator('.editor-body')).toBeFocused()
  await page.keyboard.type('second')
  await expect(page.locator('.editor-body li p')).toHaveText(['milk', '', 'milk', 'second', 'bread'])
  await expect.poll(() => rows().then((r: { text: string }[]) => r.map((x) => x.text))).toEqual([
    'milk',
    '',
    'milk',
    'second',
    'bread',
  ])

  await page.goto(`/?${new URLSearchParams({ n: id, line: '' })}`)
  await expect(page.locator('.editor-body')).toBeFocused()
  await page.keyboard.type('first')
  await expect(page.locator('.editor-body li p')).toHaveText(['milk', 'first', 'milk', 'second', 'bread'])

  await page.evaluate(
    (targetURL) => (window as unknown as { launch(params: { targetURL: string }): void }).launch({ targetURL }),
    `${new URL('/', page.url())}?${new URLSearchParams({ n: id, line: 'milk', at: '1' })}`,
  )
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('milk')
  await page.keyboard.type('!')
  await expect(page.locator('.editor-body li p')).toHaveText(['milk', 'first', 'milk!', 'second', 'bread'])
})

test('tapping the Due widget opens the Due list, on a fresh start and over an open note', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'launchQueue', {
      value: { setConsumer: (consumer: unknown) => Object.assign(window, { launch: consumer }) },
    })
  })
  await newNote(page, 'Chores', 'Milk')
  await page.getByRole('button', { name: 'Task list', exact: true }).click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('pay rent today')
  await page.keyboard.press('Enter')
  const due = page.getByRole('button', { name: /^Due \(/ })
  await expect(due).toHaveAccessibleName('Due (1)')

  await page.goto('/?due')
  await expect(due).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('list', { name: 'Today' }).getByRole('button', { name: /pay rent/ })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)

  await due.click()
  await expect(due).toHaveAttribute('aria-pressed', 'false')
  await row(page, 'Chores').click()
  await expect(page).toHaveURL(/\/n\//)
  await page.getByPlaceholder('Search notes').fill('chores')

  await page.evaluate(
    (targetURL) => (window as unknown as { launch(params: { targetURL: string }): void }).launch({ targetURL }),
    `${new URL('/', page.url())}?due`,
  )
  await expect(page).toHaveURL(/\/$/)
  await expect(due).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByPlaceholder('Search notes')).toHaveValue('')
  await expect(page.getByRole('list', { name: 'Today' }).getByRole('button', { name: /pay rent/ })).toBeVisible()
})
