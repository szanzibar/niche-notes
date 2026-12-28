import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Extension } from '@tiptap/react'
import { folds } from '../sync/tree'
import { done, foldedLines, foldsHolding } from './lists'

interface Find {
  query: string
  current: number
  matches: { from: number; to: number }[]
}
export const find = new PluginKey<Find>('find')

// Plain text in any case, outside the lines the note hides.
export function matchesIn(doc: Node, query: string, hiding: boolean) {
  const matches: Find['matches'] = []
  if (!query) return matches
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  doc.descendants((node, pos) => {
    if (hiding && done(node)) return false
    if (!node.isTextblock) return
    // Each thing that isn't text counts as one letter, so a match sits where the note has it.
    const text = node.textBetween(0, node.content.size, undefined, '￼')
    for (const { index, 0: match } of text.matchAll(pattern)) {
      matches.push({ from: pos + 1 + index, to: pos + 1 + index + match.length })
    }
    return false
  })
  return matches
}

export const FindInNote = (note: string, hiding: () => boolean) =>
  Extension.create({
    name: 'findInNote',
    addProseMirrorPlugins: () => [
      new Plugin<Find>({
        key: find,
        state: {
          init: () => ({ query: '', current: 0, matches: [] }),
          apply: (tr, was, _old, state) => {
            const meta = tr.getMeta(find) as { query: string } | { step: 1 | -1 } | undefined
            const count = was.matches.length
            if (meta && 'step' in meta) return { ...was, current: count && (was.current + meta.step + count) % count }
            if (!meta && !tr.docChanged && tr.getMeta('hideChecked') !== 'mode') return was
            const query = meta ? meta.query : was.query
            const matches = matchesIn(state.doc, query, hiding())
            // Someone else's edit redraws the whole note, so the current match keeps its number rather than its place.
            return { query, matches, current: meta ? 0 : Math.max(Math.min(was.current, matches.length - 1), 0) }
          },
        },
        // Unfolds only what hides the current match, and saves nothing, since typing a word passes other matches on
        // the way to it. Closing the box leaves the last match in view.
        appendTransaction: (transactions, _old, state) => {
          const { query, current, matches } = find.getState(state)!
          if (!query || !transactions.some((tr) => tr.getMeta(find))) return null
          const folded = new Set(folds().get(note))
          if (matches.length) {
            for (const { id } of foldsHolding(state.doc.resolve(matches[current].from), folded)) folded.delete(id)
          }
          return state.tr.setMeta(foldedLines, folded)
        },
        // Highlights leave the text alone, so they never move the cursor or split a word an IME is writing.
        view: (view) => {
          const clear = () => ['find-match', 'find-current'].forEach((name) => CSS.highlights.delete(name))
          return {
            update: (_view, prev) => {
              clear()
              const now = find.getState(view.state)!
              if (!now.matches.length) return
              const folded = foldedLines.getState(view.state)!
              const ranges = now.matches.map(({ from, to }) => {
                // Folded text isn't in the page, so there is nothing to mark.
                if (foldsHolding(view.state.doc.resolve(from), folded).length) return null
                const start = view.domAtPos(from, 1)
                const end = view.domAtPos(to, -1)
                const range = new Range()
                range.setStart(start.node, start.offset)
                range.setEnd(end.node, end.offset)
                return range
              })
              const [current] = ranges.splice(now.current, 1)
              CSS.highlights.set('find-match', new Highlight(...ranges.filter((range) => range != null)))
              if (!current) return
              CSS.highlights.set('find-current', new Highlight(current))

              // An edit can change which match is current too, and the note stays put while someone types.
              const was = find.getState(prev)!
              if (prev.doc !== view.state.doc || (now.query === was.query && now.current === was.current)) return
              current.startContainer.parentElement!.scrollIntoView({ block: 'nearest' })
              // A paragraph can be taller than the screen, with the match outside it.
              const note = view.dom.parentElement!
              const match = current.getBoundingClientRect()
              const { top, bottom } = note.getBoundingClientRect()
              const visibleTop = top + parseFloat(getComputedStyle(note).scrollPaddingTop)
              if (match.top < visibleTop || match.bottom > bottom) note.scrollTop += match.top - (visibleTop + bottom) / 2
            },
            destroy: clear,
          }
        },
      }),
    ],
  })
