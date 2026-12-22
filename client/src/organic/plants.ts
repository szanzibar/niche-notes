import { fx1, hashStr, loopNoise, rng, spline, type Point, type Rng } from './noise.ts'

export type Species = 'pea' | 'redwood' | 'glory' | 'bamboo' | 'pumpkin' | 'hollyhock'
export const SPECIES: Species[] = ['pea', 'redwood', 'glory', 'bamboo', 'pumpkin', 'hollyhock']
export const VINES = new Set<Species>(['pea', 'glory', 'pumpkin'])
export type Season = 'sprout' | 'grow' | 'bloom' | 'autumn'
export const seasonOf = (step: number): Season => (step < 15 ? 'sprout' : step < 45 ? 'grow' : step < 80 ? 'bloom' : 'autumn')

const INK = '#27231f'
const GREENS = ['#4f9a3a', '#5fae45', '#3f8a3a', '#72b84f']
const BAMBOO = ['#6fbf4a', '#5fae45', '#82c85a', '#4f9a3a']

type Pal = { note: string; light: string; deep: string }
type LeafKind = 'oval' | 'heart' | 'maple' | 'lobed' | 'round'
type Leaf = { d: string; len: number; wid: number }

const f2 = (v: number) => Math.round(v * 100) / 100
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const clamp01 = (v: number) => clamp(v, 0, 1)
const easeOut = (u: number) => 1 - (1 - u) * (1 - u)
const pick = <T,>(a: T[], i: number) => a[((i % a.length) + a.length) % a.length]
const choose = <T,>(t: number, a: T[]) => a[Math.min(a.length - 1, Math.floor(t * a.length))]

function mixHex(a: string, p: number, b: string) {
  const x = parseInt(a.slice(1), 16)
  const y = parseInt(b.slice(1), 16)
  const q = 1 - p
  const r = Math.round(((x >> 16) & 255) * p + ((y >> 16) & 255) * q)
  const g = Math.round(((x >> 8) & 255) * p + ((y >> 8) & 255) * q)
  const bl = Math.round((x & 255) * p + (y & 255) * q)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)
}

const palOf = (note: string): Pal => ({ note, light: mixHex(note, 0.62, '#ffffff'), deep: mixHex(note, 0.8, INK) })

function pw(x: number, pts: [number, number][]) {
  if (x <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return pts[pts.length - 1][1]
}

// Three incommensurate sines normalized to 0..1 so clusters and gaps wander without repeating.
function wave(r: Rng, len: number) {
  const f0 = (2 * Math.PI) / (len * 1 * (0.7 + 0.6 * r()))
  const p0 = r() * Math.PI * 2
  const f1 = (2 * Math.PI) / (len * 2.6 * (0.7 + 0.6 * r()))
  const p1 = r() * Math.PI * 2
  const f2 = (2 * Math.PI) / (len * 6.1 * (0.7 + 0.6 * r()))
  const p2 = r() * Math.PI * 2
  return (x: number) => 0.5 + (Math.sin(x * f0 + p0) + 0.7 * Math.sin(x * f1 + p1) + 0.5 * Math.sin(x * f2 + p2)) / 4.4
}

function leafShape(kind: LeafKind, len: number, wid: number, r: Rng): Leaf {
  if (kind === 'oval' || kind === 'heart') {
    const c1 = kind === 'heart' ? 1.66 : 1.33
    const c2 = kind === 'heart' ? 1.04 : 1.33
    const x1 = fx1(len * (kind === 'heart' ? 0.14 : 0.31))
    const x2 = fx1(len * (kind === 'heart' ? 0.62 : 0.69))
    const u1 = wid * c1 * (1 + 0.14 * (r() * 2 - 1))
    const u2 = wid * c2 * (1 + 0.14 * (r() * 2 - 1))
    const l1 = wid * c1 * (1 + 0.14 * (r() * 2 - 1))
    const l2 = wid * c2 * (1 + 0.14 * (r() * 2 - 1))
    return { d: `M0 0C${x1} ${fx1(-u1)} ${x2} ${fx1(-u2)} ${fx1(len)} 0C${x2} ${fx1(l2)} ${x1} ${fx1(l1)} 0 0Z`, len, wid }
  }
  if (kind === 'lobed') {
    // Five shallow lobes around a notch where the stalk joins.
    const pts: Point[] = [{ x: 0, y: 0 }]
    for (let k = -9; k <= 9; k++) {
      const a = (k * 18 * Math.PI) / 180
      const rad = (1 + 0.1 * Math.cos(5 * a)) * (1 + 0.04 * (r() * 2 - 1))
      pts.push({ x: len * (0.45 + 0.5 * rad * Math.cos(a)), y: wid * rad * Math.sin(a) })
    }
    return { d: spline(pts, true), len, wid }
  }
  const nU = loopNoise(r, 5)
  const nL = loopNoise(r, 5)
  const up: Point[] = []
  const lo: Point[] = []
  for (let i = 0; i <= 10; i++) {
    const u = i / 10
    const s = Math.sin(Math.PI * u)
    const prof = kind === 'maple' ? s * (1 + 0.3 * Math.sin(u * Math.PI * 6)) : Math.sqrt(s)
    up.push({ x: u * len, y: -wid * prof * (1 + 0.1 * nU(u)) })
    lo.push({ x: u * len, y: wid * prof * (1 + 0.1 * nL(u)) })
  }
  return { d: spline(up, false) + spline(lo.reverse(), false, 'L') + 'Z', len, wid }
}

function leafG(sh: Leaf, x: number, y: number, deg: number, sc: number, color: string, note: string) {
  const w = (v: number) => f2(v / sc)
  const inner = `<path d="${sh.d}" transform="translate(${fx1(sh.len * 0.16)} 0) scale(.64 .44)" fill="${mixHex(note, 0.58, color)}"/>`
  let veins = ''
  if (sh.len >= 8) {
    veins = `M1 0L${fx1(sh.len * 0.84)} 0`
    if (sh.len >= 10 && sh.wid >= 3.8)
      for (const u of [0.3, 0.55])
        veins += `M${fx1(sh.len * u)} 0l${fx1(sh.len * 0.17)} ${fx1(-sh.wid * 0.58)}M${fx1(sh.len * u)} 0l${fx1(sh.len * 0.17)} ${fx1(sh.wid * 0.58)}`
    veins = `<path d="${veins}" fill="none" stroke="${INK}" stroke-width="${w(0.5)}" stroke-linecap="round" opacity=".6"/>`
  }
  const tf =
    sc === 1
      ? `translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)})`
      : `translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)}) scale(${f2(sc)})`
  return `<g transform="${tf}"><path d="${sh.d}" fill="${color}" transform="translate(.6 .8)"/>${inner}<path d="${sh.d}" fill="none" stroke="${INK}" stroke-width="${w(0.8)}"/>${veins}</g>`
}

const leaf = (kind: LeafKind, len: number, wid: number, x: number, y: number, deg: number, color: string, note: string, r: Rng, sc = 1) =>
  sc > 0 ? leafG(leafShape(kind, len, wid, r), x, y, deg, sc, color, note) : ''

const line = (pts: Point[], c: string, w: number) => {
  const d = spline(pts, false)
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${f2(w + 1.3)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${f2(w)}" stroke-linecap="round" stroke-linejoin="round"/>`
}

const tendril = (x: number, y: number, dir: number, s: number) => {
  const pts: Point[] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    const a = t * Math.PI * 3.4
    const rad = (3.2 * (1 - t) + 0.5) * s
    pts.push({ x: x + dir * (4 * s + Math.cos(a) * rad - rad), y: y - 2 * s - Math.sin(a) * rad })
  }
  return `<path d="${spline(pts, false)}" fill="none" stroke="#5f9e3f" stroke-width=".9" stroke-linecap="round"/>`
}

// A tendril `len` long that reaches out from its base and winds up by `turn` radians: 2 barely bends, 10 is a tight coil.
const curl = (x: number, y: number, dir: number, len: number, turn: number, c: string) => {
  const pts: Point[] = [{ x, y }]
  for (let i = 1; i <= 16; i++) {
    const a = 0.6 + turn * (i / 16) ** 2
    x += (dir * Math.cos(a) * len) / 16
    y -= (Math.sin(a) * len) / 16
    pts.push({ x, y })
  }
  return `<path d="${spline(pts, false)}" fill="none" stroke="${c}" stroke-width=".9" stroke-linecap="round"/>`
}

const wrapSvg = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fx1(w)} ${fx1(h)}" width="${fx1(w)}" height="${fx1(h)}">${body}</svg>`

const autStep = (r: number) => 80 + Math.floor(20 * r)
// Golden-ratio stride keeps neighbors turning at different steps while preventing multi-step lulls on short vines.
const autFade = (step: number, i: number, r: number) =>
  step < 80 ? 0 : step >= 99 ? 1 : clamp01((step - (79 + 19 * ((i * 0.61803398875 + r * 0.04) % 1))) / 2)

const pointedBud = (x: number, y: number, deg: number, fill: string, sc = 1) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)}) scale(${f2(sc)})"><path d="M0 0C-2 -0.6 -2.2 -3.1 0 -5.8C2.2 -3.1 2 -0.6 0 0Z" fill="${fill}" stroke="${INK}" stroke-width=".65" stroke-linejoin="round"/><path d="M0 .7L-2.3 -1.9L-.7 -.8L0 -2.3L.7 -.8L2.3 -1.9Z" fill="#5fae45" stroke="${INK}" stroke-width=".55" stroke-linejoin="round"/></g>`

const blossom = (x: number, y: number, c: string, sc = 1, deg = 0) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)}) scale(${f2(sc)})"><path d="M-3.4 .8C-5.4 .6 -6.6 -.8 -6.2 -2.4C-5.9 -3.9 -4.7 -4.7 -3.8 -4.5C-3.2 -5.8 -1.8 -6.2 -1 -5.6C-.4 -6.4 .4 -6.4 1 -5.6C1.8 -6.2 3.2 -5.8 3.8 -4.5C4.7 -4.7 5.9 -3.9 6.2 -2.4C6.6 -.8 5.4 .6 3.4 .8Q0 1.4 -3.4 .8Z" fill="${c}" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/><path d="M0 .6L-3.6 -2.8M0 .6L-1.8 -4.2M0 .6L0 -4.5M0 .6L1.8 -4.2M0 .6L3.6 -2.8" fill="none" stroke="${mixHex(c, 0.5, INK)}" stroke-width=".4" stroke-linecap="round" opacity=".45"/><path d="M-.4 .6C-2.4 .4 -4.6 1.4 -5.2 3.1C-4.1 3.9 -1.9 3.1 -.3 1.7ZM.4 .6C2.4 .4 4.6 1.4 5.2 3.1C4.1 3.9 1.9 3.1 .3 1.7Z" fill="${mixHex(c, 0.78, INK)}" stroke="${INK}" stroke-width=".7" stroke-linejoin="round"/><path d="M-1.1 .8Q0 2.2 1.1 .8Q0 .2 -1.1 .8Z" fill="${mixHex(c, 0.45, '#ffffff')}" stroke="${INK}" stroke-width=".45"/><path d="M0 4.5L-2.3 2.1L-.8 2.8L0 1.6L.8 2.8L2.3 2.1Z" fill="#5fae45" stroke="${INK}" stroke-width=".55" stroke-linejoin="round"/></g>`

const pod = (x: number, y: number, deg: number, s = 1) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)}) scale(${f2(s)})"><path d="M0 0C3 -2.6 9 -2.6 12 0C9 2.4 3 2.4 0 0Z" fill="#b9ad5c" stroke="${INK}" stroke-width=".8"/><circle cx="4" cy="0" r=".9" fill="#8f8640"/><circle cx="6.6" cy="0" r=".9" fill="#8f8640"/><circle cx="9" cy="0" r=".8" fill="#8f8640"/></g>`

