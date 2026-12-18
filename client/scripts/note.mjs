#!/usr/bin/env node
// Read and edit notes from the terminal, through the same channel the app uses.
//   note.mjs <link> show | add "<lines>" | check "<item>" | bullet "<heading>" "<text>" | rewrite "<old>" "<new>"
// A note's link reaches just that note on whichever server the link is for. Outside this repo it runs on
// Node 22 or newer beside `npm i yjs phoenix`, which is how the link's page tells AI agents to use it.
//   ./client/scripts/note.mjs tasks ...   the same, on PUBLIC_DEV_TASK_LIST from .env
//   ./client/scripts/note.mjs list | show "<title>" | check "<title>" "<item>" | ...   every note of a dev user
// NOTES_URL (default http://localhost:4100) and NOTES_AS (dev login name, default dev).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { Socket } from 'phoenix'
import * as Y from 'yjs'

const ENV = new URL('../../.env', import.meta.url)
const argv = process.argv.slice(2)
const linkMode = argv[0] === 'tasks' || /^https?:\/\//.test(argv[0] ?? '')
const taskLink = () => {
  if (!existsSync(ENV)) return undefined
  const line = readFileSync(ENV, 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith('PUBLIC_DEV_TASK_LIST='))
  return line?.slice('PUBLIC_DEV_TASK_LIST='.length).trim() || undefined
}
const LINK = argv[0] === 'tasks' ? taskLink() : linkMode ? argv[0] : undefined
if (linkMode && !LINK) {
  console.error('PUBLIC_DEV_TASK_LIST not found in .env')
  process.exit(1)
}
const BASE = LINK ? new URL(LINK).origin : (process.env.NOTES_URL ?? 'http://localhost:4100')
const AS = process.env.NOTES_AS ?? 'dev'
const [command, titleArg, itemArg, textArg] = linkMode ? [argv[1], '', ...argv.slice(2)] : argv

// A visit without the guest's cookie would sign in yet another guest. The file names its server, so another
// server never gets the cookie.
const GUEST = '.guest-cookie'
const [savedFor, savedCookie] = LINK && existsSync(GUEST) ? readFileSync(GUEST, 'utf8').split(' ') : []
const saved = savedFor === BASE ? savedCookie : undefined
const login = await fetch(LINK ?? `${BASE}/auth/login?as=${AS}`, {
  method: LINK ? 'POST' : 'GET',
  redirect: 'manual',
  headers: saved ? { cookie: saved } : {},
})
const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? saved
if (LINK) writeFileSync(GUEST, `${BASE} ${cookie}`)
const linked = LINK && (await login.json()).to.split('/n/')[1].split('#')[0]
const { user, token } = await (await fetch(`${BASE}/api/me`, { headers: { cookie } })).json()

const socket = new Socket(BASE.replace(/^http/, 'ws') + '/socket', { params: { token } })
socket.connect()

function openDoc(id) {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc()
    const channel = socket.channel(`doc:${id}`, { since: 0 })
    channel
      .join()
      .receive('ok', ({ updates }) => {
        for (const [, update] of updates) Y.applyUpdate(doc, Buffer.from(update, 'base64'))
        resolve({ doc, channel })
      })
      .receive('error', reject)
  })
}

const text = (node) =>
  node instanceof Y.XmlText
    ? node.toDelta().map((part) => (typeof part.insert === 'string' ? part.insert : '')).join('')
    : node.toArray().map(text).join('')

function render(node, depth = 0) {
  if (node instanceof Y.XmlText) return text(node)
  const pad = '  '.repeat(depth)
  const kids = node.toArray()
  switch (node.nodeName) {
    case 'taskItem': {
      const [first, ...rest] = kids
      const box = isChecked(node) ? 'x' : ' '
      return `${pad}- [${box}] ${text(first)}\n` + rest.map((k) => render(k, depth + 1)).join('')
    }
    case 'listItem': {
      const [first, ...rest] = kids
      return `${pad}- ${text(first)}\n` + rest.map((k) => render(k, depth + 1)).join('')
    }
    case 'taskList':
    case 'bulletList':
    case 'orderedList':
      return kids.map((k) => render(k, depth)).join('')
    case 'heading':
      return `${pad}# ${text(node)}\n`
    case 'paragraph':
      return `${pad}${text(node)}\n`
    default:
      return kids.map((k) => render(k, depth)).join('')
  }
}

// A link that can only read refuses the edit.
const save = (note, change) =>
  new Promise((resolve) => {
    note.doc.once('update', (update) => {
      note.channel
        .push('update', { update: Buffer.from(update).toString('base64') })
        .receive('ok', resolve)
        .receive('error', ({ reason }) => {
          console.error(`not saved: ${reason}`)
          process.exit(1)
        })
    })
    note.doc.transact(change)
  })

const isChecked = (el) => el.getAttribute('checked') === true || el.getAttribute('checked') === 'true'

function* nodes(node, names) {
  if (node instanceof Y.XmlText) return
  if (names.includes(node.nodeName)) yield node
  for (const kid of node.toArray()) yield* nodes(kid, names)
}

const { doc: tree } = await openDoc(user.id)
const ids = linked ? [linked] : [...tree.getMap('nodes').keys()]
const notes = await Promise.all(ids.map(async (id) => ({ id, ...(await openDoc(id)) })))
const titled = notes
  .map((n) => ({ ...n, title: n.doc.getMap('meta').get('title') ?? '', deleted: n.doc.getMap('meta').get('deleted') === true }))
  .filter((n) => !n.deleted)

