import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { type Editor, Extension } from '@tiptap/react'
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { api } from '../lib/api'
import { asAddress, notePath, sameAddress } from '../lib/links'
import { store } from '../sync/store'
import { shrink } from './add-photo'
import type { Photo } from './photos'

// A stretch of one line's text that links to one address.
export interface LinkRun {
  from: number
  to: number
  href: string
  text: string
  // The mark, and every mark of the text it starts with.
  attrs: Record<string, unknown>
  marks: Node['marks']
}

// The links in a textblock whose text starts at `start`.
function linksIn(block: Node, start: number) {
  const runs: LinkRun[] = []
  block.forEach((node, offset) => {
    const link = node.marks.find((m) => m.type.name === 'link')
    if (!link || !node.isText) return
    const from = start + offset
    const last = runs.at(-1)
    if (last?.to === from && last.href === link.attrs.href) {
      last.to += node.nodeSize
      last.text += node.text
    } else runs.push({ from, to: from + node.nodeSize, href: link.attrs.href, text: node.text!, attrs: link.attrs, marks: node.marks })
  })
  return runs
}

// The link that holds all of `from` to `to`, its two ends included.
export function linkAt($from: ResolvedPos, to = $from.pos) {
  if (!$from.parent.isTextblock) return null
  return linksIn($from.parent, $from.start()).find((run) => run.from <= $from.pos && to <= run.to) ?? null
}

