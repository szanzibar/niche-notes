import { TaskItem as TipTapTaskItem } from '@tiptap/extension-list'
import { NodeRangeSelection } from '@tiptap/extension-node-range'
import { DOMSerializer, Fragment, type Node, type ResolvedPos, Slice } from '@tiptap/pm/model'
import { type EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView, type NodeViewConstructor } from '@tiptap/pm/view'
import { Extension, type Editor } from '@tiptap/react'
import { yUndoPluginKey, ySyncPluginKey } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { dismissAlerts, enableAlerts } from '../lib/alerts'
import type { User } from '../lib/types'
import { tickPlant } from '../organic/plant-steps'
import { store } from '../sync/store'
import { folds, settings } from '../sync/tree'
import { chipLabel, describeRule, nextDue, overdue, parseDay, parseRule, type Typed, typedDates, withTyped } from './dates'
import { CHEVRON_DOWN, CHEVRON_RIGHT, GRIP, MORE } from './icons'
import { photoAttribute, photoFrame, photoWidthAttribute, type ResizablePhoto } from './photos'

export type ListType = 'taskList' | 'bulletList' | 'orderedList'
const ITEM: Record<ListType, string> = { taskList: 'taskItem', bulletList: 'listItem', orderedList: 'listItem' }

// Where the cursor is in a list: the item that Indent and Outdent act on, at `depth`, and the list
// whose marker the line carries. A paragraph below an item's first one carries no marker, so `list` is unset.
export function listPosition(editor: Editor): { item?: string; list?: string; depth?: number } {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name
    if (name === 'taskItem' || name === 'listItem') {
      return { item: name, list: $from.index(depth) === 0 ? $from.node(depth - 1).type.name : undefined, depth }
    }
  }
  return {}
}

// Changes the type of the list the line is in and nothing else. TipTap's own toggle would also
// convert every list nested inside it.
export function convertList(editor: Editor, depth: number, type: ListType) {
  const { $from, from, to } = editor.state.selection
  const list = $from.node(depth - 1)
  const pos = $from.before(depth - 1)
  const { nodes } = editor.schema
  const items: Node[] = []
  list.forEach((item) => items.push(nodes[ITEM[type]].create(item.attrs.id ? { id: item.attrs.id } : null, item.content)))
  editor
    .chain()
    .focus()
    .command(({ tr }) => {
      tr.replaceWith(pos, pos + list.nodeSize, nodes[type].create(null, items))
      return true
    })
    // Either item type has the same size, so the cursor's positions still hold.
    .setTextSelection({ from, to })
    .run()
}

export function toggleList(editor: Editor, type: ListType) {
  const { item, list, depth } = listPosition(editor)
  // A line below an item's first becomes its own nested list.
  if (item && !list) editor.chain().focus().wrapInList(type).run()
  else if (list && list !== type) convertList(editor, depth!, type)
  // TipTap lifts a line out of its own list type, and wraps a plain line.
  else editor.chain().focus().toggleList(type, ITEM[type]).run()
}

// Hidden lines beside the cursor's line move past it in one step, so a change to the line acts on the lines in view.
// With `below`, every hidden line after it goes above it, so it leaves its list without taking them along. Otherwise
// the hidden lines right above it go below it, so it nests under the line in view, when there is one.
function passHidden(view: EditorView, depth: number, below: boolean) {
  const { state } = view
  const { $from, $to } = state.selection
  if (!$from.sameParent($to)) return
  const list = $from.node(depth - 1)
  const index = $from.index(depth - 1)
  const tr = state.tr
  if (below) {
    const lines: Node[] = []
    for (let i = list.childCount - 1, pos = $from.end(depth - 1); i > index; pos -= list.child(i--).nodeSize) {
      if (!hidden(state, list.child(i))) continue
      lines.unshift(list.child(i))
      tr.delete(pos - list.child(i).nodeSize, pos)
    }
    if (!lines.length) return
    tr.insert($from.before(depth), Fragment.from(lines))
  } else {
    let first = index
    while (first > 0 && hidden(state, list.child(first - 1))) first--
    if (first === index || first === 0) return
    const from = $from.posAtIndex(first, depth - 1)
    tr.insert($from.after(depth), state.doc.slice(from, $from.before(depth)).content).delete(from, $from.before(depth))
  }
  view.dispatch(tr)
}

export function indentListItem(editor: Editor) {
  const { item, depth } = listPosition(editor)
  if (!item) return false
  passHidden(editor.view, depth!, false)
  return editor.commands.sinkListItem(item)
}

// A line under another list's type, such as a bullet under a task, outdents into that list as its type and keeps the
// lines after it nested under it. ProseMirror's own lift would leave it a bare paragraph in the line above.
export function outdentListItem(editor: Editor): boolean {
  const { item, depth } = listPosition(editor)
  if (!item) return false
  passHidden(editor.view, depth!, true)
  const { state, view } = editor
  const { $from, $to } = state.selection
  const itemType = state.schema.nodes[item]
  const range = $from.blockRange($to, (node) => node.childCount > 0 && node.firstChild!.type === itemType)
  if (!range || range.depth < 2) return editor.commands.liftListItem(item)
  const outerItemDepth = range.depth - 1
  const outerItem = $from.node(outerItemDepth)
  if (!isLine(outerItem) || outerItem.type === itemType) return editor.commands.liftListItem(item)

  const innerList = range.parent
  const innerListPos = $from.before(range.depth)
  const innerListAfter = $from.after(range.depth)
  const outerItemAfter = $from.after(outerItemDepth)
  const outerItemType = outerItem.type

  const lifted: Node[] = []
  for (let i = range.startIndex; i < range.endIndex; i++) lifted.push(innerList.child(i))
  const trailingItems: Node[] = []
  for (let i = range.endIndex; i < innerList.childCount; i++) trailingItems.push(innerList.child(i))
  const trailingOuterBlocks: Node[] = []
  for (let i = $from.index(outerItemDepth) + 1; i < outerItem.childCount; i++) trailingOuterBlocks.push(outerItem.child(i))

  const appendBlock = (content: Fragment, block: Node) => {
    const last = content.lastChild
    if (block.type.name in ITEM && last?.type === block.type) {
      return content.replaceChild(content.childCount - 1, last.copy(last.content.append(block.content)))
    }
    return content.append(Fragment.from(block))
  }

  const converted = lifted.map((node, index) => {
    let content = node.content
    if (index === lifted.length - 1) {
      if (trailingItems.length) content = appendBlock(content, innerList.type.create(null, trailingItems))
      for (const block of trailingOuterBlocks) content = appendBlock(content, block)
    }
    return outerItemType.create(node.attrs.id ? { id: node.attrs.id } : null, content)
  })

  const fromOffset = state.selection.from - range.start
  const toOffset = state.selection.to - range.start
  const tr = state.tr
  if (range.startIndex === 0) {
    tr.delete(innerListPos, outerItemAfter - 1)
  } else {
    if (trailingOuterBlocks.length) tr.delete(innerListAfter, outerItemAfter - 1)
    tr.delete(range.start, innerListAfter - 1)
  }
  const insertPos = tr.mapping.map(outerItemAfter)
  tr.insert(insertPos, Fragment.from(converted))
  tr.setSelection(TextSelection.create(tr.doc, insertPos + fromOffset, insertPos + toOffset)).scrollIntoView()
  view.dispatch(tr)
  return true
}

