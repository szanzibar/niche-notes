import { expect, type Browser, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/react'
import { display, newNote, row, settle, shareWith, signIn, test, typedWords, uid } from './helpers'

// The basic editing that must always work, in task lists, on a phone with touch and at desktop width.
// A test marked test.fail() fails on today's code. Fix the editor, then remove its mark.

const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const body = (page: Page) => page.locator('.editor-body')
const mod = 'ControlOrMeta'
const widths = [390, 1280]

// The caret is found by typing this and reading where it landed.
const mark = '§'

async function open(browser: Browser, width: number, ...lines: string[]) {
  // ProseMirror takes its Android path for Enter by the user agent, and the family's phones run Chrome on Android.
  const android =
    browser.browserType().name() === 'chromium'
      ? { userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
      : {}
  const context = await browser.newContext(
    width < 600
      ? { hasTouch: true, isMobile: true, viewport: { width, height: 844 }, ...android }
      : { viewport: { width, height: 800 } },
  )
  const page = await context.newPage()
  await page.goto(`/auth/login?as=alice-${uid()}`)
  await expect(page.getByPlaceholder('Search notes')).toBeVisible()
  await newNote(page, 'Edit', lines[0])
  if (!lines[0].startsWith('#')) await tool(page, 'Task list').click()
  for (const line of lines.slice(1)) {
    await page.keyboard.press('Enter')
    if (line.startsWith('#')) await page.keyboard.type(line)
    else await page.keyboard.insertText(line)
  }
  return page
}

// A paste of each clipboard type given, onto the empty line that Backspace leaves from the first task.
async function paste(page: Page, types: Record<string, string>) {
  await page.keyboard.press('Backspace')
  // Android's Backspace reaches the editor a moment after the page shows it.
  await expect.poll(() => body(page).evaluate((el) => (el as HTMLElement & { editor: Editor }).editor.state.doc.textContent)).toBe('')
  await page.evaluate((types) => {
    const data = new DataTransfer()
    for (const [type, text] of Object.entries(types)) data.setData(type, text)
    document.querySelector('.editor-body')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, types)
}

// The note as indented lines: a checked task starts with [x], and a line outside any list with ¶. Hidden lines are left out.
const outline = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = []
    const list = (ul: Element, depth: number) => {
      for (const li of ul.children) {
        if (li.getClientRects().length === 0) continue
        const check = li.getAttribute('data-checked') === 'true' ? '[x] ' : ''
        out.push('  '.repeat(depth) + check + (li.querySelector(':scope > div > p')?.textContent ?? ''))
        const sub = li.querySelector(':scope > div > ul')
        if (sub) list(sub, depth + 1)
      }
    }
    for (const block of document.querySelector('.editor-body')!.children) {
      if (block.getClientRects().length === 0) continue
      if (block.tagName === 'UL') list(block, 0)
      else out.push('¶ ' + (block.textContent ?? ''))
    }
    // The editor always keeps an empty line after the last list.
    if (out[out.length - 1] === '¶ ') out.pop()
    return out
  })

// Where the caret is, as the text of each line in view with the marker in place. Takes the marker out again.
async function caret(page: Page) {
  await settle(page)
  await page.keyboard.insertText(mark)
  const lines = (await outline(page)).map((l) => l.trim().replace(/^\[x\] /, ''))
  await page.keyboard.press('Backspace')
  await settle(page)
  return lines
}

async function tap(page: Page, x: number, y: number) {
  if (page.viewportSize()!.width < 600) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await settle(page)
}

// A tap at the start of a line's text.
async function tapLine(page: Page, text: string) {
  const box = (await body(page).locator('li p').getByText(text, { exact: true }).boundingBox())!
  await tap(page, box.x + 2, box.y + box.height / 2)
}

// Home and End do nothing in a phone's emulation, so the caret goes to the end of a line by arrow keys.
async function tapLineEnd(page: Page, text: string) {
  await tapLine(page, text)
  for (let i = 0; i < text.length; i++) await page.keyboard.press('ArrowRight')
  await settle(page)
}

async function tick(page: Page, text: string) {
  const box = (await page.getByRole('checkbox', { name: `Task item checkbox for ${text}` }).boundingBox())!
  await tap(page, box.x + box.width / 2, box.y + box.height / 2)
}

for (const width of widths) {
  test.describe(`${width} wide`, () => {
    test('a tap at the end of a task that wraps puts the caret at the end of its text', async ({ browser }) => {
      const long = 'lorem ipsum dolor sit amet '.repeat(width < 600 ? 7 : 20) + 'end'
      const page = await open(browser, width, 'Above', long)
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Below')
      const last = await page.evaluate((text) => {
        const p = [...document.querySelectorAll('.editor-body li p')].find((el) => el.textContent === text)!
        const range = document.createRange()
        range.selectNodeContents(p)
        const rects = [...range.getClientRects()]
        const end = rects[rects.length - 1]
        return {
          rows: new Set(rects.map((r) => Math.round(r.top))).size,
          right: end.right,
          y: end.top + end.height / 2,
          room: p.getBoundingClientRect().right,
        }
      }, long)
      expect(last.rows).toBeGreaterThan(1)
      expect(last.room).toBeGreaterThan(last.right + 20)
      await tap(page, last.right + 12, last.y)
      expect(await caret(page)).toEqual(['Above', long + mark, 'Below'])
    })

    test('a tap beside a task’s box or under it puts the caret in that task', async ({ browser }) => {
      const long = 'lorem ipsum dolor sit amet '.repeat(width < 600 ? 7 : 20) + 'end'
      const page = await open(browser, width, 'Above', long)
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Below')
      const li = body(page).locator('li').filter({ hasText: 'lorem' })
      const box = (await li.locator('> label').boundingBox())!
      const text = (await li.locator('> div').boundingBox())!
      const line = (await li.boundingBox())!
      // A phone's box reaches the text, so only a desktop has a gap beside it.
      const gap = width < 600 ? [] : [[(box.x + box.width + text.x) / 2, box.y + box.height / 2]]
      for (const [x, y] of [...gap, [box.x + box.width / 2, line.y + line.height - 4]]) {
        expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [x, y])).toBe('LI')
        await tap(page, x, y)
        const [above, at, below] = await caret(page)
        expect([above, below]).toEqual(['Above', 'Below'])
        expect(at).toContain(mark)
      }
    })

    test('Enter in the middle of a task splits it there', async ({ browser }) => {
      const page = await open(browser, width, 'AlphaBeta')
      await tapLine(page, 'AlphaBeta')
      for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
      await settle(page)
      await page.keyboard.press('Enter')
      expect(await outline(page)).toEqual(['Alpha', 'Beta'])
      expect(await caret(page)).toEqual(['Alpha', mark + 'Beta'])
    })

    test('Enter at the end of a task makes an empty task below it with the caret in it', async ({ browser }) => {
      const page = await open(browser, width, 'Alpha', 'Beta')
      await page.keyboard.press('Enter')
      expect(await outline(page)).toEqual(['Alpha', 'Beta', ''])
      expect(await caret(page)).toEqual(['Alpha', 'Beta', mark])
    })

    test('Enter on an empty last task leaves the list', async ({ browser }) => {
      const page = await open(browser, width, 'Alpha', 'Beta')
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
      expect(await outline(page)).toEqual(['Alpha', 'Beta', '¶ '])
      expect(await caret(page)).toEqual(['Alpha', 'Beta', '¶ ' + mark])
    })

    test('Backspace at the start of a task makes it a plain line, and the next one joins it to the end of the task above', async ({
      browser,
    }) => {
      const page = await open(browser, width, 'One', 'Two')
      await tapLine(page, 'Two')
      await page.keyboard.press('Backspace')
      expect(await outline(page)).toEqual(['One', '¶ Two'])
      await page.keyboard.press('Backspace')
      expect(await outline(page)).toEqual(['OneTwo'])
      expect(await caret(page)).toEqual(['One' + mark + 'Two'])
    })

    test('Tab nests a task under the one above and Shift+Tab brings it back', async ({ browser }) => {
      const page = await open(browser, width, 'One', 'Two', 'Three')
      await tapLine(page, 'Two')
      await page.keyboard.press('Tab')
      expect(await outline(page)).toEqual(['One', '  Two', 'Three'])
      await tapLine(page, 'Three')
      await page.keyboard.press('Tab')
      expect(await outline(page)).toEqual(['One', '  Two', '  Three'])
      await page.keyboard.press('Shift+Tab')
      expect(await outline(page)).toEqual(['One', '  Two', 'Three'])
      await tapLine(page, 'Two')
      await page.keyboard.press('Shift+Tab')
      expect(await outline(page)).toEqual(['One', 'Two', 'Three'])
    })

    test('ticking a task changes no text, and typing right after still types into the note', async ({ browser }) => {
      const page = await open(browser, width, 'Alpha', 'Beta')
      await tapLineEnd(page, 'Alpha')
      await tick(page, 'Alpha')
      expect(await outline(page)).toEqual(['[x] Alpha', 'Beta'])
      await page.keyboard.insertText('!')
      const lines = await outline(page)
      expect(lines).toHaveLength(2)
      expect(lines.join('').replace('!', '')).toBe('[x] AlphaBeta')
    })

    test('the arrow keys move across task lines, past a date, a person and a count', async ({ browser }) => {
      const page = await open(browser, width, 'aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff', 'gggg')
      await tapLine(page, 'bbbb')
      await tool(page, 'Date').click()
      await tool(page, 'Tomorrow').click()
      await page.keyboard.press('Escape')
      const bob = `bob-${uid()}`
      await signIn(browser, bob)
      await shareWith(page, bob)
      await tapLine(page, 'cccc')
      await tool(page, 'Assign').click()
      await tool(page, bob[0].toUpperCase() + bob.slice(1).toLowerCase()).click()
      await page.keyboard.press('Escape')
      // The server takes `assignedBy` off about two seconds later, and that update rebuilds the open note under the caret.
      await expect
        .poll(() => page.evaluate(() => {
          const editor = (document.querySelector('.editor-body') as HTMLElement & { editor: Editor }).editor
          let pending = false
          editor.state.doc.descendants((node) => void (pending ||= node.attrs.assignedBy != null))
          return pending
        }))
        .toBe(false)
      await tapLine(page, 'ffff')
      await page.keyboard.press('Tab')
      await tapLine(page, 'ffff')
      await tick(page, 'ffff')
      await tapLine(page, 'gggg')
      await page.keyboard.press('Tab')
      await expect(body(page).locator('.line-meta > .task-count')).toHaveAttribute('data-label', '1/2')

      const all = ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff', 'gggg']
      const at = (i: number, col: number) => all.map((t, j) => (j === i ? t.slice(0, col) + mark + t.slice(col) : t))
      // A nested line starts further right, so the column only carries over between lines at the same indent.
      const flat = (i: number) => i < 5
      await tapLine(page, 'aaaa')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      for (let i = 1; i < all.length; i++) {
        await page.keyboard.press('ArrowDown')
        const lines = await caret(page)
        expect(lines.findIndex((l) => l.includes(mark)), `ArrowDown into ${all[i]}`).toBe(i)
        if (flat(i)) expect(lines).toEqual(at(i, 2))
      }
      for (let i = all.length - 2; i >= 0; i--) {
        await page.keyboard.press('ArrowUp')
        const lines = await caret(page)
        expect(lines.findIndex((l) => l.includes(mark)), `ArrowUp into ${all[i]}`).toBe(i)
      }
      for (let i = 0; i < all.length - 1; i++) {
        await tapLineEnd(page, all[i])
        await page.keyboard.press('ArrowRight')
        expect(await caret(page), `ArrowRight out of ${all[i]}`).toEqual(at(i + 1, 0))
        await page.keyboard.press('ArrowLeft')
        expect(await caret(page), `ArrowLeft back to ${all[i]}`).toEqual(at(i, 4))
      }
    })

    test('pasting three lines of plain text into a task list makes three tasks', async ({ browser }) => {
      const page = await open(browser, width, 'x')
      await page.keyboard.press('Backspace')
      // Android's Backspace reaches the editor a moment after the page shows it.
      await expect
        .poll(() => page.evaluate(() => (document.querySelector('.editor-body') as HTMLElement & { editor: Editor }).editor.state.doc.textContent))
        .toBe('')
      await page.evaluate(() => {
        const data = new DataTransfer()
        data.setData('text/plain', 'one\ntwo\nthree')
        const paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
        document.querySelector('.editor-body')!.dispatchEvent(paste)
      })
      await expect.poll(() => outline(page)).toEqual(['one', 'two', 'three'])
      await expect(body(page).locator('[role=checkbox]')).toHaveCount(3)
    })

    test('pasting a Markdown table makes a table with a header row', async ({ browser }) => {
      const page = await open(browser, width, 'x')
      await paste(page, { 'text/plain': '| Item | Qty |\n|---|---|\n| Milk | 2 |\n| Eggs | 12 |' })
      await expect(body(page).locator('th')).toHaveText(['Item', 'Qty'])
      await expect(body(page).locator('td')).toHaveText(['Milk', '2', 'Eggs', '12'])
    })

    test('pasting Markdown text makes headings, bold, bullets and tasks', async ({ browser }) => {
      const page = await open(browser, width, 'x')
      await paste(page, { 'text/plain': '# Title\n\nsome **bold**\nword\n\n- one\n- two\n\n- [ ] milk\n- [x] eggs\n' })
      await expect(body(page).locator('h1')).toHaveText('Title')
      await expect(body(page).locator('strong')).toHaveText('bold')
      await expect(body(page).locator('ul:not([data-type=taskList]) > li')).toHaveText(['one', 'two'])
      await expect(body(page).locator('li[data-checked]')).toHaveCount(2)
      await expect(body(page).locator('li[data-checked=true]')).toHaveText('eggs')
    })

    test('lines and lists pasted onto a task become tasks of that list', async ({ browser }) => {
      const page = await open(browser, width, 'x')
      await paste(page, { 'text/plain': 'Milk\nEggs\n**Bread**' })
      await expect.poll(() => outline(page)).toEqual(['Milk', 'Eggs', 'Bread'])
      await expect(body(page).locator('li[data-checked]')).toHaveCount(3)
      await expect(body(page).locator('li strong')).toHaveText('Bread')
      for (const [text, lines] of [
        ['- milk\n- eggs\n  - free range', ['milk', 'eggs', '  free range']],
        ['1. one\n2. two', ['one', 'two']],
        ['- [ ] a\n- [x] b', ['a', '[x] b']],
      ] as const) {
        const page = await open(browser, width, 'x')
        await paste(page, { 'text/plain': text })
        await expect.poll(() => outline(page)).toEqual(lines)
        await expect(body(page).locator('li[data-checked]')).toHaveCount(lines.length)
      }
    })

    test('pasting plain lines with a link into a task list still makes one task each', async ({ browser }) => {
      const page = await open(browser, width, 'x')
      await paste(page, { 'text/plain': 'one\nhttps://example.com\nthree' })
      await expect.poll(() => outline(page)).toEqual(['one', 'https://example.com', 'three'])
      await expect(body(page).locator('[role=checkbox]')).toHaveCount(3)
    })

    test('a paste with HTML uses the HTML, not the Markdown text', async ({ browser }) => {
      const page = await open(browser, width, 'x')
      await paste(page, { 'text/html': '<p>plain html</p>', 'text/plain': '# not a heading' })
      await expect(body(page)).toContainText('plain html')
      await expect(body(page).locator('h1')).toHaveCount(0)
    })

    test('Undo takes typing back and Redo brings it back', async ({ browser }) => {
      const page = await open(browser, width, 'Alpha')
      // A typing pause, so Undo takes back only what comes next.
      await page.waitForTimeout(600)
      await page.keyboard.type(' beta')
      expect(await outline(page)).toEqual(['Alpha beta'])
      await page.keyboard.press(`${mod}+z`)
      expect(await outline(page)).toEqual(['Alpha'])
      await page.keyboard.press(`${mod}+Shift+z`)
      expect(await outline(page)).toEqual(['Alpha beta'])
    })

    test('typing over a selection across two lines replaces it', async ({ browser }) => {
      const page = await open(browser, width, 'aaaa', 'bbbb')
      await tapLine(page, 'aaaa')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('Shift+ArrowDown')
      await settle(page)
      await page.keyboard.insertText('Y')
      expect(await outline(page)).toEqual(['aaYbb'])
    })

    test('a date word typed on a task is marked, then becomes its date when the line is left', async ({ browser }) => {
      const page = await open(browser, width, 'Milk')
      await page.keyboard.press('Enter')
      await page.keyboard.type('buy coffee tomorrow')
      await typedWords(page).toBe('tomorrow')
      expect(await caret(page)).toEqual(['Milk', 'buy coffee tomorrow' + mark])
      const day = new Date()
      day.setDate(day.getDate() + 1)
      const month = String(day.getMonth() + 1).padStart(2, '0')
      const due = `${day.getFullYear()}-${month}-${String(day.getDate()).padStart(2, '0')}`
      await page.keyboard.press('ArrowUp')
      await typedWords(page).toBe('')
      expect(await outline(page)).toEqual(['Milk', 'buy coffee'])
      await expect(body(page).locator('li[data-due]')).toHaveAttribute('data-due', due)
    })

    test('a task’s chips sit right after its own text, and a nested task’s sit at its own text', async ({ browser }) => {
      const page = await open(browser, width, 'Parent', 'Child')
      const bob = `bob-${uid()}`
      await signIn(browser, bob)
      await shareWith(page, bob)
      await tapLine(page, 'Child')
      await page.keyboard.press('Tab')
      await tool(page, 'Date').click()
      await tool(page, 'Today').click()
      await page.keyboard.press('Escape')
      await tapLine(page, 'Parent')
      await tool(page, 'Date').click()
      await tool(page, 'Tomorrow').click()
      await page.keyboard.press('Escape')
      await tool(page, 'Assign').click()
      await tool(page, display(bob)).click()
      await page.keyboard.press('Escape')

      const measure = (text: string) =>
        page.evaluate((label) => {
          const p = [...document.querySelectorAll('.editor-body li > div > p')].find((el) => el.textContent === label)!
          const range = document.createRange()
          range.selectNodeContents(p)
          const row = [...range.getClientRects()].at(-1)!
          const meta = p.closest('li')!.querySelector(':scope > .line-meta')!.getBoundingClientRect()
          return {
            rightOfText: meta.left >= row.right && meta.left - row.right <= 20,
            overlaps: meta.bottom > row.top && meta.top < row.bottom,
          }
        }, text)
      await expect.poll(() => measure('Parent')).toEqual({ rightOfText: true, overlaps: true })
      await expect.poll(() => measure('Child')).toEqual({ rightOfText: true, overlaps: true })
    })

    test('tapping a date or person chip opens its box while keeping focus in the editor', async ({ browser }) => {
      const page = await open(browser, width, 'Rent')
      const bob = `bob-${uid()}`
      await signIn(browser, bob)
      await shareWith(page, bob)
      await tapLine(page, 'Rent')
      await tool(page, 'Date').click()
      await tool(page, 'Tomorrow').click()
      await page.keyboard.press('Escape')
      await tool(page, 'Assign').click()
      await tool(page, display(bob)).click()
      await page.keyboard.press('Escape')
      await expect(body(page)).toBeFocused()
      await settle(page)

      const due = (await body(page).locator('.line-meta > .due-chip').boundingBox())!
      await tap(page, due.x + due.width / 2, due.y + due.height / 2)
      await expect(tool(page, 'Remove date')).toBeVisible()
      await expect(body(page)).toBeFocused()
      await page.keyboard.press('Escape')

      const person = (await body(page).locator('.line-meta > .person-chip').boundingBox())!
      await tap(page, person.x + person.width / 2, person.y + person.height / 2)
      await expect(tool(page, 'Nobody')).toBeVisible()
      await expect(body(page)).toBeFocused()
    })
  })
}

