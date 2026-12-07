import { expect, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/react'
import { lineEnd, lineStart, newNote, phoneOnly, row, settle, signIn, test, uid } from './helpers'

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const body = (page: Page) => page.locator('.editor-body')

// Which list buttons the bar shows as on.
async function pressed(page: Page) {
  const on: string[] = []
  for (const name of ['Task list', 'Bullet list', 'Numbered list']) {
    if ((await tool(page, name).getAttribute('aria-pressed')) === 'true') on.push(name)
  }
  return on
}

async function checklist(page: Page, first: string, ...rest: string[]) {
  await newNote(page, 'Lists', first)
  await tool(page, 'Task list').click()
  for (const line of rest) {
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(line)
  }
}

test('a bullet under a checkbox shows its bullet, and the bar marks only the line it is on', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Parent', 'Child')
  await tool(page, 'Indent').click()
  expect(await pressed(page)).toEqual(['Task list'])

  await tool(page, 'Bullet list').click()
  const bullet = body(page).locator('ul[data-type="taskList"] ul:not([data-type]) > li')
  await expect(bullet).toHaveText('Child')
  expect(await bullet.evaluate((li) => getComputedStyle(li).display)).toBe('list-item')
  expect(await pressed(page)).toEqual(['Bullet list'])

  // Off again: a plain line under the parent. The parent keeps its checkbox.
  await tool(page, 'Bullet list').click()
  await expect(body(page).locator('li')).toHaveCount(1)
  await expect(body(page).locator('[role=checkbox]')).toHaveCount(1)
  expect(await pressed(page)).toEqual([])

  // And a checkbox of its own, nested under the parent, which still has its own.
  await tool(page, 'Task list').click()
  await expect(body(page).locator('ul[data-type="taskList"] ul[data-type="taskList"] > li p')).toHaveText('Child')
  await expect(body(page).locator('[role=checkbox]')).toHaveCount(2)
  expect(await pressed(page)).toEqual(['Task list'])
})

test('switching list type converts the whole level and leaves nested lists alone', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'One', 'Two', 'Sub')
  await tool(page, 'Indent').click()
  await page.keyboard.press('ArrowUp')

  await tool(page, 'Bullet list').click()
  await expect(body(page).locator('> ul:not([data-type]) > li')).toHaveCount(2)
  await expect(body(page).locator('[role=checkbox]')).toHaveCount(1)
  expect(await pressed(page)).toEqual(['Bullet list'])
})

test('Tab indents the bullet the cursor is on, not the checkbox above it', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'One', 'Two', 'b1')
  await tool(page, 'Indent').click()
  await tool(page, 'Bullet list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('b2')
  await page.keyboard.press('Tab')
  await expect(body(page).locator('ul:not([data-type]) ul:not([data-type]) > li')).toHaveText('b2')
  await expect(body(page).locator('[role=checkbox]')).toHaveCount(2)
})