// TipTap's own Tab handlers each indent their own item type, which grabs the parent line when a
// bullet sits inside a checkbox. Ours runs first and indents the line the cursor is on. Ctrl or ⌘ and Enter tick
// the task the cursor is on, and Alt+Shift and an arrow move its line past the next line in view.
export const ListKeys = Extension.create({
    name: 'listKeys',
    priority: 1000,
    addKeyboardShortcuts() {
      const indent = (sink: boolean) => {
        if (!listPosition(this.editor).item) return false
        if (sink) indentListItem(this.editor)
        else outdentListItem(this.editor)
        return true
      }
      // Enter on the empty last line of a list under another list's type outdents it, as TipTap does when both are one type.
      const leaveMixed = () => {
        const { $from, $to, empty } = this.editor.state.selection
        if (!empty || !$from.sameParent($to) || $from.depth < 4 || $from.parent.content.size > 0) return false
        const inner = $from.node(-1)
        const outer = $from.node(-3)
        if (!isLine(inner) || !isLine(outer) || inner.type === outer.type) return false
        if ($from.indexAfter(-1) !== inner.childCount || $from.index(-2) !== $from.node(-2).childCount - 1) return false
        return outdentListItem(this.editor)
      }
      // Enter makes the line that comes next in view. At the end of a line with lines under it, that is a new first
      // line under it, or a line after them all when none of them shows. At the end of a folded heading, that is a
      // line below its section. An empty line leaves its list once only hidden lines follow it, as the last line does.
      const enter = () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        if (
          empty &&
          $from.depth === 1 &&
          headingLevel($from.parent) &&
          $from.parentOffset === $from.parent.content.size &&
          foldedLines.getState(state)?.has($from.parent.attrs.id)
        ) {
          const range = hides(state.doc, $from.before(1))
          if (range) {
            const tr = state.tr.insert(range.to, state.schema.nodes.paragraph.create())
            view.dispatch(tr.setSelection(TextSelection.create(tr.doc, range.to + 1)).scrollIntoView())
            return true
          }
        }
        if (!empty || $from.depth < 2 || !isLine($from.node(-1)) || $from.index(-1) !== 0 || typedPerson.getState(state)?.at) {
          return leaveMixed()
        }
        const line = $from.node(-1)
        if ($from.parentOffset === $from.parent.content.size && hasNested(line)) {
          const folded = foldedLines.getState(state)?.has(line.attrs.id)
          let at = $from.after(-1)
          let type = line.type
          line.forEach((list, offset) => {
            if (folded || at !== $from.after(-1) || !(list.type.name in ITEM) || list.content.content.every((l) => hidden(state, l))) return
            at = $from.before(-1) + 1 + offset + 1
            type = state.schema.nodes[ITEM[list.type.name as ListType]]
          })
          const tr = state.tr.insert(at, type.create(null, state.schema.nodes.paragraph.create()))
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView())
          return true
        }
        const list = $from.node(-2)
        const after = list.content.content.slice($from.index(-2) + 1)
        if (!$from.parent.content.size && after.length && after.every((l) => hidden(state, l))) passHidden(view, $from.depth - 1, true)
        return leaveMixed()
      }
      // Backspace at the start of a line right below a folded line joins it into that line's own text, never into the
      // lines hidden under it. Below a hidden line it joins the line in view above.
      const backspace = () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        if (!empty || $from.parentOffset !== 0) return false
        if ($from.depth > 1 && !(isLine($from.node(-1)) && $from.index(-1) > 0)) return false
        const folded = foldedLines.getState(state)
        const prev = Selection.findFrom(state.doc.resolve($from.before()), -1, true)
        if (prev && goneDepth(state, prev.$from)) {
          const to = visibleFrom(state, $from.before(), -1)
          if (!to) return true
          const tr = state.tr.delete($from.before(), $from.after()).insert(to.from, $from.parent.content)
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to.from)).scrollIntoView())
          return true
        }
        const hold = prev && folded?.size && foldsHolding(prev.$from, folded)[0]
        if (!hold || !isLine(state.doc.resolve(hold.from).parent)) return false
        const into = hold.from - 1
        const tr = state.tr.delete($from.before(), $from.after()).insert(into, $from.parent.content)
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, into)).scrollIntoView())
        return true
      }
      const tick = () => {
        if (!this.editor.isEditable) return false
        const { item, depth } = listPosition(this.editor)
        if (item !== 'taskItem') return false
        const li = this.editor.view.nodeDOM(this.editor.state.selection.$from.before(depth)) as HTMLElement
        li.querySelector<HTMLElement>(':scope > label')!.click()
        return true
      }
      const move = (dir: -1 | 1) => {
        if (!this.editor.isEditable) return false
        const { item, depth } = listPosition(this.editor)
        if (!item) return false
        const { view, state } = this.editor
        const { $from } = state.selection
        const from = $from.before(depth)
        const list = $from.node(depth! - 1)
        let at = $from.index(depth! - 1) + dir
        while (list.maybeChild(at) && hidden(state, list.child(at))) at += dir
        const beside = list.maybeChild(at)
        if (!beside) return true
        // A step of its own, so Undo takes back the move and not the typing before it.
        yUndoPluginKey.getState(state)?.undoManager.stopCapturing()
        const pos = $from.posAtIndex(at, depth! - 1)
        const start = dir < 0 ? pos : pos + beside.nodeSize - $from.node(depth).nodeSize
        dropLine(view, from, { pos, zone: dir < 0 ? 'before' : 'after' })
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + $from.pos - from)).scrollIntoView())
        return true
      }
      return {
        Tab: () => indent(true),
        'Shift-Tab': () => indent(false),
        Enter: enter,
        Backspace: backspace,
        'Mod-Enter': tick,
        'Alt-Shift-ArrowUp': () => move(-1),
        'Alt-Shift-ArrowDown': () => move(1),
      }
    },
    addProseMirrorPlugins: () => [
      new Plugin({
        props: {
          // Plain text parses to paragraphs, which a line would take as extra paragraphs of its own. A pasted list
          // takes the kind of the line it lands on, as a dropped line does.
          transformPasted(slice, view) {
            const { $from } = view.state.selection
            const line = $from.depth > 1 ? $from.node(-1) : null
            if (!line || !isLine(line)) return slice
            const list = $from.node(-2)
            const convert = (node: Node): Node => {
              const content = Fragment.fromArray(node.content.content.map(convert))
              if (node.type.name in ITEM) return list.type.create(null, content)
              if (!isLine(node)) return node
              return node.type === line.type ? node.copy(content) : line.type.create(null, content)
            }
            const [only] = slice.content.content
            if (slice.content.childCount === 1 && only.type.name in ITEM) {
              return new Slice(Fragment.from(convert(only)), slice.openStart, slice.openEnd)
            }
            if (slice.content.childCount < 2) return slice
            if (!slice.content.content.every((node) => node.type.name === 'paragraph')) return slice
            const lines = slice.content.content.map((node) => line.type.create(null, node))
            return new Slice(Fragment.from(list.type.create(null, lines)), 3, 3)
          },
        },
      }),
    ],
  })

// Two lists of one type side by side read as one list with a gap, and Indent can't cross the gap, so an edit
// that leaves them touching joins them. Only our own edits, around the cursor: if two devices joined the same
// lists, the second list's lines would appear twice.
export const JoinLists = Extension.create({
  name: 'joinLists',
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction: (transactions, _old, state) => {
        if (!transactions.some((tr) => tr.docChanged && !tr.getMeta(ySyncPluginKey))) return null
        const { $from } = state.selection
        const tr = state.tr
        for (let depth = $from.depth; depth > 0; depth--) {
          const { type } = $from.node(depth)
          if (!(type.name in ITEM)) continue
          if (state.doc.resolve($from.after(depth)).nodeAfter?.type === type) tr.join(tr.mapping.map($from.after(depth)))
          if (state.doc.resolve($from.before(depth)).nodeBefore?.type === type) tr.join(tr.mapping.map($from.before(depth)))
        }
        return tr.docChanged ? tr : null
      },
    }),
  ],
})

// A finger lifts a line by holding its grip this long, so one that moves sooner scrolls the note and one that lets go
// sooner taps.
const HOLD_MS = 300
// A dragging finger this near the top or bottom of the note scrolls it, faster the nearer it gets.
const EDGE = 48
// How quickly a flick on a grip slows down once the finger lets go.
const FLING_MS = 325

// A held grip or chevron plays the drag events the editor moves lines and headings with. It keeps the whole touch from
// the browser, whose own long press would put the cursor back in the note, vibrate and start a drag of its own, so it
// scrolls the note itself.
export function dragByTouch(
  grip: HTMLElement | null,
  onTap?: (at: Touch) => void,
  dragTarget: () => HTMLElement | null = () => grip,
  // The note's scroller, for a grip that sits outside it.
  noteScroller?: HTMLElement,
) {
  if (!grip) return
  const start = (down: TouchEvent) => {
    down.preventDefault()
    const dataTransfer = new DataTransfer()
    const first = down.touches[0]
    let at = first
    let target: HTMLElement | null = null
    let dragging = false
    let scrolling = false
    // Pixels a millisecond, from the last move.
    let speed = 0
    let lastY = first.clientY
    let lastAt = down.timeStamp
    let scroller = noteScroller ?? grip.parentElement!
    while (getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement!
    // ProseMirror resolves drop points inside the text column, so a finger dragging down the margin stays inside it.
    const body = scroller.querySelector('.editor-body')
    const box = body?.getBoundingClientRect()
    const style = body && getComputedStyle(body)
    const minX = box && style ? box.left + parseFloat(style.paddingLeft) + 4 : -Infinity
    const maxX = box && style ? box.right - parseFloat(style.paddingRight) - 4 : Infinity
    const dragX = () => Math.min(Math.max(at.clientX, minX), maxX)
    const fire = (type: string, to: Element | null) =>
      to?.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: dragX(), clientY: at.clientY }),
      )
    const fling = () => {
      let then = performance.now()
      const step = (now: number) => {
        speed *= Math.exp(-(now - then) / FLING_MS)
        scroller.scrollTop += speed * (now - then)
        then = now
        if (Math.abs(speed) > 0.05) requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
      // Any touch stops it, as it stops the browser's own.
      document.addEventListener('touchstart', () => (speed = 0), { once: true, capture: true })
    }
    const scrollNearEdge = () => {
      if (!dragging) return
      const box = scroller.getBoundingClientRect()
      const depth = (gap: number) => Math.min(Math.max(EDGE - gap, 0), EDGE)
      const by = depth(box.bottom - at.clientY) - depth(at.clientY - box.top)
      if (by) {
        scroller.scrollTop += by / 4
        fire('dragover', document.elementFromPoint(dragX(), at.clientY))
      }
      requestAnimationFrame(scrollNearEdge)
    }
    const lift = setTimeout(() => {
      target = dragTarget()
      if (!target) return
      dragging = true
      fire('dragstart', target)
      scrollNearEdge()
    }, HOLD_MS)
    const move = (e: TouchEvent) => {
      e.preventDefault()
      at = e.touches[0]
      if (dragging) return fire('dragover', document.elementFromPoint(dragX(), at.clientY))
      // A finger drifts a few pixels during a tap.
      if (!scrolling && Math.hypot(at.clientX - first.clientX, at.clientY - first.clientY) < 10) return
      scrolling = true
      clearTimeout(lift)
      scroller.scrollTop += lastY - at.clientY
      speed = (lastY - at.clientY) / Math.max(e.timeStamp - lastAt, 1)
      lastY = at.clientY
      lastAt = e.timeStamp
    }
    const end = (e: TouchEvent) => {
      if (dragging) {
        if (e.type === 'touchend') fire('drop', document.elementFromPoint(dragX(), at.clientY))
        fire('dragend', target)
      } else if (!scrolling && e.type === 'touchend') onTap?.(at)
      // A finger that stopped before it let go doesn't flick.
      else if (scrolling && e.timeStamp - lastAt < 50) fling()
      stop()
    }
    const stop = () => {
      dragging = false
      clearTimeout(lift)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', end)
      document.removeEventListener('touchcancel', end)
    }
    document.addEventListener('touchmove', move, { passive: false })
    document.addEventListener('touchend', end)
    document.addEventListener('touchcancel', end)
  }
  grip.addEventListener('touchstart', start, { passive: false })
  return () => grip.removeEventListener('touchstart', start)
}

