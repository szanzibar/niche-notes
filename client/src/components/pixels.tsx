import { useContext, type CSSProperties } from 'react'
import { children as notesIn, isCollapsed } from '../sync/tree'
import { Look } from './look'
import { noteTheme, THEMES } from './themes'

// Icons drawn by hand on 12 cells, each cell two units of a 24 box, so at 24 CSS pixels a cell is 2 pixels and at 12 it is 1.
// X is ink and F fills the shape when an icon is filled. Many follow pixelarticons (MIT, (c) 2019 Gerrit Halfmann).
const PX = {
  trash: ['............', '....XXXX....', '.XXXXXXXXXX.', '..X......X..', '..X.X..X.X..', '..X.X..X.X..', '..X.X..X.X..', '..X.X..X.X..', '..X.X..X.X..', '..X......X..', '...XXXXXX...', '............'],
  filter: ['............', '.XXXXXXXXXX.', '..X......X..', '...X....X...', '....X..X....', '....X..X....', '....X..X....', '....X..X....', '....X..X....', '.....XX.....', '............', '............'],
  removeNote: ['............', '.X.X........', '..X..XXXXXX.', '.X.X........', '..X.........', '..X.........', '..XXXXXXXXX.', '..X.........', '..X.........', '..XXXXXXXXX.', '............', '............'],
  removeWithNotes: ['............', '.X.X........', '..X..XXXXXX.', '.X.X........', '..X.........', '..X.........', '..XXX.X.X.X.', '..X.........', '..X.........', '..XXX.X.X.X.', '............', '............'],
  leave: ['............', '.XXXXX......', '.X..........', '.X......X...', '.X.......X..', '.X..XXXXXXX.', '.X.......X..', '.X......X...', '.X..........', '.XXXXX......', '............', '............'],
  users: ['............', '..XXX.XXX...', '.XFFFXFFFX..', '.XFFFXFFFX..', '.XFFFXFFFX..', '..XXX.XXX...', '............', '..XXXX..XX..', '.XFFFFXFFFX.', 'XFFFFFFXFFX.', 'XFFFFFFXFFX.', '............'],
  cloudOff: ['............', '.X..........', '..X.XXXX....', '...X....X...', '.XXXX....XX.', '.X...X....X.', '.X....X...X.', '.XXXXXXXXXX.', '........X...', '.........X..', '..........X.', '............'],
  plus: ['............', '.....X......', '.....X......', '.....X......', '.....X......', '.XXXXXXXXX..', '.....X......', '.....X......', '.....X......', '.....X......', '............', '............'],
  checked: ['............', '.XXXXXXXXXX.', '.X........X.', '.X........X.', '.X......X.X.', '.X.X...X..X.', '.X..X.X...X.', '.X...X....X.', '.X........X.', '.X........X.', '.XXXXXXXXXX.', '............'],
  chevronLeft: ['............', '............', '.....XX.....', '....XX......', '...XX.......', '..XX........', '..XX........', '...XX.......', '....XX......', '.....XX.....', '............', '............'],
  chevronRight: ['............', '............', '.....XX.....', '......XX....', '.......XX...', '........XX..', '........XX..', '.......XX...', '......XX....', '.....XX.....', '............', '............'],
  chevronDown: ['............', '............', '............', '............', '..XX....XX..', '...XX..XX...', '....XXXX....', '.....XX.....', '............', '............', '............', '............'],
  chevronUp: ['............', '............', '............', '............', '.....XX.....', '....XXXX....', '...XX..XX...', '..XX....XX..', '............', '............', '............', '............'],
  more: ['............', '............', '............', '............', '............', '.XX..XX..XX.', '.XX..XX..XX.', '............', '............', '............', '............', '............'],
  uncheckAll: ['............', '.XXXXXXX....', '.X.....X....', '.X.....X....', '.X..XXXXXXX.', '.X..X.....X.', '.X..X.....X.', '.XXXX.....X.', '....X.....X.', '....X.....X.', '....XXXXXXX.', '............'],
  search: ['............', '...XXXX.....', '..X....X....', '.X......X...', '.X......X...', '.X......X...', '.X......X...', '..X....X....', '...XXXX.X...', '.........X..', '..........X.', '............'],
  settings: ['............', '............', '.XXX........', '.X.XXXXXXXX.', '.XXX........', '............', '............', '........XXX.', '.XXXXXXXX.X.', '........XXX.', '............', '............'],
  checklist: ['............', '............', '.XXXX.......', '.XXXX.XXXXX.', '.XXXX.......', '............', '............', '.XXXX.......', '.X..X.XXXXX.', '.XXXX.......', '............', '............'],
  bulletList: ['............', '............', '..X.........', '.XXX.XXXXXX.', '..X.........', '............', '............', '..X.........', '.XXX.XXXXXX.', '..X.........', '............', '............'],
  numberedList: ['............', '..X.........', '.XX...XXXXX.', '..X.........', '..X.........', '.XXX........', '............', '.XX.........', '...X..XXXXX.', '..X.........', '.X..........', '.XXX........'],
  swap: ['............', '...X........', '..XX........', '.XXXXXXXXXX.', '..XX........', '...X........', '........X...', '........XX..', '.XXXXXXXXXX.', '........XX..', '........X...', '............'],
  outdent: ['............', '.XXXXXXXXXX.', '............', '...X..XXXXX.', '..XX........', '.XXX..XXXXX.', '..XX........', '...X..XXXXX.', '............', '.XXXXXXXXXX.', '............', '............'],
  indent: ['............', '.XXXXXXXXXX.', '............', '.X....XXXXX.', '.XX.........', '.XXX..XXXXX.', '.XX.........', '.X....XXXXX.', '............', '.XXXXXXXXXX.', '............', '............'],
  heading: ['............', '............', '..X......X..', '..X......X..', '..X......X..', '..XXXXXXXX..', '..X......X..', '..X......X..', '..X......X..', '..X......X..', '............', '............'],
  quote: ['............', '............', '............', '..XXX..XXX..', '..XXX..XXX..', '..XXX..XXX..', '....X....X..', '...X....X...', '..X....X....', '............', '............', '............'],
  divider: ['............', '.....XX.....', '....X..X....', '...X....X...', '............', '.XXXXXXXXXX.', '............', '...X....X...', '....X..X....', '.....XX.....', '............', '............'],
  bold: ['............', '..XXXXXX....', '..XX...XX...', '..XX...XX...', '..XX...XX...', '..XXXXXX....', '..XX....XX..', '..XX....XX..', '..XX....XX..', '..XXXXXXX...', '............', '............'],
  italic: ['............', '.....XXXXX..', '.......X....', '.......X....', '......X.....', '......X.....', '.....X......', '.....X......', '....X.......', '..XXXXX.....', '............', '............'],
  strike: ['............', '...XXXXXX...', '..X......X..', '..X.........', '...XXXX.....', '.XXXXXXXXXX.', '.......XX...', '.........X..', '..X......X..', '...XXXXXX...', '............', '............'],
  code: ['............', '............', '....X..X....', '...X....X...', '..X......X..', '.X........X.', '.X........X.', '..X......X..', '...X....X...', '....X..X....', '............', '............'],
  codeBlock: ['............', '............', '.XXXXXXXXXX.', '.X........X.', '.X..X..X..X.', '.X.X....X.X.', '.X..X..X..X.', '.X........X.', '.XXXXXXXXXX.', '............', '............', '............'],
  link: ['............', '............', '............', '..XXX..XXX..', '.X........X.', '.X.XXXXXX.X.', '.X.XXXXXX.X.', '.X........X.', '..XXX..XXX..', '............', '............', '............'],
  unlink: ['............', '............', '............', '..XXX..XXX..', '.X........X.', '.X.XX.....X.', '.X.....XX.X.', '.X........X.', '..XXX..XXX..', '............', '............', '............'],
  openLink: ['............', '......XXXXX.', '.........XX.', '.XXXX...X.X.', '.X.....X..X.', '.X....X...X.', '.X.......X..', '.X.......X..', '.X.......X..', '.XXXXXXXXX..', '............', '............'],
  person: ['............', '....XXXX....', '...XFFFFX...', '...XFFFFX...', '....XXXX....', '............', '...XXXXXX...', '..XFFFFFFX..', '.XFFFFFFFFX.', '.XFFFFFFFFX.', '.XXXXXXXXXX.', '............'],
  calendar: ['............', '...X....X...', '.XXXXXXXXXX.', '.X........X.', '.XXXXXXXXXX.', '.X........X.', '.X........X.', '.X........X.', '.X........X.', '.X........X.', '.XXXXXXXXXX.', '............'],
  close: ['............', '............', '..X......X..', '...X....X...', '....X..X....', '.....XX.....', '.....XX.....', '....X..X....', '...X....X...', '..X......X..', '............', '............'],
  copy: ['............', '.XXXXXXX....', '.X.....X....', '.X.....X....', '.X..XXXXXXX.', '.X..X.....X.', '.X..X.....X.', '.XXXX.....X.', '....X.....X.', '....X.....X.', '....XXXXXXX.', '............'],
  check: ['............', '............', '.........XX.', '........XX..', '.......XX...', '.X....XX....', '.XX..XX.....', '..XXXX......', '...XX.......', '............', '............', '............'],
  edit: ['............', '.......X....', '......X.X...', '.....X.X.X..', '....X...X.X.', '...X..X..X..', '..X..X..X...', '.X..X..X....', '.XX...X.....', '.XXX.X......', '.XXXX.......', '............'],
  view: ['............', '............', '............', '...XXXXXX...', '..XX....XX..', '.X...XX...X.', '.X...XX...X.', '..XX....XX..', '...XXXXXX...', '............', '............', '............'],
  share: ['............', '........XXX.', '.......XXXX.', '.....XX.XXX.', '.XXXX.......', '.XXX........', '.XXXX.......', '.....XX.....', '.......XXXX.', '........XXX.', '........XXX.', '............'],
  clock: ['............', '...XXXXXX...', '..XX....XX..', '.XX..X...XX.', '.X...X....X.', '.X...X....X.', '.X...XXX..X.', '.X........X.', '.XX......XX.', '..XX....XX..', '...XXXXXX...', '............'],
  history: ['............', '...XXXXXX...', '..XX....XX..', 'XXX..X...XX.', '.X...X....X.', '.....X....X.', '.....XXX..X.', '.X........X.', '.XX......XX.', '..XX....XX..', '...XXXXXX...', '............'],
  info: ['............', '...XXXXXX...', '..XX....XX..', '.XX..XX..XX.', '.X........X.', '.X...XX...X.', '.X...XX...X.', '.X...XX...X.', '.XX..XX..XX.', '..XX....XX..', '...XXXXXX...', '............'],
  grip: ['............', '..XX....XX..', '..XX....XX..', '............', '..XX....XX..', '..XX....XX..', '............', '..XX....XX..', '..XX....XX..', '............', '............', '............'],
  highlight: ['............', '........XX..', '.......X..X.', '......X..X..', '.....X..X...', '....X..X....', '...XXXX.....', '...XX.......', '..X.........', '............', '.XXXXXXXXXX.', '............'],
  palette: ['............', '...XXXXXX...', '..XX....XX..', '.X..X..X..X.', '.X........X.', '.X.X....X.X.', '.X........X.', '.X........X.', '.XX..XX..XX.', '..XX.XX.XX..', '...XXXXXX...', '............'],
  table: ['............', '.XXXXXXXXXX.', '.X...X....X.', '.X...X....X.', '.XXXXXXXXXX.', '.X...X....X.', '.X...X....X.', '.XXXXXXXXXX.', '.X...X....X.', '.X...X....X.', '.XXXXXXXXXX.', '............'],
  sum: ['............', '..XXXXXXXX..', '..XX....XX..', '...XX.......', '....XX......', '.....XX.....', '.....XX.....', '....XX......', '...XX.......', '..XX....XX..', '..XXXXXXXX..', '............'],
  average: ['............', '..XXXXXXXX..', '............', '............', '..XX....XX..', '...XX..XX...', '....XXXX....', '.....XX.....', '....XXXX....', '...XX..XX...', '..XX....XX..', '............'],
  addRow: ['............', '.XXXXXXXXXX.', '.X...X....X.', '.X...X....X.', '.XXXXXXXXXX.', '............', '.....X......', '.....X......', '...XXXXX....', '.....X......', '.....X......', '............'],
  deleteRow: ['............', '.XXXXXXXXXX.', '.X...X....X.', '.X...X....X.', '.XXXXXXXXXX.', '............', '...X...X....', '....X.X.....', '.....X......', '....X.X.....', '...X...X....', '............'],
  addColumn: ['............', '.XXXX.......', '.X..X.......', '.X..X..X....', '.X..X..X....', '.XXXX.XXXXX.', '.X..X..X....', '.X..X..X....', '.X..X.......', '.X..X.......', '.XXXX.......', '............'],
  deleteColumn: ['............', '.XXXX.......', '.X..X.......', '.X..X.X...X.', '.X..X..X.X..', '.XXXX...X...', '.X..X..X.X..', '.X..X.X...X.', '.X..X.......', '.X..X.......', '.XXXX.......', '............'],
  deleteTable: ['............', '.XXXXXX.....', '.X.X..X.....', '.XXXXXX.....', '.X.X..X.....', '.X.X..X.....', '.XXXXXX.....', '.......X..X.', '........XX..', '........XX..', '.......X..X.', '............'],
  undo: ['............', '............', '....X.......', '...XX.......', '..XXXXXXX...', '...XX....X..', '....X....X..', '.........X..', '.........X..', '......XXX...', '............', '............'],
  pin: ['............', '...XXXXXX...', '...XFFFFX...', '....XFFX....', '....XFFX....', '..XXXFFXXX..', '..XFFFFFFX..', '..XXXXXXXX..', '.....XX.....', '.....XX.....', '.....XX.....', '............'],
  print: ['............', '...XXXXXX...', '...X....X...', '...X....X...', '.XXXXXXXXXX.', '.X........X.', '.X.XXXXXX.X.', '.X.X....X.X.', '.XXX....XXX.', '...X....X...', '...XXXXXX...', '............'],
  photo: ['............', '.XXXXXXXXXX.', '.X........X.', '.X.XX.....X.', '.X.XX.....X.', '.X.....X..X.', '.X....XXX.X.', '.X.X.XXXXXX.', '.XXXXXXXXXX.', '.XXXXXXXXXX.', '............', '............'],
  camera: ['............', '............', '...XXXXXX...', '.XXXXXXXXXX.', '.X........X.', '.X...XX...X.', '.X..X..X..X.', '.X..X..X..X.', '.X...XX...X.', '.X........X.', '.XXXXXXXXXX.', '............'],
  download: ['............', '.....XX.....', '.....XX.....', '.....XX.....', '..X..XX..X..', '...X.XX.X...', '....XXXX....', '.....XX.....', '.X........X.', '.X........X.', '.XXXXXXXXXX.', '............'],
  redo: ['............', '............', '.......X....', '.......XX...', '...XXXXXXX..', '..X....XX...', '..X....X....', '..X.........', '..X.........', '...XXX......', '............', '............'],
}

