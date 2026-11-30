// Seeded noise: a key always draws the same wobble, so a border never changes between renders. Paths are in the
// element's own pixels, as filled ribbons and blobs rather than strokes, so a pen's pressure shows.

export const hashStr = (s: string) => {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
export function rng(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export type Rng = () => number
export interface Point {
  x: number
  y: number
}
interface Edge extends Point {
  nx: number
  ny: number
}

// Smooth noise that wraps around, so a closed outline meets itself.
function loopNoise(r: Rng, n: number) {
  const v = Array.from({ length: n }, () => r() * 2 - 1)
  return (t: number) => {
    const x = (((t % 1) + 1) % 1) * n
    const i = Math.floor(x)
    const f = x - i
    const s = f * f * (3 - 2 * f)
    return v[i] + (v[(i + 1) % n] - v[i]) * s
  }
}
export const fx1 = (v: number) => Math.round(v * 10) / 10
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function spline(p: Point[], closed: boolean, start = 'M') {
  const n = p.length
  let d = `${start}${fx1(p[0].x)} ${fx1(p[0].y)}`
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = closed ? p[(i - 1 + n) % n] : p[Math.max(i - 1, 0)]
    const b = p[i]
    const c = p[(i + 1) % n]
    const e = closed ? p[(i + 2) % n] : p[Math.min(i + 2, n - 1)]
    d += `C${fx1(b.x + (c.x - a.x) / 6)} ${fx1(b.y + (c.y - a.y) / 6)} ${fx1(c.x - (e.x - b.x) / 6)} ${fx1(c.y - (e.y - b.y) / 6)} ${fx1(c.x)} ${fx1(c.y)}`
  }
  return closed ? d + 'Z' : d
}

// Points around a rounded rectangle, each with the direction pointing out of it.
function around(w: number, h: number, r: number, step: number) {
  const pts: Edge[] = []
  const edge = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step))
    for (let i = 0; i < n; i++) pts.push({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, nx, ny })
  }
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i < 3; i++) {
      const a = a0 + (i * Math.PI) / 6
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) })
    }
  }
  edge(r, 0, w - r, 0, 0, -1)
  corner(w - r, r, -Math.PI / 2)
  edge(w, r, w, h - r, 1, 0)
  corner(w - r, h - r, 0)
  edge(w - r, h, r, h, 0, 1)
  corner(r, h - r, Math.PI / 2)
  edge(0, h - r, 0, r, -1, 0)
  corner(r, r, Math.PI)
  return pts
}

// A pen stroke along a centerline: thicker and thinner by turns, tapering at both ends.
function ribbon(c: Point[], width: number, r: Rng) {
  const thick = loopNoise(r, 7)
  const L: Point[] = []
  const R: Point[] = []
  const n = c.length
  for (let i = 0; i < n; i++) {
    const a = c[Math.max(i - 1, 0)]
    const b = c[Math.min(i + 1, n - 1)]
    let tx = b.x - a.x
    let ty = b.y - a.y
    const l = Math.hypot(tx, ty) || 1
    tx /= l
    ty /= l
    const taper = Math.min(1, 0.3 + (Math.min(i, n - 1 - i) / 6) * 0.7)
    const w = (width * (0.72 + 0.56 * (thick(i / n) * 0.5 + 0.5)) * taper) / 2
    L.push({ x: c[i].x - ty * w, y: c[i].y + tx * w })
    R.push({ x: c[i].x + ty * w, y: c[i].y - tx * w })
  }
  return spline(L, false) + spline(R.reverse(), false, 'L') + 'Z'
}

// One pen stroke around a box, overlapping itself a little where it ends.
export function ringPath(w: number, h: number, key: string, { amp, r = 10, width = 1.9 }: { amp: number; r?: number; width?: number }) {
  const rnd = rng(hashStr(key))
  const big = loopNoise(rnd, 4 + Math.round((w + h) / 140))
  const fine = loopNoise(rnd, 9 + Math.round((w + h) / 28))
  const base = around(w, h, Math.min(r, h / 2, w / 2), 7)
  const N = base.length
  const lap = 0.03 + rnd() * 0.06
  const drift = (rnd() * 2 - 1) * amp * 1.3
  const start = Math.floor(rnd() * N)
  const total = Math.round(N * (1 + lap))
  const c: Point[] = []
  for (let i = 0; i <= total; i++) {
    const p = base[(start + i) % N]
    const t = (start + i) / N
    const d = amp * (big(t) + 0.3 * fine(t)) + (drift * i) / total
    c.push({ x: p.x + p.nx * d, y: p.y + p.ny * d })
  }
  return ribbon(c, width, rnd)
}

