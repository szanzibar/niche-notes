// Takes every picture in the README again, on a fresh database: npm run readme, or npm run readme -- groceries airplane
// The words in them are in readme-text.mjs. A scene finds its tasks by place, so the words can be anything.
import { resolve } from 'node:path'
import { expect } from '@playwright/test'
import * as Y from 'yjs'
import * as text from './readme-text.mjs'
import { INK, onStage } from './stage.mjs'

const out = resolve(import.meta.dirname, '../../docs/images')
const PHONE = { width: 390, height: 780, phone: true }
// One phone alone shows smaller in the README, so its text is bigger.
const SINGLE = { width: 340, height: 700, phone: true }

// A block of text without the indent it has in readme-text.mjs.
function lines(block) {
  const all = block.replace(/^\s*\n|\s+$/g, '').split('\n')
  const indent = Math.min(...all.filter((l) => l.trim()).map((l) => l.search(/\S/)))
  return all.map((l) => l.slice(indent))
}
const depth = (l) => l.search(/\S/) / 2
const parseTasks = (block) =>
  lines(block).map((l) => {
    const [, done, words, person] = l.trim().match(/^(\[x\] )?(.*?)(?: @(\S+))?$/)
    return { depth: depth(l), done: Boolean(done), words, person }
  })

const tool = (p, name) => p.getByRole('button', { name, exact: true })
const title = (p) => p.getByPlaceholder('Title')
const body = (p) => p.locator('.editor-body')
const row = (p, name) => p.locator('aside').getByRole('button').filter({ has: p.getByText(name, { exact: true }) })
const paragraph = (p, n) => body(p).locator('p').nth(n)
const task = (p, n) => body(p).locator('li').nth(n)
const words = (p, n) => task(p, n).locator('p').first()
const box = (p, n) => task(p, n).locator('[role=checkbox]').first()

async function look(p, ...names) {
  await tool(p, 'Settings').click()
  for (const name of names) await tool(p, name).click()
  await tool(p, 'Close').click()
}

// A phone shows one note or the tree.
async function home(p) {
  if (await tool(p, 'Back').isVisible()) await tool(p, 'Back').click()
}

// Creates a note, inside `parent` when given, and leaves the cursor in its body.
async function note(p, name, color, parent) {
  await home(p)
  if (parent) await row(p, parent).locator('..').getByRole('button', { name: 'New note inside' }).click()
  else await tool(p, 'New note').click()
  await expect(title(p)).toBeFocused()
  await expect(title(p)).toHaveValue('')
  await title(p).fill(name)
  await p.keyboard.press('Enter')
  await body(p).waitFor()
  await paint(p, color)
}

async function paint(p, color) {
  await tool(p, 'More').click()
  await tool(p, 'Color').click()
  await tool(p, color).click()
  await p.keyboard.press('Escape')
  await body(p).click()
}

// A new note goes on top of its siblings, so the last line comes first.
async function plantTree(p, block) {
  const notes = []
  for (const l of lines(block)) {
    const [name, color] = l.trim().split(/\s*\|\s*/)
    if (depth(l)) notes.at(-1).inside.push({ name, color })
    else notes.push({ name, color, inside: [] })
  }
  for (const { name, color, inside } of notes.reverse()) {
    await note(p, name, color)
    for (const child of inside.reverse()) await note(p, child.name, child.color, name)
  }
}

// Types a list letter by letter, so dates count, then shares the note with `person` when given, and assigns and ticks.
async function writeTasks(p, block, person) {
  const list = parseTasks(block)
  await tool(p, 'Task list').click()
  for (const [i, item] of list.entries()) {
    if (i) await p.keyboard.press('Enter')
    const deeper = item.depth - (list[i - 1]?.depth ?? 0)
    for (let n = 0; n < Math.abs(deeper); n++) await p.keyboard.press(deeper > 0 ? 'Tab' : 'Shift+Tab')
    await p.keyboard.type(item.words)
  }
  if (person) await share(p, person)
  for (const [i, item] of list.entries()) {
    if (!item.person) continue
    await words(p, i).click()
    await tool(p, 'Assign').click()
    await tool(p, item.person).click()
  }
  for (const [i, item] of list.entries()) if (item.done) await box(p, i).click({ force: true })
}

