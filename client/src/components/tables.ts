import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { cellAround, TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension } from '@tiptap/react'

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const CALCULATIONS = {
  sum: { of: sum, decimals: 0 },
  average: { of: (values: number[]) => sum(values) / values.length, decimals: 2 },
}
export type Calculation = keyof typeof CALCULATIONS

// A cell counts when it holds one number, with or without a unit on either side, like €12.50 or 14 kWh.
const NUMBER = /^([-−]?)(\D*?)([-−]?)(\d+(?:[.,]\d+)*|[.,]\d+)(\D*)$/
const DECIMAL = (1.5).toLocaleString().includes(',') ? ',' : '.'

function parseNumber(text: string) {
  const [, minus, before, minusAfter, digits, after] = NUMBER.exec(text.trim()) ?? []
  if (!digits) return null
  const groups = digits.split(/[.,]/)
  const marks = digits.match(/[.,]/g) ?? []
  // One mark before three digits, as in 1,200 or 14.532, reads the way this device writes numbers.
  const fraction =
    marks.length === 1
      ? groups[1].length !== 3 || groups[0].length > 3 || Number(groups[0]) === 0 || marks[0] === DECIMAL
      : marks[0] !== marks.at(-1)
  const decimals = fraction ? groups.pop()! : ''
  // A date like 26.12.26 is no number.
  if (groups.slice(1).some((group) => group.length !== 3) || marks.slice(0, -1).some((mark) => mark !== marks[0])) return null
  const value = Number(`${groups.join('')}.${decimals}`)
  return { value: minus || minusAfter ? -value : value, decimals: decimals.length, before, after }
}

// Text typed into a cell takes the place of its result.
const calculationOf = (cell: Node): Calculation | null =>
  cell.textContent === '' && Object.hasOwn(CALCULATIONS, cell.attrs.calculation ?? '') ? cell.attrs.calculation : null

// What the calculation makes of the numbers in the cell's column, leaving out its header and the cell itself.
function calculate(calculation: Calculation, table: Node, cellPos: number) {
  const map = TableMap.get(table)
  const { left } = map.findCell(cellPos)
  const numbers = map
    .cellsInRect({ left, right: left + 1, top: 0, bottom: map.height })
    .filter((pos) => pos !== cellPos && table.nodeAt(pos)!.type.name !== 'tableHeader')
    .flatMap((pos) => parseNumber(table.nodeAt(pos)!.textContent) ?? [])
  if (numbers.length === 0) return '–'
  const { of, decimals } = CALCULATIONS[calculation]
  const least = Math.max(...numbers.map((n) => n.decimals))
  const most = Math.max(least, decimals)
  // Adding zero turns -0 into 0.
  const value = Number(of(numbers.map((n) => n.value)).toFixed(most)) + 0
  const shown = Math.abs(value).toLocaleString(undefined, { minimumFractionDigits: least, maximumFractionDigits: most })
  // The result has a unit when every number has the same one.
  const [{ before, after }] = numbers
  const unit = numbers.every((n) => n.before === before && n.after === after)
  return `${value < 0 ? '-' : ''}${unit ? before : ''}${shown}${unit ? after : ''}`
}

// Every result in the note, with the position of the empty line it shows on.
export function results(doc: Node) {
  const found: { line: number; text: string }[] = []
  doc.descendants((table, pos) => {
    if (table.type.name !== 'table') return !table.isTextblock
    for (const cellPos of new Set(TableMap.get(table).map)) {
      const calculation = calculationOf(table.nodeAt(cellPos)!)
      if (calculation) found.push({ line: pos + 1 + cellPos + 1, text: calculate(calculation, table, cellPos) })
    }
    return false
  })
  return found
}

const draw = (doc: Node) =>
  DecorationSet.create(
    doc,
    results(doc).map(({ line, text }) => Decoration.node(line, line + 2, { 'data-result': text })),
  )

// A cell can calculate its column. The note holds which calculation, and each device works out the result, so two
// people adding rows at once never leave a wrong one behind.
export const Calculations = Extension.create({
  name: 'calculations',
  addGlobalAttributes: () => [
    {
      types: ['tableCell', 'tableHeader'],
      attributes: {
        calculation: {
          default: null,
          parseHTML: (el) => el.dataset.calculation ?? null,
          renderHTML: ({ calculation }) => (calculation ? { 'data-calculation': calculation } : {}),
        },
      },
    },
  ],
  addProseMirrorPlugins: () => {
    const key = new PluginKey<DecorationSet>('calculations')
    return [
      new Plugin({
        key,
        state: {
          init: (_, { doc }) => draw(doc),
          apply: (tr, drawn) => (tr.docChanged ? draw(tr.doc) : drawn),
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ]
  },
})

// What the cell at the cursor calculates, and what each calculation would show there.
export function cellCalculations($from: ResolvedPos) {
  const $cell = cellAround($from)
  if (!$cell) return null
  const table = $cell.node(-1)
  const preview = (calculation: Calculation) => calculate(calculation, table, $cell.pos - $cell.start(-1))
  return { chosen: calculationOf($cell.nodeAfter!), sum: preview('sum'), average: preview('average') }
}

// Makes the cell at the cursor calculate, in place of its text, or empties it.
export const setCalculation =
  (calculation: Calculation | null) =>
  ({ state, tr }: { state: EditorState; tr: Transaction }) => {
    const { pos, nodeAfter: cell } = cellAround(state.selection.$from)!
    if (cell!.textContent) tr.replaceWith(pos + 1, pos + cell!.nodeSize - 1, state.schema.nodes.paragraph.create())
    tr.setNodeAttribute(pos, 'calculation', calculation)
    tr.setSelection(TextSelection.create(tr.doc, pos + 2))
    return true
  }

export const TableKeys = Extension.create({
  name: 'tableKeys',
  addKeyboardShortcuts() {
    // A result deletes like the text it looks like.
    const clearResult = () => {
      const { selection } = this.editor.state
      const cell = selection.empty && cellAround(selection.$from)?.nodeAfter
      return Boolean(cell && calculationOf(cell)) && this.editor.commands.command(setCalculation(null))
    }
    return {
      Backspace: clearResult,
      Delete: clearResult,
      // Return walks across a row like a form, so a phone keyboard fills a table. The last cell adds a row, and Return
      // in an empty last row removes it and leaves the table, the way Return on an empty line leaves a list.
      Enter: () => {
        const { editor } = this
        if (!editor.isActive('table')) return false
        const { $from } = editor.state.selection
        const depth = $from.depth - 3
        const table = $from.node(depth)
        const row = $from.node(depth + 1)
        const last = $from.index(depth) === table.childCount - 1
        if (last && table.childCount > 1 && !row.textContent && !row.children.some(calculationOf)) {
          const start = $from.before(depth)
          return editor
            .chain()
            .deleteRow()
            .command(({ tr }) => {
              tr.setSelection(Selection.near(tr.doc.resolve(start + tr.doc.nodeAt(start)!.nodeSize), 1))
              return true
            })
            .run()
        }
        return editor.commands.goToNextCell() || editor.chain().addRowAfter().goToNextCell().run()
      },
    }
  },
})