const glory = (x: number, y: number, s: number, c: string) => {
  let rays = ''
  for (let k = 0; k < 5; k++) {
    const a = (k * 72 - 90) * (Math.PI / 180)
    rays += `M0 0L${f2(Math.cos(a) * 5.2)} ${f2(Math.sin(a) * 5.2)}`
  }
  return `<g transform="translate(${fx1(x)} ${fx1(y)}) scale(${f2(s)})"><circle r="5.8" fill="${c}" stroke="${INK}" stroke-width=".85"/><path d="${rays}" fill="none" stroke="#dfe6ff" stroke-width="1" stroke-linecap="round"/><circle r="1.8" fill="#fff6d0" stroke="${INK}" stroke-width=".5"/></g>`
}

const gloryBud = (x: number, y: number, deg: number, c: string) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)})"><path d="M0 0C1.6 -1.6 4.4 -1.8 6.4 -0.4C4.4 1.2 1.6 1.4 0 0Z" fill="${c}" stroke="${INK}" stroke-width=".7" stroke-linejoin="round"/><path d="M1.6 -0.9L4.8 0.3" fill="none" stroke="${INK}" stroke-width=".4"/><path d="M-.4 0L2.2 -1.6L1.2 -.4L2.4 0L1.2 .4L2.2 1.6Z" fill="#5fae45" stroke="${INK}" stroke-width=".5" stroke-linejoin="round"/></g>`

const capsule = (x: number, y: number) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)})"><path d="M0 2C-2.2 1.8 -2.5 -.4 0 -3.2C2.5 -.4 2.2 1.8 0 2Z" fill="#c7a96a" stroke="${INK}" stroke-width=".7" stroke-linejoin="round"/><path d="M0 2.5L-2.5 .4L-.8 1.3L0 .1L.8 1.3L2.5 .4Z" fill="#8a7a3a" stroke="${INK}" stroke-width=".55" stroke-linejoin="round"/></g>`

const star = (x: number, y: number, s: number, centerC: string) => {
  const pts: string[] = []
  for (let k = 0; k < 10; k++) {
    const a = (k * 36 - 90) * (Math.PI / 180)
    const rad = k % 2 ? 2.4 : 5.4
    pts.push(`${f2(Math.cos(a) * rad)} ${f2(Math.sin(a) * rad)}`)
  }
  return `<g transform="translate(${fx1(x)} ${fx1(y)}) scale(${f2(s)})"><path d="M${pts.join('L')}Z" fill="#ffb627" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/><circle r="1.5" fill="${centerC}" stroke="${INK}" stroke-width=".4"/></g>`
}

const pumpkinFruit = (x: number, y: number, s: number, c: string, note: string) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)}) scale(${f2(s)})"><ellipse cx="-2.6" cy="0" rx="3.4" ry="3.9" fill="${c}" stroke="${INK}" stroke-width=".7"/><ellipse cx="2.6" cy="0" rx="3.4" ry="3.9" fill="${c}" stroke="${INK}" stroke-width=".7"/><ellipse cx="0" cy="0" rx="3.2" ry="4.1" fill="${c}" stroke="${INK}" stroke-width=".7"/><g fill="${mixHex(note, 0.58, c)}"><ellipse cx="0" cy=".2" rx="1.7" ry="2.8"/><ellipse cx="-4.1" cy="0" rx=".9" ry="2.1"/><ellipse cx="4.1" cy="0" rx=".9" ry="2.1"/></g><path d="M0 -4C0.2 -5.6 1.4 -6.4 2.4 -6.2" fill="none" stroke="#6b5a2a" stroke-width="1.4" stroke-linecap="round"/></g>`

// A shoot leaf's green, turned to one of `aut` at its own step.
const turning = (r: Rng, step: number, aut: string[]) => {
  const col = r()
  return mixHex(choose(col, aut), clamp01((step - autStep(r())) / 2), choose(col, GREENS))
}

// Grows a young part out of the point it hangs from.
const scaledAt = (x: number, y: number, sc: number, body: string) =>
  sc >= 1 ? body : sc <= 0 ? '' : `<g transform="translate(${fx1(x)} ${fx1(y)}) scale(${f2(sc)}) translate(${fx1(-x)} ${fx1(-y)})">${body}</g>`

// A sweet pea's side shoot: a leaning stem with a pair or two of leaflets, holding on by a forked tendril.
const peaShoot = (x: number, y: number, r: Rng, c: string, note: string, leafCol: () => string) => {
  const h = 9 + 14 * r()
  const lean = (r() - 0.5) * h * 0.9
  const bend = (r() - 0.5) * h * 0.5
  const at = (t: number): Point => ({ x: x + lean * t + bend * Math.sin(Math.PI * t), y: y - h * t })
  const tip = at(1)
  const dir = lean < 0 ? -1 : 1
  let out =
    line([0, 0.25, 0.5, 0.75, 1].map(at), c, 0.8) +
    curl(tip.x, tip.y, dir, 5 + 5 * r(), 3 + 6 * r(), c) +
    curl(tip.x, tip.y, -dir, 3 + 4 * r(), 2 + 5 * r(), c)
  for (const t of h > 15 ? [0.42, 0.78] : [0.6]) {
    const p = at(t)
    for (const deg of [-35, -145]) out += leaf('oval', 6.5 - 2 * t, 2.4 - 0.6 * t, p.x, p.y, deg + (r() - 0.5) * 40, leafCol(), note, r)
  }
  return out
}

// A morning glory's loose tip: it arcs out and nods, feeling for something to wind around, at times twisted with a second.
const gloryShoot = (x: number, y: number, r: Rng, c: string, note: string, leafCol: () => string, bud: string, step: number) => {
  const len = 21 + 13 * r()
  const dir = r() < 0.5 ? 1 : -1
  const a0 = (r() - 0.6) * 0.6
  const nod = 1.6 + 1.2 * r()
  const twisted = r() < 0.3
  const pts: (Point & { a: number })[] = [{ x, y, a: a0 }]
  for (let i = 1; i <= 16; i++) {
    const a = a0 + nod * (i / 16) ** 2.2
    const p = pts[i - 1]
    pts.push({ x: p.x + (dir * Math.sin(a) * len) / 16, y: p.y - (Math.cos(a) * len) / 16, a })
  }
  const strand = (side: number) =>
    line(
      pts.map((p, i) => {
        const off = side * 1.3 * Math.sin((i / 16) * Math.PI * 4)
        return { x: p.x + dir * Math.cos(p.a) * off, y: p.y + Math.sin(p.a) * off }
      }),
      c,
      0.8,
    )
  let out = twisted ? strand(-1) + strand(1) : strand(0)
  for (const [k, i] of [8, 12].entries()) {
    const p = pts[i]
    const along = (Math.atan2(-Math.cos(p.a), dir * Math.sin(p.a)) * 180) / Math.PI
    out += leaf('heart', 5.4 - 1.4 * k, 2.6 - 0.6 * k, p.x, p.y, along + (k % 2 ? 1 : -1) * (50 + 25 * r()), leafCol(), note, r)
  }
  const tip = pts[16]
  if (r() < 0.45 && step < autStep(r())) out += gloryBud(tip.x, tip.y, (Math.atan2(-Math.cos(tip.a), dir * Math.sin(tip.a)) * 180) / Math.PI, bud)
  return out
}

// Shoots that climb from the vine into the title, sparse and clustered.
function reachers(
  seed: string,
  species: Species,
  rWave: (x: number) => number,
  end: number,
  reach: [number, number],
  yAt: (x: number) => number,
  shoot: (x: number, y: number, r: Rng) => string,
  density: number,
) {
  const lo = reach[0]
  const hi = Math.min(end - 8, reach[1])
  if (hi <= lo) return ''
  const slot = 30
  const maxIdx = Math.ceil(hi / slot)
  let out = ''
  for (let i = 0; i <= maxIdx; i++) {
    const sr = rng(hashStr(`${seed}:${species}:reach:${i}`))
    const rx = (i + 0.18 + 0.64 * sr()) * slot
    if (rx >= lo && rx <= hi && sr() < rWave(rx) * rWave(rx) * density)
      out += scaledAt(rx, yAt(rx), clamp01((end - 8 - rx) / 12), shoot(rx, yAt(rx), sr))
  }
  return out
}

// The stem up to its tip at `step`. The seedling climbs from a0 to a14 along it by step 14, then the vine runs to its
// full length by step 80, so the tip only ever extends and everything behind it stays put.
function grownStem(pts: Point[], step: number, a0: number, a14: number) {
  let total = 0
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  let len = pw(step, [[0, a0], [14, a14], [80, total]])
  const out = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    if (d >= len) {
      out.push({ x: a.x + ((b.x - a.x) * len) / d, y: a.y + ((b.y - a.y) * len) / d })
      break
    }
    len -= d
    out.push(b)
  }
  return out
}

// A vine's flowers open oldest first: a wave runs out from the base through bloom, and a node the vine reaches later
// opens a few steps after its buds form. p is the node's place along the full vine, 0 to 1.
const opensAt = (p: number) => Math.max(38 + 34 * p, 17 + 66 * p)

// A leaf perch on a plant, with the direction from base to tip in degrees.
export interface Perch extends Point {
  deg: number
}

const leafSpot = (x: number, y: number, len: number, deg: number, sc: number): Perch => {
  const rad = (deg * Math.PI) / 180
  return { x: x + Math.cos(rad) * len * 0.5 * sc, y: y + Math.sin(rad) * len * 0.5 * sc, deg }
}

