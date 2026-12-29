import type { Point, Rng } from './noise'

// Everything is in the picture's pixels, seconds and pixels per second.
const DT = 0.1
// A bee's next stop is no farther than this, so it drifts along a wide vine instead of crossing it.
const REACH = 450
// How far a bee's middle stays from the picture's edges while it is on the plant.
const MARGIN = 11
// How far past the edge a bee is out of sight. The note's header reaches above a vine's picture.
const OUT = 16
const OUT_OVER_HEADER = 44

interface Flight {
  frames: Keyframe[]
  ms: number
  // How long the bee sits where it landed.
  rest: number
}

const pick = <T>(list: T[], r: Rng) => list[Math.floor(r() * list.length)]
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// Steers through the route with a heading that keeps wandering, so no two flights take the same path.
function fly(from: Point, route: Point[], w: number, h: number, r: Rng) {
  const end = route[route.length - 1]
  let { x, y } = from
  let [vx, vy, wander, gust] = [0, 0, 0, 1]
  let face = route[0].x < x ? -1 : 1
  let turned = 0
  const pose = () => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scaleX(${face}) rotate(${clamp(vy * 0.35, -24, 24).toFixed(0)}deg)`
  const frames: { at: number; transform: string }[] = [{ at: 0, transform: pose() }]
  let n = 0
  for (const to of route) {
    const pace = 50 + 45 * r()
    for (;;) {
      const d = Math.hypot(to.x - x, to.y - y)
      // At least one step, since a bee may be sent to the flower it sits on.
      if (n && d < (to === end ? 1.5 : 7)) break
      wander = wander * 0.88 + (r() - 0.5) * 1.5
      gust = clamp(gust + (r() - 0.5) * 0.4, 0.4, 1.3)
      // Past the edge it flies straight, so it never wavers half out of sight.
      const onPlant = x >= MARGIN && x <= w - MARGIN && y >= MARGIN + 4 && y <= h - 4
      const heading = Math.atan2(to.y - y, to.x - x) + (onPlant ? wander * Math.min(1, d / 45) : 0)
      const speed = Math.max(12, pace * gust * Math.min(1, d / 30))
      vx += (Math.cos(heading) * speed - vx) * 0.35
      vy += (Math.sin(heading) * speed - vy) * 0.35
      if (d < 5) [vx, vy] = [(to.x - x) * 4, (to.y - y) * 4]
      const next = { x: x + vx * DT, y: y + vy * DT }
      // The edges let a bee through only on its way in or out.
      x = clamp(next.x, Math.min(MARGIN, x, to.x), Math.max(w - MARGIN, x, to.x))
      y = clamp(next.y, Math.min(MARGIN + 4, y, to.y), Math.max(h - 4, y, to.y))
      // At an edge it wanders to the other side of its line instead of sliding along.
      if (x !== next.x || y !== next.y) wander = -wander
      n++
      // A turn is an instant flip, and a bee doesn't flicker between sides.
      if (vx * face < -8 && n - turned > 6) {
        frames.push({ at: n, transform: pose() })
        face = -face
        turned = n
      }
      frames.push({ at: n, transform: pose() })
    }
  }
  return { frames: frames.map(({ at, transform }) => ({ offset: at / n, transform })), ms: n * DT * 1000 }
}

// One visit: a bee flies in past the picture's edge, wanders the whole plant, looks flowers over, sits down on some, and
// flies off again. Flowers and the stem are shares of the picture.
export function beeVisit(blooms: Point[], stem: Point[], w: number, h: number, r: Rng): Flight[] {
  // Off a tall plant's right side or over a vine's top, since the note's text is on the other side.
  const outside = (p: Point) => (w < h ? { x: w + OUT, y: p.y } : { x: p.x, y: -OUT_OVER_HEADER })
  const toPx = (p: Point) => ({ x: clamp(p.x * w, MARGIN, w - MARGIN), y: clamp(p.y * h, MARGIN + 4, h - 4) })
  const [flowers, stalk] = [blooms.map(toPx), stem.map(toPx)]
  const flights: Flight[] = []
  let at = outside(pick(stalk, r))
  let last = at
  let route: Point[] = []
  for (let stops = 4 + Math.floor(r() * 5); stops > 0; stops--) {
    const spots = r() < 0.45 ? flowers : stalk
    const far = (p: Point) => Math.hypot(p.x - last.x, p.y - last.y)
    const near = spots.filter((p) => p !== last && far(p) < REACH)
    const [a, b] = [pick(near.length ? near : spots, r), pick(near.length ? near : spots, r)]
    // The farther of two, or it would hang around the middle.
    last = spots === stalk && far(b) > far(a) ? b : a
    for (let looks = Math.floor(r() * 4); looks > 0; looks--)
      route.push({ x: clamp(last.x + (r() - 0.5) * 34, MARGIN, w - MARGIN), y: clamp(last.y + (r() - 0.5) * 34, MARGIN + 4, h - 4) })
    route.push(last)
    if (spots === flowers && r() < 0.7) {
      flights.push({ ...fly(at, route, w, h, r), rest: 1000 + 3500 * r() })
      at = last
      route = []
    }
  }
  route.push(outside({ x: last.x + (r() - 0.5) * 120, y: last.y + (r() - 0.5) * 120 }))
  flights.push({ ...fly(at, route, w, h, r), rest: 0 })
  return flights
}