const paste = (p, block) =>
  body(p).evaluate((el, markdown) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', markdown)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, lines(block).join('\n'))

// The editor hears of a cursor that a key moved a moment later, and a paste before that lands where it was.
async function toEnd(p) {
  await p.keyboard.press('Control+End')
  await p.waitForTimeout(150)
}

const person = (p, name) => p.getByRole('listitem').filter({ hasText: name }).getByRole('button')
async function share(p, name) {
  await tool(p, 'Share').click()
  await person(p, name).click()
  await tool(p, 'Close').click()
}

// Grows the person's plants, the way another device of theirs would.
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
  await tool(p, 'Settings').or(body(p)).filter({ visible: true }).first().waitFor()
}

async function shot(p, name) {
  await p.mouse.move(p.viewportSize().width - 2, p.viewportSize().height / 2)
  await p.waitForTimeout(600)
  await p.screenshot({ path: `${out}/${name}.png`, animations: 'disabled' })
  console.log(`${name}.png`)
}

const scenes = {
  async groceries({ signIn, film }) {
    const t = text.groceries
    const store = await signIn(text.kathrin, PHONE)
    const couch = await signIn(text.steven, PHONE)
    await look(store, 'Organic', 'Dark')
    await look(couch, 'Organic')
    await grow(store, 60)
    await grow(couch, 566)
    await note(store, t.title, 'Coral')
    await writeTasks(store, t.tasks, text.steven)
    await row(couch, t.title).click()
    await paint(couch, 'Blue')
    const count = parseTasks(t.tasks).length
    const adds = lines(t.couchAdds)
    // Opening the note again sends the bees out.
    for (const p of [store, couch]) {
      await p.reload()
      await words(p, count - 1).waitFor()
    }
    const cut = await film({ color: '#FFD23F', ink: INK, phones: [{ page: store, label: t.store }, { page: couch, label: t.couch }] })
    const added = (p, i) => words(p, count + i).filter({ hasText: adds[i] })
    async function* shopping() {
      yield 1500
      for (let i = 0; i < count; i++) {
        yield* cut.tap(store, box(store, i), { after: 2000 })
      }
      const last = adds.length - 1
      yield* cut.until(added(store, last))
      yield 1300
      yield* cut.end(store, words(store, count + last))
      yield 300
      yield* cut.type(store, t.storeAnswers)
      yield 1400
      for (let i = 0; i < last; i++) yield* cut.tap(store, box(store, count + i), { after: 900 })
      yield 3000
    }
    async function* sitting() {
      yield 5000
      yield* cut.end(couch, words(couch, count - 1))
      yield 300
      for (const add of adds) {
        yield* cut.press(couch, 'Enter')
        yield* cut.type(couch, add)
        yield 1500
      }
    }
    await cut.before(2500)
    await cut.play(shopping(), sitting())
    await cut.save(`${out}/groceries.gif`)
  },

  async together({ signIn, film }) {
    const t = text.together
    const kathrin = await signIn(text.kathrin, PHONE)
    const steven = await signIn(text.steven, PHONE)
    await look(kathrin, 'Organic', 'Dark')
    await look(steven, 'Organic')
    for (const [p, tree] of [[steven, t.stevensTree], [kathrin, t.kathrinsTree]]) {
      await plantTree(p, tree)
      await home(p)
    }
    const cut = await film({ color: '#8B3DFF', phones: [{ page: kathrin, label: t.kathrin }, { page: steven, label: t.steven }] })
    // One after the other, so there is only ever one phone to watch.
    async function* act() {
      const written = lines(t.kathrinWrites)
      yield 1500
      yield* cut.tap(kathrin, tool(kathrin, 'New note'), { after: 1000 })
      yield* cut.type(kathrin, t.title)
      for (const line of written) {
        yield* cut.press(kathrin, 'Enter', 700)
        yield* cut.type(kathrin, line)
      }
      yield 1500
      yield* cut.tap(kathrin, tool(kathrin, 'Share'), { after: 1500 })
      yield* cut.tap(kathrin, person(kathrin, text.steven), { after: 1500 })
      yield* cut.tap(kathrin, tool(kathrin, 'Close'))
      yield* cut.until(row(steven, t.title))
      yield 2000
      yield* cut.tap(steven, row(steven, t.title), { after: 2000 })
      yield* cut.end(steven, paragraph(steven, written.length - 1))
      yield* cut.press(steven, 'Enter', 700)
      yield* cut.type(steven, t.stevenAdds)
      yield 4000
    }
    await cut.play(act())
    await cut.save(`${out}/together.gif`)
  },

  async dates({ signIn, film }) {
    const t = text.dates
    const steven = await signIn(text.steven, SINGLE)
    await look(steven, 'Organic')
    await grow(steven, 66)
    await note(steven, t.title, 'Purple')
    await writeTasks(steven, t.tasks)
    await steven.keyboard.press('Enter')
    // Opening the note again sends the bees out.
    const next = parseTasks(t.tasks).length
    await steven.reload()
    await words(steven, next).click()
    const cut = await film({ color: '#6CC6FF', ink: INK, phones: [{ page: steven, label: t.label }] })
    async function* act() {
      yield 1500
      yield* cut.type(steven, t.types)
      yield 1500
      yield* cut.press(steven, 'Enter', 1500)
      yield* cut.tap(steven, task(steven, next).locator('.due-chip'), { after: 1600 })
      yield* cut.tap(steven, tool(steven, t.addsDay), { after: 1500 })
      const time = steven.getByLabel('Time', { exact: true })
      yield* cut.tap(steven, time, { at: 0.3, after: 200 })
      await time.fill(t.changesTime)
      yield 1600
      yield* cut.press(steven, 'Escape', 3500)
    }
    await cut.before(2500)
    await cut.play(act())
    await cut.save(`${out}/dates.gif`)
  },

  async organize({ signIn, film }) {
    const t = text.organize
    const steven = await signIn(text.steven, SINGLE)
    await look(steven, 'Organic')
    await plantTree(steven, t.tree)
    await home(steven)
    const cut = await film({ color: '#FF8AD0', ink: INK, phones: [{ page: steven, label: t.label }] })
    async function* act() {
      yield 1000
      for (const move of lines(t.moves)) {
        const [, what, how, where] = move.match(/^(.*) (into|above) (.*)$/)
        yield* cut.drag(steven, row(steven, what), row(steven, where), { down: how === 'into' ? 0.5 : 0.1 })
      }
      yield 2500
    }
    await cut.play(act())
    await cut.save(`${out}/organize.gif`)
  },

  async airplane({ signIn, film }) {
    const t = text.airplane
    const steven = await signIn(text.steven, SINGLE)
    await look(steven, 'Organic')
    await plantTree(steven, t.tree)
    await home(steven)
    const cut = await film({ color: '#FF4F3B', phones: [{ page: steven, label: t.label }] })
    async function* act() {
      yield 1000
      yield* cut.airplane(steven, true)
      yield* cut.until(steven.getByRole('img', { name: 'Offline' }))
      yield 1000
      yield* cut.tap(steven, tool(steven, 'New note'))
      yield* cut.type(steven, t.title)
      yield* cut.press(steven, 'Enter')
      yield* cut.type(steven, t.text)
      yield 1500
      yield* cut.airplane(steven, false)
      yield 1200
      yield* cut.press(steven, 'Enter')
      yield* cut.type(steven, t.landed)
      yield 3500
    }
    await cut.play(act())
    await cut.save(`${out}/airplane.gif`)
  },

  async plants({ signIn, film }) {
    const t = text.plants
    const steven = await signIn(text.steven, PHONE)
    await look(steven, 'Organic')
    // A young hollyhock, which the list brings to its first flowers.
    await grow(steven, 522)
    await note(steven, t.title, 'Blue')
    await writeTasks(steven, t.tasks)
    const cut = await film({ color: '#B5E853', phones: [{ page: steven }] })
    async function* act() {
      yield 1500
      for (const i of parseTasks(t.tasks).keys()) yield* cut.tap(steven, box(steven, i), { pace: 0.25, after: 200 })
      yield 6000
    }
    await cut.play(act())
    await cut.save(`${out}/plants.gif`)
  },

  async guide({ signIn }) {
    const t = text.guide
    const ink = `stroke="${INK}" stroke-width="7" stroke-linejoin="round"`
    const web = {
      [t.link.address]: { type: 'text/html; charset=utf-8', body: `<title>${t.link.title}</title><meta property="og:image" content="/disk.png">` },
    }
    const steven = await signIn(text.steven, { height: 900, web })
    const drawing = await steven.context().newPage()
    await drawing.setViewportSize({ width: 620, height: 150 })
    await drawing.setContent(`<body style="margin:0"><svg width="620" height="150" style="background:#FFD23F">${[['#2F6BFF', 95, -7], ['#FF4F3B', 310, 4], ['#1A9E5C', 525, -3]]
      .map(([color, x, turn]) => `<g transform="translate(${x} 75) rotate(${turn}) scale(0.8) translate(-80 -80)" ${ink}><path d="M6 8 136 4l20 22-2 128L4 156z" fill="${color}"/><path d="M38 6h76l2 50-80 2z" fill="#dfe3e8"/><path d="M88 14h14v32H88z" fill="${INK}"/><path d="m26 82 108-4 2 76H26z" fill="#fff"/><path d="M42 100h74M42 118h60" stroke-width="5"/></g>`)
      .join('')}</svg>`)
    const photo = await drawing.screenshot()
    await drawing.close()
    web[new URL('/disk.png', t.link.address).href] = { type: 'image/png', body: photo }

    await look(steven, 'Organic')
    await plantTree(steven, t.tree)
    await note(steven, t.title, 'Orange', t.inside)
    const [chooser] = await Promise.all([steven.waitForEvent('filechooser'), tool(steven, 'Photo').click()])
    await chooser.setFiles({ name: 'floppies.png', mimeType: 'image/png', buffer: photo })
    await body(steven).locator('.photo').waitFor()
    // The photo goes below the empty line the cursor was on.
    await steven.keyboard.press('Control+Home')
    await steven.waitForTimeout(150)
    await steven.keyboard.press('Delete')
    await toEnd(steven)
    await paste(steven, t.text)
    await toEnd(steven)
    await paste(steven, t.link.address)
    await steven.locator('[data-link-card] img').waitFor()
    // Off the link, whose box would cover the text.
    await body(steven).locator('h2').first().click()
    await steven.locator('[data-body]').first().evaluate((el) => el.scrollTo(0, 0))
    await shot(steven, 'guide')
  },

  async desk({ signIn }) {
    const t = text.desk
    const kathrin = await signIn(text.kathrin)
    const steven = await signIn(text.steven)
    await look(steven, 'Organic')
    await grow(steven, 566)
    await note(kathrin, t.shared, 'Teal')
    await share(kathrin, text.steven)

    await plantTree(steven, t.tree)
    await note(steven, t.retro.title, 'Teal')
    await paste(steven, t.retro.text)
    await note(steven, t.evening.title, 'Purple')
    await writeTasks(steven, t.evening.tasks)
    await note(steven, t.personal.title, 'Blue')
    await writeTasks(steven, t.personal.tasks)
    await note(steven, t.family.title, 'Coral')
    await writeTasks(steven, t.family.tasks, text.kathrin)
    await tool(steven, 'More').click()
    await tool(steven, 'Pin').click()
    await note(steven, t.groceries.title, 'Green')
    await writeTasks(steven, t.groceries.tasks, text.kathrin)
    await row(steven, t.shared).click()
    await paint(steven, 'Sky')

    const open = (name) => row(steven, name).click()
    const due = steven.getByRole('button', { name: /^Due \(/ })
    await open(t.family.title)
    await shot(steven, 'desk')
    await open(t.personal.title)
    await due.click()
    await shot(steven, 'due')
    await due.click()
    await look(steven, 'Dark')
    await open(t.evening.title)
    await shot(steven, 'dark')
    await look(steven, 'Follow device', 'Confetti')
    await open(t.personal.title)
    await shot(steven, 'confetti')
    await look(steven, 'Retro 95')
    await open(t.retro.title)
    await shot(steven, 'retro')
  },
}

const wanted = process.argv.slice(2)
const missing = wanted.filter((name) => !scenes[name])
if (missing.length) throw new Error(`No scene called ${missing.join(', ')}. There are: ${Object.keys(scenes).join(', ')}`)
const queue = wanted.length ? wanted : Object.keys(scenes)
// Builds the client once, before several servers want it.
await onStage('build', () => {})
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const name = queue.shift()
      await onStage(name, scenes[name])
    }
  }),
)