test('Shift+Tab, Outdent and Enter on an empty mixed-type sub-item lift it into the outer list as that list type', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Parent task', 'First step')
  await tool(page, 'Indent').click()
  await tool(page, 'Numbered list').click()
  await page.keyboard.press('Enter')
  // Shift+Tab on a new numbered line under a task turns that single line into a new task in the outer list.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.type('Second task')
  await expect(body(page).locator('> ul[data-type="taskList"] > li > div > p')).toHaveText(['Parent task', 'Second task'])
  await expect(body(page).locator('ul[data-type="taskList"] ol > li > p')).toHaveText(['First step'])
  expect(await pressed(page)).toEqual(['Task list'])

  // Pressing Enter on an empty numbered sub-item also lifts straight back to a new outer task.
  await body(page).locator('ol > li > p').getByText('First step', { exact: true }).click({ position: { x: 200, y: 10 } })
  await expect(tool(page, 'Numbered list')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Middle task')
  await expect(body(page).locator('> ul[data-type="taskList"] > li > div > p')).toHaveText([
    'Parent task',
    'Middle task',
    'Second task',
  ])

  // Lifting a middle numbered item keeps trailing numbered items nested under the lifted task.
  await body(page).locator('ol > li > p').getByText('First step', { exact: true }).click({ position: { x: 200, y: 10 } })
  await expect(tool(page, 'Numbered list')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Step two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Step three')
  await body(page).locator('ol > li > p').getByText('Step two', { exact: true }).click({ position: { x: 200, y: 10 } })
  await tool(page, 'Outdent').click()
  await expect(body(page).locator('> ul[data-type="taskList"] > li > div > p')).toHaveText([
    'Parent task',
    'Step two',
    'Middle task',
    'Second task',
  ])
  await expect(body(page).locator('> ul[data-type="taskList"] > li:nth-child(2) ol > li > p')).toHaveText(['Step three'])

  // Works in reverse too: lifting a task nested under a bullet turns it into a sibling bullet.
  await newNote(page, 'Reverse', 'Bullet parent')
  await tool(page, 'Bullet list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Sub task')
  await tool(page, 'Indent').click()
  await tool(page, 'Task list').click()
  await page.keyboard.press('Shift+Tab')
  await expect(body(page).locator('> ul:not([data-type]) > li > p')).toHaveText(['Bullet parent', 'Sub task'])
  await expect(body(page).locator('[role=checkbox]')).toHaveCount(0)
})

test('a note set to hide checked lines hides each one a moment after it is checked, on every device', async ({
  browser,
}) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await checklist(page, 'Milk', 'Eggs')
  const line = (text: string, on = page) => body(on).locator('li p').getByText(text, { exact: true })
  await page.getByRole('button', { name: 'More' }).click()
  const hide = page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' })
  await hide.click()
  await expect(hide).toHaveAttribute('aria-pressed', 'true')

  await page.clock.install({ time: Date.now() })
  await line('Eggs').click()
  await page.getByRole('checkbox', { name: 'Task item checkbox for Eggs' }).click()
  await expect(line('Eggs')).toBeVisible()
  await page.clock.fastForward(5000)
  await expect(line('Eggs')).toBeHidden()
  // The cursor left the checked line for the end of the one above.
  await page.keyboard.insertText(' and bread')
  await expect(line('Milk and bread')).toBeVisible()

  // A line checked before the note opened is hidden from the start.
  const other = await signIn(browser, name)
  await row(other, 'Lists').click()
  await expect(line('Milk and bread', other)).toBeVisible()
  expect(await line('Eggs', other).isVisible()).toBe(false)

  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Show' }).click()
  await expect(line('Eggs')).toBeVisible()
})

test('lines ticked in a row stay put until the note is still, then leave together', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk', 'Eggs', 'Bread')
  const shown = body(page).locator('li p:visible')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()

  await page.clock.install({ time: Date.now() })
  await page.getByRole('checkbox', { name: 'Task item checkbox for Milk' }).check()
  await page.clock.fastForward(3000)
  await page.getByRole('checkbox', { name: 'Task item checkbox for Eggs' }).check()
  await page.clock.fastForward(3000)
  // Milk was ticked long enough ago to leave, but the tick on Eggs kept the note moving.
  await expect(shown).toHaveText(['Milk', 'Eggs', 'Bread'])
  await page.clock.fastForward(5000)
  await expect(shown).toHaveText(['Bread'])
})

test('a note set to delete checked lines hides them, then deletes them the next time it opens', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk', 'Eggs')
  const hide = page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' })
  const remove = page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Delete' })
  // The choice is offered as soon as the note has a checkbox, before anything is checked.
  await page.getByRole('button', { name: 'More' }).click()
  await hide.click()
  await remove.click()
  await expect(hide).toHaveAttribute('aria-pressed', 'false')
  await expect(remove).toHaveAttribute('aria-pressed', 'true')

  await page.clock.install({ time: Date.now() })
  await page.getByRole('checkbox', { name: 'Task item checkbox for Eggs' }).check()
  await page.clock.fastForward(5000)
  await expect(body(page).locator('li p:visible')).toHaveText(['Milk'])
  await expect(body(page).locator('li p')).toHaveText(['Milk', 'Eggs'])

  await page.goBack()
  await row(page, 'Lists').click()
  await expect(body(page).locator('li p')).toHaveText(['Milk'])
})

test('a checked line hides only once every line under it is checked, and only then is deleted', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Trip', 'Socks')
  await tool(page, 'Indent').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Charger')
  const box = (text: string) => page.getByRole('checkbox', { name: `Task item checkbox for ${text}` })
  const shown = body(page).locator('li p:visible')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()

  await page.clock.install({ time: Date.now() })
  await box('Trip').check()
  await page.clock.fastForward(5000)
  await expect(body(page).locator('[data-lingering]')).toHaveCount(0)
  await expect(shown).toHaveText(['Trip', 'Socks', 'Charger'])
  await box('Socks').check()
  await page.clock.fastForward(5000)
  await expect(shown).toHaveText(['Trip', 'Charger'])

  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Delete' }).click()
  await page.goBack()
  await row(page, 'Lists').click()
  await expect(body(page).locator('li p')).toHaveText(['Trip', 'Charger'])

  // The last line under Trip shows its check before both go.
  await box('Charger').check()
  await expect(shown).toHaveText(['Trip', 'Charger'])
  await page.clock.fastForward(5000)
  await expect(shown).toHaveCount(0)
})

