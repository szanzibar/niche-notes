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
}

// What each of the app's hooks draws around it. The element's size and key decide the drawing.
const TARGETS: [string, (el: HTMLElement) => Spec][] = [
  ['[data-window], [data-popover], [data-box]', () => ({ kind: 'card', r: 16 })],
  ['[data-field]', () => ({ kind: 'card', r: 10 })],
  ['[data-row], [data-ghost]', (el) => ({ kind: el.hasAttribute('data-active') || el.getAttribute('aria-selected') === 'true' ? 'card' : 'blob', r: 12 })],
  ['[data-tabs] [aria-pressed="true"]', () => ({ kind: 'ring', r: 16 })],
  ['.note-header', () => ({ kind: 'blob', r: 4, out: 6, bottom: 1, amp: 2.4 })],
  ['aside', () => ({ kind: 'side' })],
  ['aside > header', () => ({ kind: 'under' })],
  ['aside > footer, [data-toolbar]', () => ({ kind: 'over' })],
]
const SELECTOR = TARGETS.map(([selector]) => selector).join(',')

// How far a twig's leaves reach past a bar.
const TWIG = 14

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

// The note's bottom bar puts out a twig or two from its line, each with a pair of leaves, growing up.
function twigs(len: number, key: string, amp: number, ink: string) {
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
    out += leafG(LINE_LEAF, ex, ey, base - 34, 1, LEAF_GREEN, 1, ink) + leafG(LINE_LEAF2, ex, ey, base + 32, 0.9, '#6fb64f', 1, ink)
  }
  return out
}

function drawing(el: HTMLElement, spec: Spec, key: string, w: number, h: number) {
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
  if (spec.kind === 'card') return { fill: url(svg(W, H, blob)), ink: url(svg(W, H, ring)) }
  if (spec.kind === 'side')
    return { ink: url(svg(w, h, `<path d="${linePath(h, key, { amp: amp * 0.8, width: 2.2 })}" transform="translate(${w - 2} 0) rotate(90)"/>`)) }
  const y = spec.kind === 'under' ? h - 3 : 3
  return {
    ink: url(svg(w, h, `<path d="${linePath(w, key, { amp: amp * 0.8, width: 2.2 })}" transform="translate(0 ${y})"/>`)),
    deco: el.matches('[data-toolbar]') ? url(svg(w, h + TWIG, `<g transform="translate(0 ${y + TWIG})">${twigs(w, key, amp * 0.8, ink)}</g>`)) : undefined,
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
  const cached = [spec.kind, key, w, h, spec.r, spec.out, spec.bottom, isDark()].join('|')
  if (drawn.size > 4000) drawn.clear()
  if (!drawn.has(cached)) drawn.set(cached, drawing(el, spec, key, w, h))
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

// Shapes every line shares, which the stylesheet colors: a tick, the pen's straight rules stretched to any length and
// the leaf on a checked line. Links paint their own wave as an inline background so wrapped links underline every row.
const WAVE = `M0 3${Array.from({ length: 42 }, (_, i) => `L${(i + 1) * 2} ${fx1(3 + (1.1 + 0.7 * Math.sin((i + 1) * 0.37)) * Math.sin(((i + 1) / 42) * Math.PI * 8))}`).join('')}`
const wave = (color: string) => svg(84, 6, `<path d="${WAVE}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>`)
const SHAPES = {
  '--sk-tick': svg(24, 24, `<path d="${tickPath('tick')}" fill="none" stroke="#000" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  '--sk-hline': svg(200, 6, `<path d="${linePath(200, 'rule', { amp: 1, width: 2 })}" transform="translate(0 3)"/>`, STRETCH),
  '--sk-vline': svg(6, 200, `<path d="${linePath(200, 'rule', { amp: 1, width: 2.4 })}" transform="translate(3 0) rotate(90)"/>`, STRETCH),
  '--sk-wave': wave('#000'),
  '--sk-sleaf': svg(16, 13, leafG(LINE_LEAF, 2, 11, -35, 1, LEAF_GREEN, 1, '#27231f')),
}

// Draws every border while Organic is on, as masks on the element's two pseudo-elements, and keeps them as sizes
// and rows change. Returns the way to stop.
export function drawBorders() {
  const resize = new ResizeObserver((entries) => entries.forEach((entry) => draw(entry.target as HTMLElement)))
  const watch = (root: Element) => {
    if (root.matches(SELECTOR)) resize.observe(root)
    root.querySelectorAll(SELECTOR).forEach((el) => resize.observe(el))
  }
  const setLinkWave = () => document.documentElement.style.setProperty('--sk-link-wave', url(wave(isDark() ? '#9db8ff' : '#2257d6')))
  const redraw = () => {
    setLinkWave()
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
  setLinkWave()
  rows.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-active', 'aria-pressed', 'aria-selected'] })
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  darkQuery.addEventListener('change', redraw)
  return () => {
    resize.disconnect()
    rows.disconnect()
    theme.disconnect()
    darkQuery.removeEventListener('change', redraw)
    for (const name of Object.keys(SHAPES)) document.documentElement.style.removeProperty(name)
    document.documentElement.style.removeProperty('--sk-link-wave')
    document.querySelectorAll<HTMLElement>('[data-sk]').forEach((el) => {
      delete el.dataset.sk
      for (const name of ['fill', 'ink', 'deco', 'card', 'out', 'bottom', 'twig', 'left']) el.style.removeProperty(`--sk-${name}`)
    })
  }
}
