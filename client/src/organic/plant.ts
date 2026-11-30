import { clamp01, fx1, hashStr, leafG, type Leaf, leafShape, blobPath, type Point, rng, type Rng, SMALL_LEAF, spline } from './noise'

// A plant's whole life is 100 steps, and each life is the next of three species. A life is a plan of stems, leaves
// and blooms, each with the step it appears, turns, falls or wilts. A leaf appears once its stem has grown past it.
export const STEPS_A_LIFE = 100
export const SPECIES = ['Maple', 'Sweet pea', 'Sunflower']
export const GREENS = ['#4f9a3a', '#5fae45', '#3f8a3a', '#72b84f']
const WOOD = '#7a5534'
const GREY = '#9d9384'
const STEM = '#4f8f3a'

interface Stem {
  p: Point[]
  w0: number
  w1: number
  born: number
  grow: number
  wood?: boolean
}
interface PlantLeaf {
  shape: Leaf
  x: number
  y: number
  deg: number
  born: number
  turn: number
  fall: number
  green: string
  final: string
  gx: number
  gy: number
  gdeg: number
  spin: number
}
interface Petal {
  deg: number
  fall: number
  shape: Leaf
  gx: number
  gy: number
  gdeg: number
}
interface Bloom {
  type: 'samara' | 'tendril' | 'pea' | 'head'
  x: number
  y: number
  born: number
  deg?: number
  fall?: number
  dir?: number
  wilt?: number
  side?: number
  open?: number
  petals?: Petal[]
}
interface Plan {
  stems: Stem[]
  leaves: PlantLeaf[]
  blooms: Bloom[]
  props: Stem[]
  sagDir: number
}

function hexMix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const x = p(a)
  const y = p(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * clamp01(t)).toString(16).padStart(2, '0')).join('')
}
const quad = ([a, c, b]: Point[], t: number) => {
  const u = 1 - t
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y }
}

function mkLeaf(P: Plan, r: Rng, kind: 'oval' | 'heart' | 'maple' | 'round', x: number, y: number, ang: number, len: number, wid: number, born: number, turn: number, finals: string[]) {
  const ground = r() < 0.45 ? { gx: 46 + r() * 48, gy: 148.5 + r() * 1.5 } : { gx: r() < 0.5 ? 8 + r() * 28 : 104 + r() * 28, gy: 191.5 + r() * 1.5 }
  P.leaves.push({
    shape: leafShape(kind, len, wid, r),
    x,
    y,
    deg: (ang * 180) / Math.PI,
    born,
    turn,
    fall: Math.min(92, turn + 5 + r() * 7),
    green: GREENS[Math.floor(r() * 4)],
    final: finals[Math.floor(r() * finals.length)],
    ...ground,
    gdeg: (r() - 0.5) * 70 + (r() < 0.5 ? 0 : 180),
    spin: r() < 0.5 ? -1 : 1,
  })
}

function sprout(P: Plan, r: Rng) {
  P.stems.push({ p: [{ x: 70, y: 151 }, { x: 70.5, y: 146 }, { x: 70, y: 141 }], w0: 1.8, w1: 1.4, born: 0.6, grow: 2.4 })
  // Long and spread flat, since two round leaves at the base of a bare stem read as something else.
  mkLeaf(P, r, 'oval', 70, 141.2, -2.65, 9, 2.4, 3, 13, ['#c9b24a'])
  mkLeaf(P, r, 'oval', 70, 141.2, -0.5, 9, 2.4, 3, 14, ['#c9b24a'])
}