test('Enter, Tab and Shift+Tab act on the lines in view, so a hidden checked line stays under its own line', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Parent', 'One', 'Two', 'Three')
  for (const line of ['One', 'Two', 'Three']) {
    await body(page).getByText(line, { exact: true }).click()
    await settle(page)
    await page.keyboard.press('Tab')
  }
  const under = (text: string) =>
    body(page)
      .locator('li')
      .filter({ has: page.locator(':scope > div > p', { hasText: new RegExp(`^${text}$`) }) })
      .locator(':scope > div > ul > li > div > p')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('checkbox', { name: 'Task item checkbox for Three' }).check()
  await expect(body(page).getByText('Three', { exact: true })).toBeHidden()

  // Enter twice after the last line in view leaves the list, as it does after the last line.
  await body(page).getByText('Two', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await settle(page)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('New')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Out')
  await expect(under('Parent')).toHaveText(['One', 'Two', 'New', 'Three'])
  await expect(body(page).locator(':scope > ul > li > div > p')).toHaveText(['Parent', 'Out'])

  // Tab nests under the line in view above, and Shift+Tab takes it back out alone.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(under('New')).toHaveText(['Out'])
  await expect(under('Parent')).toHaveText(['One', 'Two', 'New', 'Three'])
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(under('Parent')).toHaveText(['One', 'Two', 'New', 'Three'])
  await expect(body(page).locator(':scope > ul > li > div > p')).toHaveText(['Parent', 'Out'])
})

test('Enter at the end of a line with lines under it starts a line above them', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Parent', 'Child')
  await page.keyboard.press('Tab')
  await body(page).getByText('Parent', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await settle(page)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('First')
  await expect(body(page).locator(':scope > ul > li > div > ul > li > div > p')).toHaveText(['First', 'Child'])
})

test('a task with tasks under it counts the checked ones, hidden ones included', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Trip', 'Socks')
  await tool(page, 'Indent').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Charger')
  const count = body(page).locator('.line-meta > .task-count[data-label]')
  await expect(count).toHaveAttribute('data-label', '0/2')
  await expect(count).toBeVisible()

  await page.clock.install({ time: Date.now() })
  await page.getByRole('checkbox', { name: 'Task item checkbox for Socks' }).check()
  await expect(count).toHaveAttribute('data-label', '1/2')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
  await page.clock.fastForward(5000)
  await expect(body(page).locator('li p:visible')).toHaveText(['Trip', 'Charger'])
  await expect(count).toHaveAttribute('data-label', '1/2')
  await expect(count).toHaveCount(1)
})

test('the menu opens over the note and closes on a tap back in the note', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk', 'Eggs')
  const top = async () => (await body(page).boundingBox())!.y
  const before = await top()
  await page.getByRole('button', { name: 'More' }).click()
  await expect(page.getByRole('group', { name: 'Checked tasks' })).toBeVisible()
  expect(await top()).toBe(before)

  await body(page).locator('li p').getByText('Eggs', { exact: true }).click()
  await expect(page.getByRole('group', { name: 'Checked tasks' })).toBeHidden()
})

test('Uncheck all clears every box in one step that Undo takes back', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Socks', 'Charger')
  for (const item of ['Socks', 'Charger']) await page.getByRole('checkbox', { name: `Task item checkbox for ${item}` }).check()
  const checked = body(page).locator('[aria-checked="true"]')
  // Undo merges edits made within half a second of each other (lib0 caches Date.now at load time).
  await page.waitForTimeout(600)

  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Uncheck all' }).click()
  await expect(checked).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Uncheck all' })).toBeHidden()
  await tool(page, 'Undo').click()
  await expect(checked).toHaveCount(2)
})

test('Delete checked shows hidden checked lines for a moment, then removes them in one step that Undo takes back', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk', 'Eggs', 'Bread')
  await page.clock.install({ time: Date.now() })
  for (const item of ['Eggs', 'Bread']) await page.getByRole('checkbox', { name: `Task item checkbox for ${item}` }).check()
  const lines = body(page).locator('li p')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
  await page.clock.fastForward(5000)
  await expect(body(page).locator('li p:visible')).toHaveText(['Milk'])
  // Undo merges edits made within half a second of each other (lib0 caches Date.now at load time).
  await page.waitForTimeout(600)

  await page.getByRole('button', { name: 'Delete checked' }).click()
  await expect(body(page).locator('li p:visible')).toHaveText(['Milk', 'Eggs', 'Bread'])
  await page.clock.fastForward(800)
  await expect(lines).toHaveText(['Milk'])
  await page.getByRole('button', { name: 'More' }).click()
  await expect(page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Delete checked' })).toBeHidden()
  await tool(page, 'Undo').click()
  await expect(lines).toHaveText(['Milk', 'Eggs', 'Bread'])

  // With every line checked the list goes too, and the note still takes typing.
  await page.getByRole('checkbox', { name: 'Task item checkbox for Milk' }).check()
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Show' }).click()
  await page.getByRole('button', { name: 'Delete checked' }).click()
  await page.clock.fastForward(800)
  await expect(body(page).locator('ul')).toHaveCount(0)
  await body(page).click()
  await page.keyboard.insertText('done')
  await expect(body(page)).toHaveText('done')
})