// The list from a reported bug, with Three checked and hidden, and the caret in "with new child", at its end or its start.
async function hiding(browser: Browser, width: number, caretAt: 'start' | 'end') {
  const page = await open(browser, width, 'Testing parent')
  const type = async (text: string, ...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key)
    await page.keyboard.insertText(text)
  }
  await type('One', 'Enter', 'Tab')
  await type('Two', 'Enter')
  await type('New child', 'Enter')
  await type('new parent 1.5', 'Enter', 'Shift+Tab')
  await type('with new child', 'Enter')
  await type('Three', 'Enter')
  await type('Second parent', 'Enter')
  await type('One', 'Enter', 'Tab')
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
  await page.keyboard.press('Escape')
  await page.clock.install({ time: Date.now() })
  await tick(page, 'Three')
  await page.clock.fastForward(5000)
  await expect(body(page).getByText('Three', { exact: true })).toBeHidden()
  if (caretAt === 'end') await tapLineEnd(page, 'with new child')
  else await tapLine(page, 'with new child')
  return page
}

const shown = ['Testing parent', '  One', '  Two', '  New child', 'new parent 1.5', 'with new child', 'Second parent', '  One']

for (const width of widths) {
  test.describe(`${width} wide, checked tasks hidden`, () => {
    test('Enter at the end of a task makes an empty task below it with the caret in it', async ({ browser }) => {
      const page = await hiding(browser, width, 'end')
      await page.keyboard.press('Enter')
      const lines = ['Testing parent', '  One', '  Two', '  New child', 'new parent 1.5', 'with new child', '', 'Second parent', '  One']
      expect(await outline(page)).toEqual(lines)
      expect(await caret(page)).toEqual(lines.map((l) => l.trim() || mark))
    })

    test('Tab and Shift+Tab act as if the checked task were not there', async ({ browser }) => {
      const page = await hiding(browser, width, 'end')
      await page.keyboard.press('Tab')
      const nested = [...shown]
      nested[5] = '  with new child'
      expect(await outline(page)).toEqual(nested)
      await page.keyboard.press('Shift+Tab')
      expect(await outline(page)).toEqual(shown)
    })

    test('ArrowDown goes from a task to the next one in view', async ({ browser }) => {
      const page = await hiding(browser, width, 'start')
      await page.keyboard.press('ArrowDown')
      const lines = shown.map((l) => l.trim())
      lines[6] = mark + lines[6]
      expect(await caret(page)).toEqual(lines)
    })

    test('ArrowUp goes from a task to the previous one in view', async ({ browser }) => {
      const page = await hiding(browser, width, 'start')
      await tapLine(page, 'Second parent')
      await page.keyboard.press('ArrowUp')
      const lines = shown.map((l) => l.trim())
      lines[5] = mark + lines[5]
      expect(await caret(page)).toEqual(lines)
    })

    test('the arrow keys carry the caret through a task that is checked but not yet hidden', async ({ browser }) => {
      const page = await open(browser, width, 'A', 'B', 'C')
      await page.getByRole('button', { name: 'More' }).click()
      await page.getByRole('group', { name: 'Checked tasks' }).getByRole('button', { name: 'Hide' }).click()
      await page.keyboard.press('Escape')
      await page.clock.install({ time: Date.now() })
      await tick(page, 'B')
      await tapLineEnd(page, 'A')
      await page.keyboard.press('ArrowDown')
      expect(await caret(page)).toEqual(['A', 'B', mark + 'C'])
      await page.keyboard.press('ArrowUp')
      expect(await caret(page)).toEqual(['A' + mark, 'B', 'C'])
    })

    test('Backspace at the start of the line below a hidden task joins it to the line in view above', async ({ browser }) => {
      const page = await open(browser, width, 'Milk')
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Eggs')
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Plain')
      await page.getByRole('button', { name: 'More' }).click()
      const mode = page.getByRole('group', { name: 'Checked tasks' })
      await mode.getByRole('button', { name: 'Hide' }).click()
      await page.keyboard.press('Escape')
      await page.clock.install({ time: Date.now() })
      await tick(page, 'Eggs')
      await page.clock.fastForward(5000)
      await expect(body(page).getByText('Eggs', { exact: true })).toHaveCount(0)
      await body(page).evaluate((el) => {
        const { editor } = el as unknown as { editor: Editor }
        editor.state.doc.descendants((node, pos) => {
          if (node.textContent === 'Plain' && node.isTextblock) editor.chain().focus().setTextSelection(pos + 1).run()
        })
      })
      await settle(page)
      await page.keyboard.press('Backspace')
      expect(await outline(page)).toEqual(['MilkPlain'])
      expect(await caret(page)).toEqual(['Milk' + mark + 'Plain'])

      await page.getByRole('button', { name: 'More' }).click()
      await mode.getByRole('button', { name: 'Show' }).click()
      expect(await outline(page)).toEqual(['MilkPlain', '[x] Eggs'])
    })
  })
}

