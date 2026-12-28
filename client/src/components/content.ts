import { Document } from '@tiptap/extension-document'
import Highlight from '@tiptap/extension-highlight'
import { OrderedList, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { Slice } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { Extension, type JSONContent } from '@tiptap/react'
import { TaskItem } from './lists'
import { PhotoBlock } from './photos'
import { Calculations } from './tables'

// What a note's content can hold, so an import builds the same nodes the editor reads. client/scripts/note.mjs
// holds the same list for AI agents, so a node Markdown can write goes there too.
export const contentExtensions = [
  // A tap on a link places the cursor to edit it, and a box under it shows the address to open it.
  StarterKit.configure({
    undoRedo: false,
    dropcursor: { color: 'var(--accent-ink)', width: 3 },
    link: { openOnClick: false, defaultProtocol: 'https' },
    orderedList: false,
    document: false,
  }),
  Document.extend({ content: '(block | photo)+' }),
  PhotoBlock,
  // Without its own paste handler, which would keep a pasted numbered list from taking the kind of the line it lands on.
  OrderedList.extend({ addProseMirrorPlugins: () => [] }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  // A wide table scrolls inside its wrapper. Cells hold plain lines, so checkboxes and their dates stay out of tables.
  Table.configure({ renderWrapper: true }),
  TableRow,
  TableHeader.extend({ content: 'paragraph+' }),
  TableCell.extend({ content: 'paragraph+' }),
  Calculations,
  // A line or heading gets an id once someone folds it, which their fold finds it by. One split from it or pasted
  // starts without one. A copy keeps its id until someone folds one of them, and then that one gets its own.
  Extension.create({
    name: 'lineId',
    addGlobalAttributes: () => [
      {
        types: ['taskItem', 'listItem', 'heading'],
        attributes: { id: { default: null, keepOnSplit: false, parseHTML: () => null, renderHTML: () => ({}) } },
      },
    ],
  }),
  // A line made with Enter starts plain. Every split carries over the stored marks, so we store none before it splits.
  Extension.create({
    name: 'plainNewLine',
    priority: 1000,
    addKeyboardShortcuts() {
      return {
        Enter: () => {
          this.editor.view.dispatch(this.editor.state.tr.setStoredMarks([]))
          return false
        },
      }
    },
  }),
]

export const markdown = new MarkdownManager({ extensions: contentExtensions })

// Markdown keeps a soft line break as a newline inside the text. Each line becomes its own paragraph, as in a plain paste.
const byLine = (node: JSONContent): JSONContent[] => {
  if (node.type !== 'paragraph') return [{ ...node, content: node.content?.flatMap(byLine) }]
  const lines: JSONContent[][] = [[]]
  for (const inline of node.content ?? []) {
    inline.text?.split('\n').forEach((text, i) => {
      if (i) lines.push([])
      if (text) lines.at(-1)!.push({ ...inline, text })
    })
    if (inline.text === undefined) lines.at(-1)!.push(inline)
  }
  return lines.map((content) => ({ type: 'paragraph', content }))
}

// Text pasted without HTML, like a phone's clipboard, is read as Markdown. Text it formats nothing in goes to
// ProseMirror's own parser, which makes a paragraph of each line for a task list to take one each.
export const markdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        clipboardTextParser(text, _$context, plain, view) {
          const doc = markdown.parse(text)
          const formats = doc.content?.some(
            (block) =>
              block.type !== 'paragraph' ||
              block.content?.some((i) => i.type !== 'hardBreak' && (i.type !== 'text' || i.marks?.some((m) => m.type !== 'link'))),
          )
          return !plain && formats ? Slice.maxOpen(view.state.schema.nodeFromJSON({ ...doc, content: doc.content?.flatMap(byLine) }).content) : (null as never)
        },
      },
    }),
  ],
})