function maplePlan(r: Rng): Plan {
  const P: Plan = { stems: [], leaves: [], blooms: [], props: [], sagDir: r() < 0.5 ? -1 : 1 }
  sprout(P, r)
  const finals = ['#f2b33d', '#e8700a', '#d9442e', '#c2302a', '#e9573f', '#f0c43a']
  const grow = (x: number, y: number, ang: number, len: number, w: number, depth: number, born: number) => {
    const ex = x + Math.cos(ang) * len
    const ey = y + Math.sin(ang) * len
    const bend = (r() - 0.5) * len * 0.3
    const p = [{ x, y }, { x: (x + ex) / 2 - Math.sin(ang) * bend, y: (y + ey) / 2 + Math.cos(ang) * bend }, { x: ex, y: ey }]
    const dur = 5 + depth * 2.5
    P.stems.push({ p, w0: w, w1: w * 0.7, born, grow: dur, wood: true })
    const end = born + dur
    const outer = depth / 4
    const t = 0.5 + r() * 0.3
    const q = quad(p, t)
    const side = (r() < 0.5 ? -1 : 1) * (0.9 + r() * 0.5)
    const size = 9 + r() * 2
    const late = 0.4 + r() * 3
    // The trunk's first leaf comes as the trunk reaches it, so the young trunk never stands bare.
    mkLeaf(P, r, 'maple', q.x, q.y, ang + side, size, 4.4, born + dur * t + (depth ? late : 0), 64 + outer * 8 + r() * 10, finals)
    if (depth === 4 || len < 6) {
      for (let i = 0; i < 3; i++)
        mkLeaf(P, r, 'maple', ex, ey, ang + (i - 1) * 0.95 + (r() - 0.5) * 0.4, 9.5 + r() * 3, 4.8, Math.min(58, end + 0.3 + r() * 5), 66 + outer * 8 + r() * 10, finals)
      if (r() < 0.45) P.blooms.push({ type: 'samara', x: ex, y: ey, deg: (ang * 180) / Math.PI + 90, born: Math.max(end + 1, 44 + r() * 10), fall: 66 + r() * 12 })
      return
    }
    const n = depth === 0 ? 2 : r() < 0.35 ? 3 : 2
    for (let k = 0; k < n; k++) grow(ex, ey, ang + (k - (n - 1) / 2) * 0.62 + (r() - 0.5) * 0.3, len * (0.72 + r() * 0.1), w * 0.68, depth + 1, end - 0.3 + r() * 2)
  }
  grow(70, 151, -Math.PI / 2 + (r() - 0.5) * 0.12, 30, 5.6, 0, 2)
  return P
}

function sunPlan(r: Rng): Plan {
  const P: Plan = { stems: [], leaves: [], blooms: [], props: [], sagDir: r() < 0.5 ? -1 : 1 }
  sprout(P, r)
  let x = 70
  let y = 151
  const nodes: { x: number; y: number; reached: number }[] = []
  for (let i = 0; i < 7; i++) {
    const len = 15 - i * 0.6
    const ang = -Math.PI / 2 + (r() - 0.5) * 0.2
    const ex = x + Math.cos(ang) * len
    const ey = y + Math.sin(ang) * len
    const born = 2 + i * 5.2
    P.stems.push({ p: [{ x, y }, { x: (x + ex) / 2 + (r() - 0.5) * 3, y: (y + ey) / 2 }, { x: ex, y: ey }], w0: 4.6 - i * 0.35, w1: 4.3 - i * 0.35, born, grow: 5.6 })
    nodes.push({ x: ex, y: ey, reached: born + 5.6 })
    x = ex
    y = ey
  }
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1
    const n = nodes[i]
    const ang = side > 0 ? -0.25 - r() * 0.35 : Math.PI + 0.25 + r() * 0.35
    mkLeaf(P, r, 'heart', n.x, n.y, ang, 24 - i * 2.2, 9.5 - i * 0.7, n.reached + 0.3, 66 + i * 2.2 + r() * 4, ['#c7a23c', '#b58b3a', '#d2b04a'])
  }
  const top = nodes[6]
  P.blooms.push({
    type: 'head',
    x: top.x,
    y: top.y,
    born: top.reached + 0.5,
    open: 46,
    dir: r() < 0.5 ? -1 : 1,
    petals: Array.from({ length: 18 }, (_, i) => ({ deg: i * 20 + r() * 6, fall: 70 + r() * 14, shape: leafShape('oval', 14, 3.3, r), gx: 46 + r() * 48, gy: 148.5 + r() * 1.5, gdeg: r() * 360 })),
  })
  return P
}