async function folded(browser: Browser, width: number) {
  const page = await open(browser, width, 'Groceries')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('Milk')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Eggs')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.insertText('Hardware')
  const fold = body(page).locator('li', { has: page.locator('p:text-is("Groceries")') }).last().locator('.line-fold').first()
  const box = (await fold.boundingBox())!
  await tap(page, box.x + box.width / 2, box.y + box.height / 2)
  await expect(body(page).getByText('Milk', { exact: true })).toBeHidden()
  return page
}

for (const width of widths) {
  test.describe(`${width} wide, folded`, () => {
    test('a folded line has none of its nested lines’ text in the page', async ({ browser }) => {
      const page = await folded(browser, width)
      const text = await body(page).innerText()
      expect(text).toContain('Groceries')
      expect(text).toContain('Hardware')
      expect(text).not.toContain('Milk')
      expect(text).not.toContain('Eggs')
    })

    test('Enter at the end of a folded line makes an empty line below the whole folded block, with the caret in it', async ({
      browser,
    }) => {
      const page = await folded(browser, width)
      await tapLineEnd(page, 'Groceries')
      await page.keyboard.press('Enter')
      expect(await outline(page)).toEqual(['Groceries', '', 'Hardware'])
      expect(await caret(page)).toEqual(['Groceries', mark, 'Hardware'])
      expect(await body(page).innerText()).not.toContain('Milk')
    })

    test('ArrowDown from a folded line goes to the next line in view, and ArrowUp comes back to it', async ({ browser }) => {
      const page = await folded(browser, width)
      await tapLine(page, 'Groceries')
      await page.keyboard.press('ArrowDown')
      expect(await caret(page)).toEqual(['Groceries', mark + 'Hardware'])
      await page.keyboard.press('ArrowUp')
      expect(await caret(page)).toEqual([mark + 'Groceries', 'Hardware'])
    })

    test('Backspace at the start of the line below a folded line joins it to the end of the folded line’s text', async ({
      browser,
    }) => {
      const page = await folded(browser, width)
      await tapLine(page, 'Hardware')
      await page.keyboard.press('Backspace')
      expect(await outline(page)).toEqual(['Groceries', '¶ Hardware'])
      await page.keyboard.press('Backspace')
      expect(await outline(page)).toEqual(['GroceriesHardware'])
      expect(await caret(page)).toEqual(['Groceries' + mark + 'Hardware'])
      expect(await body(page).innerText()).not.toContain('Milk')
    })

    test('typing in a folded line’s own text works and keeps it folded', async ({ browser }) => {
      const page = await folded(browser, width)
      await tapLineEnd(page, 'Groceries')
      await page.keyboard.insertText(' list')
      expect(await outline(page)).toEqual(['Groceries list', 'Hardware'])
      expect(await body(page).innerText()).not.toContain('Milk')
    })

    test('an edit from another device inside the folded lines keeps the fold and the caret where it was', async ({
      browser,
    }) => {
      const page = await folded(browser, width)
      const bob = `bob-${uid()}`
      const other = await signIn(browser, bob)
      await shareWith(page, bob)
      await row(other, 'Edit').click()
      const milk = body(other).locator('li p').getByText('Milk', { exact: true })
      await expect(milk).toBeVisible()

      await tapLine(page, 'Hardware')
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
      await settle(page)

      await milk.click()
      await settle(other)
      await other.keyboard.insertText('!')
      await expect
        .poll(() => body(page).evaluate((el) => (el as unknown as { editor: Editor }).editor.state.doc.textContent))
        .toContain('!')

      expect(await body(page).innerText()).not.toContain('Milk')
      expect(await caret(page)).toEqual(['Groceries', 'Hard' + mark + 'ware'])
    })

    test('a folded heading hides its section, and Enter at the heading’s end makes a line below the section', async ({
      browser,
    }) => {
      const page = await open(browser, width, '# Fruit', 'Apples', '# Veg', 'Kale')
      const fruit = body(page).locator('h1', { hasText: 'Fruit' })
      const foldBox = (await fruit.locator('.line-fold').boundingBox())!
      await tap(page, foldBox.x + foldBox.width / 2, foldBox.y + foldBox.height / 2)
      await expect(body(page).getByText('Apples', { exact: true })).toBeHidden()
      const text = await body(page).innerText()
      expect(text).toContain('Fruit')
      expect(text).toContain('Veg')
      expect(text).not.toContain('Apples')

      const head = (await fruit.boundingBox())!
      await tap(page, head.x + 2, head.y + head.height / 2)
      for (let i = 0; i < 'Fruit'.length; i++) await page.keyboard.press('ArrowRight')
      await settle(page)
      await page.keyboard.press('Enter')
      expect(await body(page).innerText()).not.toContain('Apples')
      await page.keyboard.insertText('After')
      expect(await outline(page)).toEqual(['¶ Fruit', '¶ Apples', '¶ After', '¶ Veg', '¶ Kale'])
    })
  })
}