const isLine = (node: Node) => node.type.name === 'taskItem' || node.type.name === 'listItem'

// Whether a node is a list or sits in one, so the floating handle can leave list lines to their grips.
export function inList(doc: Node, pos: number) {
  const $pos = doc.resolve(pos)
  for (let depth = $pos.depth; depth > 0; depth--) if (isLine($pos.node(depth))) return true
  const node = doc.nodeAt(pos)
  return node != null && (isLine(node) || node.type.name in ITEM)
}

interface Row {
  top: number
  bottom: number
  left: number
}
interface Drop {
  pos: number
  zone: 'before' | 'after' | 'inside'
  // Where the mark goes. None into a line with nothing under it yet, where the outline says it all, as in the tree.
  top: number | null
  left: number
  // The line it goes into, none at the top level.
  into: Row | null
}

// A line's own row, without the lines nested under it, from its grip on.
function rowOf(li: Element): Row {
  const box = li.getBoundingClientRect()
  const nested = li.querySelector(':scope > div > :is(ul, ol), :scope > :is(ul, ol)')
  const grip = li.querySelector(':scope > .line-grip, :scope > div > .line-grip') ?? li
  return { top: box.top, bottom: nested ? nested.getBoundingClientRect().top : box.bottom, left: grip.getBoundingClientRect().left }
}

// Like a note in the tree, a dragged line lands above the line under the pointer from the top of its row, below it
// from the bottom, and as its first child from the middle. Below the middle of a row with lines nested under it is
// its first child too, since that is where the drop shows. Null over the dragged line, undefined off every line.
function dropAt(view: EditorView, y: number, from: number): Drop | null | undefined {
  const end = from + view.state.doc.nodeAt(from)!.nodeSize
  let found: Drop | null | undefined
  view.state.doc.descendants((node, pos) => {
    if (found !== undefined) return false
    if (!isLine(node)) return
    const li = view.nodeDOM(pos)
    if (!(li instanceof HTMLElement) || li.hidden) return false
    const row = li.getBoundingClientRect()
    // A folded line takes a line above or below it, never into the lines it hides.
    const folded = li.hasAttribute('data-folded')
    const nested = folded ? null : li.querySelector(':scope > div > :is(ul, ol), :scope > :is(ul, ol)')
    const bottom = nested ? nested.getBoundingClientRect().top : row.bottom
    if (y < row.top || y >= bottom) return !folded
    if (pos >= from && pos < end) found = null
    else {
      const at = (y - row.top) / (bottom - row.top)
      const zone = folded ? (at < 0.5 ? 'before' : 'after') : at < 0.3 ? 'before' : at > 0.7 && !nested ? 'after' : 'inside'
      const parent = zone === 'inside' ? li : li.parentElement?.closest('li')
      found = {
        pos,
        zone,
        top: zone === 'before' ? row.top : zone === 'inside' && !nested ? null : bottom,
        left: row.left,
        into: parent ? rowOf(parent) : null,
      }
    }
    return false
  })
  return found
}

// One step, so Undo puts the line back. A line takes the kind of the list it lands in.
function dropLine(view: EditorView, from: number, { pos, zone }: Pick<Drop, 'pos' | 'zone'>) {
  const { doc, schema, tr } = view.state
  const line = doc.nodeAt(from)!
  const target = doc.nodeAt(pos)!
  const nested = target.childCount > 1 && target.child(1).type.name in ITEM ? target.child(1) : null
  const list = zone !== 'inside' ? doc.resolve(pos).parent.type : nested?.type
  const at =
    zone === 'before'
      ? pos
      : zone === 'after'
        ? pos + target.nodeSize
        : pos + 1 + target.firstChild!.nodeSize + (nested ? 1 : 0)
  if (at === from || at === from + line.nodeSize) return
  const kind = list && schema.nodes[ITEM[list.name as ListType]]
  const item = !kind || kind === line.type ? line : kind.create(line.attrs.id ? { id: line.attrs.id } : null, line.content)
  // A first child goes in a new list of the line's own kind.
  tr.insert(at, list ? item : doc.resolve(from).parent.type.create(null, item))
  tr.deleteRange(tr.mapping.map(from), tr.mapping.map(from + line.nodeSize, -1))
  view.dispatch(tr)
}

const held = new PluginKey<number | null>('heldLine')

// The same floating box as a note dragged in the tree. A finger's drag is ours, so the box follows it at the drop
// spot; a pointer's is the browser's, which takes a picture of the box.
function showGhost(e: DragEvent, row: DOMRect, text: string) {
  const ghost = document.createElement('div')
  ghost.dataset.ghost = ''
  ghost.className = 'line-ghost pointer-events-none fixed z-50 min-w-16 truncate border-2 border-border bg-surface px-3 py-1 font-medium'
  ghost.textContent = text
  ghost.style.maxWidth = `${Math.round(row.width * 0.72)}px`
  document.body.append(ghost)
  const x = e.clientX - row.left
  const y = e.clientY - row.top
  const follow = (move: DragEvent) => {
    ghost.style.left = `${move.clientX - x}px`
    ghost.style.top = `${move.clientY - y}px`
  }
  follow(e)
  if (!e.isTrusted) document.addEventListener('dragover', follow)
  else {
    e.dataTransfer?.setDragImage(ghost, x, y)
    requestAnimationFrame(() => (ghost.hidden = true))
  }
  return () => {
    ghost.remove()
    document.removeEventListener('dragover', follow)
  }
}