function peaPlan(r: Rng): Plan {
  const P: Plan = { stems: [], leaves: [], blooms: [], props: [], sagDir: -1 }
  P.props.push({ p: [{ x: 80, y: 153 }, { x: 81, y: 95 }, { x: 82, y: 36 }], w0: 2.8, w1: 1.9, born: 0, grow: 50, wood: true })
  sprout(P, r)
  const ph = r() * 6
  let px = 72
  let py = 146
  for (let i = 0; i < 15; i++) {
    const y = 146 - (i + 1) * 7.4
    const x = 80 + Math.sin(i * 0.95 + ph) * 7
    const born = 3 + i * 3.1
    const reached = born + 3.6
    P.stems.push({ p: [{ x: px, y: py }, { x: (px + x) / 2 + Math.sin(i * 1.7) * 3, y: (py + y) / 2 }, { x, y }], w0: 3.1 - i * 0.06, w1: 3 - i * 0.06, born, grow: 3.6 })
    for (const side of [-1, 1])
      mkLeaf(P, r, 'oval', x, y, side > 0 ? -0.45 - r() * 0.35 : Math.PI + 0.45 + r() * 0.35, 9.5 + r() * 2, 4.1, reached + 0.3, 68 + i * 0.8 + r() * 6, ['#d9c458', '#c8b04a', '#e0c96a'])
    if (i % 2 && i >= 2) P.blooms.push({ type: 'tendril', x, y, dir: i % 4 === 1 ? 1 : -1, born: reached + 0.8 })
    if (i >= 5) {
      const side = i % 2 ? 1 : -1
      const b = Math.max(reached + 2, 34 + (i - 5) * 2 + r() * 4)
      P.blooms.push({ type: 'pea', x: x + side * 6, y: y - 1, born: b, wilt: b + 12 + r() * 5, side })
    }
    px = x
    py = y
  }
  return P
}

const plans = new Map<number, Plan>()
function planOf(life: number) {
  if (!plans.has(life)) plans.set(life, [maplePlan, peaPlan, sunPlan][life % 3](rng(hashStr('plant' + life))))
  return plans.get(life)!
}

function stemD(seg: Stem, g: number, s: number) {
  const n = Math.max(2, Math.ceil(12 * g))
  const L: Point[] = []
  const R: Point[] = []
  const thick = 0.45 + 0.55 * clamp01((s - seg.born) / 40)
  const [a, c, b] = seg.p
  for (let i = 0; i <= n; i++) {
    const t = (g * i) / n
    const p = quad(seg.p, t)
    let tx = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x)
    let ty = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y)
    const l = Math.hypot(tx, ty) || 1
    tx /= l
    ty /= l
    const w = ((seg.w0 + (seg.w1 - seg.w0) * t) * (seg.wood ? thick : 1) * (i === n && g < 1 ? 0.5 : 1)) / 2
    L.push({ x: p.x - ty * w, y: p.y + tx * w })
    R.push({ x: p.x + ty * w, y: p.y - tx * w })
  }
  return spline(L, false) + spline(R.reverse(), false, 'L') + 'Z'
}