function sweetPea(L: number, step: number, reach: [number, number], seed: string, pal: Pal, blooms: Point[], stem: Point[], leaves: Perch[]) {
  const r = rng(hashStr(`${seed}:pea:fields`))
  const gap = wave(r, 60)
  const bloom = wave(r, 90)
  const sway = wave(r, 30)
  const size = wave(r, 110)
  const rWave = wave(r, 110)
  const startOff = r() * 4
  const twY = (x: number) => 15.5 + 3.5 * (1 - ((x - L / 2) / (L / 2 - 5)) ** 2)

  let out = ''
  for (const x of [5, L - 5])
    out += `<path d="M${fx1(x - 1.4)} 30.5L${fx1(x - 1.1)} 14.4Q${fx1(x)} 13.4 ${fx1(x + 1.1)} 14.4L${fx1(x + 1.4)} 30.5Z" fill="#c9a46a" stroke="${INK}" stroke-width=".8"/><path d="M${fx1(x - 1.15)} 17.6L${fx1(x - 1.1)} 14.4Q${fx1(x)} 13.4 ${fx1(x + 1.1)} 14.4L${fx1(x + 1.15)} 17.6Z" fill="${pal.light}" stroke="${INK}" stroke-width=".6"/>`
  const twD = `M5 15.5Q${fx1(L / 2)} 22.5 ${fx1(L - 5)} 15.5`
  out += `<path d="${twD}" fill="none" stroke="${INK}" stroke-width="2.1"/><path d="${twD}" fill="none" stroke="#f3e6c8" stroke-width="1" stroke-dasharray="2.2 1.3"/>`

  const stemC = step < 80 ? '#4f8f3a' : mixHex('#a29a5a', clamp01((step - 79) / 20), '#4f8f3a')
  const yAt = (x: number) => twY(x) + 0.6 + (sway(x) - 0.5) * 2.6
  const full: Point[] = [{ x: 9, y: 31 }, { x: 10, y: 24 }, { x: 13, y: twY(13) + 2.5 }]
  for (let x = 18; x < L - 14; x += 8) full.push({ x, y: yAt(x) })
  full.push({ x: L - 14, y: yAt(L - 14) })
  const st = grownStem(full, step, 4, 22)
  stem.push(...st)
  const tip = st[st.length - 1]
  const end = tip.x
  const bloomEnd = 14 + (L - 28) * (0.06 + 0.94 * (60 / 70))
  const autCols = ['#d9c458', '#c8b04a', '#bfa257', '#a98a4a']
  const shoot = (x: number, y: number, r: Rng) => peaShoot(x, y, r, stemC, pal.note, () => turning(r, step, autCols))
  out += reachers(seed, 'pea', rWave, end, reach, yAt, shoot, 1.0) + line(st, stemC, 1.4)

  const young = Math.sqrt(0.1 + 0.9 * clamp01(step / 8))
  const sr = rng(hashStr(`${seed}:pea:sprout`))
  out +=
    leaf('oval', 6.5, 2.4, 9.5, 27.5, -150, mixHex(autCols[0], autFade(step, 0, sr()), GREENS[0]), pal.note, sr, young) +
    leaf('oval', 6.5, 2.4, 9.7, 26, -35, mixHex(autCols[1], autFade(step, 1, sr()), GREENS[1]), pal.note, sr, young)

  const peaCols = [pal.deep, pal.light, mixHex(pal.note, 0.35, '#ffffff')]
  let fl = ''
  let prevStalk: Point[] = []
  const placed: { x: number; y: number; r: number }[] = []
  let x = 16 + startOff
  for (let i = 0; x < end - 3; i++) {
    const lr = rng(hashStr(`${seed}:pea:leaf:${i}`))
    const rGap = lr()
    const rAng1 = lr()
    const rCol1 = lr()
    const rHas2 = lr()
    const rAng2 = lr()
    const rCol2 = lr()
    const rTend = lr()
    const rTendDir = lr()
    const rTendSc = lr()
    const rFl = lr()
    const rFlDir = lr()
    const rFlCount = lr()
    const rFlH = lr()
    const rAut1 = lr()
    const rAut2 = lr()

    const y = yAt(x)
    const grow = clamp01((end - x - 3) / 8)
    const sc = (0.75 + 0.45 * size(x)) * (0.5 + 0.5 * Math.min(1, (end - x) / 26)) * grow
    const f1 = autFade(step, i * 2, rAut1)
    const f2a = autFade(step, i * 2 + 1, rAut2)
    const deg1 = -125 + (rAng1 - 0.5) * 40
    const deg2 = 30 + (rAng2 - 0.5) * 40
    out += leaf('oval', 7.5, 2.7, x, y, deg1, mixHex(choose(rCol1, autCols), f1, choose(rCol1, GREENS)), pal.note, lr, sc)
    if (sc >= 0.45) leaves.push(leafSpot(x, y, 7.5, deg1, sc))
    if (rHas2 < 0.75) {
      out += leaf('oval', 7.5, 2.7, x, y, deg2, mixHex(choose(rCol2, autCols), f2a, choose(rCol2, GREENS)), pal.note, lr, sc)
      if (sc >= 0.45) leaves.push(leafSpot(x, y, 7.5, deg2, sc))
    }
    if (f1 < 1 && rTend < 0.4) {
      const cr = rng(hashStr(`${seed}:pea:curl:${i}`))
      out += curl(x, y, rTendDir < 0.5 ? 1 : -1, (6 + 7 * rTendSc) * grow, 2 + 8 * cr(), '#5f9e3f')
    }

    const b = bloom(x)
    if (rFl < b * b && x < Math.min(end, bloomEnd) - 8) {
      const fr = rng(hashStr(`${seed}:pea:fl:${i}`))
      const count = 1 + Math.floor(rFlCount * 4)
      const dir = x < 28 ? 1 : x > L - 26 ? -1 : rFlDir < 0.5 ? 1 : -1
      const spacing = 6.8
      const span = (count - 1) * spacing
      const h1 = 5.5 + rFlH * 3.5
      const dx1 = dir * (1.2 + fr() * 2.5)
      const cx = count === 1 ? x + dx1 * 0.55 + dir * 0.8 : x + dir * (1.2 + 0.38 * span)
      const cy = count === 1 ? y - h1 * 0.55 : y - 5.4 - 0.38 * span
      const ex = count === 1 ? x + dx1 : x + dir * (2.2 + 0.88 * span)
      const ey = count === 1 ? y - h1 : y - 5.4 - 0.42 * span
      const pt = (u: number): Point => {
        const m = 1 - u
        return { x: m * m * x + 2 * m * u * cx + u * u * ex, y: m * m * y + 2 * m * u * cy + u * u * ey }
      }
      const stalkPts = [0, 0.2, 0.4, 0.6, 0.8, 1].map(pt)
      const nearStalk = prevStalk.some((p) => stalkPts.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 12))
      if (!nearStalk) {
        const sc0 = 0.8 + 0.35 * fr()
        const hasBud = count >= 3 && fr() < (count === 4 ? 0.75 : 0.45)
        const lens = [0]
        if (count > 1) {
          let prev = pt(0)
          for (let j = 1; j <= 32; j++) {
            const cur = pt(j / 32)
            lens.push(lens[j - 1] + Math.hypot(cur.x - prev.x, cur.y - prev.y))
            prev = cur
          }
        }
        const uAt = (dist: number) => {
          for (let j = 1; j <= 32; j++)
            if (lens[j] >= dist) return (j - 1 + (dist - lens[j - 1]) / (lens[j] - lens[j - 1] || 1)) / 32
          return 1
        }
        const or = rng(hashStr(`${seed}:pea:open:${i}`))
        const nodeOpen = opensAt((x - 16) / (L - 30)) + 4 * or()
        const items: { svg: string; x: number; y: number; r: number; open: boolean }[] = []
        for (let k = 0; k < count; k++) {
          const isBud = hasBud && k === count - 1
          const bSc = sc0 * 0.85 ** k
          const bCol = choose(fr(), peaCols)
          const rDeg = fr()
          const rFruit = fr()
          const rPodAng = fr()
          const rPodSc = fr()
          const at = nodeOpen + 1.6 * k + or()
          const fruitAt = Math.max(autStep(rFruit), at + 6)
          const isPod = !isBud && step >= fruitAt
          const fSc = bSc * (step < at + 2.5 || step >= fruitAt - 2 ? 0.6 : 1)
          if (count === 1) {
            const bx = ex
            const by = ey - 1.5
            const deg = (rDeg - 0.5) * 44
            const rad = (deg * Math.PI) / 180
            const svg = isPod
              ? pod(ex, ey, 72 + rPodAng * 36, 0.78 + 0.24 * rPodSc)
              : step < at
                ? pointedBud(ex, ey, deg, pal.light, 0.8)
                : blossom(bx, by, bCol, fSc, deg)
            items.push({
              svg,
              x: bx + Math.sin(rad) * 1.5 * bSc,
              y: by - Math.cos(rad) * 1.5 * bSc,
              r: 5.7 * bSc,
              open: !isPod && step >= at,
            })
          } else {
            const u = uAt(lens[32] - (count - 1 - k) * spacing)
            const p = pt(u)
            const tdx = 2 * (1 - u) * (cx - x) + 2 * u * (ex - cx)
            const tdy = 2 * (1 - u) * (cy - y) + 2 * u * (ey - cy)
            const tl = Math.hypot(tdx, tdy) || 1
            const side = (k % 2 === 0 ? -1 : 1) * dir
            const off = isBud ? 1.8 : 3.8 * bSc + 1.4
            const bx = p.x + (-tdy / tl) * side * off
            const by = p.y + (tdx / tl) * side * off - (isBud ? 1.0 : 0.6)
            const deg = side * (22 + rDeg * 12) + dir * 6
            const rad = (deg * Math.PI) / 180
            const ped = `<path d="M${fx1(p.x)} ${fx1(p.y)}L${fx1(bx)} ${fx1(by)}" fill="none" stroke="${stemC}" stroke-width=".85"/>`
            const svg = isBud
              ? step < autStep(rFruit)
                ? ped + pointedBud(bx, by, deg, pal.light, 0.75)
                : ''
              : isPod
                ? pod(p.x, p.y, 72 + rPodAng * 36, 0.74 + 0.22 * rPodSc)
                : ped + (step < at ? pointedBud(bx, by, deg, pal.light, 0.75) : blossom(bx, by, bCol, fSc, deg))
            items.push({
              svg,
              x: isBud ? bx : bx + Math.sin(rad) * 1.5 * bSc,
              y: isBud ? by : by - Math.cos(rad) * 1.5 * bSc,
              r: isBud ? 2.1 : 5.7 * bSc,
              open: !isBud && !isPod && step >= at,
            })
          }
        }
        const overlaps = items.some((it) => placed.some((p) => Math.hypot(it.x - p.x, it.y - p.y) < it.r + p.r + 0.5))
        if (!overlaps) {
          let cluster = `<path d="M${fx1(x)} ${fx1(y)}Q${fx1(cx)} ${fx1(cy)} ${fx1(ex)} ${fx1(ey)}" fill="none" stroke="${stemC}" stroke-width="1"/>`
          for (const it of items) {
            cluster += it.svg
            placed.push({ x: it.x, y: it.y, r: it.r })
            if (it.open) blooms.push({ x: it.x, y: it.y })
          }
          fl += scaledAt(x, y, clamp01((end - x - 8) / 10), cluster)
          prevStalk = stalkPts
        }
      }
    }
    x += 7.5 + 11 * gap(x) * (0.6 + 0.8 * rGap)
  }

  if (step >= 80) {
    for (let i = 0; ; i++) {
      const fr = rng(hashStr(`${seed}:pea:fall:${i}`))
      const fx = 20 + (i + fr()) * 40
      if (fx > L - 20) break
      const rDir = fr()
      const rCol = fr()
      const rFall = fr()
      if (step >= autStep(rFall))
        fl += leaf('oval', 6, 2.2, fx, 29.3, rDir < 0.5 ? -8 : 172, choose(rCol, ['#c8a24a', '#a98a4a', '#d9c458']), pal.note, fr, 0.9)
    }
  }
  const prev = st[st.length - 2]
  const tipDeg = (Math.atan2(tip.y - prev.y, tip.x - prev.x) * 90) / Math.PI - 30
  fl +=
    leaf('oval', 5, 2, end, tip.y, tipDeg, mixHex('#c8b04a', clamp01((step - 84) / 4), '#72b84f'), pal.note, rng(hashStr(`${seed}:pea:tip`)), 0.9 * young) +
    (step > 4 ? curl(end, tip.y, 1, 10 * clamp01((step - 4) / 10), 7, '#5f9e3f') : '')
  if (!leaves.length) leaves.push(leafSpot(9.7, 26, 6.5, -35, young))
  return out + fl
}

