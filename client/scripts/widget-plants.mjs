import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SPECIES, tickSvg } from '../src/organic/plants.ts'

const SEASONS = ['sprout', 'grow', 'bloom', 'autumn']
const OUT = resolve(import.meta.dirname, '../../tauri/gen/android/app/src/main/res/drawable')

const f = (v) => String(Math.round(v * 100) / 100)
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
const toHex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
const parseAttrs = (raw) => Object.fromEntries([...raw.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))

// Separates a color into the note-tinted underlay and the element's own color over it at (1 - p) alpha.
function splitColor(black, white, opacity) {
  if (!black || black === 'none') return {}
  if (black === white) return { base: { color: black, alpha: opacity } }
  const b = hex(black)
  const w = hex(white)
  const p = b.map((v, i) => (w[i] - v) / 255)
  const avg = (p[0] + p[1] + p[2]) / 3
  const o = toHex(b.map((v, i) => (p[i] < 1 ? v / (1 - p[i]) : 0)))
  const baseAlpha = f((opacity ? +opacity : 1) * (1 - avg))
  return {
    note: { color: '#ffffff', alpha: opacity },
    base: avg < 0.99 ? { color: o, alpha: baseAlpha } : null,
  }
}

function shapePath(tag, a) {
  if (tag === 'path') return a.d
  if (tag === 'circle') {
    const cx = +(a.cx || 0), cy = +(a.cy || 0), r = +a.r
    return `M${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)}Z`
  }
  if (tag === 'ellipse') {
    const cx = +(a.cx || 0), cy = +(a.cy || 0), rx = +a.rx, ry = +a.ry
    return `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`
  }
  if (tag === 'rect') {
    const x = +(a.x || 0), y = +(a.y || 0), w = +a.width, h = +a.height
    return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`
  }
  throw new Error(`unsupported tag: ${tag}`)
}

function wrapGroups(tf, lines, depth) {
  if (!lines.length || !tf) return lines
  const fns = [...tf.matchAll(/(\w+)\(([^)]+)\)/g)]
  let out = lines
  for (let i = fns.length - 1; i >= 0; i--) {
    const [, name, raw] = fns[i]
    const n = raw.trim().split(/[\s,]+/)
    const attrs =
      name === 'translate'
        ? `android:translateX="${n[0]}" android:translateY="${n[1] ?? '0'}"`
        : name === 'rotate'
          ? `android:rotation="${n[0]}"`
          : name === 'scale'
            ? `android:scaleX="${n[0]}" android:scaleY="${n[1] ?? n[0]}"`
            : (() => {
                throw new Error(`unsupported transform: ${name}`)
              })()
    const pad = '    '.repeat(depth + i)
    out = [`${pad}<group ${attrs}>`, ...out, `${pad}</group>`]
  }
  return out
}

function pathLine(d, fill, stroke, a, depth) {
  if (!fill && !stroke) return []
  const parts = [`android:pathData="${d}"`]
  if (fill) {
    parts.push(`android:fillColor="${fill.color}"`)
    if (fill.alpha && +fill.alpha < 1) parts.push(`android:fillAlpha="${fill.alpha}"`)
  }
  if (stroke) {
    parts.push(`android:strokeColor="${stroke.color}"`)
    if (a['stroke-width']) parts.push(`android:strokeWidth="${a['stroke-width']}"`)
    if (a['stroke-linecap']) parts.push(`android:strokeLineCap="${a['stroke-linecap']}"`)
    if (a['stroke-linejoin']) parts.push(`android:strokeLineJoin="${a['stroke-linejoin']}"`)
    if (stroke.alpha && +stroke.alpha < 1) parts.push(`android:strokeAlpha="${stroke.alpha}"`)
  }
  return [`${'    '.repeat(depth)}<path ${parts.join(' ')} />`]
}

function convert(blackSvg, whiteSvg) {
  const tok = (s) => [...s.slice(s.indexOf('>') + 1, s.lastIndexOf('<')).matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)]
  const bt = tok(blackSvg), wt = tok(whiteSvg)
  if (bt.length !== wt.length) throw new Error('mismatched SVG structure')

  let i = 0
  function walk(depth) {
    const base = [], note = []
    while (i < bt.length) {
      const [, close, tag, braw] = bt[i]
      const [, , , wraw] = wt[i]
      i++
      if (close) break
      const ba = parseAttrs(braw), wa = parseAttrs(wraw)
      const extra = ba.transform ? [...ba.transform.matchAll(/\w+\(/g)].length : 0
      if (tag === 'g') {
        const child = walk(depth + extra)
        base.push(...wrapGroups(ba.transform, child.base, depth))
        note.push(...wrapGroups(ba.transform, child.note, depth))
      } else {
        const d = shapePath(tag, ba)
        const fill = splitColor(ba.fill, wa.fill, ba.opacity)
        const stroke = splitColor(ba.stroke, wa.stroke, ba.opacity)
        base.push(...wrapGroups(ba.transform, pathLine(d, fill.base, stroke.base, ba, depth + extra), depth))
        note.push(...wrapGroups(ba.transform, pathLine(d, fill.note, stroke.note, ba, depth + extra), depth))
      }
    }
    return { base, note }
  }

  return walk(1)
}

const vectorXml = (lines) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="34dp"\n    android:height="34dp"\n    android:viewportWidth="24"\n    android:viewportHeight="24"${lines.length ? `>\n${lines.join('\n')}\n</vector>\n` : ' />\n'}`

mkdirSync(OUT, { recursive: true })
for (const sp of SPECIES) {
  for (const se of SEASONS) {
    const { base, note } = convert(tickSvg(sp, se, '#000000'), tickSvg(sp, se, '#ffffff'))
    writeFileSync(resolve(OUT, `plant_${sp}_${se}.xml`), vectorXml(base))
    writeFileSync(resolve(OUT, `plant_${sp}_${se}_note.xml`), vectorXml(note))
  }
}
