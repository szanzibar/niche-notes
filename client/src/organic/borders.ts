import { blobPath, fx1, hashStr, LEAF_GREEN, LINE_LEAF, LINE_LEAF2, leafG, lineCenter, linePath, ringPath, rng, tickPath, TICK_LEAF } from './noise'

type Kind = 'card' | 'blob' | 'under' | 'over' | 'side'
interface Spec {
  kind: Kind
  r?: number
  // How far the fill reaches past the element on each side.
  out?: number
}

// What each of the app's hooks draws around it. The element's size and key decide the drawing.
const TARGETS: [string, (el: HTMLElement) => Spec][] = [
  ['[data-window], [data-popover]', () => ({ kind: 'card', r: 16 })],
  ['[data-field]', () => ({ kind: 'card', r: 10 })],
  ['[data-row]', (el) => ({ kind: el.hasAttribute('data-active') ? 'card' : 'blob', r: 12 })],
  ['.note-header', () => ({ kind: 'blob', r: 4, out: 6 })],
  ['aside', () => ({ kind: 'side' })],
  ['aside > header', () => ({ kind: 'under' })],
  ['aside > footer, [data-toolbar]', () => ({ kind: 'over' })],
]
const SELECTOR = TARGETS.map(([selector]) => selector).join(',')

// How far a twig's leaves reach past a bar.
const TWIG = 14