function morningGlory(L: number, step: number, reach: [number, number], seed: string, pal: Pal, blooms: Point[], stem: Point[], leaves: Perch[]) {
  const r = rng(hashStr(`${seed}:glory:fields`))
  const sway = wave(r, 80)
  const gap = wave(r, 55)
  const bloom = wave(r, 100)
  const size = wave(r, 120)
  const rWave = wave(r, 105)
  const startOff = r() * 3
  const cy = 15.5

  let cane = `<path d="M3 ${fx1(cy - 1.8)}H${fx1(L - 3)}Q${fx1(L - 1.6)} ${cy} ${fx1(L - 3)} ${fx1(cy + 1.8)}H3Q1.6 ${cy} 3 ${fx1(cy - 1.8)}Z" fill="#d8c48a" stroke="${INK}" stroke-width=".8"/>`
  const nodeCount = Math.floor((L - 10) / 32)
  for (let i = 0; i < nodeCount; i++) {
    const nx = 18 + i * 32
    cane += `<path d="M${nx} ${fx1(cy - 1.8)}V${fx1(cy + 1.8)}" fill="none" stroke="#9c8650" stroke-width="1.1"/>`
    if (i % 2 === 0) cane += `<rect x="${nx + 4}" y="${fx1(cy - 2.3)}" width="2.2" height="4.6" fill="${pal.light}" stroke="${INK}" stroke-width=".5"/>`
  }

  const stemC = step < 80 ? '#4f8f3a' : mixHex('#9c8a52', clamp01((step - 79) / 20), '#4f8f3a')
  const ph = (x: number) => (2 * Math.PI * x) / 18 + 2.4 * (sway(x) - 0.5)
  const yAt = (x: number) => cy + (3.4 + 1.2 * size(x)) * Math.sin(ph(x))
  const full: Point[] = [{ x: 7, y: 31 }, { x: 8, y: 25 }]
  for (let x = 10; x < L - 10; x += 3) full.push({ x, y: yAt(x) })
  full.push({ x: L - 10, y: yAt(L - 10) })
  const pts = grownStem(full, step, 8, 26)
  stem.push(...pts)
  const end = pts[pts.length - 1].x
  const bloomEnd = 12 + (L - 22) * (0.06 + 0.94 * (60 / 70))

  const autCols = ['#f2c94c', '#e9b83a', '#d9a53a', '#b9873a']
  const shoot = (x: number, y: number, r: Rng) => gloryShoot(x, y, r, stemC, pal.note, () => turning(r, step, autCols), pal.light, step)
  const sr = rng(hashStr(`${seed}:glory:sprout`))
  let out =
    reachers(seed, 'glory', rWave, end, reach, () => cy - 1, shoot, 1.1) +
    line(pts, stemC, 1.3) +
    leaf('heart', 7.5, 3.8, 8, 25.5, -150, mixHex(autCols[0], autFade(step, 0, sr()), GREENS[1]), pal.note, sr, Math.sqrt(0.1 + 0.9 * clamp01(step / 14))) +
    cane
  let seg: Point[] = []
  for (let x = 10; x <= end + 1; x += 1) {
    if (x <= end && Math.abs(Math.sin(ph(x))) < 0.55 && Math.cos(ph(x)) > 0) seg.push({ x, y: yAt(x) })
    else if (seg.length) {
      if (seg.length > 1) out += line(seg, stemC, 1.3)
      seg = []
    }
  }

  const flCols = [pal.light, pal.light, '#fffaf2']
  let fl = ''
  const placed: { x: number; y: number; r: number }[] = []
  let x = 13 + startOff
  for (let i = 0; x < end - 2; i++) {
    const lr = rng(hashStr(`${seed}:glory:leaf:${i}`))
    const rGap = lr()
    const rUp = lr()
    const rTip = lr()
    const rAng = lr()
    const rCol = lr()
    const rFl = lr()
    const rBud = lr()
    const rStray = lr()
    const rFy = lr()
    const rDx = lr()
    const rFsc = lr()
    const rFcol = lr()
    const rAut = lr()
    const rFruit = lr()

    const up = rUp < 0.55
    const y = yAt(x)
    const sc = (0.7 + 0.45 * size(x + 40)) * (0.5 + 0.5 * Math.min(1, (end - x) / 24))
    const tipY = up ? cy - 5 - rTip * 2 : cy + 5.5 + rTip * 2
    const fa = autFade(step, i, rAut)
    const g = clamp01((end - x - 2) / 8)
    const deg = up ? -90 + (rAng - 0.5) * 60 : 90 + (rAng - 0.5) * 60
    out += scaledAt(
      x,
      y,
      g,
      `<path d="M${fx1(x)} ${fx1(y)}L${fx1(x + 1)} ${fx1(tipY)}" fill="none" stroke="${stemC}" stroke-width=".9"/>` +
        leaf('heart', 10, 5, x + 1, tipY, deg, mixHex(choose(rCol, autCols), fa, choose(rCol, GREENS)), pal.note, lr, sc),
    )
    if (g >= 0.7) {
      const p = leafSpot(x + 1, tipY, 10, deg, sc)
      leaves.push({ x: x + (p.x - x) * g, y: y + (p.y - y) * g, deg })
    }

    const grow = clamp01((end - x - 8) / 10)
    const budAt = (bx: number, by: number, deg: number) =>
      step < autStep(rFruit)
        ? scaledAt(x + 1.5, cy - 1, grow, `<path d="M${fx1(x + 1.5)} ${fx1(cy - 1)}L${fx1(bx)} ${fx1(by)}" fill="none" stroke="${stemC}" stroke-width=".85"/>` + gloryBud(bx, by, deg, pal.light))
        : ''
    const b = bloom(x)
    const hasFlower = rFl < b * b && x < Math.min(end, bloomEnd) - 8
    if (hasFlower && rBud < 0.16) {
      fl += budAt(x + 2, cy - 3.5 - rFy * 2.5, -55 - rDx * 35)
    } else if (hasFlower) {
      const fsc = 0.8 + 0.3 * rFsc
      const rad = 6.2 * fsc
      const minY = 2.5
      const maxY = Math.min(8.2, cy - 2.0 - rad)
      const fx = x + 1 + (rDx - 0.5) * 5
      let fy = minY + rFy * Math.max(0, maxY - minY)
      const hits = (yy: number) => placed.some((p) => Math.hypot(fx - p.x, yy - p.y) < rad + p.r + 0.6)
      if (hits(fy)) fy = fy > (minY + maxY) / 2 ? minY : maxY
      if (!hits(fy)) {
        placed.push({ x: fx, y: fy, r: rad })
        const at = opensAt((x - 13) / (L - 23)) + 4 * rng(hashStr(`${seed}:glory:open:${i}`))()
        const fruitAt = Math.max(autStep(rFruit), at + 6)
        if (step < fruitAt) {
          const deg = (Math.atan2(fy + 1.5 - (cy - 1), fx - x - 2) * 180) / Math.PI + 20
          fl += scaledAt(
            x + 2,
            cy - 1,
            grow,
            `<path d="M${fx1(x + 2)} ${fx1(cy - 1)}Q${fx1((x + 2 + fx) / 2)} ${fx1((cy + fy) / 2)} ${fx1(fx)} ${fx1(fy + 1.5)}" fill="none" stroke="${stemC}" stroke-width=".9"/>` +
              (step < at ? gloryBud(fx, fy + 1.5, deg, pal.light) : glory(fx, fy, fsc * (step < at + 2.5 || step >= fruitAt - 2 ? 0.65 : 1), choose(rFcol, flCols))),
          )
          if (step >= at) blooms.push({ x: fx, y: fy })
        } else {
          fl += `<path d="M${fx1(x + 2)} ${fx1(cy - 1)}L${fx1(fx)} ${fx1(cy - 3.5)}" fill="none" stroke="${stemC}" stroke-width=".85"/>` + capsule(fx, cy - 5)
        }
      }
    } else if (rStray < 0.12 * b && x < end - 6) {
      fl += budAt(x + 2, cy - 4 - rFy * 2, -60 - rDx * 30)
    }
    x += 7.5 + 11 * gap(x) * (0.6 + 0.8 * rGap)
  }

  if (step >= 81 && end > 26) {
    const lx = end - 17
    fl += scaledAt(
      lx - 1,
      cy - 1,
      clamp01((step - 81) / 2),
      `<path d="M${fx1(lx - 1)} ${fx1(cy - 1)}L${fx1(lx)} 8" fill="none" stroke="#8a7a3a" stroke-width=".9"/>` +
        (step < 85 ? gloryBud(lx, 8, -84, '#c4cff4') : glory(lx, 6.5, step < 87 ? 0.47 : 0.85, '#8fa2e8')),
    )
  }
  const tip = pts[pts.length - 1]
  const prev = pts[pts.length - 2]
  const tipDeg = (Math.atan2(tip.y - prev.y, tip.x - prev.x) * 180) / Math.PI - 40
  fl += leaf('heart', 10, 5, tip.x, tip.y, tipDeg, mixHex('#e9b83a', clamp01((step - 84) / 4), '#72b84f'), pal.note, rng(hashStr(`${seed}:glory:tip`)), 0.45)
  if (!leaves.length) leaves.push(leafSpot(tip.x, tip.y, 10, tipDeg, 0.45))
  return out + fl
}

function pumpkin(L: number, step: number, seed: string, pal: Pal, blooms: Point[], stem: Point[], leaves: Perch[]) {
  const r = rng(hashStr(`${seed}:pumpkin:fields`))
  const gap = wave(r, 70)
  const bloom = wave(r, 90)
  const tall = wave(r, 40)
  const size = wave(r, 120)
  const winding = wave(r, 125)
  const startOff = r() * 3

  const yt = (x: number) => 25.6 + Math.sin(x / 7) * 0.6 + Math.sin(x / 3.1) * 0.3
  const top: Point[] = []
  for (let x = -1; x < L + 1; x += 6) top.push({ x, y: yt(x) })
  top.push({ x: L + 1, y: yt(L + 1) })
  let out = `<path d="${spline(top, false)}L${fx1(L + 1)} 31L-1 31Z" fill="#6b4a33" stroke="${INK}" stroke-width=".9"/>`
  for (let i = 0; ; i++) {
    const dr = rng(hashStr(`${seed}:pumpkin:dot:${i}`))
    const dx = (i + dr()) * 6
    if (dx > L) break
    out += `<circle cx="${fx1(dx)}" cy="${fx1(27.5 + dr() * 2.5)}" r="${f2(0.4 + dr() * 0.5)}" fill="#8d6c4f"/>`
  }

  const stemC = step < 80 ? '#4f8f3a' : mixHex('#9c8a52', clamp01((step - 79) / 20), '#4f8f3a')
  const vy = (x: number) => yt(x) - 1.3 + Math.sin(x / 9) * 0.6
  const full: Point[] = [{ x: 9, y: yt(9) }]
  for (let x = 13; x < L - 10; x += 6) full.push({ x, y: vy(x) })
  full.push({ x: L - 10, y: vy(L - 10) })
  const vine = grownStem(full, step, 1, 26)
  stem.push(...vine)
  const end = vine[vine.length - 1].x
  const bloomEnd = 12 + (L - 22) * (0.06 + 0.94 * (60 / 70))
  out += line(vine, stemC, 2)

  const young = Math.sqrt(0.1 + 0.9 * clamp01(step / 8))
  const sy = yt(9) - 1 - 4 * young
  const sr = rng(hashStr(`${seed}:pumpkin:sprout`))
  out +=
    line([{ x: 9, y: yt(9) }, { x: 9.4, y: sy }], stemC, 1.4) +
    leaf('oval', 8, 2.6, 9.4, sy, -145, mixHex('#c9b24a', autFade(step, 0, sr()), GREENS[0]), pal.note, sr, young) +
    leaf('oval', 8, 2.6, 9.4, sy, -35, mixHex('#b99a3e', autFade(step, 1, sr()), GREENS[1]), pal.note, sr, young)

  const autCols = ['#c9b24a', '#b99a3e', '#a87d3a', '#d1b05a']
  let front = ''
  let x = 14 + startOff
  for (let i = 0; x < end - 2; i++) {
    const lr = rng(hashStr(`${seed}:pumpkin:leaf:${i}`))
    const rGap = lr()
    const rTy = lr()
    const rTx = lr()
    const rSide = lr()
    const rTilt = lr()
    const rCol = lr()
    const rTend = lr()
    const rTendDir = lr()
    const rTendSc = lr()
    const rFl = lr()
    const rFy = lr()
    const rFsc = lr()
    const rYoung = lr()
    const rYsc = lr()
    const rPsc = lr()
    const rAut = lr()
    const rFruit = lr()

    const y = vy(x)
    const sc = (0.65 + 0.5 * size(x)) * (0.55 + 0.45 * Math.min(1, (end - x) / 28))
    const ty = 13 + 6 * (1 - tall(x)) + rTy * 2 + (1 - sc) * 4
    const tx = x + (rTx - 0.5) * 5
    const fa = autFade(step, i, rAut)
    const tilt = 25 + rTilt * 40 + fa * (12 + rTilt * 10)
    const g = clamp01((end - x - 2) / 8)
    const deg = (rSide < 0.5 ? -1 : 1) * tilt - 90
    out += scaledAt(
      x,
      y,
      g,
      `<path d="M${fx1(x)} ${fx1(y)}Q${fx1(x + 1)} ${fx1((y + ty) / 2)} ${fx1(tx)} ${fx1(ty)}" fill="none" stroke="${INK}" stroke-width="2.2"/><path d="M${fx1(x)} ${fx1(y)}Q${fx1(x + 1)} ${fx1((y + ty) / 2)} ${fx1(tx)} ${fx1(ty)}" fill="none" stroke="${stemC}" stroke-width="1.1"/>` +
        leaf('lobed', 12.5, 7, tx, ty + 1, deg, mixHex(choose(rCol, autCols), fa, choose(rCol, GREENS)), pal.note, lr, sc) +
        (fa < 1 && rTend < 0.4 ? curl(x + 3, y, rTendDir < 0.5 ? 1 : -1, 8 + 7 * rTendSc, 2 + 8 * winding(x), '#5f9e3f') : ''),
    )
    if (g >= 0.7) {
      const p = leafSpot(tx, ty + 1, 12.5, deg, sc)
      leaves.push({ x: x + (p.x - x) * g, y: y + (p.y - y) * g, deg })
    }

    const b = bloom(x)
    if (rFl < 0.25 + 0.65 * b * b && x < Math.min(end, bloomEnd) - 8) {
      const at = opensAt((x - 14) / (L - 24)) + 4 * rng(hashStr(`${seed}:pumpkin:open:${i}`))()
      const ripeAt = Math.max(autStep(rFruit), at + 8)
      const setAt = Math.min(at + 4 + 14 * rYoung, ripeAt - 9)
      const fy = y - 6 - rFy * 3
      if (step >= setAt) {
        const ps = 1.35 * (0.55 + 0.5 * size(x + 70) + rPsc * 0.15) * ((0.55 + 0.1 * rYsc) * clamp01((step - setAt) / 9) + (0.35 - 0.1 * rYsc) * clamp01((step - ripeAt + 6) / 6))
        front += pumpkinFruit(x + 5, yt(x + 5) - 4.1 * ps + 0.6, ps, step < ripeAt ? '#7fae4a' : '#f08a2c', pal.note)
      }
      if (step < ripeAt && step >= at) blooms.push({ x: x + 5, y: fy })
      if (step < ripeAt)
        front += scaledAt(
          x + 5,
          y,
          clamp01((end - x - 8) / 10),
          `<path d="M${fx1(x + 5)} ${fx1(y)}L${fx1(x + 5)} ${fx1(fy + 2.5)}" fill="none" stroke="${stemC}" stroke-width=".9"/>` +
            (step < at ? pointedBud(x + 5, fy + 2.5, 10, '#f7c948', 0.95) : star(x + 5, fy, (0.85 + 0.3 * rFsc) * (step < at + 2.5 ? 0.6 : 1), pal.note)),
        )
    }
    x += 10.5 + 13 * gap(x) * (0.6 + 0.8 * rGap)
  }
  if (!leaves.length) leaves.push(leafSpot(9.4, sy, 8, -35, young))
  return out + front
}

