import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import { type Editor, Extension } from '@tiptap/react'
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap'
import { asAddress, notePath, sameAddress } from '../lib/links'
import { store } from '../sync/store'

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

// Every link in the note.
function linksOf(doc: Node) {
  const found: LinkRun[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    found.push(...linksIn(node, pos + 1))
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

// A link to one of our notes takes its title.
function pastedLinks(editor: Editor, before: Node) {
  if (editor.isDestroyed) return
  const old = unnamed(before).map((run) => run.href)
  for (const { href } of unnamed(editor.state.doc)) {
    const at = old.indexOf(href)
    if (at >= 0) {
      old.splice(at, 1)
      continue
    }
    const note = notePath(href)?.match(/^\/n\/([^/?]+)/)?.[1]
    const title = note && (store.meta.get(note)?.title as string | undefined)?.trim()
    if (title) nameLinks(editor, href, title)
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

export const Links = Extension.create({
  name: 'links',
  addProseMirrorPlugins() {
    return [followPlugin(), pastePlugin(this.editor)]
  },
})