// Known and accepted: a window dragged to every width fills this, so it starts over past a few thousand drawings.
const drawn = new Map<string, { fill?: string; ink?: string; deco?: string }>()
const url = (svg: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`
const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`

const darkQuery = matchMedia('(prefers-color-scheme: dark)')
export const isDark = () => {
  const theme = document.documentElement.dataset.theme
  return theme ? theme === 'dark' : darkQuery.matches
}

// A bar's line puts out a twig or two, each with a pair of leaves, pointing away from the bar's text.
function twigs(len: number, key: string, amp: number, side: 1 | -1, ink: string, note: string) {
  const { c } = lineCenter(len, key, amp)
  const r = rng(hashStr(key + 'bud'))
  let out = ''
  for (let i = 0; i < 1 + Math.floor(len / 300); i++) {
    const p = c[Math.floor((0.08 + r() * 0.6) * (c.length - 1))]
    const base = (side > 0 ? 90 : -90) + (r() - 0.5) * 60
    const a = (base * Math.PI) / 180
    const reach = 5 + r() * 3
    const ex = p.x + Math.cos(a) * reach
    const ey = p.y + Math.sin(a) * reach
    out += `<path d="M${fx1(p.x)} ${fx1(p.y)}Q${fx1((p.x + ex) / 2 + Math.sin(a) * 2)} ${fx1((p.y + ey) / 2 - Math.cos(a) * 2)} ${fx1(ex)} ${fx1(ey)}" fill="none" stroke="#6b5a3a" stroke-width="1.4" stroke-linecap="round"/>`
    out += leafG(LINE_LEAF, ex, ey, base - 34, 1, LEAF_GREEN, 0, ink, note) + leafG(LINE_LEAF2, ex, ey, base + 32, 0.9, '#6fb64f', 0, ink, note)
  }
  return out
}

function drawing(el: HTMLElement, spec: Spec, key: string, w: number, h: number) {
  const out = spec.out ?? 0
  const W = w + out * 2
  const H = h + out * 2
  const amp = 1.4 * (h < 34 ? 0.6 : 1)
  const r = spec.r ?? 10
  // An inset of 2 keeps the wobble inside the mask.
  const inside = (body: string) => `<g transform="translate(2 2)">${body}</g>`
  const blob = inside(`<path d="${blobPath(W - 4, H - 4, key, { amp, r, out: 0 })}"/>`)
  const ring = inside(`<path d="${ringPath(W - 4, H - 4, key, { amp, r })}"/>`)
  if (spec.kind === 'blob') return { fill: url(svg(W, H, blob)) }
  if (spec.kind === 'card') return { fill: url(svg(W, H, blob)), ink: url(svg(W, H, ring)) }
  if (spec.kind === 'side')
    return { ink: url(svg(w, h, `<path d="${linePath(h, key, { amp: amp * 0.8, width: 2.2 })}" transform="translate(${w - 2} 0) rotate(90)"/>`)) }
  const under = spec.kind === 'under'
  const y = under ? h - 3 : 3
  const style = getComputedStyle(el)
  const note = style.getPropertyValue('--note').trim() || style.getPropertyValue('--accent').trim()
  const ink = isDark() ? '#f1ebdf' : '#27231f'
  return {
    ink: url(svg(w, h, `<path d="${linePath(w, key, { amp: amp * 0.8, width: 2.2 })}" transform="translate(0 ${y})"/>`)),
    deco: url(svg(w, h + 2 * TWIG, `<g transform="translate(0 ${y + TWIG})">${twigs(w, key, amp * 0.8, under ? 1 : -1, ink, note)}</g>`)),
  }
}

function draw(el: HTMLElement) {
  const target = TARGETS.find(([selector]) => el.matches(selector))
  const w = el.offsetWidth
  const h = el.matches('[data-window]') ? el.scrollHeight : el.offsetHeight
  if (!target || !w || !h) return
  const spec = target[1](el)
  const key = el.dataset.id ?? el.getAttribute('aria-label') ?? el.textContent.slice(0, 40)
  const note = getComputedStyle(el).getPropertyValue('--note')
  const cached = [spec.kind, key, w, h, spec.r, spec.out, note, isDark()].join('|')
  if (drawn.size > 4000) drawn.clear()
  if (!drawn.has(cached)) drawn.set(cached, drawing(el, spec, key, w, h))
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative'
  el.dataset.sk = spec.kind
  el.style.setProperty('--sk-out', `${spec.out ?? 0}px`)
  el.style.setProperty('--sk-h', `${h}px`)
  el.style.setProperty('--sk-twig', `${TWIG}px`)
  const layers = drawn.get(cached)!
  for (const name of ['fill', 'ink', 'deco'] as const) {
    if (layers[name]) el.style.setProperty(`--sk-${name}`, layers[name])
    else el.style.removeProperty(`--sk-${name}`)
  }
}

// Shapes every line shares, as masks the stylesheet colors: a tick and the leaf that sprouts from a checked one.
const SHAPES = {
  '--sk-tick': svg(24, 24, `<path d="${tickPath('tick')}" fill="none" stroke="#000" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  '--sk-leaf': svg(24, 20, `<g transform="translate(2 10)"><path d="${TICK_LEAF.d}" fill="#000" transform="scale(1.9)"/></g>`),
}

// Draws every border while Organic is on, as masks on the element's two pseudo-elements, and keeps them as sizes
// and rows change. Returns the way to stop.
export function drawBorders() {
  const resize = new ResizeObserver((entries) => entries.forEach((entry) => draw(entry.target as HTMLElement)))
  const watch = (root: Element) => {
    if (root.matches(SELECTOR)) resize.observe(root)
    root.querySelectorAll(SELECTOR).forEach((el) => resize.observe(el))
  }
  const redraw = () => document.querySelectorAll<HTMLElement>('[data-sk]').forEach(draw)
  const rows = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach((node) => node instanceof HTMLElement && watch(node))
      else draw(record.target as HTMLElement)
    }
  })
  const theme = new MutationObserver(redraw)
  watch(document.body)
  for (const [name, shape] of Object.entries(SHAPES)) document.documentElement.style.setProperty(name, url(shape))
  rows.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-active'] })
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
      for (const name of ['fill', 'ink', 'deco', 'out', 'h', 'twig']) el.style.removeProperty(`--sk-${name}`)
    })
  }
}
