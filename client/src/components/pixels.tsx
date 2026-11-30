import { useContext, type CSSProperties } from 'react'
import { children as notesIn, isCollapsed } from '../sync/tree'
import { Look } from './look'
import { noteTheme, THEMES } from './themes'

const rasters = new Map<string, string>()

// One square per CSS pixel, so an icon is as sharp as the text beside it: a 1995 toolbar's 16 pixels on a
// desktop, and the 24 of its large icons on a phone, which draws them at 24.
const GRID = matchMedia('(pointer: coarse)').matches ? 24 : 16

function raster(d: string, fill: boolean) {
  const key = `${fill}${d}`
  if (!rasters.has(key)) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = GRID
    const g = canvas.getContext('2d', { willReadFrequently: true })!
    g.scale(GRID / 24, GRID / 24)
    g.lineWidth = GRID === 24 ? 1.5 : 1.7
    g.lineCap = g.lineJoin = 'round'
    const path = new Path2D(d)
    if (fill) g.fill(path)
    g.stroke(path)
    const alpha = g.getImageData(0, 0, GRID, GRID).data
    let squares = ''
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (alpha[(y * GRID + x) * 4 + 3] > 100) squares += `M${x} ${y}h1v1h-1z`
    rasters.set(key, squares)
  }
  return rasters.get(key)!
}

export function PixelIcon({ d, fill = false, className, style }: { d: string; fill?: boolean; className: string; style?: CSSProperties }) {
  return (
    <svg viewBox={`0 0 ${GRID} ${GRID}`} shapeRendering="crispEdges" className={`px ${className}`} style={style} aria-hidden>
      <path d={raster(d, fill)} fill="currentColor" />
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
  more: ['.KK....KK....KK.', '.KK....KK....KK.'],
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

export const MoreBitmap = ({ className }: { className: string }) => (
  <Bitmap rows={BITMAPS.more} colors={{ K: 'currentColor' }} className={className} />
)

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