const pots = new Map<number, string>()
function pot(life: number) {
  if (!pots.has(life)) {
    const r = rng(hashStr('pot' + life))
    const j = () => (r() - 0.5) * 1.4
    const body: Point[] = []
    for (let i = 0; i <= 8; i++) body.push({ x: 40 + i * 7.5 + j(), y: 157 + j() * 0.3 })
    for (let i = 0; i <= 6; i++) body.push({ x: 100 - i * 1 + j() * 0.4, y: 159 + i * 5.3 })
    for (let i = 8; i >= 0; i--) body.push({ x: 46 + i * 6 + j(), y: 191 + j() * 0.4 })
    for (let i = 6; i >= 0; i--) body.push({ x: 40 + i * 1 + j() * 0.4, y: 159 + i * 5.3 })
    const rim = blobPath(70, 10, 'rim' + life, { amp: 0.8, r: 3 })
    pots.set(
      life,
      `<path d="${spline(body, true)}" style="fill:var(--note)" stroke="var(--ink)" stroke-width="1.1"/>
      <path d="${rim}" transform="translate(35 147.5)" style="fill:color-mix(in oklab, var(--note) 70%, #fff)" stroke="var(--ink)" stroke-width="1.1"/>
      <ellipse class="soil" cx="70" cy="149.2" rx="30.5" ry="2.4" fill="#5b3d2a" stroke="var(--ink)" stroke-width=".6"/>`,
    )
  }
  return pots.get(life)!
}

const ease = (t: number) => 1 - (1 - t) * (1 - t)