export type PixelName = keyof typeof PX

export function PixelIcon({ name, fill = false, className, style }: { name: PixelName; fill?: boolean; className: string; style?: CSSProperties }) {
  let d = ''
  PX[name].forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === 'X' || (fill && ch === 'F')) d += `M${x * 2} ${y * 2}h2v2h-2z`
    }),
  )
  return (
    <svg viewBox="0 0 24 24" shapeRendering="crispEdges" className={`px ${className}`} style={style} aria-hidden>
      <path d={d} fill="currentColor" />
    </svg>
  )
}

// Hand-placed bitmaps, like Explorer's: a page, and a folder shut or open. K is the outline, W the paper, C the
// note's color and L a lighter one.
const BITMAPS = {
  doc: ['...KKKKKKKK.....', '...KWWWWWWKK....', '...KWWWWWWKWK...', '...KWWWWWWKKKK..', '...KWCCCCWWWWK..', '...KWWWWWWWWWK..',
    '...KWCCCCCCCWK..', '...KWWWWWWWWWK..', '...KWCCCCCCCWK..', '...KWWWWWWWWWK..', '...KWCCCCCWWWK..', '...KWWWWWWWWWK..',
    '...KWWWWWWWWWK..', '...KKKKKKKKKKK..'],
  shut: ['................', '................', '.KKKKK..........', 'KLLLLLK.........', 'KLCCCCLKKKKKKKK.', 'KLLLLLLLLLLLLLCK',
    'KLCCCCCCCCCCCCCK', 'KLCCCCCCCCCCCCCK', 'KLCCCCCCCCCCCCCK', 'KLCCCCCCCCCCCCCK', 'KLCCCCCCCCCCCCCK', 'KLCCCCCCCCCCCCCK',
    'KCCCCCCCCCCCCCCK', 'KKKKKKKKKKKKKKKK'],
  open: ['................', '................', '.KKKKK..........', 'KLLLLLK.........', 'KLCCCCLKKKKKKK..', 'KLCCCCCCCCCCCK..',
    'KLCKKKKKKKKKKKKK', 'KLKLLLLLLLLLLLLK', 'KLKLCCCCCCCCCCK.', 'KKLCCCCCCCCCCCK.', 'KKLCCCCCCCCCCK..', 'KLCCCCCCCCCCCCK.',
    'KCCCCCCCCCCCCK..', 'KKKKKKKKKKKKKK..'],
}