const mound = (W: number, H: number, s: number) =>
  `<path d="M3 ${fx1(H)}C${fx1(4 + (W - 6) * 0.18)} ${fx1(H - 6.5 * s)} ${fx1(4 + (W - 6) * 0.82)} ${fx1(H - 6.5 * s)} ${fx1(W - 1)} ${fx1(H)}Z" fill="#6b4a33" stroke="${INK}" stroke-width="${f2(0.9 * s)}"/>`

// Turns a hanging leaf inward or steeper so its full-grown body stays in [4, W - 2] and tip in [minX, W - 2]; sc grows
// it in place without turning it.
function hangLeaf(W: number, kind: LeafKind, len: number, wid: number, x: number, y: number, deg: number, color: string, note: string, r: Rng, minX = 2, sc = 1, leaves?: Perch[]) {
  const fits = (a: number) => {
    const rad = (a * Math.PI) / 180
    const tip = x + Math.cos(rad) * len
    const mid = x + Math.cos(rad) * len * 0.5
    const bw = Math.abs(Math.sin(rad)) * wid
    return tip >= minX && tip <= W - 2 && mid - bw >= 4 && mid + bw <= W - 2
  }
  let a = deg
  if (!fits(a)) {
    const flipped = 180 - a
    if (fits(flipped)) {
      a = flipped
    } else {
      const rad = (a * Math.PI) / 180
      const dx = Math.cos(rad) * len
      const cDx = dx < 0 ? -Math.min(-dx, Math.max(0, x - Math.max(minX, 4 + wid * 0.6))) : Math.min(dx, Math.max(0, W - 2 - x))
      const sy = Math.sin(rad) >= 0 ? 1 : -1
      const rem = Math.sqrt(Math.max(0, len * len - cDx * cDx))
      a = (Math.atan2(sy * rem, cDx) * 180) / Math.PI
    }
  }
  if (leaves && sc >= 0.45) {
    const p = leafSpot(x, y, len, a, sc)
    if (p.x >= 7 && p.x <= W - 7) leaves.push(p)
  }
  return leaf(kind, len, wid, x, y, a, color, note, r, sc)
}

function redwood(W: number, H: number, step: number, seed: string, pal: Pal, stem: Point[], leaves: Perch[], owls: (Point & { w: number })[]) {
  const s = W / 42
  const base = H - 4 * s
  const cx = W / 2 + 1
  const heightAt = (st: number) => Math.max(26 * s, (H - 8 * s) * pw(st, [[0, 0.06], [30, 0.3], [62, 0.62], [99, 0.97]]))
  const crownAt = (st: number) => pw(st, [[15, 0.12], [30, 0.18], [62, 0.3], [99, 0.4]])
  const T = heightAt(step)
  const top = base - T
  const crownLow = base - T * crownAt(step)
  const crownH = Math.max(1, crownLow - top)
  const maxHW = W / 2 - 3
  // The seedling's height, where its seed leaves sit; each tier of branches above it keeps its height as the trunk grows.
  const seedY = base - heightAt(0)
  const dy = 6 * s
  const bw = pw(step, [[0, 0.5 * s], [15, 1.1 * s], [30, 1.6 * s], [62, Math.max(2.6, W * 0.07)], [99, Math.max(4, W * 0.11)]])
  const out = mound(W, H, s)

  let ferns = ''
  const fernSc = s * clamp01((step - 8) / 54)
  for (let k = 0; k < 4 && fernSc > 0; k++) {
    const fr = rng(hashStr(`${seed}:redwood:fern:${k}`))
    const rLen = fr()
    const rAut = fr()
    ferns += leaf('oval', 11 + rLen * 4, 2.1, cx + (k < 2 ? -2 * s : 2 * s), base - s, k < 2 ? -150 + k * 25 : -55 - (k - 2) * 25, step >= autStep(rAut) ? '#b99a3e' : pick(GREENS, k), pal.note, fr, fernSc)
  }

  const trunk = `<path d="M${fx1(cx - bw * 1.7)} ${fx1(base)}Q${fx1(cx - bw)} ${fx1(base - 3 * s)} ${fx1(cx - bw)} ${fx1(base - 10 * s)}L${fx1(cx - 0.5 * s)} ${fx1(top)}L${fx1(cx + 0.5 * s)} ${fx1(top)}L${fx1(cx + bw)} ${fx1(base - 10 * s)}Q${fx1(cx + bw)} ${fx1(base - 3 * s)} ${fx1(cx + bw * 1.7)} ${fx1(base)}Z" fill="#93502e" stroke="${INK}" stroke-width="${f2(0.8 * s)}"/>`
  let bark = ''
  const barkLen = clamp01((step - 35) / 20)
  for (let k = -1; k <= 1 && barkLen > 0; k++)
    bark += `<path d="M${fx1(cx + k * bw * 0.5)} ${fx1(base - 2 * s)}L${fx1(cx + k * bw * (0.5 - 0.22 * barkLen))} ${fx1(base - 2 * s - (T * 0.5 - 2 * s) * barkLen)}" fill="none" stroke="#6e3720" stroke-width="${f2(0.7 * s)}"/>`

  let back = ''
  const seedOpen = Math.sqrt(0.25 + 0.75 * clamp01(step / 6))
  const seedLen = 7 * s * Math.min(seedOpen, 1 - clamp01((step - 6) / 12))
  for (let k = 0; k < 7 && seedLen > 0; k++) {
    const a = (-90 + (k - 3) * 26 * seedOpen) * (Math.PI / 180)
    back += line([{ x: cx, y: seedY }, { x: cx + Math.cos(a) * seedLen, y: seedY + (Math.sin(a) + 1 / 7) * seedLen }], '#5fae45', 1.1 * s)
  }

  // The owl perches where the crown was 62% down at step 80, on a tier that always has a branch to the left.
  const T80 = heightAt(80)
  const owlI = Math.round((seedY - base + T80 - T80 * (1 - crownAt(80)) * 0.62) / dy) - 1
  const owlY = seedY - (owlI + 1) * dy
  // Stay on the trunk and below the owl's branch.
  stem.push({ x: cx, y: base }, { x: cx, y: Math.min(base - 4 * s, Math.max(top + 4 * s, owlY + 8 * s)) })
  let owl = ''
  let front = ''
  const fullness = wave(rng(hashStr(`${seed}:redwood:crown`)), 26 * s)
  const bCols = ['#2f6b3a', '#3a7a43', '#2a5f35', '#357340']
  for (let i = Math.floor((seedY - top - 3 * s) / dy); i >= 0; i--) {
    const tr = rng(hashStr(`${seed}:redwood:tier:${i}`))
    const rW = tr()
    const y = seedY - (i + 1) * dy - (i === owlI ? 0 : (tr() - 0.5) * 0.9 * dy)
    const shed = clamp01((y - crownLow) / (2 * dy))
    if (shed >= 1) continue
    const full = i === owlI ? 1 : fullness(y)
    if (i !== owlI && tr() < 0.35 * (1 - full) ** 1.5) continue
    const t = clamp01((y - top) / crownH)
    const hw = Math.min(maxHW, 2.5 * s + (maxHW - 2.5 * s) * Math.pow(t, 0.8) * (0.45 + 0.45 * full + 0.25 * rW))
    const size = clamp01((y - top - 3 * s) / dy) * (1 - shed)
    const droop = 2 * s + hw * (0.12 + 0.4 * tr())
    const rSide = tr()
    const sides = i === owlI || rSide < 0.45 ? [-1, 1] : [rSide < 0.725 ? -1 : 1]
    for (const side of sides) {
      const rAut = tr()
      const rCone = tr()
      const x2 = cx + side * hw
      const d = `M${fx1(cx)} ${fx1(y)}C${fx1(cx + side * hw * 0.45)} ${fx1(y - 2.4 * s)} ${fx1(cx + side * hw * 0.85)} ${fx1(y - 0.6 * s)} ${fx1(x2)} ${fx1(y + droop)}C${fx1(cx + side * hw * 0.6)} ${fx1(y + droop * 0.6 + 2 * s)} ${fx1(cx + side * hw * 0.3)} ${fx1(y + 3.4 * s)} ${fx1(cx)} ${fx1(y + 3 * s)}Z`
      const bAut = step >= autStep(rAut)
      const baseCol = pick(bCols, i + side)
      const fill = bAut ? mixHex('#7c6230', 0.42, baseCol) : baseCol
      const tipCol = bAut ? '#c49048' : i % 2 ? pal.deep : '#7cc062'
      const g = scaledAt(
        cx,
        y,
        size,
        `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${f2(0.7 * s)}"/><path d="M${fx1(x2 - side * 2 * s)} ${fx1(y + droop - 0.6 * s)}l${fx1(side * 2 * s)} ${fx1(0.8 * s)}" fill="none" stroke="${tipCol}" stroke-width="${f2(1.5 * s)}" stroke-linecap="round"/>`,
      )
      if (side === (i % 2 ? 1 : -1)) back += g
      else front += g
      if (size >= 0.55 && !(i === owlI && side === -1 && step >= 80))
        leaves.push({
          x: cx + side * hw * 0.5 * size,
          y: y + droop * 0.25 * size,
          deg: (Math.atan2(droop, side * hw) * 180) / Math.PI,
        })
      const cone = clamp01((step - autStep(rCone) + 1) / 3)
      if (tr() < 0.18 && cone > 0) {
        const coneX = clamp(x2, 4 + 1.8 * s, W - 2 - 1.8 * s)
        const coneY = y + droop + 1.6 * s
        front += scaledAt(
          cx,
          y,
          size,
          `<g transform="translate(${fx1(coneX)} ${fx1(coneY)}) scale(${f2(s * cone)})"><path d="M0 -2.3C1.6 -1.4 2 .5 0 2.5C-2 .5 -1.6 -1.4 0 -2.3Z" fill="${pal.deep}" stroke="${INK}" stroke-width=".5" stroke-linejoin="round"/><path d="M-1.1 -.6L1.1 .8M1.1 -.6L-1.1 .8" fill="none" stroke="${INK}" stroke-width=".4"/></g>`,
        )
      }
    }
    if (i === owlI && step >= 80) {
      const [ox, oy] = [cx - hw * 0.6, y - 1.1 * s + droop / 8 - 4.4 * s]
      owls.push({ x: ox, y: oy, w: 7.6 * s })
      owl = `<g transform="translate(${fx1(ox)} ${fx1(oy)}) scale(${f2(s)})"><ellipse rx="3.8" ry="4.8" fill="#9a7650" stroke="${INK}" stroke-width=".7"/><path d="M-3 -3.4L-2.6 -6.4L-0.9 -4.3M3 -3.4L2.6 -6.4L0.9 -4.3" fill="#9a7650" stroke="${INK}" stroke-width=".6" stroke-linejoin="round"/><circle cx="-1.45" cy="-1.9" r="1.35" fill="#fff8e0" stroke="${INK}" stroke-width=".4"/><circle cx="1.45" cy="-1.9" r="1.35" fill="#fff8e0" stroke="${INK}" stroke-width=".4"/><circle cx="-1.45" cy="-1.9" r=".6" fill="${INK}"/><circle cx="1.45" cy="-1.9" r=".6" fill="${INK}"/><path d="M-.5 -.6L0 .4L.5 -.6Z" fill="#e3a33a"/><ellipse cy="1.6" rx="2.2" ry="2.4" fill="${pal.light}" stroke="${INK}" stroke-width=".4"/></g>`
    }
  }
  front += `<path d="M${fx1(cx)} ${fx1(top + 3 * s)}L${fx1(cx)} ${fx1(top - 3 * s)}" fill="none" stroke="#3a7a43" stroke-width="${f2(1.6 * s)}" stroke-linecap="round"/>`
  if (!leaves.length) leaves.push({ x: cx, y: seedY - seedLen * 0.5, deg: -90 })
  return out + back + trunk + bark + front + owl + ferns
}

