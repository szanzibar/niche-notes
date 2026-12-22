import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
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
export const previewsOf = (doc: Y.Doc) => doc.getMap<Preview>('previews')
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

async function readPage(href: string): Promise<Preview | null> {
  const page = await api.page(href)
  if (!/^text\/html/i.test(page.type)) return null
  const html = new DOMParser().parseFromString(decode(page.bytes, page.type), 'text/html')
  const meta = (name: string) => html.querySelector<HTMLMetaElement>(`meta[property="${name}"], meta[name="${name}"]`)?.content
  const clean = (text = '') => text.replace(/\s+/g, ' ').trim()
  const site = new URL(page.url).hostname.replace(/^www\./, '')
  const title = clean(meta('og:title') || html.title).slice(0, 120).trim()
  // A site that answers us as a bot often calls its page by its own name.
  const labels = site.split('.')
  if (!title || [site, labels[0], labels.at(-2), labels.slice(-2).join('.')].includes(title.toLowerCase())) return null
  const about = clean(meta('og:description') || meta('description')).slice(0, 200)
  const src = meta('og:image') || meta('twitter:image')
  const image = src
    ? await api
        .page(new URL(src, page.url).href)
        .then(({ bytes }) => shrink(new Blob([bytes]), 320))
        .catch(() => undefined)
    : undefined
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
    // Offline, or a page we can't read, leaves the link as it is.
    const read = await readPage(href).catch(() => null)
    if (!read) return false
    previews.set(href, (preview = read))
  }
  nameLinks(editor, href, preview.title)
  return true
}

// A link to one of our notes takes its title, and one to another site gets a card.
function pastedLinks(editor: Editor, before: Node) {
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

const pasted = new PluginKey<number>('pastedLinks')
const pastePlugin = (editor: Editor) =>
  new Plugin<number>({
    key: pasted,
    state: { init: () => 0, apply: (tr, count) => (tr.getMeta('uiEvent') === 'paste' ? count + 1 : count) },
    view: () => ({
      // Runs once for the paste and everything appended to it.
      update: (view, prev) => {
        if (pasted.getState(view.state) !== pasted.getState(prev)) queueMicrotask(() => pastedLinks(editor, prev.doc))
      },
    }),
  })

interface Card {
  pos: number
  href: string
  text: string
}
const cards = new PluginKey<Card[]>('linkCards')

// A paragraph outside tables has one card, for its first link with a preview.
function cardsIn(doc: Node, previews: Y.Map<Preview>) {
  const found: Card[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'table') return false
    if (node.type.name !== 'paragraph') return
    const run = linksIn(node, pos + 1).find((run) => previews.has(run.href))
    if (run) found.push({ pos, href: run.href, text: run.text })
    return false
  })
  return found
}

// The paragraph makes room under its text and names itself as the card's anchor. The card is drawn outside the text,
// since a block put above the caret's line leaves Chromium's caret stale.
const cardPlugin = (doc: Y.Doc) => {
  const previews = previewsOf(doc)
  return new Plugin<Card[]>({
    key: cards,
    state: {
      init: (_config, state) => cardsIn(state.doc, previews),
      apply: (tr, was) => (tr.docChanged || tr.getMeta(cards) ? cardsIn(tr.doc, previews) : was),
    },
    props: {
      decorations: (state) =>
        DecorationSet.create(
          state.doc,
          cards.getState(state)!.map(({ pos }, i) =>
            Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { 'data-card': '', style: `--card-anchor: --card-${i}` }),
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

// Whether the line at the cursor shows a card.
export function hasCard(state: EditorState) {
  const { $from } = state.selection
  return cards.getState(state)!.some((card) => card.pos === $from.before())
}

// The cards whose lines are in the page, with what each shows.
export function linkCards(view: EditorView) {
  const previews = previewsIn(view.state)
  return cards.getState(view.state)!.flatMap((card, i) => {
    const line = view.nodeDOM(card.pos)
    const preview = previews.get(card.href)
    if (!(line instanceof HTMLElement) || line.closest('[hidden]') || !preview) return []
    const faded = line.closest('li')?.dataset.checked === 'true'
    return [{ ...card, anchor: `--card-${i}`, preview, faded }]
  })
}

export const Links = (doc: Y.Doc) =>
  Extension.create({
    name: 'links',
    addProseMirrorPlugins() {
      return [followPlugin(), pastePlugin(this.editor), cardPlugin(doc)]
    },
  })