function Bitmap({ rows, colors, className, kind }: { rows: string[]; colors: Record<string, string>; className?: string; kind?: string }) {
  const squares: Record<string, string> = {}
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch !== '.') squares[ch] = `${squares[ch] ?? ''}M${x} ${y}h1v1h-1z`
    }),
  )
  return (
    <svg viewBox={`0 ${(rows.length - 16) / 2} 16 16`} shapeRendering="crispEdges" className={`px ${className ?? ''}`} aria-hidden data-note-bitmap={kind}>
      {Object.entries(squares).map(([ch, d]) => (
        <path key={ch} d={d} style={{ fill: colors[ch] }} />
      ))}
    </svg>
  )
}

function PageOrFolder({ kind, color }: { kind: 'doc' | 'shut' | 'open'; color: string }) {
  return (
    <Bitmap
      rows={BITMAPS[kind]}
      colors={{ K: '#0a0a0a', W: 'var(--paper)', C: color, L: `color-mix(in srgb, ${color} 45%, #fff)` }}
      kind={kind}
    />
  )
}

// The page for a note with no notes in it, and the folder shut or open for one with, in the note's color.
export function NoteBitmap({ id }: { id: string }) {
  return <PageOrFolder kind={notesIn(id).length === 0 ? 'doc' : isCollapsed(id) ? 'shut' : 'open'} color={noteTheme(id).color} />
}

// The tree's own page, in the first theme color.
export const TreeBitmap = () => <PageOrFolder kind="doc" color={THEMES[0].color} />

// Pinstripes either side of a title bar's icon and title.
export function TitleStripes({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  if (useContext(Look) !== 'retro') return children
  return (
    <>
      <span data-stripes aria-hidden />
      {icon}
      {children}
      <span data-stripes aria-hidden />
    </>
  )
}