const shoot = (x: number, base: number, w: number, h: number, s = 1) => {
  let out = ''
  for (let k = 0; k < 5; k++) {
    const y0 = base - (k * h) / 5.5
    const hw = w * (1 - k / 6)
    out += `<path d="M${fx1(x - hw)} ${fx1(y0)}Q${fx1(x - hw * 0.6)} ${fx1(y0 - h * 0.25)} ${fx1(x + (k % 2 ? 0.8 * s : -0.8 * s))} ${fx1(y0 - h * 0.42)}Q${fx1(x + hw * 0.6)} ${fx1(y0 - h * 0.25)} ${fx1(x + hw)} ${fx1(y0)}Z" fill="${k % 2 ? '#8a9a4a' : '#a9a35a'}" stroke="${INK}" stroke-width="${f2(0.7 * s)}" stroke-linejoin="round"/>`
  }
  return out
}

const slip = (x: number, y: number, s: number, c: string, deg: number) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)}) rotate(${Math.round(deg)}) scale(${f2(s)})"><path d="M0 0V5" fill="none" stroke="${INK}" stroke-width=".5"/><rect x="-1.7" y="5" width="3.4" height="9.5" fill="${c}" stroke="${INK}" stroke-width=".6"/><path d="M0 7.2V12.4" fill="none" stroke="#ffffff" stroke-width=".6" stroke-dasharray="1.2 .8" opacity=".8"/></g>`

function bamboo(W: number, H: number, step: number, seed: string, pal: Pal, stem: Point[], perches: Perch[]) {
  const s = W / 42
  const base = H - 4 * s
  let out = mound(W, H, s)

  const cw = Math.max(3.2, W * 0.1)
  const pr = rng(hashStr(`${seed}:bamboo:clump`))
  const spots = [0.28, 0.55, 0.82].map((x) => ({ x: x + (pr() - 0.5) * 0.12, order: pr() })).sort((a, b) => a.order - b.order)
  const specs: [number, number, number, number][] = [
    [4, spots[0].x, 0.9 + 0.06 * pr(), 1],
    [40, spots[1].x, 0.56 + 0.26 * pr(), 0.9],
    [62, spots[2].x, 0.34 + 0.24 * pr(), 0.72],
  ]
  const culmTips: [number, number][][] = [[], [], []]
  const culmSvg: string[] = ['', '', '']

  const bamAut = ['#e2c652', '#d4b342', '#c8a33a', '#e8d068']
  for (let ci = 0; ci < specs.length; ci++) {
    const [birth, xf, hf, ws] = specs[ci]
    // Each culm pushes up out of a sheathed shoot that breaks the soil up to ten steps before it.
    const lead = Math.min(10, birth)
    if (step < birth - lead) continue
    const shootFull = 36 * ws * s
    const shootSc = Math.sqrt(0.1 + 0.9 * clamp01((step - birth + lead) / lead))
    const cr = rng(hashStr(`${seed}:bamboo:culm:${ci}`))
    const leanR = cr()
    const colR = cr()
    const fullH = (H - 8 * s) * hf
    const D = [46, 35, 37][ci]
    const curH = step < birth ? 0 : shootFull + (fullH - shootFull) * easeOut(clamp01((step - birth) / D))
    const tipH = Math.max(shootFull * shootSc * 1.15, curH)

    const w = cw * ws
    const x0 = 4 + (W - 6) * xf
    const lean = (leanR - 0.5) * (W - 6) * 0.16
    const xAt = (y: number) => clamp(x0 + lean * ((base - y) / fullH) ** 2, 4 + w * 0.55, W - 2 - w * 0.55)

    const fullNodes = [base]
    const hStretch = Math.max(1, H / 850)
    while (fullNodes[fullNodes.length - 1] > base - fullH) {
      const t = (base - fullNodes[fullNodes.length - 1]) / fullH
      fullNodes.push(fullNodes[fullNodes.length - 1] - w * hStretch * (2.6 + 5 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.1))))
    }
    fullNodes[fullNodes.length - 1] = base - fullH

    const top = base - curH
    const nodes = fullNodes.filter((y) => y > top)
    nodes.push(top)
    if (ci === 0 && curH > 0) for (const y of nodes) stem.push({ x: xAt(y), y })

    const baseCulmC = choose(colR, ['#7fb04a', '#8bb852', '#73a544'])
    const culmC = step < 80 ? baseCulmC : mixHex('#c8b44e', clamp01((step - 79) / 20) * 0.45, baseCulmC)
    let body = ''
    let rings = ''
    let leaves = ''
    for (let k = 0; k < nodes.length - 1; k++) {
      const y1 = nodes[k]
      const y2 = nodes[k + 1]
      const w1 = w * (1 - 0.55 * ((base - y1) / fullH))
      const w2 = w * (1 - 0.55 * ((base - y2) / fullH))
      const x1 = xAt(y1)
      const x2 = xAt(y2)
      body += `<path d="M${fx1(x1 - w1 / 2)} ${fx1(y1)}L${fx1(x2 - w2 / 2)} ${fx1(y2)}H${fx1(x2 + w2 / 2)}L${fx1(x1 + w1 / 2)} ${fx1(y1)}Z" fill="${culmC}" stroke="${INK}" stroke-width="${f2(0.7 * s)}"/><path d="M${fx1(x1 - w1 * 0.2)} ${fx1(y1 - 1.5)}L${fx1(x2 - w2 * 0.2)} ${fx1(y2 + 1.5)}" fill="none" stroke="#c8e08a" stroke-width="${f2(w2 * 0.22)}" stroke-linecap="round"/>`
      if (k) rings += `<path d="M${fx1(x1 - w1 / 2 - 0.6 * s)} ${fx1(y1)}H${fx1(x1 + w1 / 2 + 0.6 * s)}" fill="none" stroke="${INK}" stroke-width="${f2(1.3 * s)}" stroke-linecap="round"/>`

      const nr = rng(hashStr(`${seed}:bamboo:node:${ci}:${k}`))
      const rFan = nr()
      const rBx = nr()
      const rBy = nr()
      const nLeaves = 3 + Math.floor(nr() * 3)
      const rSide = nr()
      const t = (base - y1) / fullH
      if (k && t > 0.32 && rFan < 0.85) {
        const side = rSide < 0.5 ? 1 : -1
        const bx = clamp(x1 + side * (W - 6) * (0.18 + 0.14 * rBx), 4 + (W - 6) * 0.22, W - 2 - (W - 6) * 0.14)
        const by = y1 - (3 + rBy * 3) * s
        // A node's branch grows out over the four steps after the culm's tip passes it.
        const g = clamp01((step - birth - D * (1 - Math.sqrt(1 - t)) - 1) / 4)
        const gx = x1 + (bx - x1) * g
        const gy = y1 + (by - y1) * g
        leaves += `<path d="M${fx1(x1)} ${fx1(y1)}Q${fx1((x1 + gx) / 2)} ${fx1(gy - s * g)} ${fx1(gx)} ${fx1(gy)}" fill="none" stroke="#5f8a34" stroke-width="${f2(0.8 * s)}"/>`
        for (let j = 0; j < nLeaves; j++) {
          const lr = rng(hashStr(`${seed}:bamboo:leaf:${ci}:${k}:${j}`))
          const rJ = lr()
          const rLen = lr()
          const rCol = lr()
          const rAut = lr()
          const len = (W - 6) * (0.31 + 0.1 * rLen)
          leaves += hangLeaf(W, 'oval', len, len * 0.17, gx, gy, 90 - side * (5 + (j / nLeaves) * 70 + rJ * 10), choose(rCol, step >= autStep(rAut) ? bamAut : BAMBOO), pal.note, lr, 2, g, perches)
        }
        culmTips[ci].push([bx, by])
      }
    }

    const tr = rng(hashStr(`${seed}:bamboo:top:${ci}`))
    // The thin tip arches over, away from the column's nearer edge.
    const rDir = tr()
    const dir = x0 > W * 0.6 ? -1 : x0 < W * 0.4 || rDir < 0.5 ? 1 : -1
    const arc = ws * s * clamp01((tipH / s - 26) / 60)
    const tip = [[0, 0], [1.5, -5], [5, -8], [9, -7], [12, -3]].map(([dx, dy]) => ({ x: xAt(base - tipH) + dir * dx * arc, y: base - tipH + dy * arc }))
    if (arc) body += line(tip, culmC, 1.1 * s)
    for (let j = 0; j < 4; j++) {
      const p = tip[j + 1]
      const rA = tr()
      const rCol = tr()
      const rAut = tr()
      const len = (W - 6) * 0.31
      leaves += hangLeaf(W, 'oval', len, len * 0.17, p.x, p.y, 90 + dir * [50, -35, 25, -20][j] + (rA - 0.5) * 30, choose(rCol, step >= autStep(rAut) ? bamAut : BAMBOO), pal.note, tr, 2, clamp01((tipH / s - 26 - 10 * j) / 14), perches)
    }
    const sheath = 1 - clamp01((step - birth - 3) / 10)
    culmSvg[ci] = body + rings + leaves + scaledAt(xAt(base), base, sheath * shootSc, shoot(xAt(base), base, W * 0.15 * ws, shootFull, s))
  }

  out += culmSvg[2] + culmSvg[1] + culmSvg[0]

  const slipCount = step < 80 ? 0 : Math.min(4, 1 + Math.floor(((step - 80) / 19) * 3))
  const slipColors = [pal.note, pal.light, pal.deep, pal.note]
  // Assign each slip to a fixed culm so earlier slips never jump as culm 2 finishes growing.
  const slipPools = [culmTips[0], culmTips[1], culmTips[0], culmTips[2].length ? culmTips[2] : culmTips[1]]
  const used = new Set<string>()
  for (let k = 0; k < slipCount; k++) {
    const pool = slipPools[k].filter(([x, y]) => !used.has(`${x}:${y}`))
    if (!pool.length) continue
    const sr = rng(hashStr(`${seed}:bamboo:slip:${k}`))
    const idx = Math.floor(sr() * pool.length)
    const [sx, sy] = pool[idx]
    used.add(`${sx}:${sy}`)
    out += slip(clamp(sx, 4 + 2.5 * s, W - 2 - 2.5 * s), sy, s * 1.35, slipColors[k], (sr() - 0.5) * 16)
  }
  if (!perches.length) perches.push({ x: 4 + (W - 6) * spots[0].x, y: base - 16 * s, deg: -90 })
  return out
}