const pick = () => {
  const hit = titled.find((n) => n.title.toLowerCase().includes((titleArg ?? '').toLowerCase()))
  if (!hit) {
    console.error(`no note titled like ${JSON.stringify(titleArg)}`)
    process.exit(1)
  }
  return hit
}

if (command === 'list') {
  for (const n of titled) console.log(`${n.title || 'Untitled'}  (${n.id})`)
} else if (command === 'show') {
  const note = pick()
  console.log(`# ${note.title}\n`)
  process.stdout.write(render(note.doc.getXmlFragment('content')))
} else if (command === 'check') {
  const note = pick()
  const content = note.doc.getXmlFragment('content')
  const needle = itemArg.toLowerCase()
  const items = [...nodes(content, ['taskItem'])].filter((el) => text(el.toArray()[0]).toLowerCase().includes(needle))
  // A plain line that matches becomes a ticked item, joining the task list right above it if there is one.
  const lines = content.toArray().filter((el) => el.nodeName === 'paragraph' && text(el).toLowerCase().includes(needle))
  if (items.length === 0 && lines.length === 0) {
    console.error(`no line containing ${JSON.stringify(itemArg)}`)
    process.exit(1)
  }
  await save(note, () => {
    for (const el of items) el.setAttribute('checked', typeof el.getAttribute('checked') === 'string' ? 'true' : true)
    for (const line of lines) {
      const index = content.toArray().indexOf(line)
      const paragraph = new Y.XmlElement('paragraph')
      const words = new Y.XmlText()
      words.insert(0, text(line))
      paragraph.insert(0, [words])
      const item = new Y.XmlElement('taskItem')
      item.setAttribute('checked', true)
      item.insert(0, [paragraph])
      const above = content.get(index - 1)
      content.delete(index, 1)
      if (above && above.nodeName === 'taskList') above.insert(above.length, [item])
      else {
        const list = new Y.XmlElement('taskList')
        list.insert(0, [item])
        content.insert(index, [list])
      }
    }
  })
  for (const el of items) console.log(`checked: ${text(el.toArray()[0])}`)
  for (const line of lines) console.log(`checked: ${text(line)}`)
} else if (command === 'bullet') {
  // A new bullet at the end of the list under a heading, or in a list of its own when the heading has none.
  const note = pick()
  const content = note.doc.getXmlFragment('content')
  const blocks = content.toArray()
  const at = blocks.findIndex((el) => el.nodeName === 'heading' && text(el).toLowerCase().includes(itemArg.toLowerCase()))
  if (at < 0) {
    console.error(`no heading containing ${JSON.stringify(itemArg)}`)
    process.exit(1)
  }
  await save(note, () => {
    const words = new Y.XmlText()
    words.insert(0, textArg)
    const paragraph = new Y.XmlElement('paragraph')
    paragraph.insert(0, [words])
    const item = new Y.XmlElement('listItem')
    item.insert(0, [paragraph])
    const list = blocks[at + 1]
    if (list?.nodeName === 'bulletList') list.insert(list.length, [item])
    else {
      const made = new Y.XmlElement('bulletList')
      made.insert(0, [item])
      content.insert(at + 1, [made])
    }
  })
  console.log(`added under ${text(blocks[at])}: ${textArg}`)
} else if (command === 'add') {
  // Lines as `show` prints them, at the end of the note: `# heading`, `- [ ] task`, `- bullet` or plain text.
  const note = pick()
  const content = note.doc.getXmlFragment('content')
  await save(note, () => {
    for (const line of itemArg.split('\n')) {
      const [, mark, rest] = line.match(/^(# |- \[[ x]\] |- )?(.*)$/)
      const words = new Y.XmlText()
      words.insert(0, rest)
      const block = new Y.XmlElement(mark === '# ' ? 'heading' : 'paragraph')
      if (mark === '# ') block.setAttribute('level', 1)
      block.insert(0, [words])
      if (!mark || mark === '# ') {
        content.insert(content.length, [block])
        continue
      }
      const kind = mark === '- ' ? 'bulletList' : 'taskList'
      const item = new Y.XmlElement(kind === 'bulletList' ? 'listItem' : 'taskItem')
      if (kind === 'taskList') item.setAttribute('checked', mark === '- [x] ')
      item.insert(0, [block])
      const last = content.get(content.length - 1)
      if (last?.nodeName === kind) last.insert(last.length, [item])
      else {
        const list = new Y.XmlElement(kind)
        list.insert(0, [item])
        content.insert(content.length, [list])
      }
    }
  })
  console.log(`added ${itemArg.split('\n').length} lines`)
} else if (command === 'rewrite') {
  // New text for the one list line that contains the old text. The line's formatting goes.
  const note = pick()
  const lines = [...nodes(note.doc.getXmlFragment('content'), ['taskItem', 'listItem'])]
    .map((el) => el.toArray()[0])
    .filter((line) => text(line).toLowerCase().includes(itemArg.toLowerCase()))
  if (lines.length !== 1) {
    console.error(`${lines.length} lines containing ${JSON.stringify(itemArg)}`)
    process.exit(1)
  }
  await save(note, () => {
    const words = new Y.XmlText()
    words.insert(0, textArg)
    lines[0].delete(0, lines[0].length)
    lines[0].insert(0, [words])
  })
  console.log(`rewrote: ${textArg}`)
} else {
  console.error(
    'usage: note.mjs <link> show | add "<lines>" | check "<item>" | bullet "<heading>" "<text>" | rewrite "<old>" "<new>"',
  )
  process.exit(1)
}
socket.disconnect()
process.exit(0)