// Every list line has a grip in the margin, shown all the time on a touch screen and for the line under the pointer
// otherwise. Dragging it moves the line with what is nested under it. A drag looks like one in the tree: the line
// rides as a box with its text, its place stays dimmed, the line it goes into is outlined, and a mark shows where it
// will land.
export const LineGrips = Extension.create({
  name: 'lineGrips',
  addProseMirrorPlugins() {
    // The line a grip is dragging: where it is.
    let dragged: (() => number | undefined) | null = null
    const mark = document.createElement('div')
    mark.className = 'line-drop'
    mark.hidden = true
    const into = document.createElement('div')
    into.className = 'line-into'
    into.hidden = true
    const show = (drop: Drop | null | undefined) => {
      mark.hidden = drop?.top == null
      into.hidden = !drop?.into
      if (!drop) return
      const box = mark.parentElement!.getBoundingClientRect()
      const top = (y: number) => `${y - box.top + mark.parentElement!.scrollTop}px`
      if (drop.top != null) mark.style.top = top(drop.top)
      mark.style.left = `${drop.left - box.left}px`
      mark.toggleAttribute('data-inside', drop.zone === 'inside')
      if (!drop.into) return
      into.style.top = top(drop.into.top)
      into.style.left = `${drop.into.left - box.left}px`
      into.style.height = `${drop.into.bottom - drop.into.top}px`
    }
    const target = (view: EditorView, e: DragEvent) => {
      const from = dragged?.()
      return from == null ? null : dropAt(view, e.clientY, from)
    }
    const grip = (view: EditorView, getPos: () => number | undefined) => {
      const el = document.createElement('span')
      el.className = 'line-grip'
      el.contentEditable = 'false'
      el.draggable = true
      el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="${GRIP}"/></svg>`
      // The grip sits at the start of its line's content.
      const line = () => {
        const pos = getPos()
        return pos == null ? undefined : pos - 1
      }
      // On a task, a thumb that misses the checkbox mostly lands on its grip; on bullets and numbered lines it folds.
      dragByTouch(el, () => {
        const li = el.closest('li')!
        ;(
          li.querySelector<HTMLElement>(':scope > label') ??
          li.querySelector<HTMLElement>(':scope > .line-fold')
        )?.click()
      })
      let hideGhost: (() => void) | null = null
      // The editor drags whatever is selected, so the line becomes the selection.
      el.addEventListener('dragstart', (e) => {
        const at = line()
        if (at == null) return
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)).setMeta(held, at))
        dragged = line
        hideGhost?.()
        hideGhost = showGhost(e, el.closest('li')!.getBoundingClientRect(), view.state.doc.nodeAt(at)!.firstChild!.textContent)
      })
      el.addEventListener('dragend', () => {
        dragged = null
        show(null)
        if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(held, null))
        hideGhost?.()
        hideGhost = null
      })
      return el
    }
    return [
      new Plugin({
        key: held,
        // Where the line being dragged is, so it stays dimmed in place.
        state: {
          init: () => null as number | null,
          apply: (tr, at: number | null) => {
            const meta = tr.getMeta(held) as number | null | undefined
            return meta !== undefined ? meta : at == null ? null : tr.mapping.map(at)
          },
        },
        view: (view) => {
          view.dom.parentElement!.append(mark, into)
          return {
            destroy: () => {
              mark.remove()
              into.remove()
            },
          }
        },
        props: {
          decorations: (state) => {
            const grips: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (!isLine(node)) return
              // The line's own text holds the selection, whatever it hides below.
              const { from, to } = state.selection
              if (from < pos + 1 + node.firstChild!.nodeSize && to > pos + 1) {
                grips.push(Decoration.node(pos, pos + node.nodeSize, { 'data-selected': '' }))
              }
              grips.push(
                Decoration.widget(pos + 1, grip, {
                  side: -1,
                  key: 'grip',
                  ignoreSelection: true,
                  // Drag events reach the editor, which moves the line, and so does a drop on another grip.
                  stopEvent: (e) => !(e instanceof DragEvent),
                }),
              )
            })
            const at = held.getState(state)
            const line = at == null ? null : state.doc.nodeAt(at)
            if (line) grips.push(Decoration.node(at!, at! + line.nodeSize, { class: 'line-held' }))
            return DecorationSet.create(state.doc, grips)
          },
          // Off every list line, the editor places the line as it would anything else.
          handleDOMEvents: {
            dragover: (view, e) => {
              if (!dragged) return false
              const drop = target(view, e)
              show(drop)
              if (drop === undefined) return false
              e.preventDefault()
              return true
            },
            dragleave: (view, e) => {
              if (!view.dom.contains(e.relatedTarget as globalThis.Node | null)) show(null)
              return false
            },
          },
          handleDrop: (view, e) => {
            if (!dragged) return false
            const drop = target(view, e)
            show(null)
            if (drop === undefined) return false
            if (drop) dropLine(view, dragged()!, drop)
            return true
          },
        },
      }),
    ]
  },
})

// Checked lines leave once the note has been this still, so lines ticked in a row leave together and
// nothing moves under the next tap.
const STILL_MS = 5000
// Then they fade out for this long.
const FADE_MS = 1000

// Words typed as a date, where they sit in the note. `alone` while the line holds nothing else, which is a line
// about a day, not a task for it.
interface TypedWords extends Typed {
  text: string
  alone: boolean
}
interface TypedState {
  words: TypedWords | null
}
const typedWords = new PluginKey<TypedState>('typedWords')

// What a transaction changed, if it only changed the text of `$from`'s line, as typing does. A tick, an indent or a
// new date isn't typing.
function typedOn(tr: Transaction, $from: ResolvedPos) {
  const changed: [number, number][] = []
  tr.mapping.maps.forEach((map, i) =>
    map.forEach((_from, _to, from, to) => {
      const later = tr.mapping.slice(i + 1)
      changed.push([later.map(from, -1), later.map(to)])
    }),
  )
  return changed.length > 0 && changed.every(([from, to]) => from >= $from.start() && to <= $from.end()) ? changed : null
}

// The dates typed into `$pos`'s line, when it is a checkbox line's own text.
function typedIn($pos: ResolvedPos): TypedWords[] {
  if ($pos.depth < 2 || $pos.node(-1).type.name !== 'taskItem' || $pos.index(-1) !== 0) return []
  // Each thing that isn't text counts as one letter, so the words sit where the note has them, and so does each
  // letter of a link, since a page's title or an address is never a date.
  let text = ''
  $pos.parent.forEach((node) => {
    const words = node.isText && !node.marks.some((mark) => mark.type.name === 'link')
    text += words ? node.text : '\ufffc'.repeat(node.nodeSize)
  })
  return typedDates(text).map((typed) => ({
    ...typed,
    from: $pos.start() + typed.from,
    to: $pos.start() + typed.to,
    text: text.slice(typed.from, typed.to),
    alone: !(text.slice(0, typed.from) + text.slice(typed.to)).trim(),
  }))
}

// The text of each task deleted as checked from the note and how many times, so typing can offer one that keeps
// coming back, keyed without case or extra spaces. It only grows, which stays small for the few hundred different
// tasks a family's list checks over the years. An entry without a count is from before counting and has none.
interface Checked {
  text: string
  at: number
  count?: number
}
const checkedTasks = (state: EditorState) => ySyncPluginKey.getState(state)!.doc.getMap<Checked>('checked')
const keyOf = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()

let metaAnchors = 0

export const TaskItem = TipTapTaskItem.extend({
  // A new line split from a dated one starts without a date.
  addAttributes() {
    return {
      ...this.parent?.(),
      due: {
        default: null,
        // A line whose date is no text leaves the note, since nothing can draw it.
        validate: 'string|null',
        keepOnSplit: false,
        parseHTML: (el) => el.getAttribute('data-due'),
        renderHTML: ({ due }) => (due ? { 'data-due': due } : {}),
      },
      repeat: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el) => el.getAttribute('data-repeat'),
        renderHTML: ({ repeat }) => (repeat ? { 'data-repeat': repeat } : {}),
      },
      // Minutes, for a line with a time.
      duration: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el) => Number(el.getAttribute('data-duration')) || null,
        renderHTML: ({ duration }) => (duration ? { 'data-duration': duration } : {}),
      },
      // A user id.
      assignee: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el) => el.getAttribute('data-assignee'),
        renderHTML: ({ assignee }) => (assignee ? { 'data-assignee': assignee } : {}),
      },
      photo: photoAttribute,
      photoWidth: photoWidthAttribute,
      // Who assigned the line to someone else, until the server has told them. A pasted copy tells nobody.
      assignedBy: {
        default: null,
        keepOnSplit: false,
        parseHTML: () => null,
        renderHTML: () => ({}),
      },
      // When an alert's Snooze alerts a repeating line again, set by the server.
      snooze: {
        default: null,
        keepOnSplit: false,
        parseHTML: () => null,
        renderHTML: () => ({}),
      },
    }
  },
  // The date, its repeat and the person follow the line's text, the way Obsidian's Tasks plugin writes them.
  renderMarkdown(node, h, ctx) {
    const { due, repeat, assignee, photo } = node.attrs ?? {}
    const withPhoto = (text: string) => (photo ? text.replace(/(?=\n|$)/, ` ![](${photo})`) : text)
    const rule = due && parseRule(repeat)
    const words = rule ? describeRule(rule, parseDay(due.split('T')[0])) : ''
    const person = store.users.find((u) => u.id === assignee)
    const tail = [
      due && `📅 ${due.replace('T', ' ')}`,
      words && `🔁 ${words[0].toLowerCase()}${words.slice(1)}`,
      person && `@${person.name.split(' ')[0]}`,
    ].filter(Boolean)
    if (tail.length === 0) return withPhoto(this.parent!(node, h, ctx))
    const [line, ...nested] = node.content!
    const text = [...(line.content ?? []), { type: 'text', text: ` ${tail.join(' ')}` }]
    return withPhoto(this.parent!({ ...node, content: [{ ...line, content: text }, ...nested] }, h, ctx))
  },
  addNodeView() {
    const render = this.parent?.()
    if (!render) return null
    return (props) => {
      if (isFolded(props.decorations)) {
        return { dom: Object.assign(document.createElement('li'), { hidden: true }), update: (node, decorations) => node.type === props.node.type && isFolded(decorations) }
      }
      const view = render(props)
      const li = view.dom as HTMLElement
      const { editor, getPos } = props
      // The date, person and count sit outside the line's text, so the caret never meets them. Their words come from
      // CSS, since Android keyboards read real text near the line. A tap on the date or the person opens its box, and
      // the cursor and the keyboard stay where they were.
      const anchorId = ++metaAnchors
      li.style.setProperty('--meta-anchor', `--line-${anchorId}`)
      li.style.setProperty('--photo-anchor', `--photo-${anchorId}`)
      const meta = document.createElement('span')
      meta.className = 'line-meta'
      meta.contentEditable = 'false'
      view.contentDOM!.before(meta)
      let shown = ''
      const drawMeta = (decorations: readonly Decoration[]) => {
        const spec = Object.assign({}, ...decorations.map((d) => d.spec))
        if (JSON.stringify(spec) === shown) return
        shown = JSON.stringify(spec)
        const chip = (className: string, label: string) => {
          const el = document.createElement('span')
          el.className = className
          el.dataset.label = label
          return el
        }
        const chips: HTMLElement[] = []
        if (spec.due) {
          const due = chip('due-chip', spec.due)
          if (spec.typed) due.dataset.typed = ''
          else if (spec.late) due.dataset.overdue = ''
          chips.push(due)
        }
        if (spec.person) chips.push(chip('person-chip', spec.person))
        if (spec.count) chips.push(chip('task-count', spec.count))
        meta.replaceChildren(...chips)
      }
      let photo: string | null = null
      let picture: ResizablePhoto | null = null
      const syncPhotoHeight = () => {
        if (!picture) return
        const height = picture.dom.getBoundingClientRect().height
        if (height > 0) li.style.setProperty('--photo-h', `${Math.ceil(height)}px`)
      }
      const photoSizes = new ResizeObserver(syncPhotoHeight)
      const drawPicture = (node: Node) => {
        if (node.attrs.photo === photo) {
          picture?.setWidth(node.attrs.photoWidth)
          return
        }
        photo = node.attrs.photo
        if (picture) {
          photoSizes.unobserve(picture.dom)
          picture.destroy()
          picture.dom.remove()
        }
        picture = photo
          ? photoFrame({
              editor,
              id: photo,
              getPos,
              width: node.attrs.photoWidth,
              attr: 'photoWidth',
              className: 'task-photo',
              defaultWidth: ({ width, height }) => `min(${width}px, ${(8 * width) / Math.max(width, height)}rem)`,
              minWidth: 64,
              room: () => view.contentDOM!.clientWidth,
              onResize: syncPhotoHeight,
            })
          : null
        if (picture) {
          meta.after(picture.dom)
          photoSizes.observe(picture.dom)
          syncPhotoHeight()
        } else {
          li.style.removeProperty('--photo-h')
        }
      }
      drawMeta(props.decorations)
      drawPicture(props.node)
      // The gap after the text is as wide as the chips, which change with their words and when fonts load.
      const sizes = new ResizeObserver(() => {
        const width = meta.getBoundingClientRect().width
        li.style.setProperty('--meta-w', width ? `${Math.ceil(width) + 8}px` : '0px')
      })
      sizes.observe(meta)
      meta.addEventListener('mousedown', (e) => e.preventDefault())
      meta.addEventListener('click', (e) => {
        const chip = (e.target as Element).closest('.due-chip, .person-chip')
        const pos = getPos()
        if (!chip || !editor.isEditable || pos == null) return
        if (chip.hasAttribute('data-typed')) return void editor.view.dispatch(editor.state.tr.setMeta(typedWords, 'keep'))
        const end = pos + editor.state.doc.nodeAt(pos)!.firstChild!.nodeSize
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)))
        editor.view.dom.dispatchEvent(new Event(chip.classList.contains('person-chip') ? 'assign' : 'due-date'))
      })
      view.stopEvent = (e) => meta.contains(e.target as Element) || Boolean(picture?.dom.contains(e.target as Element))
      const update = view.update!
      view.update = (node, decorations, inner) => {
        if (isFolded(decorations) || !update(node, decorations, inner)) return false
        drawMeta(decorations)
        drawPicture(node)
        describe(node)
        return true
      }
      // A drawn box, since Chrome hands Android keyboards a native one as text, and Gboard's space bar sliding
      // onto it closes the keyboard.
      const label = li.querySelector('label')!
      const box = document.createElement('span')
      box.className = 'task-box'
      box.setAttribute('role', 'checkbox')
      label.replaceChildren(box)
      // A repeating line shows its tick for a moment, then moves to its next date, unticked.
      let ticking = false
      const describe = (node: Node) => {
        box.setAttribute('aria-checked', String(node.attrs.checked || ticking))
        box.setAttribute('aria-label', `Task item checkbox for ${node.firstChild!.textContent || 'empty task item'}`)
      }
      describe(props.node)
      // The editor would read these marks and the box's state as edits to the line.
      view.ignoreMutation = (m) =>
        meta.contains(m.target) ||
        Boolean(picture?.dom.contains(m.target)) ||
        (m.type === 'attributes' && (m.target === box || (m.target === li && m.attributeName === 'style')))
      const destroy = view.destroy
      view.destroy = () => {
        sizes.disconnect()
        photoSizes.disconnect()
        picture?.destroy()
        destroy?.()
      }
      // A tick while typing moves the cursor to the end of the ticked line, so the note stays put, and a tick with
      // the keyboard down leaves it down: neither a press nor a touch on the box reaches the editor.
      label.addEventListener('mousedown', (e) => e.preventDefault())
      label.addEventListener('click', () => {
        const pos = getPos()
        if (!editor.isEditable || pos == null) return
        const line = editor.state.doc.nodeAt(pos)!
        const checked = !line.attrs.checked
        if (checked) {
          tickPlant(box)
          const note = editor.view.dom.closest('[data-note]')?.getAttribute('data-note')
          if (note) dismissAlerts(note, line.firstChild!.textContent)
        }
        const next = checked && line.attrs.due && parseRule(line.attrs.repeat) ? nextDue(line.attrs.due, line.attrs.repeat) : null
        editor
          .chain()
          .command(({ tr }) => {
            if (editor.isFocused) tr.setSelection(TextSelection.create(tr.doc, pos + line.firstChild!.nodeSize))
            if (!next) tr.setNodeMarkup(pos, undefined, { ...line.attrs, checked })
            return true
          })
          .run()
        if (!next) return
        ticking = true
        describe(line)
        setTimeout(() => {
          ticking = false
          const at = getPos()
          const current = at == null ? null : editor.state.doc.nodeAt(at)
          if (!current?.attrs.due || !current.attrs.repeat) return
          const after = nextDue(current.attrs.due, current.attrs.repeat)
          editor
            .chain()
            .command(({ tr }) => {
              tr.setNodeMarkup(at!, undefined, after ? { ...current.attrs, due: after } : { ...current.attrs, checked: true })
              return true
            })
            .run()
        }, 600)
      })
      dragByTouch(label, () => label.click(), () => null)
      return view
    }
  },
  // Words typed as a date are marked while the cursor stays on their line, and leaving the line turns them into
  // its date. Until then Escape or a tap on the chip keeps them as words, and afterwards Undo brings them back.
  // Only words this person just typed count, so a line that already says Sunday roast stays as it is.
  addProseMirrorPlugins() {
    return [
      new Plugin<TypedState>({
        key: typedWords,
        state: {
          init: () => ({ words: null }),
          apply: (tr, was, _old, state) => {
            const meta = tr.getMeta(typedWords)
            if (meta === 'keep' || meta === 'leave') return { words: null }
            const { $from } = state.selection
            const found = typedIn($from)
            let words: TypedWords | null
            // Someone else's edit redraws the whole note, so the words are found again by what they say.
            if (tr.getMeta(ySyncPluginKey)) words = found.find((w) => w.text === was.words?.text) ?? null
            else {
              const changed = typedOn(tr, $from)
              const typed =
                changed &&
                found.find((w) =>
                  changed.some(([from, to]) => (from === to ? from >= w.from && from <= w.to : from < w.to && to > w.from)),
                )
              const at = was.words && tr.mapping.mapResult(was.words.from)
              words = typed || (at && !at.deleted && found.find((w) => w.from === at.pos)) || null
            }
            return { words }
          },
        },
        appendTransaction: (trs, oldState, state) => {
          const was = typedWords.getState(oldState)!.words
          if (!was || trs.some((tr) => tr.getMeta(ySyncPluginKey) || tr.getMeta(typedWords) === 'keep')) return null
          const at = new Mapping(trs.flatMap((tr) => tr.mapping.maps)).mapResult(was.from)
          if (at.deleted) return null
          const $at = state.doc.resolve(at.pos)
          const left = trs.some((tr) => tr.getMeta(typedWords) === 'leave') || !state.selection.$from.sameParent($at)
          const words = left && typedIn($at).find((words) => words.from === at.pos)
          if (!words || words.alone) return null

          const attrs = $at.node(-1).attrs
          const { due, repeat } = withTyped(attrs, words)
          // A line that gets a time lasts as long as the last length this person picked.
          const picked = !attrs.due?.includes('T') && due.includes('T') ? settings().get('duration') : null
          // The words take a space beside them along.
          const space = (pos: number) => pos >= $at.start() && pos < $at.end() && /\s/.test(state.doc.textBetween(pos, pos + 1))
          const from = space(words.from - 1) ? words.from - 1 : words.from
          const to = from === words.from && space(words.to) ? words.to + 1 : words.to
          // A step of its own, so Undo brings back the words without taking the rest of the line.
          yUndoPluginKey.getState(state)?.undoManager.stopCapturing()
          void enableAlerts()
          return state.tr
            .setNodeMarkup($at.before(-1), undefined, { ...attrs, due, repeat, duration: attrs.duration ?? picked ?? null })
            .delete(from, to)
        },
        props: {
          handleKeyDown: (view, e) => {
            const words = typedWords.getState(view.state)!.words
            if (e.key !== 'Escape' || !words) return false
            view.dispatch(view.state.tr.setMeta(typedWords, 'keep'))
            return true
          },
        },
        // The line may never be left, since the app or the note can close first.
        view: (view) => {
          const leave = () => {
            const words = typedWords.getState(view.state)!.words
            if (words && !words.alone) view.dispatch(view.state.tr.setMeta(typedWords, 'leave'))
          }
          const hidden = () => {
            if (!document.hidden) return
            if (!view.composing) return leave()
            // A word the keyboard is still writing would come back after the words leave, once the keyboard lets
            // go of it. Blurring makes it let go at once.
            view.dom.blur()
            setTimeout(leave, 50)
          }
          document.addEventListener('visibilitychange', hidden)
          // A highlight leaves the text node whole, which an IME is writing into.
          const mark = () => {
            const words = typedWords.getState(view.state)!.words
            if (!words) return void CSS.highlights.delete('typed-words')
            const from = view.domAtPos(words.from)
            const to = view.domAtPos(words.to)
            const range = new Range()
            range.setStart(from.node, from.offset)
            range.setEnd(to.node, to.offset)
            CSS.highlights.set('typed-words', new Highlight(range))
          }
          return {
            update: mark,
            destroy: () => {
              CSS.highlights.delete('typed-words')
              document.removeEventListener('visibilitychange', hidden)
              leave()
            },
          }
        },
      }),
      // What each line's date and count show, for its node view to draw. While typed words wait to become the date, it
      // shows the date they make, and a tap keeps the words. The count is how many of the tasks directly under the line
      // are checked.
      new Plugin({
        props: {
          decorations: (state) => {
            const words = typedWords.getState(state)!.words
            const typedLine = words && state.doc.resolve(words.from).before(-1)
            const metas: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (node.type.name !== 'taskItem') return
              const { due, repeat, checked } = node.attrs
              const spec: Record<string, string> = {}
              if (pos === typedLine) {
                const typed = withTyped(node.attrs, words!)
                spec.due = `${chipLabel(typed.due, typed.repeat)} ✕`
                spec.typed = '1'
              } else if (due) {
                spec.due = chipLabel(due, repeat)
                if (!checked && overdue(due)) spec.late = '1'
              }
              let tasks = 0
              let done = 0
              node.forEach((child) => {
                if (child.type.name !== 'taskList') return
                tasks += child.childCount
                child.forEach((task) => {
                  if (task.attrs.checked) done++
                })
              })
              if (tasks) spec.count = `${done}/${tasks}`
              if (Object.keys(spec).length) metas.push(Decoration.node(pos, pos + node.nodeSize, {}, spec))
            })
            return DecorationSet.create(state.doc, metas)
          },
        },
      }),
    ]
  },
})

// Assigns the checkbox line at `pos` to someone on the note, or to nobody, and takes out the `@` and name that picked
// them. The server tells them, unless they assigned it to themselves.
export function assign(view: EditorView, pos: number, user: string | null, words?: { from: number; to: number }) {
  const me = store.me!.id
  const tr = view.state.tr.setNodeMarkup(pos, undefined, {
    ...view.state.doc.nodeAt(pos)!.attrs,
    assignee: user,
    assignedBy: user && user !== me ? me : null,
  })
  // The words take the space before them along.
  if (words) tr.delete(/\s/.test(tr.doc.textBetween(words.from - 1, words.from)) ? words.from - 1 : words.from, words.to)
  view.dispatch(tr)
}

// `@` and the start of a name, typed right before the cursor on a checkbox line's own text, and the people on the note
// it could be. Escape keeps it as text.
interface TypedPerson {
  from: number
  to: number
  line: number
  matches: User[]
  // The one Enter or Tab assigns, moved by the arrows.
  chosen: number
}
type People = { at: TypedPerson | null; kept: number | null }
export const typedPerson = new PluginKey<People>('typedPerson')

// Each assigned line names its person while they are on the note, and `@` and a name assigns a line on a note shared
// with someone.
export const Assignees = (people: () => User[]) =>
  Extension.create({
    name: 'assignees',
    // Ahead of the suggestions and the list's Enter and Tab, which would take the key instead of picking the person.
    priority: 1002,
    addProseMirrorPlugins() {
      return [
        new Plugin<People>({
          key: typedPerson,
          state: {
            init: () => ({ at: null, kept: null }),
            apply: (tr, was, _old, state) => {
              const kept =
                tr.getMeta(typedPerson) === 'keep' ? (was.at?.from ?? null) : was.kept == null ? null : tr.mapping.map(was.kept)
              const { $from, empty } = state.selection
              const onLine = empty && $from.depth >= 2 && $from.node(-1).type.name === 'taskItem' && $from.index(-1) === 0
              const before = onLine ? $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc') : ''
              const typed = /(?:^|\s)@([\p{L}\p{N}]*)$/u.exec(before)
              if (!typed) return { at: null, kept: null }
              const from = $from.pos - typed[1].length - 1
              // Someone else's edit redraws the whole note, and the cursor stays after the same `@`.
              if (from === kept || (kept != null && tr.getMeta(ySyncPluginKey))) return { at: null, kept: from }
              const all = people()
              const query = typed[1].toLowerCase()
              const matches = all.length > 1 ? all.filter((u) => u.name.toLowerCase().startsWith(query)) : []
              const meta = tr.getMeta(typedPerson)
              const same = was.at?.from === from && was.at.matches.map((u) => u.id).join() === matches.map((u) => u.id).join()
              const chosen = typeof meta === 'number' ? meta : same ? was.at!.chosen : 0
              return {
                at: matches.length ? { from, to: $from.pos, line: $from.before(-1), matches, chosen } : null,
                kept: null,
              }
            },
          },
          props: {
            handleKeyDown: (view, e) => {
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
              const { at } = typedPerson.getState(view.state)!
              if (!at) return false
              const choose = (chosen: number) => view.dispatch(view.state.tr.setMeta(typedPerson, chosen))
              if (e.key === 'Escape') view.dispatch(view.state.tr.setMeta(typedPerson, 'keep'))
              else if (e.key === 'ArrowDown') choose(Math.min(at.chosen + 1, at.matches.length - 1))
              else if (e.key === 'ArrowUp') choose(Math.max(at.chosen - 1, 0))
              else if (e.key === 'Enter' || e.key === 'Tab') assign(view, at.line, at.matches[at.chosen].id, at)
              else return false
              return true
            },
            decorations: (state) => {
              const named = people()
              const found: Decoration[] = []
              state.doc.descendants((node, pos) => {
                const person = node.attrs.assignee && named.find((u) => u.id === node.attrs.assignee)
                if (node.type.name === 'taskItem' && person) {
                  found.push(Decoration.node(pos, pos + node.nodeSize, {}, { person: person.name.split(' ')[0] }))
                }
              })
              return DecorationSet.create(state.doc, found)
            },
          },
        }),
      ]
    },
  })

// While someone types on a task line, the tasks checked in the note before that have a word starting with what the
// line says, most recently checked first. Escape or a pick closes the box until the line's text changes, so Tab
// indents again.
interface Suggesting {
  from: number
  to: number
  matches: string[]
  // The one the arrows chose, which Enter picks. Tab picks it or the first.
  chosen: number
  closed: boolean
}
export const suggestions = new PluginKey<Suggesting | null>('suggestions')

function suggest(doc: Node, record: Y.Map<Checked>, line: string) {
  const typed = keyOf(line)
  if (typed.length < 2) return []
  const startsWord = (text: string) => {
    for (let at = text.indexOf(typed); at >= 0; at = text.indexOf(typed, at + 1)) {
      if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return true
    }
    return false
  }
  // Tasks still to do are on the list already, and so is the line itself.
  const open = new Set([typed])
  const found = new Map<string, Required<Checked>>()
  for (const [key, { text, at, count = 0 }] of record) found.set(key, { text, at, count })
  doc.descendants((node) => {
    if (node.type.name !== 'taskItem') return
    const text = node.firstChild!.textContent.trim()
    const key = keyOf(text)
    if (!node.attrs.checked) open.add(key)
    else if (found.has(key)) found.get(key)!.count++
    else found.set(key, { text, at: 0, count: 1 })
  })
  // A task checked once is mostly a one-off, so only one that comes back is offered.
  return [...found]
    .filter(([key, { count }]) => count >= 2 && !open.has(key) && startsWord(key))
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, 5)
    .map(([, { text }]) => text)
}

// The line's text becomes the suggestion, with the cursor at its end. Date words in the picked task stay as words.
export function pickSuggestion(view: EditorView, text: string) {
  const { from, to } = suggestions.getState(view.state)!
  view.dispatch(view.state.tr.insertText(text, from, to).setMeta(suggestions, 'close').setMeta(typedWords, 'keep'))
}

export const Suggestions = Extension.create({
  name: 'suggestions',
  // Ahead of the list's Tab, Enter and arrows.
  priority: 1001,
  addProseMirrorPlugins: () => [
    new Plugin<Suggesting | null>({
      key: suggestions,
      state: {
        init: () => null,
        apply: (tr, was, old, state) => {
          const { $from, empty } = state.selection
          if (!empty || $from.depth < 2 || $from.node(-1).type.name !== 'taskItem' || $from.index(-1) !== 0) return null
          // Someone else's edit redraws the whole note, and the cursor stays on its line.
          const stayed = was != null && (tr.getMeta(ySyncPluginKey) != null || tr.mapping.map(was.from, -1) === $from.start())
          if (!stayed && !typedOn(tr, $from)) return null
          const meta = tr.getMeta(suggestions) as 'close' | number | undefined
          const closed = meta === 'close' || (stayed && was!.closed && !typedOn(tr, $from))
          return {
            from: $from.start(),
            to: $from.end(),
            matches: closed ? [] : suggest(state.doc, checkedTasks(old), $from.parent.textContent),
            chosen: typeof meta === 'number' ? meta : stayed && !tr.docChanged ? was!.chosen : -1,
            closed,
          }
        },
      },
      props: {
        handleKeyDown: (view, e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
          const at = suggestions.getState(view.state)
          if (!at?.matches.length) return false
          const choose = (chosen: number) => view.dispatch(view.state.tr.setMeta(suggestions, chosen))
          // The box only checks whether to show when the text or the cursor moves.
          if (e.key === 'Escape')
            view.dispatch(view.state.tr.setMeta(suggestions, 'close').setMeta('suggestionBox', 'hide'))
          else if (e.key === 'ArrowDown') choose(Math.min(at.chosen + 1, at.matches.length - 1))
          else if (e.key === 'ArrowUp') choose(Math.max(at.chosen - 1, -1))
          else if (e.key === 'Enter' && at.chosen >= 0) pickSuggestion(view, at.matches[at.chosen])
          else if (e.key === 'Tab') pickSuggestion(view, at.matches[Math.max(at.chosen, 0)])
          else return false
          return true
        },
      },
    }),
  ],
})

// A line is done once it and every line nested under it are checked. Only a done line hides, with what is
// nested under it, and only done lines are deleted. The server's widget lines follow the same rule.
export function done(node: Node) {
  if (node.type.name !== 'taskItem' || !node.attrs.checked) return false
  let open = false
  node.descendants((child) => {
    open ||= child.type.name === 'taskItem' && !child.attrs.checked
    return !open
  })
  return !open
}

// The outermost done line holding `$pos`, as a depth, or 0.
function doneDepth($pos: ResolvedPos) {
  for (let depth = 1; depth <= $pos.depth; depth++) {
    if (done($pos.node(depth))) return depth
  }
  return 0
}

// The nearest place to type from `pos` in direction `dir`, skipping hidden and folded lines.
function visibleFrom(state: EditorState, pos: number, dir: -1 | 1) {
  const folded = foldedLines.getState(state)
  let found = Selection.findFrom(state.doc.resolve(pos), dir, true)
  while (found) {
    const doneAt = doneDepth(found.$from)
    if (doneAt) {
      found = Selection.findFrom(state.doc.resolve(dir < 0 ? found.$from.before(doneAt) : found.$from.after(doneAt)), dir, true)
      continue
    }
    const hold = folded && foldsHolding(found.$from, folded)[0]
    if (!hold) return found
    found = Selection.findFrom(state.doc.resolve(dir < 0 ? hold.from - 1 : hold.to), dir, true)
  }
  return null
}

// The done lines that have settled: they hide in a note that hides checked lines. A line checked while the note is
// open lingers until the note is still, and one checked before it opened never does. An edited line is a new node,
// so it lingers again. `fading` while the lingering lines fade out, until anything else happens.
const hideChecked = new PluginKey<{ settled: WeakSet<Node>; fading: boolean }>('hideChecked')

function doneLines(doc: Node) {
  const lines: Node[] = []
  doc.descendants((node) => {
    if (done(node)) lines.push(node)
  })
  return lines
}

// The outermost depth at `$pos` of a line that is out of the page, or 0.
function goneDepth(state: EditorState, $pos: ResolvedPos) {
  const settled = hideChecked.get(state)?.spec.hiding() && hideChecked.getState(state)!.settled
  for (let depth = 1; settled && depth <= $pos.depth; depth++) {
    if (settled.has($pos.node(depth))) return depth
  }
  return 0
}

// Whether the line is out of sight: done, in a note that hides checked lines. One that lingers counts already.
const hidden = (state: EditorState, line: Node) => done(line) && hideChecked.get(state)?.spec.hiding() === true

// In a note that hides checked lines, the cursor leaves a line as soon as it is done, for the end of the line
// above or the start of the line below, so typing never lands in a hidden line.
export const HideChecked = (hiding: () => boolean) =>
  Extension.create({
    name: 'hideChecked',
    addProseMirrorPlugins: () => [
      new Plugin({
        key: hideChecked,
        hiding,
        state: {
          init: (_config, state) => ({ settled: new WeakSet(doneLines(state.doc)), fading: false }),
          apply: (tr, was) => {
            // The editor starts empty, so the first content to arrive is the note as it was opened.
            if (tr.getMeta(hideChecked) === 'settle' || tr.before.content.size <= 2) {
              return { settled: new WeakSet(doneLines(tr.doc)), fading: false }
            }
            const fading = tr.getMeta(hideChecked) === 'fade'
            if (!tr.getMeta(ySyncPluginKey)) return { settled: was.settled, fading }
            // y-prosemirror rebuilds lines it didn't change as equal copies.
            const kept = doneLines(tr.before).filter((line) => was.settled.has(line))
            return { settled: new WeakSet(doneLines(tr.doc).filter((line) => kept.some((old) => old.eq(line)))), fading }
          },
        },
        props: {
          decorations: (state) => {
            if (!hiding()) return null
            const { settled, fading } = hideChecked.getState(state)!
            const found: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (settled.has(node)) found.push(Decoration.node(pos, pos + node.nodeSize, {}, { folded: true }))
              else if (fading && done(node)) {
                found.push(Decoration.node(pos, pos + node.nodeSize, { style: `opacity: 0; transition: opacity ${FADE_MS}ms` }))
              } else return
              return false
            })
            return DecorationSet.create(state.doc, found)
          },
        },
        appendTransaction: (_transactions, old, state) => {
          const { $from } = state.selection
          const depth = hiding() ? doneDepth($from) : 0
          if (!depth) return null
          const above = visibleFrom(state, $from.before(depth), -1)
          const below = visibleFrom(state, $from.after(depth), 1)
          const to = $from.pos > old.selection.from ? (below ?? above) : (above ?? below)
          return to && state.tr.setSelection(to)
        },
        // A tap, a key, a scroll or an edit from anyone counts as the note moving, and keeps a fading line.
        view: (view) => {
          let timer: number | undefined
          const wait = () => {
            clearTimeout(timer)
            const { settled, fading } = hideChecked.getState(view.state)!
            timer = window.setTimeout(
              () => {
                if (view.isDestroyed || doneLines(view.state.doc).every((line) => settled.has(line))) return
                if (!fading) return view.dispatch(view.state.tr.setMeta(hideChecked, 'fade'))
                view.dispatch(
                  view.state.tr
                    .setMeta(hideChecked, 'settle')
                    .setMeta('linkBox', 'updatePosition')
                    .setMeta('personBox', 'updatePosition')
                    .setMeta('suggestionBox', 'updatePosition'),
                )
              },
              fading ? FADE_MS : STILL_MS,
            )
          }
          const moved = () =>
            hideChecked.getState(view.state)!.fading ? view.dispatch(view.state.tr.setMeta(hideChecked, 'stay')) : wait()
          const events = ['pointerdown', 'keydown', 'scroll']
          for (const type of events) document.addEventListener(type, moved, true)
          return {
            update: wait,
            destroy: () => {
              clearTimeout(timer)
              for (const type of events) document.removeEventListener(type, moved, true)
            },
          }
        },
      }),
    ],
  })

// The ids of the lines folded in the open note.
export const foldedLines = new PluginKey<Set<string>>('foldedLines')

const headingLevel = (node: Node) => (node.type.name === 'heading' ? (node.attrs.level as number) : 0)
const hasNested = (node: Node) => node.content.content.some((child) => child.type.name in ITEM)

// A top-level heading hides every block after it down to the next heading of its level or higher, apart from the
// empty paragraphs at the end of its section.
function sectionEnd(doc: Node, pos: number) {
  const heading = doc.nodeAt(pos)!
  let end = pos + heading.nodeSize
  let reach = end
  for (let i = doc.resolve(pos).index(0) + 1; i < doc.childCount; i++) {
    const block = doc.child(i)
    const level = headingLevel(block)
    if (level && level <= headingLevel(heading)) break
    reach += block.nodeSize
    if (block.type.name !== 'paragraph' || block.content.size) end = reach
  }
  return end
}

// What the line or top-level heading at `pos` hides when folded, or null when there is nothing to hide.
function hides(doc: Node, pos: number) {
  const node = doc.nodeAt(pos)!
  if (isLine(node)) {
    // From its first nested list, so a second paragraph above that stays visible and the cursor can go there.
    let from = pos + 1
    for (const child of node.content.content) {
      if (child.type.name in ITEM) return { from, to: pos + node.nodeSize }
      from += child.nodeSize
    }
    return null
  }
  if (!headingLevel(node)) return null
  const to = sectionEnd(doc, pos)
  return to > pos + node.nodeSize ? { from: pos + node.nodeSize, to } : null
}

// The things the cursor is in or under that fold, innermost first, as their positions: lines with lines nested
// under them, its own heading, then the headings whose sections hold it.
function foldablesAt($pos: ResolvedPos) {
  const found: number[] = []
  for (let depth = $pos.depth; depth > 0; depth--) {
    if (isLine($pos.node(depth)) && hasNested($pos.node(depth))) found.push($pos.before(depth))
  }
  if (!$pos.depth) return found
  let level = headingLevel($pos.node(1)) || Infinity
  if (level < Infinity && hides($pos.doc, $pos.before(1))) found.push($pos.before(1))
  let at = $pos.before(1)
  for (let i = $pos.index(0) - 1; i >= 0 && level > 1; i--) {
    const node = $pos.doc.child(i)
    at -= node.nodeSize
    if (headingLevel(node) && headingLevel(node) < level) {
      found.push(at)
      level = headingLevel(node)
    }
  }
  return found
}

// The folds that hide `$pos`, outermost first, each with the range it hides: a folded line whose nested lines hold
// it, or a folded heading whose section does.
export function foldsHolding($pos: ResolvedPos, folded: Set<string>) {
  const holds: { id: string; from: number; to: number }[] = []
  if (!folded.size) return holds
  for (const at of foldablesAt($pos).reverse()) {
    const id = $pos.doc.nodeAt(at)!.attrs.id
    const range = folded.has(id) && hides($pos.doc, at)
    if (range && range.from <= $pos.pos && $pos.pos < range.to) holds.push({ id, ...range })
  }
  return holds
}

const writeFolds = (note: string, ids: string[]) => (ids.length ? folds().set(note, ids) : folds().delete(note))

// A line that shares its id with another, as a copy of it does, gets its own first, so a fold never folds both.
const toggle = (note: string, view: EditorView, at: number) => {
  const line = view.state.doc.nodeAt(at)!
  let shared = false
  view.state.doc.descendants((node, pos) => {
    shared ||= pos !== at && line.attrs.id != null && node.attrs.id === line.attrs.id
    return !shared
  })
  const id = line.attrs.id && !shared ? line.attrs.id : crypto.randomUUID()
  if (id !== line.attrs.id) view.dispatch(view.state.tr.setNodeMarkup(at, undefined, { ...line.attrs, id }).setMeta('addToHistory', false))
  const folded = foldedLines.getState(view.state)!
  const fold = !folded.has(line.attrs.id)
  const toggled = (ids: Iterable<string>) => [...ids].filter((other) => other !== id).concat(fold ? id : [])
  view.dispatch(view.state.tr.setMeta(foldedLines, new Set(toggled(folded))))
  writeFolds(note, toggled(folds().get(note) ?? []))
}

const FOLDED_TYPES = ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'horizontalRule']

const isFolded = (decorations: readonly Decoration[]) => decorations.some((d) => d.spec.folded)

const foldView: NodeViewConstructor = (node, _view, _getPos, decorations) => {
  const folded = isFolded(decorations)
  const spec = node.type.spec.toDOM!(node)
  const { dom, contentDOM } = folded
    ? { dom: Object.assign(document.createElement(Array.isArray(spec) ? (spec[0] as string) : 'div'), { hidden: true }), contentDOM: undefined }
    : DOMSerializer.renderSpec(document, spec)
  return {
    dom,
    contentDOM,
    update: (next, nextDecorations) => next.sameMarkup(node) && isFolded(nextDecorations) === folded,
  }
}

// A list line with lines nested under it, and a top-level heading with blocks in its section, has a chevron in the
// margin, which folds what it hides away for this person on every device of theirs. It shows like the grip, and
// always on a folded one. Folding gives it an id first, so in a note this person can't edit, only one that already
// has an id folds.
export const FoldLines = (note: string) =>
  Extension.create({
    name: 'foldLines',
    addKeyboardShortcuts() {
      const { editor } = this
      // Collapse folds the innermost thing at the cursor that isn't folded yet, and Expand the one that is.
      const fold = (collapse: boolean) => () => {
        const folded = foldedLines.getState(editor.state)!
        const at = foldablesAt(editor.state.selection.$from).find((pos) => {
          const { id } = editor.state.doc.nodeAt(pos)!.attrs
          return folded.has(id) !== collapse && (editor.isEditable || id)
        })
        if (at == null) return false
        toggle(note, editor.view, at)
        return true
      }
      return {
        'Mod-Shift-[': fold(true),
        'Mod-Shift-]': fold(false),
      }
    },
    addProseMirrorPlugins() {
      const { editor } = this
      const chevron = (open: boolean) => (view: EditorView, getPos: () => number | undefined) => {
        const el = document.createElement('span')
        el.className = 'line-fold'
        el.contentEditable = 'false'
        el.role = 'button'
        el.ariaLabel = el.title = open ? 'Collapse' : 'Expand'
        el.ariaExpanded = String(open)
        el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${open ? CHEVRON_DOWN : CHEVRON_RIGHT}"/></svg>`
        const fold = () => {
          const pos = getPos()
          if (pos != null) toggle(note, view, pos - 1)
        }
        // The cursor and the keyboard stay where they were.
        el.addEventListener('mousedown', (e) => e.preventDefault())
        el.addEventListener('click', fold)
        // Holding a chevron lifts its line or heading, so the whole left margin drags on a touch screen.
        dragByTouch(el, fold, () =>
          view.editable ? (el.parentElement?.querySelector<HTMLElement>(':scope > .line-grip') ?? el) : null,
        )
        let hideGhost: (() => void) | null = null
        el.addEventListener('dragstart', (e) => {
          const pos = getPos()
          if (pos == null) return
          const at = pos - 1
          const { doc } = view.state
          const node = doc.nodeAt(at)
          if (!node || !headingLevel(node)) return
          e.stopPropagation()
          const range = foldedLines.getState(view.state)!.has(node.attrs.id) && hides(doc, at)
          const selection = range ? NodeRangeSelection.create(doc, at, range.to) : NodeSelection.create(doc, at)
          view.dragging = {
            slice: selection.content(),
            move: true,
            node: selection instanceof NodeSelection ? selection : undefined,
          } as typeof view.dragging
          view.dispatch(view.state.tr.setSelection(selection).setMeta(held, at))
          hideGhost?.()
          hideGhost = showGhost(e, (view.nodeDOM(at) as HTMLElement).getBoundingClientRect(), node.textContent)
        })
        el.addEventListener('dragend', () => {
          if (!hideGhost) return
          hideGhost()
          hideGhost = null
          if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(held, null))
        })
        return el
      }
      const hiddenRow = (count: number) => (view: EditorView, getPos: () => number | undefined) => {
        const el = document.createElement('div')
        el.className = 'fold-hidden'
        el.contentEditable = 'false'
        el.role = 'button'
        el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${MORE}"/></svg>${count} ${count === 1 ? 'line' : 'lines'} hidden`
        const unfold = () => {
          const pos = getPos()
          const heading = pos != null && view.state.doc.resolve(pos).nodeBefore
          if (heading) toggle(note, view, pos - heading.nodeSize)
        }
        el.addEventListener('mousedown', (e) => e.preventDefault())
        el.addEventListener('click', unfold)
        dragByTouch(el, unfold, () => null)
        return el
      }
      return [
        new Plugin<Set<string>>({
          key: foldedLines,
          state: {
            init: () => new Set(folds().get(note)),
            apply: (tr, was) => {
              const meta = tr.getMeta(foldedLines)
              return meta instanceof Set ? meta : was
            },
          },
          // Our own edit that takes the cursor into folded lines, such as Tab, or opening the note at a folded line,
          // unfolds them. Anything else, such as a fold on another device, moves the cursor to the end of the folded line.
          appendTransaction: (transactions, _old, state) => {
            const folded = foldedLines.getState(state)!
            const holds = foldsHolding(state.selection.$from, folded)
            if (!holds.length) return null
            if (transactions.some((tr) => (tr.docChanged && !tr.getMeta(ySyncPluginKey)) || tr.getMeta(foldedLines) === 'reveal')) {
              const open = (ids: Iterable<string>) => [...ids].filter((id) => !holds.some((hold) => hold.id === id))
              // Writing the tree now would redraw the note while this transaction is still being applied.
              queueMicrotask(() => writeFolds(note, open(folds().get(note) ?? [])))
              return state.tr.setMeta(foldedLines, new Set(open(folded)))
            }
            return state.tr.setSelection(TextSelection.create(state.doc, holds[0].from - 1))
          },
          view: (view) => {
            const changed = ({ changes }: Y.YMapEvent<string[]>) => {
              const change = changes.keys.get(note)
              if (!change) return
              // A saved fold that Find opened stays open.
              const folded = foldedLines.getState(view.state)!
              const opened = new Set((change.oldValue as string[] | undefined)?.filter((id) => !folded.has(id)))
              const now = (folds().get(note) ?? []).filter((id) => !opened.has(id))
              view.dispatch(view.state.tr.setMeta(foldedLines, new Set(now)))
            }
            folds().observe(changed)
            // The floating handle has selected the heading by now, and a folded one takes its section along.
            let hideGhost: (() => void) | null = null
            const dragSection = (e: DragEvent) => {
              if (!(e.target as Element).closest('.drag-handle')) return
              const { selection, doc } = view.state
              const range = hides(doc, selection.from)
              if (range && foldedLines.getState(view.state)!.has(doc.nodeAt(selection.from)!.attrs.id)) {
                const whole = NodeRangeSelection.create(doc, selection.from, range.to)
                view.dragging = { slice: whole.content(), move: true }
                view.dispatch(view.state.tr.setSelection(whole))
              }
              if (e.isTrusted) return
              const node = doc.nodeAt(selection.from)
              const dom = node && view.nodeDOM(selection.from)
              if (!node || !(dom instanceof HTMLElement)) return
              view.dispatch(view.state.tr.setMeta(held, selection.from))
              hideGhost?.()
              hideGhost = showGhost(e, dom.getBoundingClientRect(), node.textContent)
            }
            const endSection = () => {
              if (!hideGhost) return
              hideGhost()
              hideGhost = null
              if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(held, null))
            }
            document.addEventListener('dragstart', dragSection)
            document.addEventListener('dragend', endSection)
            return {
              destroy: () => {
                folds().unobserve(changed)
                document.removeEventListener('dragstart', dragSection)
                document.removeEventListener('dragend', endSection)
                hideGhost?.()
              },
            }
          },
          props: {
            decorations: (state) => {
              const folded = foldedLines.getState(state)!
              const found: Decoration[] = []
              const widget = (pos: number, open: boolean) =>
                Decoration.widget(pos + 1, chevron(open), {
                  side: -2,
                  key: open ? 'collapse' : 'expand',
                  ignoreSelection: true,
                  stopEvent: (e) => !(e instanceof DragEvent),
                })
              state.doc.descendants((node, pos) => {
                if (!isLine(node) || !hasNested(node)) return
                if (!node.attrs.id && !editor.isEditable) return
                const open = !folded.has(node.attrs.id)
                found.push(widget(pos, open))
                if (open) return
                found.push(Decoration.node(pos, pos + node.nodeSize, { 'data-folded': '' }))
                let from = pos + 1
                let hiding = false
                node.forEach((child) => {
                  hiding ||= child.type.name in ITEM
                  if (hiding) found.push(Decoration.node(from, from + child.nodeSize, {}, { folded: true }))
                  from += child.nodeSize
                })
                return false
              })
              state.doc.forEach((node, pos) => {
                const range = headingLevel(node) && hides(state.doc, pos)
                if (!range || (!node.attrs.id && !editor.isEditable)) return
                const open = !folded.has(node.attrs.id)
                found.push(widget(pos, open))
                if (open) return
                let hiddenLines = 0
                state.doc.nodesBetween(range.from, range.to, (hidden) => {
                  if (hidden.isTextblock) hiddenLines++
                })
                found.push(Decoration.node(pos, pos + node.nodeSize, { 'data-folded': '' }))
                found.push(
                  Decoration.widget(range.from, hiddenRow(hiddenLines), {
                    key: `hidden-${hiddenLines}`,
                    ignoreSelection: true,
                  }),
                )
                state.doc.nodesBetween(range.from, range.to, (hidden, at) => {
                  found.push(
                    Decoration.node(
                      at,
                      at + hidden.nodeSize,
                      hidden.type.name === 'table' ? { 'data-fold-hidden': '' } : {},
                      { folded: true },
                    ),
                  )
                  return false
                })
              })
              return DecorationSet.create(state.doc, found)
            },
            // Folded blocks have no contentDOM, so their text stays out of the page and the caret never enters them.
            nodeViews: Object.fromEntries(FOLDED_TYPES.map((name) => [name, foldView])),
          },
        }),
      ]
    },
  })