// Where a link goes once it has followed its text. Punctuation typed right after an address isn't part of it.
function followed({ text, href }: LinkRun) {
  const to = asAddress(text.replace(/[.,;:!?'"]+$/, ''))
  return to && !sameAddress(to, href) ? to : href
}

// The link at the cursor, and whether its text was its own address when the cursor came into it.
type Followed = (LinkRun & { own: boolean }) | null
const follow = new PluginKey<Followed>('followLink')

// The address the link at the cursor is about to get.
export function linkShown(state: EditorState) {
  const at = follow.getState(state)
  return at?.own ? followed(at) : at?.href
}

// A link whose text is its own address goes where its text says once the cursor leaves it, so editing a pasted
// address changes where it goes. The mark stays as it is while the cursor is in it, since redrawing the link
// under an Android keyboard breaks typing.
const followPlugin = () =>
  new Plugin<Followed>({
    key: follow,
    state: {
      init: () => null,
      apply: (tr, was, _old, state) => {
        const run = linkAt(state.selection.$from, state.selection.to)
        if (!run) return null
        const theirs = tr.getMeta(ySyncPluginKey) != null
        const at = was && tr.mapping.map(was.from)
        const same =
          was && run.href === was.href && tr.getMeta(follow) !== 'named' && (theirs || (at! >= run.from && at! <= run.to))
        const own = sameAddress(run.text, run.href)
        return { ...run, own: same ? was.own || (theirs && own) : own }
      },
    },
    appendTransaction: (trs, oldState, state) => {
      const was = follow.getState(oldState)
      if (!was?.own || trs.some((tr) => tr.getMeta(ySyncPluginKey))) return null
      const mapping = new Mapping(trs.flatMap((tr) => tr.mapping.maps))
      const from = mapping.map(was.from, -1)
      const to = mapping.map(was.to)
      const $from = state.doc.resolve(from)
      if (!$from.parent.isTextblock) return null
      const run = linksIn($from.parent, $from.start()).find((r) => r.href === was.href && r.from <= to && r.to >= from)
      if (!run) return null
      const { selection } = state
      const left = trs.some((tr) => tr.getMeta(follow) === 'leave') || selection.from < run.from || selection.to > run.to
      const href = followed(run)
      if (!left || href === run.href) return null
      return state.tr.addMark(run.from, run.to, state.schema.marks.link.create({ ...run.attrs, href }))
    },
    // The link may never be left, since the app or the note can close first.
    view: (view) => {
      const leave = () => {
        const at = follow.getState(view.state)
        if (at?.own && followed(at) !== at.href) view.dispatch(view.state.tr.setMeta(follow, 'leave'))
      }
      const hidden = () => {
        if (!document.hidden) return
        if (!view.composing) return leave()
        // Blurring makes the keyboard let go of the word it is writing.
        view.dom.blur()
        setTimeout(leave, 50)
      }
      document.addEventListener('visibilitychange', hidden)
      return {
        destroy: () => {
          document.removeEventListener('visibilitychange', hidden)
          leave()
        },
      }
    },
  })

// What a link's card shows, in the note's `previews` map by the link's address (ADR 014).
export interface Preview {
  title: string
  about?: string
  site: string
  image?: Photo
}
// Null asks for a preview nobody has read yet, since note.mjs can't read pages.
export const previewsOf = (doc: Y.Doc) => doc.getMap<Preview | null>('previews')
const previewsIn = (state: EditorState) => previewsOf(ySyncPluginKey.getState(state)!.doc)

// Another site's page, for this person alone to ask for.
export const previewable = (href: string) =>
  /^https?:\/\//i.test(href) && URL.canParse(href) && new URL(href).origin !== location.origin && !store.me!.guest

function decode(bytes: ArrayBuffer, type: string) {
  const charset = /charset=["']?([\w-]+)/i
  const label =
    charset.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes))?.[1]
  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

// The words in an address, like "Napa kimchi" in /recipes/123-napa-kimchi.html, or nothing when it has too few.
function wordsIn({ pathname }: URL) {
  const parts = pathname.split('/').map((part) => {
    try {
      return decodeURIComponent(part).replace(/\.\w+$/, '').split(/[-_+\s]+/)
    } catch {
      return []
    }
  })
  const words = parts.map((part) => part.filter((word) => /^\p{L}+$/u.test(word))).filter((part) => part.length > 1).at(-1)
  const text = words?.join(' ').slice(0, 120)
  return text && text[0].toUpperCase() + text.slice(1)
}

// What the page at `href` shows in its card. A site that turns us away still gets its name, its icon and what the
// address says.
async function readPage(href: string): Promise<Preview> {
  const page = await api.page(href)
  const url = new URL(page?.url ?? href)
  const html = new DOMParser().parseFromString(
    page && /^text\/html/i.test(page.type) ? decode(page.bytes, page.type) : '',
    'text/html',
  )
  const meta = (name: string) => html.querySelector<HTMLMetaElement>(`meta[property="${name}"], meta[name="${name}"]`)?.content
  const icon = (rel: string) => html.querySelector(`link[rel~="${rel}"]`)?.getAttribute('href')
  const clean = (text = '') => text.replace(/\s+/g, ' ').trim()
  const site = url.hostname.replace(/^www\./, '')
  const named = clean(meta('og:title') || html.title).slice(0, 120).trim()
  // A site that answers us as a bot often calls its page by its own name.
  const labels = site.split('.')
  const bot = !named || [site, labels[0], labels.at(-2), labels.slice(-2).join('.')].includes(named.toLowerCase())
  const title = bot ? wordsIn(new URL(href)) || site : named
  const about = clean(meta('og:description') || meta('description')).slice(0, 200)

  let image = page && /^image\//i.test(page.type) ? await shrink(new Blob([page.bytes]), 320).catch(() => undefined) : undefined
  const pictures = [
    meta('og:image'),
    meta('twitter:image'),
    icon('apple-touch-icon'),
    icon('icon'),
    '/apple-touch-icon.png',
    '/favicon.ico',
  ]
  for (const src of new Set(pictures)) {
    if (image) break
    if (!src || !URL.canParse(src, url)) continue
    image = await api
      .page(new URL(src, url).href)
      .then((picture) => (picture ? shrink(new Blob([picture.bytes]), 320) : undefined))
      .catch(() => undefined)
  }
  return { title, site, ...(about && { about }), ...(image && { image }) }
}

// Every link in the note, and whether it sits in a table.
function linksOf(doc: Node) {
  const found: (LinkRun & { inTable: boolean })[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    const $pos = doc.resolve(pos)
    const inTable = Array.from({ length: $pos.depth }, (_, i) => $pos.node(i + 1)).some((n) => n.type.name === 'table')
    found.push(...linksIn(node, pos + 1).map((run) => ({ ...run, inTable })))
    return false
  })
  return found
}

// The links that still read as their own address.
const unnamed = (doc: Node) => linksOf(doc).filter((run) => sameAddress(run.text, run.href))

// Every one of them to `href` takes `name` as its text, in one step that Undo takes back on its own.
function nameLinks(editor: Editor, href: string, name: string) {
  // Known and accepted: a name that arrives while the keyboard is writing a word is left out.
  if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return
  const { state, view } = editor
  const runs = unnamed(state.doc).filter((run) => run.href === href)
  if (!runs.length) return
  const tr = state.tr
  for (const run of runs.reverse()) tr.replaceWith(run.from, run.to, state.schema.text(name, run.marks))
  const undo = yUndoPluginKey.getState(state)?.undoManager
  undo?.stopCapturing()
  view.dispatch(tr.setMeta('preventAutolink', true).setMeta(follow, 'named'))
  undo?.stopCapturing()
}

// Gives the link to `href` its card, read once per note, and says whether there is one.
export async function addPreview(editor: Editor, href: string) {
  const previews = previewsIn(editor.state)
  let preview = previews.get(href)
  if (!preview) {
    // Offline, the link stays as it is.
    const read = await readPage(href).catch(() => null)
    if (!read) return false
    previews.set(href, (preview = read))
  }
  // The site's name says less than the address does.
  if (preview.title !== preview.site) nameLinks(editor, href, preview.title)
  return true
}

// Anyone who can edit the note can ask, a guest too, so an open note reads only so many of their addresses.
const MOST_ASKED = 20

// Reads the previews asked for in an open note, one at a time, and returns what stops it. One that fails or is
// over the limit is read the next time the note opens.
// Known and accepted: two devices with the note open both read them, and the last one's stay.
export function readAsked(doc: Y.Doc) {
  const previews = previewsOf(doc)
  const seen = new Set<string>()
  let reading = Promise.resolve()
  let stopped = false
  const read = () =>
    previews.forEach((preview, href) => {
      if (preview || seen.has(href) || seen.size === MOST_ASKED || !previewable(href)) return
      seen.add(href)
      reading = reading.then(async () => {
        const found = stopped ? null : await readPage(href).catch(() => null)
        if (found && !stopped && previews.get(href) === null) previews.set(href, found)
      })
    })
  read()
  previews.observe(read)
  return () => {
    stopped = true
    previews.unobserve(read)
  }
}

// A link to one of our notes takes its title, and one to another site gets a card.
function arrivedLinks(editor: Editor, before: Node) {
  if (editor.isDestroyed) return
  const old = unnamed(before).map((run) => run.href)
  for (const { href, inTable } of unnamed(editor.state.doc)) {
    const at = old.indexOf(href)
    if (at >= 0) {
      old.splice(at, 1)
      continue
    }
    const note = notePath(href)?.match(/^\/n\/([^/?]+)/)?.[1]
    if (note) {
      const title = (store.meta.get(note)?.title as string | undefined)?.trim()
      if (title) nameLinks(editor, href, title)
    } else if (!inTable && previewable(href)) void addPreview(editor, href)
  }
}

// The address a step puts into a line as one whole text. A keyboard's paste button does that without a paste event,
// and so does the link form.
function insertedAddress(tr: Transaction) {
  const [step] = tr.steps
  if (tr.getMeta(ySyncPluginKey) || tr.steps.length !== 1 || !(step instanceof ReplaceStep)) return null
  const node = step.slice.content.firstChild
  if (step.slice.content.childCount !== 1 || !node?.isText) return null
  const href = asAddress(node.text!)
  const linked = node.marks.some((m) => m.type.name === 'link')
  // A bare host like example.com counts only once it is a link.
  if (!href || !(linked || /^https?:/i.test(node.text!))) return null
  return { from: step.from, to: step.from + node.nodeSize, href, linked }
}

const arrived = new PluginKey<number>('arrivedLinks')
// Gives an address that arrives at once, pasted or inserted, its link, and then its name or card.
const arrivalPlugin = (editor: Editor) =>
  new Plugin<number>({
    key: arrived,
    state: {
      init: () => 0,
      apply: (tr, count) => (tr.getMeta('uiEvent') === 'paste' || insertedAddress(tr) ? count + 1 : count),
    },
    appendTransaction: (trs, _old, state) => {
      const i = trs.findIndex(insertedAddress)
      const at = i < 0 ? null : insertedAddress(trs[i])!
      if (!at || at.linked) return null
      const later = new Mapping(trs.slice(i + 1).flatMap((tr) => tr.mapping.maps))
      return state.tr.addMark(later.map(at.from), later.map(at.to), state.schema.marks.link.create({ href: at.href }))
    },
    view: () => ({
      // Runs once for the insertion and everything appended to it.
      update: (view, prev) => {
        if (arrived.getState(view.state) !== arrived.getState(prev)) queueMicrotask(() => arrivedLinks(editor, prev.doc))
      },
    }),
  })

// A line with cards, and the task it is the text of.
interface CardLine {
  pos: number
  task: number | null
  links: LinkRun[]
}
const cards = new PluginKey<CardLine[]>('linkCards')

// The preview a card can draw. Anyone who can edit the note can write anything there, and a card that fails to draw
// takes the whole app down.
function drawable(previews: Y.Map<Preview | null>, href: string) {
  const preview = previews.get(href)
  if (!preview) return null
  const { title, about = '', site, image } = preview
  const whole = [title, about, site].every((text) => typeof text === 'string') && (!image || image.jpeg instanceof Uint8Array)
  return whole ? preview : null
}

// A paragraph outside tables has a card for each address it links to that has a preview.
function cardsIn(doc: Node, previews: Y.Map<Preview | null>) {
  const found: CardLine[] = []
  doc.descendants((node, pos, parent, index) => {
    if (node.type.name === 'table') return false
    if (node.type.name !== 'paragraph') return
    const links = linksIn(node, pos + 1).filter(
      ({ href }, i, all) => drawable(previews, href) && all.findIndex((other) => other.href === href) === i,
    )
    if (links.length) found.push({ pos, task: parent?.type.name === 'taskItem' && index === 0 ? pos - 1 : null, links })
    return false
  })
  return found
}

// The paragraph makes room under its text and names itself as its cards' anchor. The cards are drawn outside the text,
// since a block put above the caret's line leaves Chromium's caret stale. A task counts them too, to place its photo.
const cardPlugin = (doc: Y.Doc) => {
  const previews = previewsOf(doc)
  return new Plugin<CardLine[]>({
    key: cards,
    state: {
      init: (_config, state) => cardsIn(state.doc, previews),
      apply: (tr, was) => (tr.docChanged || tr.getMeta(cards) ? cardsIn(tr.doc, previews) : was),
    },
    props: {
      decorations: (state) =>
        DecorationSet.create(
          state.doc,
          cards.getState(state)!.flatMap(({ pos, task, links }, i) =>
            [pos, task].flatMap((at) =>
              at == null
                ? []
                : Decoration.node(at, at + state.doc.nodeAt(at)!.nodeSize, {
                    'data-cards': '',
                    style: `--cards: ${links.length}; --card-anchor: --card-${i}`,
                  }),
            ),
          ),
        ),
    },
    view: (view) => {
      // After the text has caught up with the same sync message.
      const redraw = () => queueMicrotask(() => view.isDestroyed || view.dispatch(view.state.tr.setMeta(cards, true)))
      previews.observe(redraw)
      return { destroy: () => previews.unobserve(redraw) }
    },
  })
}

// Whether the line at the cursor shows cards.
export function hasCard(state: EditorState) {
  const { $from } = state.selection
  // Select all and a selected block sit in no line.
  return $from.depth > 0 && cards.getState(state)!.some((line) => line.pos === $from.before())
}

// The lines with cards that are in the page, with what each card shows.
export function linkCards(view: EditorView) {
  const previews = previewsIn(view.state)
  return cards.getState(view.state)!.flatMap(({ pos, links }, i) => {
    const line = view.nodeDOM(pos)
    if (!(line instanceof HTMLElement) || line.closest('[hidden]')) return []
    const faded = line.closest('li')?.dataset.checked === 'true'
    const shown = links.flatMap(({ href, text }) => {
      const preview = drawable(previews, href)
      return preview ? [{ href, text, preview }] : []
    })
    return [{ anchor: `--card-${i}`, faded, links: shown }]
  })
}

export const Links = (doc: Y.Doc) =>
  Extension.create({
    name: 'links',
    addProseMirrorPlugins() {
      return [followPlugin(), arrivalPlugin(this.editor), cardPlugin(doc)]
    },
  })