test('a tick while typing moves the cursor to the ticked line, and a tick with the keyboard down keeps it down', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk', 'Eggs', 'Bread')
  await page.getByRole('checkbox', { name: 'Task item checkbox for Milk' }).check()
  await page.keyboard.type(' and butter')
  await expect(body(page).locator('li p')).toHaveText(['Milk and butter', 'Eggs', 'Bread'])

  await body(page).blur()
  await page.getByRole('checkbox', { name: 'Task item checkbox for Eggs' }).check()
  await expect(body(page)).not.toBeFocused()
})

test('deleting the blank line between two checklists makes them one list', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk', 'Eggs')
  // The first Enter leaves the list and the second leaves a blank line.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
  await page.keyboard.type('Bread')
  await tool(page, 'Task list').click()
  await expect(body(page).locator('> ul')).toHaveCount(2)

  await page.keyboard.press(lineStart)
  await settle(page)
  await page.keyboard.press('ArrowUp')
  // Chromium hands ProseMirror the caret move on the next frame.
  await page.waitForTimeout(60)
  await page.keyboard.press('Backspace')
  await expect(body(page).locator('> ul')).toHaveCount(1)
  await expect(body(page).locator('li p')).toHaveText(['Milk', 'Eggs', 'Bread'])
})

test('a checkbox is drawn and carries no hidden text, since Android keyboards read either into the line', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await checklist(page, 'Milk')
  await expect(body(page).locator('li > label')).toHaveText('')
  await expect(body(page).locator('input')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Task item checkbox for Milk' })).toBeVisible()
})

// Groceries holds Milk and Eggs, and Hardware holds nothing.
async function groceries(page: Page) {
  await newNote(page, 'Lists', 'Groceries')
  await tool(page, 'Task list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('Milk')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Eggs')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.insertText('Hardware')
}
const line = (page: Page, text: string) => body(page).locator('li p').getByText(text, { exact: true })
// The deepest list item holding the text is the line's.
const item = (page: Page, text: string) => body(page).locator('li', { has: page.locator(`p:text-is("${text}")`) }).last()

test('a tap on a task grip ticks it', async ({ browser }) => {
  phoneOnly()
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto(`/auth/login?as=alice-${uid()}`)
  await groceries(page)
  await body(page).blur()

  const grip = (await item(page, 'Groceries').locator('.line-grip').first().boundingBox())!
  await page.touchscreen.tap(grip.x + grip.width - 8, grip.y + grip.height / 2)
  await expect(page.getByRole('checkbox', { name: 'Task item checkbox for Groceries' })).toBeChecked()
})

test('a click beside a line’s text, after its count or its date, puts the cursor in that line', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await groceries(page)
  await tool(page, 'Date').click()
  await tool(page, 'Today').click()
  await page.keyboard.press('Escape')

  // A line with lines under it shows their count, so the space right of its text belongs to the line, and every
  // place the cursor goes on the way is that line's text, never the line below.
  const caret = () =>
    body(page).evaluate((el) => {
      const { $from } = (el as unknown as { editor: Editor }).editor.state.selection
      return `${$from.parent.textContent}@${$from.parentOffset}`
    })
  await body(page).evaluate((el) => {
    const editor = (el as unknown as { editor: Editor }).editor
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = [])
    editor.on('selectionUpdate', () => seen.push(editor.state.selection.$from.parent.textContent))
    document.addEventListener('selectionchange', () => seen.push(getSelection()!.anchorNode?.textContent ?? ''))
  })
  const parent = (await line(page, 'Groceries').boundingBox())!
  const row = (await item(page, 'Groceries').boundingBox())!
  await page.mouse.click(row.x + row.width - 10, parent.y + parent.height / 2, { delay: 150 })
  await expect.poll(caret).toBe('Groceries@9')
  expect(await page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)])).toEqual(['Groceries'])

  const dated = (await item(page, 'Hardware').boundingBox())!
  await page.mouse.click(dated.x + dated.width - 10, dated.y + 10)
  await expect.poll(caret).toMatch(/^Hardware@\d+$/)
})
