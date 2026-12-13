import { blobPath, fx1, hashStr, LEAF_GREEN, LINE_LEAF, LINE_LEAF2, leafG, lineCenter, linePath, ringPath, rng, tickPath } from './noise'

type Kind = 'card' | 'blob' | 'ring' | 'under' | 'over' | 'side'
interface Spec {
  kind: Kind
  r?: number
  // How far the fill reaches past the element on each side.
  out?: number
  // Distance from the element's bottom edge when it shouldn't bleed below, as for the note's header.
  bottom?: number
  amp?: number
  // How far the fill sits inside the ring.
  gap?: number
}

// What each of the app's hooks draws around it. The element's size and key decide the drawing.
const TARGETS: [string, (el: HTMLElement) => Spec][] = [
  ['[data-window], [data-popover], [data-box]', () => ({ kind: 'card', r: 16 })],
  ['[data-field]', () => ({ kind: 'card', r: 10 })],
  ['[data-row], [data-ghost]', (el) => el.hasAttribute('data-active') || el.getAttribute('aria-selected') === 'true' ? { kind: 'card', r: 12, gap: 4 } : { kind: 'blob', r: 12 }],
  ['[data-tabs] [aria-pressed="true"]', () => ({ kind: 'ring', r: 16 })],
  ['.note-header', () => ({ kind: 'blob', r: 4, out: 6, bottom: 1, amp: 2.4 })],
  ['aside', () => ({ kind: 'side' })],
  ['aside > header', () => ({ kind: 'under' })],
  ['aside > footer, [data-toolbar]', () => ({ kind: 'over' })],
]
const SELECTOR = TARGETS.map(([selector]) => selector).join(',')

// How far a twig and its monthly extra reach past a bar.
const TWIG = 19