// `turn` narrows a flower that faces partly sideways, and its sign picks the side.
const hollyFlower = (x: number, y: number, R: number, c: string, rot = 0, turn = 1) => {
  let p = ''
  let veins = ''
  for (let k = 0; k < 5; k++) {
    const a = ((k * 72 - 90 + rot) * Math.PI) / 180
    p += `<circle cx="${f2(Math.cos(a) * R * 0.42)}" cy="${f2(Math.sin(a) * R * 0.42)}" r="${f2(R * 0.6)}" fill="${c}" stroke="${INK}" stroke-width=".7"/>`
    veins += `M0 0L${f2(Math.cos(a) * R * 0.8)} ${f2(Math.sin(a) * R * 0.8)}`
  }
  return `<g transform="translate(${fx1(x)} ${fx1(y)}) scale(${f2(turn)} 1)">${p}<path d="${veins}" fill="none" stroke="${mixHex(c, 0.6, INK)}" stroke-width=".5" opacity=".5"/><circle r="${f2(R * 0.3)}" fill="${mixHex(c, 0.55, INK)}" stroke="${INK}" stroke-width=".5"/><circle r="${f2(R * 0.14)}" fill="#fff3b0"/></g>`
}

const hollyBud = (x: number, y: number, R: number, open: number, note: string) =>
  `<g transform="translate(${fx1(x)} ${fx1(y)})"><path d="M0 ${f2(R * 0.32)}C${f2(-R * 0.3)} ${f2(R * 0.2)} ${f2(-R * 0.32)} ${f2(-R * 0.18)} 0 ${f2(-R * 0.6)}C${f2(R * 0.32)} ${f2(-R * 0.18)} ${f2(R * 0.3)} ${f2(R * 0.2)} 0 ${f2(R * 0.32)}Z" fill="${mixHex(note, open, '#7fb04a')}" stroke="${INK}" stroke-width=".6" stroke-linejoin="round"/><path d="M0 ${f2(R * 0.42)}L${f2(-R * 0.34)} ${f2(-R * 0.04)}L${f2(-R * 0.1)} ${f2(R * 0.14)}L0 ${f2(-R * 0.16)}L${f2(R * 0.1)} ${f2(R * 0.14)}L${f2(R * 0.34)} ${f2(-R * 0.04)}Z" fill="#5fae45" stroke="${INK}" stroke-width=".55" stroke-linejoin="round"/></g>`

const seedWheel = (x: number, y: number, R: number) => {
  let dots = ''
  for (let k = 0; k < 9; k++) {
    const a = (k * 40 * Math.PI) / 180
    dots += `<circle cx="${f2(Math.cos(a) * R * 0.36)}" cy="${f2(Math.sin(a) * R * 0.36)}" r="${f2(R * 0.09)}" fill="#8a7440"/>`
  }
  return `<g transform="translate(${fx1(x)} ${fx1(y)})"><circle r="${f2(R * 0.52)}" fill="#c4ad66" stroke="${INK}" stroke-width=".7"/>${dots}<circle r="${f2(R * 0.14)}" fill="#8a7440"/></g>`
}

function hollyhock(W: number, H: number, step: number, seed: string, pal: Pal, blooms: Point[], mainStem: Point[], perches: Perch[]) {
  const s = W / 42
  const base = H - 4 * s
  const cx = W / 2 + 1
  const R = W * 0.21
  const out = mound(W, H, s)

  const young = Math.sqrt(0.2 + 0.8 * clamp01(step / 6))
  const yr = rng(hashStr(`${seed}:hollyhock:sprout`))
  let rosette =
    leaf('oval', 7 * s, 3.5 * s, cx, base - s, -150, mixHex('#c9b24a', autFade(step, 0, yr()), GREENS[1]), pal.note, yr, young) +
    leaf('oval', 7 * s, 3.5 * s, cx, base - s, -30, mixHex('#b99a3e', autFade(step, 1, yr()), GREENS[0]), pal.note, yr, young)
  // The rosette leafs out one leaf at a time, inner ones first, each growing for eight steps.
  const rosDeg = [-160, -125, -55, -20]
  for (const [n, k] of [1, 2, 0, 3].entries()) {
    const rr = rng(hashStr(`${seed}:hollyhock:ros:${k}`))
    const rAng = rr()
    const rCol = rr()
    const rAut = rr()
    rosette += hangLeaf(W, 'lobed', (W - 6) * 0.36, (W - 6) * 0.25, cx + (k < 2 ? -s : s), base - s, rosDeg[k] + (rAng - 0.5) * 14, choose(rCol, step >= 80 + 5 * k + 4 * rAut ? ['#c9b24a', '#b99a3e'] : GREENS), pal.note, rr, 3, Math.sqrt(clamp01((step - 2.5 * n) / 8)), perches)
  }

  const pr = rng(hashStr(`${seed}:hollyhock:plant`))
  const flip = pr() < 0.5
  const stalks: [number, number, number, number, number, number][] = [
    [9, flip ? 0.58 : 0.42, 0.97, 46, 36, 49],
    [55, flip ? 0.34 : 0.66, 0.48 + 0.24 * pr(), 44, 72, 40],
  ]
  const stalkSvg: string[] = ['', '']
  for (let si = 0; si < stalks.length; si++) {
    const [birth, xf, hf, D, open0, openSpan] = stalks[si]
    const fullH = (H - 8 * s) * hf
    const curH = fullH * easeOut(clamp01((step - birth) / D))
    if (curH < s) continue
    const sr = rng(hashStr(`${seed}:hollyhock:stalk:${si}`))
    const p0 = sr() * 6

    const x0 = 4 + (W - 6) * xf
    const xAt = (y: number) => clamp(x0 + Math.sin((base - y) / (70 * s) + p0) * (1.6 * s), 6, W - 4)
    const top = base - curH
    const fullTop = base - fullH

    const stem: Point[] = []
    for (let y = base; y > top; y -= 12 * s) stem.push({ x: xAt(y), y })
    stem.push({ x: xAt(top), y: top })
    if (si === 0) mainStem.push(...stem)

    let leaves = ''
    let yLeaf = base - fullH * 0.06
    for (let k = 0; yLeaf > base - fullH * 0.55; k++) {
      const lr = rng(hashStr(`${seed}:hollyhock:leaf:${si}:${k}`))
      const rGap = lr()
      const rAng = lr()
      const rCol = lr()
      const rYel = lr()
      if (yLeaf > top + 8 * s) {
        const t = (base - yLeaf) / fullH
        const side = k % 2 ? 1 : -1
        const c = step >= 80 + 25 * t + 4 * rYel ? choose(rYel, ['#c9b24a', '#b99a3e']) : choose(rCol, GREENS)
        const len = (W - 6) * (0.34 - 0.22 * t)
        const wid = (W - 6) * (0.23 - 0.15 * t)
        leaves += hangLeaf(W, 'lobed', len, wid, xAt(yLeaf), yLeaf, side > 0 ? -25 - rAng * 25 : -155 + rAng * 25, c, pal.note, lr, 3, clamp01((yLeaf - top - 8 * s) / (30 * s)), perches)
      }
      yLeaf -= fullH * (0.1 + 0.04 * rGap)
    }

    let flowers = ''
    const start = base - fullH * 0.3
    const span = Math.max(1, start - fullTop)
    let y = start
    let side = 1
    for (let k = 0; y > Math.max(top, fullTop) + R * 0.3; k++) {
      const fr = rng(hashStr(`${seed}:hollyhock:fl:${si}:${k}`))
      const rCol = fr()
      const rRot = fr()
      const u = clamp01((start - y) / span)
      const at = open0 + openSpan * u + (fr() - 0.5) * 4
      const size = 0.82 + 0.23 * fr()
      const turned = fr() < 0.35 ? 0.62 : 1
      if (fr() < 0.75) side = -side
      const tipSc = clamp01((y - top) / (R * 1.4))
      const x = clamp(xAt(y) + side * R * (0.12 + 0.4 * fr()), 4 + 1.02 * R, W - 2 - 1.02 * R)
      const fade = (0.7 + 0.3 * (1 - u)) * tipSc
      // A flower lasts sixteen steps, fades over eight and sets seed, so the spike blooms in a band that climbs it.
      const wilt = clamp01((step - at - 16) / 8)
      if (step >= at + 24) {
        flowers += seedWheel(x, y, R * size * tipSc)
      } else if (step >= at) {
        blooms.push({ x, y })
        const c = rCol < 0.8 ? pal.note : pal.light
        flowers += hollyFlower(x, y, R * size * fade * (0.5 + 0.5 * clamp01((step - at) / 4)), mixHex('#c9b48a', 0.6 * wilt, c), rRot * 72, side * turned)
      } else {
        flowers += hollyBud(x, y, R * (1.1 - 0.45 * u) * tipSc, clamp01((step - 25 - 35 * u) / 4), pal.note)
      }
      y -= R * (0.8 + 0.6 * fr())
    }
    const crown = clamp01((step - birth - 6) / 10)
    for (const [dx, dy, size] of [[-0.42, 0.75, 0.75], [0.42, 0.6, 0.7], [-0.25, 0.2, 0.65], [0.25, 0.05, 0.6], [0, -0.2, 0.7]])
      flowers += scaledAt(xAt(top), top, crown, hollyBud(xAt(top) + dx * R, top + dy * R, R * size, 0, pal.note))
    stalkSvg[si] = line(stem, '#5f9a3a', 1.6 * s) + leaves + flowers
  }
  if (!perches.length) perches.push(leafSpot(cx, base - s, 7 * s, -30, young))
  return out + stalkSvg[1] + stalkSvg[0] + rosette
}

// A drawing, where its open flowers, leaves and owl sit and its main stem's path, all as shares of its width and height.
interface Drawn {
  svg: string
  blooms: Point[]
  stem: Point[]
  leaves: Perch[]
  owl?: Point & { w: number }
}

export function vineSvg(species: Species, step: number, width: number, reach: [number, number], seed: string, color: string): Drawn {
  const st = clamp(step, 0, 99)
  const pal = palOf(color)
  const s = 1.35
  const L = width / s
  const r: [number, number] = [reach[0] / s, reach[1] / s]
  const blooms: Point[] = []
  const stem: Point[] = []
  const leaves: Perch[] = []
  const body =
    species === 'glory'
      ? morningGlory(L, st, r, seed, pal, blooms, stem, leaves)
      : species === 'pumpkin'
        ? pumpkin(L, st, seed, pal, blooms, stem, leaves)
        : sweetPea(L, st, r, seed, pal, blooms, stem, leaves)
  const toShare = (p: Point): Point => ({ x: (p.x * s) / width, y: (60 + (p.y - 30.5) * s) / 72 })
  // 12px under the soil line, so hanging leaves can poke over the editor's top.
  return {
    svg: wrapSvg(width, 72, `<g transform="translate(0 60) scale(${s}) translate(0 -30.5)">${body}</g>`),
    blooms: blooms.map(toShare),
    stem: stem.map(toShare),
    leaves: leaves.map((l) => ({ ...toShare(l), deg: l.deg })),
  }
}

