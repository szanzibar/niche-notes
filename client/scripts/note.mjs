#!/usr/bin/env node
// Read and edit notes from the terminal, through the same channel the app uses.
//   note.mjs <link> show | add "<markdown>" | check "<item>" | bullet "<heading>" "<text>" | rewrite "<old>" "<new>"
// A note's link reaches just that note on whichever server the link is for. Outside this repo it runs on Node 22
// or newer beside the packages it imports, which is how the link's page tells AI agents to use it.
//   ./client/scripts/note.mjs tasks ...   the same, on PUBLIC_DEV_TASK_LIST from .env
//   ./client/scripts/note.mjs list | show "<title>" | check "<title>" "<item>" | ...   every note of a dev user
// NOTES_URL (default http://localhost:4100) and NOTES_AS (dev login name, default dev).
import { getSchema, Node } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import { OrderedList, TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

// The nodes of client/src/components/content.ts, which the app's paste reads Markdown with.
const extensions = [
  StarterKit.configure({ undoRedo: false, orderedList: false }),
  OrderedList,
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  Table,
  TableRow,
  TableHeader.extend({ content: 'paragraph+' }),
  TableCell.extend({ content: 'paragraph+' }),
  Node.create({ name: 'photo', renderMarkdown: ({ attrs }) => `![](${attrs.file})` }),
]
const markdown = new MarkdownManager({ extensions })

// As the app's paste does, each line of a paragraph becomes its own paragraph.
const byLine = (node) => {
  if (node.type !== 'paragraph') return [{ ...node, content: node.content?.flatMap(byLine) }]
  const lines = [[]]
  for (const inline of node.content ?? []) {
    inline.text?.split('\n').forEach((text, i) => {
      if (i) lines.push([])
      if (text) lines.at(-1).push({ ...inline, text })
    })
    if (inline.text === undefined) lines.at(-1).push(inline)
  }
  return lines.map((content) => ({ type: 'paragraph', content }))
}

// The paragraph some Markdown is, or its plain text when it would be something else, like "1. May".
const paragraph = (text) => {
  const blocks = (markdown.parse(text).content ?? []).flatMap(byLine)
  if (blocks.length === 1 && blocks[0].type === 'paragraph') return blocks[0]
  return { type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }
}

// Copies of the Y.js nodes for these ProseMirror ones, ready to go into a note.
const toY = (content) => {
  const parsed = new Y.Doc().getXmlFragment('content')
  prosemirrorJSONToYXmlFragment(getSchema(extensions), { type: 'doc', content }, parsed)
  return parsed.toArray().map((node) => node.clone())
}

// A guest can't read a page for its card, so the app does once someone with an account opens the note.
const askForCards = (note, node) => {
  if (node.type === 'table') return
  const previews = note.doc.getMap('previews')
  for (const { type, attrs } of node.marks ?? []) {
    if (type !== 'link' || !/^https?:/i.test(attrs.href) || attrs.href.startsWith(`${BASE}/`)) continue
    if (!previews.has(attrs.href)) previews.set(attrs.href, null)
  }
  node.content?.forEach((kid) => askForCards(note, kid))
}

// Each photo as a file an agent can open, at the end of its task's line or as a block of its own.
const withPhotos = (note, node) => {
  const content = node.content?.map((kid) => withPhotos(note, kid))
  const photo = node.attrs?.photo && note.doc.getMap('photos').get(node.attrs.photo)
  if (!photo) return { ...node, content }
  const file = join(tmpdir(), `niche-note-${encodeURIComponent(node.attrs.photo)}.jpg`)
  writeFileSync(file, photo.jpeg)
  const picture = { type: 'photo', attrs: { file } }
  if (node.type === 'photo') return picture
  const [line, ...nested] = content
  return { ...node, content: [{ ...line, content: [...(line.content ?? []), { type: 'text', text: ' ' }, picture] }, ...nested] }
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
  console.log(markdown.serialize(withPhotos(note, yXmlFragmentToProsemirrorJSON(note.doc.getXmlFragment('content')))))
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
  const line = paragraph(textArg)
  await save(note, () => {
    askForCards(note, line)
    const item = new Y.XmlElement('listItem')
    item.insert(0, toY([line]))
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
  // Markdown, from the argument or else stdin, at the end of the note.
  const note = pick()
  const blocks = (markdown.parse(itemArg ?? readFileSync(0, 'utf8')).content ?? []).flatMap(byLine)
  const content = note.doc.getXmlFragment('content')
  await save(note, () => {
    askForCards(note, { content: blocks })
    content.insert(content.length, toY(blocks))
  })
  console.log(`added ${blocks.length} blocks`)
} else if (command === 'rewrite') {
  // New Markdown for the one list line that contains the old text.
  const note = pick()
  const lines = [...nodes(note.doc.getXmlFragment('content'), ['taskItem', 'listItem'])]
    .map((el) => el.toArray()[0])
    .filter((line) => text(line).toLowerCase().includes(itemArg.toLowerCase()))
  if (lines.length !== 1) {
    console.error(`${lines.length} lines containing ${JSON.stringify(itemArg)}`)
    process.exit(1)
  }
  const line = paragraph(textArg)
  await save(note, () => {
    askForCards(note, line)
    const item = lines[0].parent
    item.delete(0, 1)
    item.insert(0, toY([line]))
  })
  console.log(`rewrote: ${textArg}`)
} else {
  console.error(
    'usage: note.mjs <link> show | add "<markdown>" | check "<item>" | bullet "<heading>" "<text>" | rewrite "<old>" "<new>"',
  )
  process.exit(1)
}
socket.disconnect()
process.exit(0)