// One step, so Undo brings them all back. Going from the end keeps the earlier positions valid, and
// deleteRange takes a list along with its last line. Each task deleted adds one to its count in the record, which is
// the only place that counts, so a tick from a widget or an alert counts too.
export function deleteChecked(editor: Editor) {
  const lines: [number, number][] = []
  const texts: string[] = []
  editor.state.doc.descendants((node, pos) => {
    if (!done(node)) return
    lines.push([pos, pos + node.nodeSize])
    texts.push(node.firstChild!.textContent.trim())
    node.descendants((task) => {
      if (task.type.name === 'taskItem') texts.push(task.firstChild!.textContent.trim())
    })
    return false
  })
  const record = checkedTasks(editor.state)
  record.doc!.transact(() => {
    for (const text of texts) {
      if (text) record.set(keyOf(text), { text, at: Date.now(), count: (record.get(keyOf(text))?.count ?? 0) + 1 })
    }
  })
  editor
    .chain()
    .command(({ tr }) => {
      for (const [from, to] of lines.reverse()) tr.deleteRange(from, to)
      return true
    })
    .run()
}

// One step, so Undo checks them all again.
export function uncheckAll(editor: Editor) {
  editor
    .chain()
    .command(({ tr }) => {
      tr.doc.descendants((node, pos) => {
        if (node.type.name === 'taskItem' && node.attrs.checked) tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: false })
      })
      return true
    })
    .run()
}
