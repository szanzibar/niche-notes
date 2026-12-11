// Retakes docs/screenshots on a fresh database: cd client && node scripts/readme-screenshots.mjs [outDir]
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'
import * as Y from 'yjs'

const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(process.argv[2] ?? resolve(clientDir, '../docs/screenshots'))
const port = await new Promise((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => (({ port }) => s.close(() => done(port)))(s.address()))
})
const base = `http://localhost:${port}`
const server = spawn('node', ['e2e/serve.mjs'], { cwd: clientDir, env: { ...process.env, E2E_PORT: String(port) }, stdio: 'inherit' })
const browser = await chromium.launch()

const iso = (days) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const tool = (p, name) => p.getByRole('button', { name, exact: true })
const body = (p) => p.locator('.editor-body')
const word = (p, t) => body(p).locator('p').getByText(t, { exact: true })
const tick = (p, text) => body(p).locator('li').filter({ has: p.locator('p').getByText(text, { exact: true }) }).last().locator('[role=checkbox]').first().click()
const enter = (p) => p.keyboard.press('Enter')
const say = (p, t) => p.keyboard.insertText(t)

async function signIn(name, viewport = { width: 1120, height: 700 }, phone = false) {
  const context = await browser.newContext({ baseURL: base, viewport, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto(`/auth/login?as=${name}`)
  await page.getByPlaceholder('Search notes').waitFor()
  return page
}

// Creates a note (inside `parent` when given) with a color and leaves the cursor in its body.
async function note(p, title, color, parent) {
  if (parent) await p.locator('aside').getByRole('button', { name: new RegExp(`^${parent}(\\s|$)`) }).locator('..').getByRole('button', { name: 'New note inside' }).click()
  else await tool(p, 'New note').click()
  await expect(p.getByPlaceholder('Title')).toBeFocused()
  await expect(p.getByPlaceholder('Title')).toHaveValue('')
  await p.getByPlaceholder('Title').fill(title)
  await enter(p)
  await body(p).waitFor()
  await p.getByRole('button', { name: 'More' }).click()
  await tool(p, 'Color').click()
  await tool(p, color).click()
  await p.keyboard.press('Escape')
  await body(p).click()
}

async function menu(p, item) {
  await p.getByRole('button', { name: 'More' }).click()
  await tool(p, item).click()
}

async function share(p, name) {
  await p.getByRole('button', { name: /^Share$|^Shared with/ }).click()
  const person = p.getByRole('listitem').filter({ hasText: name })
  const field = p.getByRole('searchbox', { name: 'Search people' })
  await field.or(person).first().waitFor()
  if (await field.isVisible()) await field.fill(name)
  await person.getByRole('button').click()
  await tool(p, 'Close').click()
}

// Sets a task's day (an offset from today), time, repeat or person from its toolbar boxes.
async function task(p, text, { day, time, daily, person } = {}) {
  await word(p, text).click()
  if (day !== undefined || time || daily) {
    await tool(p, 'Date').click()
    if (day !== undefined) await p.getByLabel('Day', { exact: true }).fill(iso(day))
    if (time) await p.getByLabel('Time', { exact: true }).fill(time)
    if (daily) await tool(p, 'Daily').click()
    await p.keyboard.press('Escape')
  }
  if (person) {
    await tool(p, 'Assign').click()
    await tool(p, person).click()
  }
}

async function theme(p, name) {
  await tool(p, 'Settings').click()
  await tool(p, name).click()
  await tool(p, 'Close').click()
}

const shot = async (p, file) => {
  await p.mouse.move(1100, 690)
  await p.waitForTimeout(600)
  await p.screenshot({ path: `${out}/${file}.png` })
}
// Drops a row onto the middle of another, which nests it.
async function dragInto(p, title, target) {
  const box = (t) => p.locator('aside').getByRole('button', { name: new RegExp(`^${t}(\\s|$)`) }).boundingBox()
  const [from, to] = [await box(title), await box(target)]
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await p.mouse.down()
  await p.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 2 })
  await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 })
  await p.mouse.move(to.x + to.width / 2 + 1, to.y + to.height / 2)
  await p.mouse.up()
  await p.waitForTimeout(200)
}
// Adds steps to the plant the way a device's ticks would, then reloads so open notes start the new life.
let grown = 0
async function grow(p, steps) {
  const doc = new Y.Doc()
  doc.getMap('settings').set(`plant:readme${++grown}`, { steps, tick: 0 })
  await p.evaluate(
    (update) =>
      new Promise((done) => {
        const user = JSON.parse(localStorage.getItem('session')).user.id
        const db = indexedDB.open('niche-notes')
        db.onsuccess = () => {
          const tx = db.result.transaction('updates', 'readwrite')
          tx.objectStore('updates').add({ doc: user, seq: null, update: new Uint8Array(update) })
          tx.oncomplete = done
        }
      }),
    [...Y.encodeStateAsUpdate(doc)],
  )
  await p.reload()
  await p.getByPlaceholder('Search notes').waitFor()
}
const open = (p, title) => p.locator('aside').getByRole('button', { name: new RegExp(`^${title}(\\s|$)`) }).click()

