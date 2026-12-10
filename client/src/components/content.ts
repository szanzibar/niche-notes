import Highlight from '@tiptap/extension-highlight'
import { TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { Slice } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { Extension, type JSONContent } from '@tiptap/react'
import { TaskItem } from './lists'

// What a note's content can hold, so an import builds the same nodes the editor reads.
export const contentExtensions = [
  // A tap on a link places the cursor to edit it, and a box under it shows the address to open it.
  StarterKit.configure({
    undoRedo: false,
    dropcursor: { color: 'var(--accent-ink)', width: 3 },
    link: { openOnClick: false },
  }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  // A wide table scrolls inside its wrapper. Cells hold plain lines, so checkboxes and their dates stay out of tables.
  Table.configure({ renderWrapper: true }),
  TableRow,
  TableHeader.extend({ content: 'paragraph+' }),
  TableCell.extend({ content: 'paragraph+' }),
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

// Markdown keeps a soft line break as a newline inside the text, which a renderer shows as a space.
const spaced = (node: JSONContent): JSONContent =>
  node.type === 'codeBlock' ? node : { ...node, text: node.text?.replace(/\n/g, ' '), content: node.content?.map(spaced) }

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
          return !plain && formats ? Slice.maxOpen(view.state.schema.nodeFromJSON(spaced(doc)).content) : (null as never)
        },
      },
    }),
  ],
})