// Known and accepted: a window dragged to every width fills this, so it starts over past a few thousand drawings.
const drawn = new Map<string, { fill?: string; ink?: string; deco?: string; card?: string }>()
const url = (svg: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`
const svg = (w: number, h: number, body: string, stretch = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"${stretch}>${body}</svg>`
const STRETCH = ' preserveAspectRatio="none"'

const darkQuery = matchMedia('(prefers-color-scheme: dark)')
const isDark = () => {
  const theme = document.documentElement.dataset.theme
  return theme ? theme === 'dark' : darkQuery.matches
}

function monthTwig(month: number, px: number, py: number, ex: number, ey: number, base: number, ink: string) {
  const a1 = base - 34
  const a2 = base + 32
  // Grow side details into the open pocket opposite the twig's lean.
  const dir = base < -90 ? 1 : -1
  const leaves = (c1 = LEAF_GREEN, c2 = '#6fb64f') =>
    leafG(LINE_LEAF, ex, ey, a1, 1, c1, ink) + leafG(LINE_LEAF2, ex, ey, a2, 0.9, c2, ink)

  if (month === 0) {
    // Puffy white snow caps sitting on the upper rim of each leaf, a small white drift at the foot, and three falling snow dots.
    const cap = (deg: number, len: number, wid: number, sc: number) => {
      const s = Math.cos((deg * Math.PI) / 180) < 0 ? 1 : -1
      const lx = (u: number) => fx1(u * len)
      const ly = (v: number) => fx1(s * v * wid)
      const w = (n: number) => (n / sc).toFixed(2)
      const body =
        `M${lx(0.18)} ${ly(0.46)}` +
        `C${lx(0.22)} ${ly(1.24)} ${lx(0.42)} ${ly(1.52)} ${lx(0.6)} ${ly(1.34)}` +
        `C${lx(0.8)} ${ly(1.22)} ${lx(1.04)} ${ly(0.82)} ${lx(1.02)} ${ly(0.1)}` +
        `C${lx(0.98)} ${ly(-0.18)} ${lx(0.86)} ${ly(-0.04)} ${lx(0.74)} ${ly(0.22)}` +
        `C${lx(0.58)} ${ly(0.48)} ${lx(0.38)} ${ly(0.56)} ${lx(0.18)} ${ly(0.46)}Z`
      const shade = `M${lx(0.28)} ${ly(0.54)}Q${lx(0.58)} ${ly(0.56)} ${lx(0.9)} ${ly(0.16)}`
      return (
        `<g transform="translate(${fx1(ex)} ${fx1(ey)}) rotate(${Math.round(deg)}) scale(${sc.toFixed(2)})">` +
        `<path d="${body}" fill="#ffffff"/>` +
        `<path d="${shade}" fill="none" stroke="#d4dfe9" stroke-width="${w(0.7)}" stroke-linecap="round"/>` +
        `<path d="${body}" fill="none" stroke="${ink}" stroke-width="${w(0.75)}" stroke-linejoin="round"/>` +
        `</g>`
      )
    }
    const drift =
      `M${fx1(px - dir * 5.2)} ${fx1(py)}` +
      `C${fx1(px - dir * 4.4)} ${fx1(py - 2.6)} ${fx1(px - dir * 1.4)} ${fx1(py - 3.0)} ${fx1(px + dir * 0.6)} ${fx1(py - 2.7)}` +
      `C${fx1(px + dir * 2.8)} ${fx1(py - 5.1)} ${fx1(px + dir * 6.4)} ${fx1(py - 4.2)} ${fx1(px + dir * 8.6)} ${fx1(py)}Z`
    const driftShade = `M${fx1(px - dir * 3.4)} ${fx1(py - 0.65)}Q${fx1(px + dir * 2.2)} ${fx1(py - 0.85)} ${fx1(px + dir * 6.8)} ${fx1(py - 0.55)}`
    const flake = (fx: number, fy: number, r: number) =>
      `<circle cx="${fx1(fx)}" cy="${fx1(fy)}" r="${r}" fill="#ffffff" stroke="${ink}" stroke-width=".55"/>`
    return (
      leaves() +
      cap(a1, 12, 4.4, 1) +
      cap(a2, 10, 3.8, 0.9) +
      `<path d="${drift}" fill="#ffffff"/>` +
      `<path d="${driftShade}" fill="none" stroke="#d4dfe9" stroke-width=".75" stroke-linecap="round"/>` +
      `<path d="${drift}" fill="none" stroke="${ink}" stroke-width=".75" stroke-linejoin="round"/>` +
      flake(px + dir * 9.8, py - 15.0, 1.45) +
      flake(px + dir * 14.4, py - 10.6, 1.25) +
      flake(px + dir * 11.4, py - 6.4, 1.15)
    )
  }
  if (month === 1) {
    const catkin = (cx: number, cy: number, rad: number) =>
      `<circle cx="${fx1(cx)}" cy="${fx1(cy)}" r="${rad}" fill="#cfd6df" stroke="${ink}" stroke-width=".75"/>` +
      `<circle cx="${fx1(cx - 0.4)}" cy="${fx1(cy - 0.5)}" r="${fx1(rad * 0.56)}" fill="#f6f8fb"/>` +
      `<path d="M${fx1(cx - dir * 1.6)} ${fx1(cy + 1.2)}Q${fx1(cx)} ${fx1(cy + 2.8)} ${fx1(cx + dir * 1.6)} ${fx1(cy + 1.2)}Q${fx1(cx)} ${fx1(cy + 0.7)} ${fx1(cx - dir * 1.6)} ${fx1(cy + 1.2)}Z" fill="#704c2e" stroke="${ink}" stroke-width=".55"/>`
    return (
      leaves() +
      `<path d="M${fx1(px + dir * 1.6)} ${fx1(py - 1)}Q${fx1(px + dir * 8.5)} ${fx1(py - 2.4)} ${fx1(px + dir * 15.2)} ${fx1(py - 12.2)}" fill="none" stroke="#6b5a3a" stroke-width="1.2" stroke-linecap="round"/>` +
      catkin(px + dir * 7.2, py - 4.2, 2.3) +
      catkin(px + dir * 12.6, py - 6.8, 2.5) +
      catkin(px + dir * 14.8, py - 12.6, 2.2)
    )
  }
  if (month === 2) {
    const cx = px + dir * 9.8
    return (
      leaves() +
      `<path d="M${fx1(cx)} ${fx1(py)}L${fx1(cx)} ${fx1(py - 4)}M${fx1(cx - 0.6)} ${fx1(py)}Q${fx1(cx - 3.2)} ${fx1(py - 2.8)} ${fx1(cx - 4.6)} ${fx1(py - 5.6)}M${fx1(cx + 0.6)} ${fx1(py)}Q${fx1(cx + 3.2)} ${fx1(py - 2.8)} ${fx1(cx + 4.6)} ${fx1(py - 5.6)}" fill="none" stroke="#4f9a3a" stroke-width="1.15" stroke-linecap="round"/>` +
      `<g transform="translate(${fx1(cx)} ${fx1(py - 3.6)})">` +
      `<path d="M0 0C-4 -.9 -4.8 -4.8 -3.3 -9C-1.5 -7.2 -.6 -4 0 0Z" fill="#7c4bc4" stroke="${ink}" stroke-width=".75" stroke-linejoin="round"/>` +
      `<path d="M0 0C4 -.9 4.8 -4.8 3.3 -9C1.5 -7.2 .6 -4 0 0Z" fill="#7c4bc4" stroke="${ink}" stroke-width=".75" stroke-linejoin="round"/>` +
      `<ellipse cx="0" cy="-7" rx="1.45" ry="2.1" fill="#ffad1f" stroke="${ink}" stroke-width=".5"/>` +
      `<path d="M0 0C-2.7 -1.1 -2.8 -5 0 -7.2C2.8 -5 2.7 -1.1 0 0Z" fill="#a876ef" stroke="${ink}" stroke-width=".75" stroke-linejoin="round"/>` +
      `</g>`
    )
  }
  if (month === 3) {
    const deg = base <= -90 ? a1 : a2
    const len = base <= -90 ? 12 : 9
    const rad = (deg * Math.PI) / 180
    const tx = ex + Math.cos(rad) * len
    const ty = ey + Math.sin(rad) * len
    return (
      leaves() +
      `<g transform="translate(${fx1(tx)} ${fx1(ty + 0.9)})">` +
      `<path d="M0 -.5V.2C-.6 1.9 -2.3 3.3 -2.3 4.6A2.3 2.3 0 1 0 2.3 4.6C2.3 3.3 .6 1.9 0 .2Z" fill="#63bdf2" stroke="${ink}" stroke-width=".75" stroke-linejoin="round"/>` +
      `<path d="M-.8 4A1.1 1.1 0 0 1 -.3 5.3" fill="none" stroke="#fff" stroke-width=".85" stroke-linecap="round"/>` +
      `</g>`
    )
  }
  if (month === 4) {
    const bell = (bx: number, by: number, sc: number) =>
      `<g transform="translate(${fx1(bx)} ${fx1(by)}) scale(${sc})">` +
      `<path d="M0 0L0 1.3" fill="none" stroke="#539640" stroke-width="${(0.9 / sc).toFixed(2)}" stroke-linecap="round"/>` +
      `<path d="M0 1.2C-2.1 1.4 -2.5 3 -2.6 4.4Q-1.3 3.6 0 4.5Q1.3 3.6 2.6 4.4C2.5 3 2.1 1.4 0 1.2Z" fill="#fbfcf8" stroke="${ink}" stroke-width="${(0.75 / sc).toFixed(2)}" stroke-linejoin="round"/>` +
      `<path d="M-1.5 3.4Q0 3.9 1.5 3.4" fill="none" stroke="#d5e5ce" stroke-width="${(0.6 / sc).toFixed(2)}" stroke-linecap="round"/>` +
      `</g>`
    return (
      leaves() +
      `<path d="M${fx1(px + dir * 2.5)} ${fx1(py)}C${fx1(px + dir * 2.5)} ${fx1(py - 12.5)} ${fx1(px + dir * 10.5)} ${fx1(py - 18.2)} ${fx1(px + dir * 18.5)} ${fx1(py - 10.2)}" fill="none" stroke="#539640" stroke-width="1.15" stroke-linecap="round"/>` +
      bell(px + dir * 7.6, py - 13.8, 1) +
      bell(px + dir * 12.8, py - 13.5, 0.92) +
      bell(px + dir * 17.6, py - 10.7, 0.84)
    )
  }
  if (month === 5) {
    const sx = px + dir * 9.2
    const sy = py - 8.8
    return (
      leaves() +
      `<path d="M${fx1(ex)} ${fx1(ey)}Q${fx1(px + dir * 5.8)} ${fx1(ey - 3.6)} ${fx1(sx)} ${fx1(sy)}" fill="none" stroke="#4f8f3a" stroke-width="1.1" stroke-linecap="round"/>` +
      `<g transform="translate(${fx1(sx)} ${fx1(sy)}) rotate(${dir * -12})">` +
      `<path d="M0 .6C-3.4 .3 -4 3 -2.6 5.4C-1.4 7.2 0 7.7 0 7.7C0 7.7 1.4 7.2 2.6 5.4C4 3 3.4 .3 0 .6Z" fill="#e53935" stroke="${ink}" stroke-width=".8" stroke-linejoin="round"/>` +
      `<circle cx="-1.3" cy="2.9" r=".42" fill="#ffe484"/><circle cx="0" cy="3.5" r=".42" fill="#ffe484"/><circle cx="1.3" cy="2.9" r=".42" fill="#ffe484"/><circle cx="-.8" cy="5.2" r=".4" fill="#ffe484"/><circle cx=".8" cy="5.2" r=".4" fill="#ffe484"/>` +
      `<path d="M-3.1 1.1L-1.2 .2L0 -.8L1.2 .2L3.1 1.1L1.4 2L0 1.3L-1.4 2Z" fill="#4f9a3a" stroke="${ink}" stroke-width=".65" stroke-linejoin="round"/>` +
      `</g>`
    )
  }
  if (month === 6) {
    const c1x = px + dir * 6.6
    const c1y = py - 4.2
    const c2x = px + dir * 11.8
    const c2y = py - 5.4
    const cherry = (cx: number, cy: number, rad: number, fill: string) =>
      `<circle cx="${fx1(cx)}" cy="${fx1(cy)}" r="${rad}" fill="${fill}" stroke="${ink}" stroke-width=".8"/>` +
      `<path d="M${fx1(cx - 1.3)} ${fx1(cy - 0.5)}A1.5 1.5 0 0 1 ${fx1(cx - 0.2)} ${fx1(cy - 1.5)}" fill="none" stroke="#ffd8d8" stroke-width=".9" stroke-linecap="round"/>`
    return (
      leaves() +
      `<path d="M${fx1(ex)} ${fx1(ey)}Q${fx1(px + dir * 5.2)} ${fx1(ey - 4.2)} ${fx1(c1x)} ${fx1(c1y - 2.6)}M${fx1(ex)} ${fx1(ey)}Q${fx1(px + dir * 9.5)} ${fx1(ey - 5.2)} ${fx1(c2x)} ${fx1(c2y - 2.5)}" fill="none" stroke="#5a8f34" stroke-width="1.05" stroke-linecap="round"/>` +
      cherry(c2x, c2y, 2.9, '#df2932') +
      cherry(c1x, c1y, 3, '#cc1f28')
    )
  }
  if (month === 7) {
    const drupes = [[-1.1, -1.2], [1.1, -1.2], [-1.7, 0.3], [0, 0.2], [1.7, 0.3], [-0.9, 1.7], [0.9, 1.7]]
    const berry = (bx: number, by: number, sc: number) =>
      `<g transform="translate(${fx1(bx)} ${fx1(by)}) scale(${sc})">` +
      drupes.map(([dx, dy]) => `<circle cx="${dx}" cy="${dy}" r="1.75" fill="${ink}"/>`).join('') +
      drupes.map(([dx, dy]) => `<circle cx="${dx}" cy="${dy}" r="1.2" fill="#322147"/>`).join('') +
      `<circle cx="-1.3" cy="-1.5" r=".42" fill="#d8c8f0"/><circle cx="-.2" cy="-.1" r=".42" fill="#d8c8f0"/><circle cx="1.4" cy="0" r=".38" fill="#d8c8f0"/>` +
      `<path d="M-2 -2.1L0 -1.3L2 -2.1L.7 -2.9L0 -2.1L-.7 -2.9Z" fill="#4f9a3a" stroke="${ink}" stroke-width=".45" stroke-linejoin="round"/>` +
      `</g>`
    const b1x = px + dir * 6.8
    const b1y = py - 4.6
    const b2x = px + dir * 12
    const b2y = py - 9.2
    const b3x = px + dir * 13.6
    const b3y = py - 3.8
    return (
      leaves() +
      `<path d="M${fx1(ex)} ${fx1(ey)}Q${fx1(px + dir * 6.5)} ${fx1(ey - 2.6)} ${fx1(b2x)} ${fx1(b2y - 1.8)}M${fx1(px + dir * 6.2)} ${fx1(ey - 1.2)}L${fx1(b1x)} ${fx1(b1y - 1.8)}M${fx1(px + dir * 10)} ${fx1(py - 7.4)}L${fx1(b3x)} ${fx1(b3y - 1.8)}" fill="none" stroke="#5a8f34" stroke-width="1" stroke-linecap="round"/>` +
      berry(b2x, b2y, 0.92) +
      berry(b3x, b3y, 0.85) +
      berry(b1x, b1y, 1)
    )
  }
  if (month === 8) {
    const ax = px + dir * 9.2
    const ay = py - 8.6
    return (
      leaves() +
      `<path d="M${fx1(ex)} ${fx1(ey)}Q${fx1(px + dir * 6)} ${fx1(ey - 3.4)} ${fx1(ax)} ${fx1(ay - 1.6)}" fill="none" stroke="#6b5a3a" stroke-width="1.2" stroke-linecap="round"/>` +
      `<g transform="translate(${fx1(ax)} ${fx1(ay)}) rotate(${dir * -14})">` +
      `<path d="M-2.7 1.8C-2.8 5 -1.5 6.8 0 7.4C1.5 6.8 2.8 5 2.7 1.8Z" fill="#ba7f42" stroke="${ink}" stroke-width=".8" stroke-linejoin="round"/>` +
      `<path d="M-1.3 2.8Q-1.4 4.8 -.6 5.8" fill="none" stroke="#e4b378" stroke-width=".9" stroke-linecap="round"/>` +
      `<path d="M-3.4 2.1C-3.4 -.4 -1.8 -1.4 0 -1.4C1.8 -1.4 3.4 -.4 3.4 2.1Q0 2.7 -3.4 2.1Z" fill="#6e4927" stroke="${ink}" stroke-width=".8" stroke-linejoin="round"/>` +
      `<path d="M-2.1 .2L-.7 2.1M0 -1.1L1.5 2M2.1 .2L.7 2.1M0 -1.1L-1.5 2" fill="none" stroke="${ink}" stroke-width=".5" opacity=".65"/>` +
      `<path d="M0 -1.4L0 -2.6" fill="none" stroke="#6b5a3a" stroke-width="1.2" stroke-linecap="round"/>` +
      `</g>`
    )
  }
  if (month === 9) {
    const mx = px + dir * 9
    return (
      leaves('#e87a24', '#c93b2b') +
      `<g transform="translate(${fx1(mx)} ${fx1(py)})">` +
      `<path d="M-1.4 0C-1.3 -1.6 -1.1 -2.8 -1.1 -3.6L1.1 -3.6C1.1 -2.8 1.3 -1.6 1.4 0Z" fill="#f3e7cf" stroke="${ink}" stroke-width=".75" stroke-linejoin="round"/>` +
      `<path d="M-4.4 -3.2C-4.3 -6.8 -2.1 -8 0 -8C2.1 -8 4.3 -6.8 4.4 -3.2Q0 -2.4 -4.4 -3.2Z" fill="#d6412f" stroke="${ink}" stroke-width=".8" stroke-linejoin="round"/>` +
      `<circle cx="-2" cy="-5" r=".8" fill="#fff6e5"/><circle cx=".6" cy="-6.3" r=".7" fill="#fff6e5"/><circle cx="2.2" cy="-4.6" r=".65" fill="#fff6e5"/>` +
      `</g>`
    )
  }
  if (month === 10) {
    const rad = (a2 * Math.PI) / 180
    const sx = ex + Math.cos(rad) * 6.5
    const sy = ey + Math.sin(rad) * 6.5
    const crystal = (cx: number, cy: number, r: number) => {
      const dx = fx1(r * 0.866)
      const dy = fx1(r * 0.5)
      const d = `M0 ${-r}V${r}M${-dx} ${-dy}L${dx} ${dy}M${-dx} ${dy}L${dx} ${-dy}`
      return `<g transform="translate(${fx1(cx)} ${fx1(cy)})"><path d="${d}" fill="none" stroke="#5da4d6" stroke-width="1.35" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#f5fbff" stroke-width=".65" stroke-linecap="round"/></g>`
    }
    return (
      `<path d="M${fx1(ex)} ${fx1(ey)}L${fx1(sx)} ${fx1(sy)}" fill="none" stroke="#6b5a3a" stroke-width="1.3" stroke-linecap="round"/>` +
      `<path d="M${fx1(px)} ${fx1(py - 0.8)}L${fx1(ex)} ${fx1(ey - 0.8)}L${fx1(sx)} ${fx1(sy - 0.8)}" fill="none" stroke="#c8e8ff" stroke-width=".9" stroke-linecap="round"/>` +
      leafG(LINE_LEAF, ex, ey, a1, 1, '#9e6a3b', ink) +
      crystal(sx + 0.6, sy - 0.6, 2.7) +
      crystal(px + dir * 4.8, py - 4.2, 1.7) +
      `<circle cx="${fx1(ex + (sx - ex) * 0.48)}" cy="${fx1(ey + (sy - ey) * 0.48 - 1)}" r=".95" fill="#eef8ff" stroke="#5da4d6" stroke-width=".5"/>`
    )
  }
  const holly = (deg: number, sc: number, color: string) =>
    `<g transform="translate(${fx1(ex)} ${fx1(ey)}) rotate(${Math.round(deg)}) scale(${sc})">` +
    `<path d="M0 0Q2.2 -1.2 3.2 -3.6Q5.2 -2 7.4 -4.4Q9.2 -2.2 12.5 0Q9.2 2.2 7.4 4.4Q5.2 2 3.2 3.6Q2.2 1.2 0 0Z" fill="${color}" stroke="${ink}" stroke-width="${(0.8 / sc).toFixed(2)}" stroke-linejoin="round"/>` +
    `<path d="M1.2 0L11 0M3.8 0L3.3 -2.6M3.8 0L3.3 2.6M7.6 0L7.4 -3.2M7.6 0L7.4 3.2" fill="none" stroke="${ink}" stroke-width="${(0.5 / sc).toFixed(2)}" stroke-linecap="round" opacity=".6"/>` +
    `</g>`
  const berry = (bx: number, by: number) =>
    `<circle cx="${fx1(bx)}" cy="${fx1(by)}" r="2" fill="#d62424" stroke="${ink}" stroke-width=".75"/><circle cx="${fx1(bx - 0.6)}" cy="${fx1(by - 0.6)}" r=".55" fill="#ffd8d8"/>`
  return (
    holly(a1, 1, '#2c6e38') +
    holly(a2, 0.9, '#388244') +
    berry(ex - 1.6, ey - 0.5) +
    berry(ex + 1.6, ey - 0.5) +
    berry(ex, ey - 2.6)
  )
}

// The note's bottom bar puts out a twig or two from its line, each with a pair of leaves and the month's extra.
function twigs(len: number, key: string, amp: number, ink: string, month: number) {
  const { c } = lineCenter(len, key, amp)
  const r = rng(hashStr(key + 'bud'))
  let out = ''
  for (let i = 0; i < 1 + Math.floor(len / 300); i++) {
    const p = c[Math.floor((0.08 + r() * 0.6) * (c.length - 1))]
    const base = -90 + (r() - 0.5) * 60
    const a = (base * Math.PI) / 180
    const reach = 5 + r() * 3
    const ex = p.x + Math.cos(a) * reach
    const ey = p.y + Math.sin(a) * reach
    out += `<path d="M${fx1(p.x)} ${fx1(p.y)}Q${fx1((p.x + ex) / 2 + Math.sin(a) * 2)} ${fx1((p.y + ey) / 2 - Math.cos(a) * 2)} ${fx1(ex)} ${fx1(ey)}" fill="none" stroke="#6b5a3a" stroke-width="1.4" stroke-linecap="round"/>`
    out += monthTwig(month, p.x, p.y, ex, ey, base, ink)
  }
  return out
}

function drawing(el: HTMLElement, spec: Spec, key: string, w: number, h: number, month: number) {
  const out = spec.out ?? 0
  const bottom = spec.bottom ?? -out
  const W = w + out * 2
  const H = h + out - bottom
  const amp = spec.amp ?? 1.4 * (h < 34 ? 0.6 : 1)
  const r = spec.r ?? 10
  // An inset of 2 keeps the wobble inside the mask.
  const inside = (body: string) => `<g transform="translate(2 2)">${body}</g>`
  const blob = inside(`<path d="${blobPath(W - 4, H - 4, key, { amp, r, out: 0 })}"/>`)
  const ring = inside(`<path d="${ringPath(W - 4, H - 4, key, { amp, r })}"/>`)
  const dark = isDark()
  const ink = dark ? '#f1ebdf' : '#27231f'
  if (spec.kind === 'blob') return { fill: url(svg(W, H, blob)) }
  if (spec.kind === 'ring') return { ink: url(svg(W, H, ring)) }
  // A window scrolls its content, so its card is a background that stays put.
  if (spec.kind === 'card' && el.matches('[data-window]'))
    return { card: url(svg(W, H, `<g fill="${dark ? '#26231f' : '#fff'}">${blob}</g><g fill="${ink}">${ring}</g>`)) }
  if (spec.kind === 'card') {
    const g = spec.gap ?? 0
    const inset = g ? `<g transform="translate(${2 + g} ${2 + g})"><path d="${blobPath(W - 4 - 2 * g, H - 4 - 2 * g, key, { amp, r: Math.max(r - g, 2), out: 0 })}"/></g>` : blob
    return { fill: url(svg(W, H, inset)), ink: url(svg(W, H, ring)) }
  }
  if (spec.kind === 'side')
    return { ink: url(svg(w, h, `<path d="${linePath(h, key, { amp: amp * 0.8, width: 2.2 })}" transform="translate(${w - 2} 0) rotate(90)"/>`)) }
  const y = spec.kind === 'under' ? h - 3 : 3
  return {
    ink: url(svg(w, h, `<path d="${linePath(w, key, { amp: amp * 0.8, width: 2.2 })}" transform="translate(0 ${y})"/>`)),
    deco: el.matches('[data-toolbar]') ? url(svg(w, h + 2 * TWIG, `<g transform="translate(0 ${y + TWIG})">${twigs(w, key, amp * 0.8, ink, month)}</g>`)) : undefined,
  }
}

function draw(el: HTMLElement) {
  const target = TARGETS.find(([selector]) => el.matches(selector))
  // A nested row's color starts at its indent, so the tree's shape shows.
  const left = parseFloat(el.style.getPropertyValue('--indent')) || 0
  const w = el.offsetWidth - left
  const h = el.offsetHeight
  if (!target) return void delete el.dataset.sk
  if (!w || !h) return
  const spec = target[1](el)
  const key = el.dataset.id ?? el.getAttribute('aria-label') ?? el.textContent.slice(0, 40)
  const month = el.matches('[data-toolbar]') ? new Date().getMonth() : -1
  const cached = [spec.kind, key, w, h, spec.r, spec.out, spec.bottom, spec.gap, isDark(), month].join('|')
  if (drawn.size > 4000) drawn.clear()
  if (!drawn.has(cached)) drawn.set(cached, drawing(el, spec, key, w, h, month))
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative'
  el.dataset.sk = spec.kind
  el.style.setProperty('--sk-out', `${spec.out ?? 0}px`)
  if (spec.bottom != null) el.style.setProperty('--sk-bottom', `${spec.bottom}px`)
  else el.style.removeProperty('--sk-bottom')
  el.style.setProperty('--sk-left', `${left}px`)
  el.style.setProperty('--sk-twig', `${TWIG}px`)
  const layers = drawn.get(cached)!
  for (const name of ['fill', 'ink', 'deco', 'card'] as const) {
    if (layers[name]) el.style.setProperty(`--sk-${name}`, layers[name])
    else el.style.removeProperty(`--sk-${name}`)
  }
}

// Shapes every line shares, which the stylesheet colors: a tick, the pen's straight rules stretched to any length and the
// wave under a button.
const WAVE = `M0 3${Array.from({ length: 42 }, (_, i) => `L${(i + 1) * 2} ${fx1(3 + (1.1 + 0.7 * Math.sin((i + 1) * 0.37)) * Math.sin(((i + 1) / 42) * Math.PI * 8))}`).join('')}`
const wave = (color: string) => svg(84, 6, `<path d="${WAVE}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>`)
const SHAPES = {
  '--sk-tick': svg(24, 24, `<path d="${tickPath('tick')}" fill="none" stroke="#000" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  '--sk-hline': svg(200, 6, `<path d="${linePath(200, 'rule', { amp: 1, width: 2 })}" transform="translate(0 3)"/>`, STRETCH),
  '--sk-vline': svg(6, 200, `<path d="${linePath(200, 'rule', { amp: 1, width: 2 })}" transform="translate(3 0) rotate(90)"/>`, STRETCH),
  '--sk-wave': wave('#000'),
}

// Draws every border while Organic is on, as masks on the element's two pseudo-elements, and keeps them as sizes
// and rows change. Returns the way to stop.
export function drawBorders() {
  const resize = new ResizeObserver((entries) => entries.forEach((entry) => draw(entry.target as HTMLElement)))
  const watch = (root: Element) => {
    if (root.matches(SELECTOR)) resize.observe(root, { box: 'border-box' })
    root.querySelectorAll(SELECTOR).forEach((el) => resize.observe(el, { box: 'border-box' }))
  }
  const redraw = () => {
    document.querySelectorAll<HTMLElement>('[data-sk]').forEach(draw)
  }
  const rows = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach((node) => node instanceof HTMLElement && watch(node))
      else draw(record.target as HTMLElement)
    }
  })
  const theme = new MutationObserver(redraw)
  watch(document.body)
  for (const [name, shape] of Object.entries(SHAPES)) document.documentElement.style.setProperty(name, url(shape))
  rows.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-active', 'aria-pressed', 'aria-selected'] })
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  darkQuery.addEventListener('change', redraw)
  return () => {
    resize.disconnect()
    rows.disconnect()
    theme.disconnect()
    darkQuery.removeEventListener('change', redraw)
    for (const name of Object.keys(SHAPES)) document.documentElement.style.removeProperty(name)
    document.querySelectorAll<HTMLElement>('[data-sk]').forEach((el) => {
      delete el.dataset.sk
      for (const name of ['fill', 'ink', 'deco', 'card', 'out', 'bottom', 'twig', 'left']) el.style.removeProperty(`--sk-${name}`)
    })
  }
}