async function run() {
  const kathrin = await signIn('kathrin')
  const steven = await signIn('steven')

  await note(kathrin, 'Weekend cabin trip', 'Teal')
  await say(kathrin, 'Pack the car Friday night')
  await share(kathrin, 'Steven')
  await note(kathrin, 'Trail ideas', 'Lime', 'Weekend cabin trip')
  await share(kathrin, 'Steven')

  await note(steven, 'Recipes', 'Orange')
  await say(steven, 'Our go-to dinners')
  await note(steven, 'Weeknight ramen', 'Pink', 'Recipes')
  await say(steven, 'Noodles, broth, egg')

  await note(steven, 'Sunday pancakes', 'Yellow', 'Recipes')
  await say(steven, 'Flour, eggs, milk')
  await note(steven, 'Floppy disks', 'Teal')
  await steven.keyboard.type('## Priorities')
  await enter(steven)
  await tool(steven, 'Task list').click()
  for (const t of ['sort floppy disks', 'count floppy disks', 'play with floppy disks', 'Whatever else a normal person does with their normal amount of floppy disks']) {
    await say(steven, t)
    await enter(steven)
  }
  await enter(steven)
  await steven.keyboard.type('## Inventory')
  await enter(steven)
  await tool(steven, 'Table').click()
  const cells = ['Label', 'Size', 'Notes', 'Tax 1994', '1.44 MB', 'DO NOT ERASE', 'DOOM II (4/5)', '1.44 MB', 'Essential']
  for (const [i, t] of cells.entries()) {
    await say(steven, t)
    if (i < cells.length - 1) await steven.keyboard.press('Tab')
  }

  await note(steven, 'Evening routine', 'Purple')
  await tool(steven, 'Task list').click()
  await say(steven, 'Load dishwasher')
  await enter(steven)
  await say(steven, 'Brush teeth')
  await enter(steven)
  await say(steven, 'Lock back door')
  await enter(steven)
  await tool(steven, 'Strikethrough').click()
  await say(steven, [...'sink into the void'].map((c, i) => c + ['\u0489', '\u0315', '\u0334', '\u035b', '\u0358'][i % 5] + '\u0316'.repeat(i % 3)).join(''))
  await tool(steven, 'Strikethrough').click()
  await enter(steven)
  await say(steven, 'Set alarm for')
  await tick(steven, 'Load dishwasher')
  await task(steven, 'Set alarm for', { day: 1, time: '07:00' })

  await note(steven, 'Personal todo', 'Blue')
  await steven.keyboard.type('## Today')
  await enter(steven)
  await tool(steven, 'Task list').click()
  for (const t of ['Water the balcony herbs', 'Call dentist', 'scroll reels in a stupified daze for at least 4 hours', 'let me out']) {
    await say(steven, t)
    await enter(steven)
  }
  await enter(steven)
  await steven.keyboard.type('## Soon')
  await enter(steven)
  await say(steven, 'Keep this list short so I actually finish it — ')
  await tool(steven, 'Highlight').click()
  await say(steven, 'no new side quests until Friday')
  await tool(steven, 'Highlight').click()
  await say(steven, '.')
  await enter(steven)
  await tool(steven, 'Task list').click()
  for (const t of ['Fix loose kitchen cabinet hinge', 'They won’t let me speak', 'I want to be free']) {
    await say(steven, t)
    if (t !== 'I want to be free') await enter(steven)
  }
  await task(steven, 'Water the balcony herbs', { daily: true })
  await task(steven, 'Call dentist', { day: 0, time: '14:00' })
  await task(steven, 'Fix loose kitchen cabinet hinge', { day: 1 })

  await note(steven, 'Family todo', 'Coral')
  await tool(steven, 'Task list').click()
  for (const t of ['Return library books', 'Book vet appointment', 'Take out recycling', 'stay aligned', 'Plan Mom’s birthday dinner']) {
    await say(steven, t)
    await enter(steven)
  }
  await steven.keyboard.press('Tab')
  for (const t of ['Pick a restaurant', 'Check with Kathrin', 'Book table for 6']) {
    await say(steven, t)
    if (t !== 'Book table for 6') await enter(steven)
  }
  await share(steven, 'Kathrin')
  await menu(steven, 'Pin')
  await task(steven, 'Return library books', { day: -1, person: 'Steven' })
  await task(steven, 'Book vet appointment', { person: 'Kathrin' })
  await task(steven, 'Take out recycling', { day: 1, daily: true, person: 'Steven' })
  await task(steven, 'stay aligned', { person: 'Kathrin' })
  await task(steven, 'Plan Mom’s birthday dinner', { day: (7 - new Date().getDay()) % 7 || 7 })
  for (const t of ['Pick a restaurant', 'Check with Kathrin']) await tick(steven, t)

  await note(steven, 'Groceries', 'Green')
  await tool(steven, 'Task list').click()
  for (const t of ['Milk', 'Eggs', 'Bananas']) {
    await say(steven, t)
    if (t !== 'Bananas') await enter(steven)
  }
  await share(steven, 'Kathrin')
  await menu(steven, 'Pin')


  for (const [title, color] of [['Weekend cabin trip', 'Teal'], ['Trail ideas', 'Lime']]) {
    await open(steven, title)
    await menu(steven, 'Color')
    await tool(steven, color).click()
    await steven.keyboard.press('Escape')
  }
  await dragInto(steven, 'Trail ideas', 'Weekend cabin trip')
  await open(steven, 'Personal todo')
  await word(steven, 'I want to be free').click()
  await shot(steven, 'hero-confetti')

  await open(steven, 'Family todo')
  await word(steven, 'Book table for 6').click()
  await tool(steven, 'Due (3)').click()
  await shot(steven, 'due-and-groceries')
  await tool(steven, 'Due (3)').click()

  await theme(steven, 'Retro 95')
  await open(steven, 'Floppy disks')
  await shot(steven, 'theme-retro')
  await theme(steven, 'Confetti')

  await theme(steven, 'Dark')
  await open(steven, 'Evening routine')
  await word(steven, 'Brush teeth').click()
  await shot(steven, 'theme-dark')
  await theme(steven, 'Follow device')

  const phone = await signIn('steven', { width: 390, height: 760 }, true)
  await phone.getByRole('button', { name: /^Personal todo/ }).waitFor()
  await shot(phone, 'mobile-tree')
  await phone.getByRole('button', { name: /^Personal todo/ }).click()
  await word(phone, 'I want to be free').waitFor()
  await shot(phone, 'mobile-note')

  await steven.setViewportSize({ width: 1120, height: 900 })
  await note(steven, 'Floppy disk field guide', 'Orange', 'Floppy disks')
  await say(steven, 'People ask why anyone still keeps a ')
  await tool(steven, 'Italic').click()
  await say(steven, 'completely normal amount')
  await tool(steven, 'Italic').click()
  await say(steven, ' of 3.5-inch floppy disks in a drawer. The answer is simple: ')
  await tool(steven, 'Highlight').click()
  await say(steven, '1.44 MB of magnetic plastic has never once asked me to subscribe to a cloud tier')
  await tool(steven, 'Highlight').click()
  await say(steven, '.')
  await enter(steven)
  await steven.keyboard.type('## A brief, serious history')
  await enter(steven)
  await say(steven, 'IBM introduced the 8-inch floppy in 1971 at a staggering 80 kilobytes. Over the next decade it shrank to 5.25 inches (actually floppy) and peaked in 1987 with the rigid 3.5-inch high-density disk — immortalized forever as the universal Save icon.')
  await enter(steven)
  await steven.keyboard.type('> ')
  await say(steven, 'Never underestimate the bandwidth of a shoebox full of 1.44 MB disks carried briskly down a hallway.')
  await enter(steven)
  await enter(steven)
  await steven.keyboard.type('## Format cheat sheet')
  await enter(steven)
  await tool(steven, 'Table').click()
  await tool(steven, 'Add column').click()
  const rows = [['Format', 'Year', 'Capacity', 'Vibe'], ['8-inch', '1971', '80 KB', 'Cafeteria serving tray'], ['5.25-inch', '1976', '360 KB', 'Actually floppy'], ['3.5-inch HD', '1987', '1.44 MB', 'The Save icon']]
  await body(steven).locator('td, th').first().click()
  for (const [i, c] of rows.flat().entries()) {
    await say(steven, c)
    if (i < 15) await steven.keyboard.press('Tab')
  }
  await steven.keyboard.press('Control+End')
  await steven.keyboard.type('## Care & storage')
  await enter(steven)
  await steven.keyboard.type('- ')
  await say(steven, 'Keep away from magnets, radiators, and enthusiastic speakers')
  await enter(steven)
  await say(steven, 'Label clearly (')
  await steven.keyboard.type('`TAX_94_FINAL_v2`')
  await say(steven, ', never just ')
  await steven.keyboard.type('`stuff`')
  await say(steven, ')')
  await enter(steven)
  await say(steven, 'Use the write-protect tab before lending a disk out')
  await enter(steven)
  await steven.keyboard.press('Tab')
  await say(steven, 'Window ')
  await steven.keyboard.type('**open**')
  await say(steven, ' — read-only, safe from accidents')
  await enter(steven)
  await say(steven, 'Window ')
  await steven.keyboard.type('**closed**')
  await say(steven, ' — writable, live dangerously')
  await enter(steven)
  await steven.keyboard.press('Shift+Tab')
  await enter(steven)
  await steven.keyboard.type('## Rescue command')
  await enter(steven)
  await tool(steven, 'Code block').click()
  await say(steven, 'ddrescue --no-scrape /dev/fd0 disk01.img disk01.log')
  await body(steven).evaluate((el) => el.closest('main, div[class*=overflow]')?.scrollTo(0, 0))
  await shot(steven, 'notes-floppy')

  await steven.setViewportSize({ width: 1120, height: 700 })
  await theme(steven, 'Organic')
  // Each species in its own life, at the step and on the note it looks best on.
  let steps = 5 // from the three ticks above
  for (const [life, name, step, title] of [
    [0, 'pea', 75, 'Family todo'],
    [1, 'redwood', 90, 'Personal todo'],
    [2, 'glory', 75, 'Personal todo'],
    [3, 'bamboo', 75, 'Evening routine'],
    [4, 'pumpkin', 95, 'Evening routine'],
    [5, 'hollyhock', 90, 'Family todo'],
  ]) {
    await grow(steven, life * 100 + step - steps)
    steps = life * 100 + step
    await phone.goto('/')
    await phone.getByRole('button', { name: new RegExp(`^${title}`) }).click()
    await phone.locator('.editor-body').waitFor()
    await shot(phone, `organic-${name}`)
  }
  await open(steven, 'Family todo')
  await shot(steven, 'theme-organic')
}

try {
  for (let i = 0; i < 360; i++) if (await fetch(`${base}/api/me`).then((r) => r.status > 0, () => false)) break; else await new Promise((r) => setTimeout(r, 500))
  await run()
} finally {
  await browser.close()
  server.kill('SIGTERM')
}