// The plant at `step` of a life (0 to 100, fractional while it grows), as SVG in the note's color and the page's ink.
export function plantSvg(life: number, s: number) {
  const P = planOf(life)
  const species = life % 3
  const sag = clamp01((s - 93) / 6)
  const decline = clamp01((s - 86) / 10)
  let back = ''
  let stems = ''
  let leaves = ''
  let blooms = ''
  let ground = ''
  for (const seg of P.props) back += `<path d="${stemD(seg, clamp01((s - seg.born) / seg.grow), 99)}" fill="${hexMix(WOOD, GREY, decline * 0.4)}" stroke="var(--ink)" stroke-width=".5"/>`
  for (const seg of P.stems) {
    const g = clamp01((s - seg.born) / seg.grow)
    if (g <= 0) continue
    const c = seg.wood ? WOOD : species === 2 ? hexMix(STEM, '#9c8a52', (s - 78) / 12) : hexMix(STEM, '#a2915a', (s - 80) / 10)
    stems += `<path d="${stemD(seg, g, s)}" fill="${hexMix(c, GREY, decline)}" stroke="var(--ink)" stroke-width=".5"/>`
  }
  for (const L of P.leaves) {
    if (s < L.born) continue
    const fade = (s - L.turn) / 6
    const turned = hexMix(L.green, L.final, fade)
    if (s < L.fall) {
      leaves += leafG(L.shape, L.x, L.y, L.deg, 0.06 + 0.94 * ease(clamp01((s - L.born) / 5)), turned, fade)
      continue
    }
    const f = s - L.fall
    const brown = hexMix(L.final, '#8f6b4a', (f - 1) / 10)
    if (f < 1) {
      const x = L.x + (L.gx - L.x) * f + Math.sin(f * Math.PI * 2.5) * 7 * (1 - f)
      const y = L.y + (L.gy - L.y) * f * f
      ground += leafG(L.shape, x, y, L.deg + f * 200 * L.spin, 1, L.final, 1)
    } else ground += leafG(L.shape, L.gx, L.gy, L.gdeg, 0.75, brown, 1)
  }
  for (const B of P.blooms) {
    if (s < B.born) continue
    if (B.type === 'samara' && s < B.fall!) {
      const c = hexMix('#d94b3b', '#9b6a3d', (s - 64) / 8)
      const sc = 0.1 + 0.9 * ease(clamp01((s - B.born) / 5))
      blooms += leafG(SMALL_LEAF, B.x, B.y, B.deg! - 25, sc * 0.8, c, 0.35) + leafG(SMALL_LEAF, B.x, B.y, B.deg! + 25, sc * 0.8, c, 0.35)
    } else if (B.type === 'tendril') {
      const g = clamp01((s - B.born) / 4)
      const pts: Point[] = []
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * g
        const a = t * Math.PI * 3.2
        const rad = 4.2 * (1 - t) + 0.6
        pts.push({ x: B.x + B.dir! * (5 + Math.cos(a) * rad - rad), y: B.y - 2 - Math.sin(a) * rad })
      }
      blooms += `<path d="${spline(pts, false)}" fill="none" stroke="${hexMix(hexMix(STEM, '#a2915a', (s - 80) / 10), GREY, decline)}" stroke-width="1" stroke-linecap="round"/>`
    } else if (B.type === 'pea') {
      if (s < B.wilt!) {
        const o = 0.15 + 0.85 * ease(clamp01((s - B.born) / 3))
        blooms += `<g transform="translate(${fx1(B.x)} ${fx1(B.y)}) scale(${o.toFixed(2)})" stroke="var(--ink)" stroke-width=".7">
          <ellipse cx="0" cy="-2.4" rx="4.2" ry="3.6" style="fill:var(--note)"/><ellipse cx="-2.3" cy="1.2" rx="2.6" ry="2.1" style="fill:color-mix(in oklab, var(--note) 68%, #fff)"/><ellipse cx="2.3" cy="1.2" rx="2.6" ry="2.1" style="fill:color-mix(in oklab, var(--note) 68%, #fff)"/></g>`
      } else {
        const pg = 0.3 + 0.7 * clamp01((s - B.wilt!) / 6)
        blooms += leafG(SMALL_LEAF, B.x, B.y, 90 + B.side! * 15, pg * 1.1, hexMix(hexMix('#79b94b', '#a07d4c', (s - 76) / 10), GREY, decline), 1)
      }
    } else if (B.type === 'head') {
      const bud = clamp01((s - B.born) / 6)
      const open = clamp01((s - B.open!) / 8)
      const wilt = clamp01((s - 68) / 10)
      const nod = clamp01((s - 74) / 16) * 65 * B.dir!
      let g = ''
      if (open > 0)
        for (const p of B.petals!) {
          if (s >= p.fall) continue
          const a = (p.deg * Math.PI) / 180
          g += leafG(p.shape, Math.cos(a) * 5.5, Math.sin(a) * 5.5, p.deg + wilt * 30, 0.25 + 0.75 * open, hexMix(hexMix('#FFD23F', '#c99a2e', wilt), GREY, decline), 1)
        }
      const rad = 1.5 + 4.2 * bud + 1.8 * open
      const disk = open > 0 ? hexMix('#6b3f1f', GREY, decline * 0.6) : '#5f9e3f'
      g += `<circle r="${fx1(rad)}" style="fill:${open > 0 ? `color-mix(in oklab, var(--note) 35%, ${disk})` : disk}" stroke="var(--ink)" stroke-width=".8"/>`
      const seeds = Math.floor(clamp01((s - 56) / 14) * 34)
      for (let i = 0; i < seeds; i++) {
        const a = i * 2.4
        const rr = 1.1 * Math.sqrt(i + 0.5)
        g += `<circle cx="${fx1(Math.cos(a) * rr)}" cy="${fx1(Math.sin(a) * rr)}" r=".55" fill="#e9c46a"/>`
      }
      blooms += `<g transform="translate(${fx1(B.x)} ${fx1(B.y)}) rotate(${Math.round(nod)})">${g}</g>`
      for (const p of B.petals!) if (s >= p.fall + 1) ground += leafG(p.shape, p.gx, p.gy, p.gdeg, 0.5, hexMix('#e3b43a', '#9c7a3d', (s - p.fall) / 10), 1)
    }
  }
  const seed = (x: number) => `<ellipse cx="${x}" cy="149" rx="2.6" ry="1.6" fill="#8a5a3b" stroke="var(--ink)" stroke-width=".6"/>`
  return `<svg viewBox="0 0 140 196" aria-hidden="true">${back}<g transform="rotate(${fx1(sag * 14 * P.sagDir)} 70 150)">${stems}${leaves}${blooms}</g>
    ${pot(life)}${s < 1.8 ? seed(70) : ''}${s >= 97 ? seed(76) : ''}${ground}</svg>`
}