export function tallSvg(species: Species, step: number, width: number, height: number, seed: string, color: string): Drawn {
  const st = clamp(step, 0, 99)
  const pal = palOf(color)
  const blooms: Point[] = []
  const stem: Point[] = []
  const leaves: Perch[] = []
  const owls: (Point & { w: number })[] = []
  const body =
    species === 'bamboo'
      ? bamboo(width, height, st, seed, pal, stem, leaves)
      : species === 'hollyhock'
        ? hollyhock(width, height, st, seed, pal, blooms, stem, leaves)
        : redwood(width, height, st, seed, pal, stem, leaves, owls)
  const toShare = (p: Point): Point => ({ x: p.x / width, y: p.y / height })
  return {
    svg: wrapSvg(width, height, body),
    blooms: blooms.map(toShare),
    stem: stem.map(toShare),
    leaves: leaves.map((l) => ({ ...toShare(l), deg: l.deg })),
    owl: owls[0] && { ...toShare(owls[0]), w: owls[0].w / width },
  }
}

export function tickSvg(species: Species, season: Season, color: string): string {
  const pal = palOf(color)
  const r0 = () => rng(7)
  let g = ''
  if (species === 'pea') {
    if (season === 'sprout')
      g = line([{ x: 10, y: 20 }, { x: 11, y: 14 }, { x: 13.5, y: 9 }], '#4f8f3a', 1.3) + leaf('oval', 7, 2.6, 11, 15, -150, '#5fae45', pal.note, r0()) + tendril(13.5, 9.5, 1, 0.7)
    else if (season === 'grow')
      g = line([{ x: 6, y: 18 }, { x: 18, y: 7 }], '#4f8f3a', 1.2) + leaf('oval', 9, 3.2, 10, 14, -110, '#5fae45', pal.note, r0()) + leaf('oval', 9, 3.2, 12, 12.5, 15, '#4f9a3a', pal.note, r0()) + tendril(16, 8.5, 1, 0.7)
    else if (season === 'bloom') g = blossom(12, 13.8, pal.note, 1.5)
    else
      g = `<g transform="translate(13 13.2) rotate(-32)"><path d="M-7.2 0C-9.2 -.6 -10.3 -2.4 -9.2 -3.9C-8.3 -5 -6.8 -4.3 -7.2 -3C-7.5 -2.1 -8.4 -2.3 -8.2 -3.1" fill="none" stroke="#5f8f3a" stroke-width="1.15" stroke-linecap="round"/><path d="M-7.4 0C-4.2 -4.4 4.4 -4.4 7.8 -.3C4.2 -1.4 -4.2 -1.4 -7.4 0Z" fill="#c8bd64" stroke="${INK}" stroke-width=".85" stroke-linejoin="round"/><path d="M-7 0C-3.8 -2.2 4 -2.2 7.4 -.2C4.2 3.4 -4.2 3.4 -7 0Z" fill="#e8e2a8"/><circle cx="-3.6" cy="-.1" r="2.05" fill="#5fae45" stroke="${INK}" stroke-width=".75"/><circle cx=".3" cy="-.2" r="2.15" fill="#4f9a3a" stroke="${INK}" stroke-width=".75"/><circle cx="4.1" cy="-.1" r="1.95" fill="#5fae45" stroke="${INK}" stroke-width=".75"/><circle cx="-4.1" cy="-.7" r=".5" fill="#b6e888"/><circle cx="-.2" cy="-.8" r=".55" fill="#b6e888"/><circle cx="3.6" cy="-.7" r=".5" fill="#b6e888"/><path d="M-7.4 0C-4.2 1.7 4.2 1.7 7.8 -.3C4.8 4.4 -4.8 4.4 -7.4 0Z" fill="#a9a248" stroke="${INK}" stroke-width=".85" stroke-linejoin="round"/></g>`
  } else if (species === 'glory') {
    if (season === 'sprout')
      g = line([{ x: 11, y: 20 }, { x: 11.5, y: 14 }, { x: 14, y: 9 }], '#4f8f3a', 1.3) + leaf('heart', 9, 4.4, 11.5, 14, -145, '#5fae45', pal.note, r0()) + tendril(14, 9.5, 1, 0.7)
    else if (season === 'grow') g = leaf('heart', 15, 7.2, 6, 17, -48, '#5fae45', pal.note, r0())
    else if (season === 'bloom') g = glory(12, 12, 1.5, pal.note)
    else g = leaf('heart', 15, 7.2, 6, 17, -48, '#f2c94c', pal.note, r0())
  } else if (species === 'pumpkin') {
    if (season === 'sprout')
      g = line([{ x: 11, y: 20 }, { x: 11.5, y: 14 }, { x: 13, y: 10 }], '#4f8f3a', 1.5) + leaf('maple', 9, 4.8, 13, 10.5, -60, '#5fae45', pal.note, r0()) + tendril(11.5, 15, -1, 0.6)
    else if (season === 'grow') g = leaf('maple', 15, 8, 5, 18, -48, '#4f9a3a', pal.note, r0())
    else if (season === 'bloom') g = star(12, 12, 1.6, pal.note)
    else g = pumpkinFruit(12, 13.5, 1.15, pal.note)
  } else if (species === 'redwood') {
    if (season === 'sprout') {
      g = line([{ x: 12, y: 21 }, { x: 12.5, y: 15 }, { x: 12, y: 9 }], '#7a5a3a', 1.2)
      for (let k = 0; k < 7; k++) {
        const a = (-90 + (k - 3) * 26) * (Math.PI / 180)
        g += line([{ x: 12, y: 9 }, { x: 12 + Math.cos(a) * 5.8, y: 9 + Math.sin(a) * 5.8 + 0.8 }], '#5fae45', 1)
      }
      g += line([{ x: 12, y: 16 }, { x: 7.5, y: 13.5 }], '#4f9a3a', 0.9) + line([{ x: 12, y: 14 }, { x: 16.5, y: 11.5 }], '#4f9a3a', 0.9)
    } else if (season === 'grow') {
      g = `<path d="M12 21V15" fill="none" stroke="#7a4a2a" stroke-width="1.8"/>`
      for (const [y, w] of [[15.5, 6.5], [11.5, 5.2], [7.8, 3.8]])
        g += `<path d="M12 ${fx1(y - 6)}L${fx1(12 + w)} ${y}H${fx1(12 - w)}Z" fill="#3a7a43" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/>`
    } else if (season === 'bloom') {
      const tint = mixHex(pal.note, 0.35, '#469052')
      g =
        `<path d="M8.2 22.4Q10 19.6 10.2 14.5L10.6 9.5H13.4L13.8 14.5Q14 19.6 15.8 22.4Z" fill="#9c5632" stroke="${INK}" stroke-width=".85" stroke-linejoin="round"/>` +
        `<path d="M11 21.6L11.3 14.5M13 21.6L12.7 14.5" fill="none" stroke="#5c2c18" stroke-width=".7" stroke-linecap="round"/>` +
        `<path d="M12 10.2C16.5 12.2 19.5 13.8 21.6 15.6Q16.8 14.6 12 15.4Q7.2 14.6 2.4 15.6C4.5 13.8 7.5 12.2 12 10.2Z" fill="#347542" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/>` +
        `<path d="M12 7.2C15.8 9 18.6 10.5 20.4 12.2Q16.2 11.3 12 12Q7.8 11.3 3.6 12.2C5.4 10.5 8.2 9 12 7.2Z" fill="${tint}" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/>` +
        `<path d="M12 4.3C15 6 17.2 7.4 18.8 8.9Q15.4 8.2 12 8.7Q8.6 8.2 5.2 8.9C6.8 7.4 9 6 12 4.3Z" fill="#3f874c" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/>` +
        `<path d="M12 1.6C14 3.2 15.4 4.5 16.6 5.8Q14.3 5.3 12 5.7Q9.7 5.3 7.4 5.8C8.6 4.5 10 3.2 12 1.6Z" fill="${tint}" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"/>`
    } else {
      g =
        `<path d="M3 5Q10 3.2 20.5 5.6M11.5 4.3V8" fill="none" stroke="#6e4a2a" stroke-width="1.3" stroke-linecap="round"/>` +
        `<path d="M11.5 7.6C15.5 8.2 17.2 11.6 16.4 15.2C15.7 18.4 13.4 21 11.5 22.2C9.6 21 7.3 18.4 6.6 15.2C5.8 11.6 7.5 8.2 11.5 7.6Z" fill="${mixHex(pal.note, 0.45, '#8a5a3a')}" stroke="${INK}" stroke-width=".95"/>` +
        `<path d="M8.7 9.5L16 16.7M7 12.1L15.3 20M6.7 15.8L12.1 21.4M14.3 9.5L7 16.7M16 12.1L7.7 20M16.3 15.8L10.9 21.4" fill="none" stroke="${INK}" stroke-width=".75" stroke-linecap="round"/>`
    }
  } else if (species === 'bamboo') {
    if (season === 'sprout') g = shoot(12, 21, 4.6, 17)
    else if (season === 'grow')
      g =
        `<path d="M9.6 22L9.8 2H14.2L14.4 22Z" fill="#7fb04a" stroke="${INK}" stroke-width=".8"/><path d="M9 12H15" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/><path d="M11 14V20M11 3.5V10" fill="none" stroke="#c8e08a" stroke-width="1" stroke-linecap="round"/>` +
        leaf('oval', 9, 1.7, 14.2, 11.5, -25, '#5fae45', pal.note, r0())
    else if (season === 'bloom')
      g =
        `<path d="M3 6Q7 4 9 6" fill="none" stroke="#5f8a34" stroke-width=".9"/>` +
        [25, 55, 85].map((d, k) => leaf('oval', 14, 2.5, 8.5, 6, d, GREENS[k], pal.note, r0())).join('')
    else
      g =
        `<path d="M4.2 22V6.2L9.6 8.8V22Z" fill="#d8b648" stroke="${INK}" stroke-width=".85" stroke-linejoin="round"/><path d="M5.7 20.5V16.5M5.7 13.5V9.5" fill="none" stroke="#f5e28c" stroke-width="1" stroke-linecap="round"/><path d="M3.6 15H10.2" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>` +
        `<g transform="translate(6.9 7.5) rotate(25)"><ellipse rx="2.9" ry="1.35" fill="#f3e094" stroke="${INK}" stroke-width=".8"/><ellipse rx="1.55" ry=".68" fill="#6b5424" stroke="${INK}" stroke-width=".5"/></g>` +
        `<path d="M11.2 22V12.2H15.6V22Z" fill="#c8a23a" stroke="${INK}" stroke-width=".85" stroke-linejoin="round"/><ellipse cx="13.4" cy="12.2" rx="2.2" ry=".8" fill="#efe090" stroke="${INK}" stroke-width=".75"/><path d="M10.7 17.5H16.1" fill="none" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>` +
        leaf('oval', 8.5, 2.5, 14.5, 4.2, 42, '#f2c94c', pal.note, r0())
  } else {
    if (season === 'sprout') g = leaf('heart', 14.5, 9.8, 5.5, 18.5, -50, '#5fae45', pal.note, r0())
    else if (season === 'grow')
      g = line([{ x: 12, y: 22 }, { x: 12.4, y: 14 }, { x: 12, y: 9.5 }], '#5f9a3a', 1.3) + hollyBud(12, 8.5, 11.5, 1, pal.note) + leaf('heart', 7, 5, 12.3, 16, -20, '#4f9a3a', pal.note, r0())
    else if (season === 'bloom') g = hollyFlower(12, 12, 9.5, pal.note)
    else
      g =
        line([{ x: 11.8, y: 22.5 }, { x: 12.3, y: 14 }, { x: 11.8, y: 6.5 }], '#6f873c', 1.3) +
        [
          [8.8, 19.6],
          [15.2, 16.8],
          [8.8, 14],
          [15, 11.2],
        ]
          .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.25" fill="#c4ad66" stroke="${INK}" stroke-width=".75"/><circle cx="${x}" cy="${y}" r=".75" fill="#7a6230"/>`)
          .join('') +
        hollyFlower(11.8, 6.2, 4.2, mixHex(pal.note, 0.58, '#f0e2c8'), 15)
  }
  return wrapSvg(24, 24, g)
}

const SYNODIC_MS = 29.530588853 * 86_400_000
const NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14)

export function moonPhase(at = new Date()): number {
  return ((((at.getTime() - NEW_MOON_MS) / SYNODIC_MS) % 1) + 1) % 1
}