// A filled wobbly box.
export function blobPath(w: number, h: number, key: string, { amp, r = 12, out = 0 }: { amp: number; r?: number; out?: number }) {
  const rnd = rng(hashStr(key + 'blob'))
  const big = loopNoise(rnd, 4 + Math.round((w + h) / 140))
  return spline(
    around(w + out * 2, h + out * 2, Math.min(r, h / 2), 9).map((p, i, all) => {
      const d = amp * 1.1 * big(i / all.length)
      return { x: p.x - out + p.nx * d, y: p.y - out + p.ny * d }
    }),
    true,
  )
}

export function lineCenter(len: number, key: string, amp: number) {
  const rnd = rng(hashStr(key + 'line'))
  const wave = loopNoise(rnd, 3 + Math.round(len / 90))
  const slope = (rnd() * 2 - 1) * amp
  const c: Point[] = []
  for (let x = -3; x <= len + 3; x += 8) c.push({ x, y: amp * wave((x / len) * 0.93) + (slope * x) / len })
  return { c, rnd }
}
export function linePath(len: number, key: string, { amp, width = 1.8 }: { amp: number; width?: number }) {
  const { c, rnd } = lineCenter(len, key, amp)
  return ribbon(c, width, rnd)
}

// A tick on a 24-unit grid, a little different for each key.
export function tickPath(key: string) {
  const r = rng(hashStr(key + 'tick'))
  const j = () => (r() * 2 - 1) * 1.2
  return spline([{ x: 4 + j(), y: 12 + j() }, { x: 7.5, y: 15 + j() }, { x: 10 + j() / 2, y: 18.5 }, { x: 15 + j(), y: 10 + j() }, { x: 21, y: 3 }], false)
}

// ---- Leaves. An ink outline with side veins, its fill set a hair off the line like a quick marker sketch, and
// the note's color showing as a variegated middle that fades as the leaf turns in autumn.
export type Leaf = { d: string; len: number; wid: number }
export function leafShape(kind: 'oval' | 'heart' | 'maple' | 'round', len: number, wid: number, r: Rng): Leaf {
  const nU = loopNoise(r, 5)
  const nL = loopNoise(r, 5)
  const up: Point[] = []
  const lo: Point[] = []
  for (let i = 0; i <= 10; i++) {
    const u = i / 10
    const s = Math.sin(Math.PI * u)
    const prof =
      kind === 'heart'
        ? Math.pow(s, 0.7) * (1.25 - 0.6 * u)
        : kind === 'maple'
          ? s * (1 + 0.3 * Math.sin(u * Math.PI * 6))
          : kind === 'round'
            ? Math.sqrt(s)
            : s
    up.push({ x: u * len, y: -wid * prof * (1 + 0.1 * nU(u)) })
    lo.push({ x: u * len, y: wid * prof * (1 + 0.1 * nL(u)) })
  }
  return { d: spline(up, false) + spline(lo.reverse(), false, 'L') + 'Z', len, wid }
}

// `ink` and `note` are CSS colors, which are variables inside the page and plain colors in an image.
export function leafG(sh: Leaf, x: number, y: number, deg: number, sc: number, color: string, fade = 0, ink = 'var(--ink)', note = 'var(--note)') {
  const w = (v: number) => (v / sc).toFixed(2)
  const keep = Math.round(100 * (1 - clamp01(fade)))
  const inner =
    keep > 0
      ? `<path d="${sh.d}" transform="translate(${fx1(sh.len * 0.16)} 0) scale(.64 .44)" style="fill:color-mix(in oklab, ${note} ${Math.round(keep * 0.72)}%, ${color})"/>`
      : ''
  let veins = ''
  if (sh.len >= 8) {
    veins = `M1 0L${fx1(sh.len * 0.84)} 0`
    if (sh.len >= 10)
      for (const u of [0.3, 0.55])
        veins += `M${fx1(sh.len * u)} 0l${fx1(sh.len * 0.17)} ${fx1(-sh.wid * 0.58)}M${fx1(sh.len * u)} 0l${fx1(sh.len * 0.17)} ${fx1(sh.wid * 0.58)}`
    veins = `<path d="${veins}" fill="none" style="stroke:${ink}" stroke-width="${w(0.5)}" stroke-linecap="round" opacity="0.6"/>`
  }
  return `<g transform="translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)}) scale(${sc.toFixed(2)})"><path d="${sh.d}" fill="${color}" transform="translate(.6 .8)"/>${inner}<path d="${sh.d}" fill="none" style="stroke:${ink}" stroke-width="${w(0.8)}"/>${veins}</g>`
}

export const LEAF_GREEN = '#5fa745'
export const LINE_LEAF = leafShape('oval', 12, 4.4, rng(11))
export const LINE_LEAF2 = leafShape('oval', 10, 3.8, rng(13))
export const SMALL_LEAF = leafShape('oval', 9, 3.4, rng(12))
export const TICK_LEAF = leafShape('oval', 11, 4.2, rng(14))
