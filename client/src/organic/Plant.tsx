import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { dragByTouch } from '../components/lists'
import { Look } from '../components/look'
import { noteTheme } from '../components/themes'
import { useY } from '../sync/hooks'
import { store } from '../sync/store'
import { settings } from '../sync/tree'
import { plantSteps, STEPS_A_LIFE, waterPlant } from './plant-steps'
import { hashStr, rng, type Point } from './noise'
import { moonPhase, seasonOf, SPECIES, tallSvg, tickSvg, VINES, vineSvg, type Perch } from './plants'

const dataUri = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`
const share = (n: number) => `${(n * 100).toFixed(1)}%`

// Where each bee starts foraging and which way it heads first.
const BEES = [[0.15, 1], [0.85, -1]] as const
// A bee flies no faster than this on a hop (64% of the hop), and usually hops between blooms within BEE_STEP px.
const BEE_SPEED = 45
const BEE_STEP = 180
// Where each firefly roams, as a share of the picture, and how long it takes to cross.
const FLIES = [[0.1, 0.55, '3.1s'], [0.9, 0.7, '4.2s'], [0.35, 0.85, '3.6s'], [0.65, 0.95, '4.8s']] as const

interface BeeStop {
  to: Point
  t: number
  check: boolean
  lift: number
}

// Builds ~1 minute of foraging: mostly moving along the plant, occasionally turning back to a skipped bloom,
// mixing short neighbor hops with wider leaps and varying arc height and visit style.
function beeRoute(startShare: number, initDir: number, blooms: Point[], w: number, h: number, seed: string) {
  const r = rng(hashStr(`${seed}:bee:${startShare}`))
  const dist = (p: Point, q: Point) => Math.hypot((q.x - p.x) * w, (q.y - p.y) * h)
  const axis = (p: Point, q: Point) => (w >= h ? q.x - p.x : q.y - p.y)
  const start = blooms[Math.floor(startShare * blooms.length)]
  const stops: BeeStop[] = []
  const visited = new Set<Point>([start])
  let cur = start
  let dir = initDir
  let elapsed = 0
  while (stops.length < 15 && (elapsed < 56 || stops.length < 4)) {
    const fresh = blooms.filter((p) => !visited.has(p))
    const others = fresh.length ? fresh : blooms.filter((p) => p !== cur)
    if (!others.length) break
    // Turn around on roughly a quarter of hops (or at an end) so bees don't march in one straight pass.
    if (stops.length > 0 && r() < 0.28) dir = -dir
    let ahead = others.filter((p) => axis(cur, p) * dir > 0)
    if (!ahead.length) {
      dir = -dir
      ahead = others.filter((p) => axis(cur, p) * dir > 0)
    }
    const pool = ahead.length ? ahead : others
    const near = pool.filter((p) => dist(cur, p) <= BEE_STEP)
    const ranked = (near.length ? near : pool).sort((p, q) => dist(cur, p) - dist(cur, q))
    const choices = ranked.slice(0, Math.min(4, ranked.length))
    const next = choices[Math.floor(r() * choices.length)]
    const d = dist(cur, next)
    const minFlight = d / (0.64 * BEE_SPEED)
    const t = Math.max(3.6, minFlight, (minFlight + 1.4) * (0.88 + 0.28 * r()))
    stops.push({ to: next, t, check: r() < 0.32, lift: Math.round(7 + r() * 6) })
    cur = next
    visited.add(next)
    if (visited.size === blooms.length) {
      visited.clear()
      visited.add(next)
    }
    elapsed += t
  }
  return { start, stops }
}

function Bee({ startShare, dir, blooms, w, h, seed }: { startShare: number; dir: number; blooms: Point[]; w: number; h: number; seed: string }) {
  const { start, stops } = useMemo(() => beeRoute(startShare, dir, blooms, w, h, seed), [startShare, dir, blooms, w, h, seed])
  const [hop, setHop] = useState(0)
  const [gone, setGone] = useState(false)
  if (gone) return null

  const leaving = hop >= Math.max(1, stops.length)
  const a = hop === 0 ? start : (stops[Math.min(hop, stops.length) - 1]?.to ?? start)
  const stop = stops[hop]
  const b = leaving ? a : (stop?.to ?? start)
  const prev = hop >= 2 ? stops[Math.min(hop, stops.length) - 2].to : start
  const dx = (leaving ? a.x - prev.x : b.x - a.x) * w
  const face = Math.abs(dx) < 1 ? dir : dx < 0 ? -1 : 1
  const at = {
    '--ax': share(a.x),
    '--ay': share(a.y),
    '--bx': share(b.x),
    '--by': share(b.y),
    '--face': face,
    '--lift': `${stop?.lift ?? 10}px`,
    '--t': `${(stop?.t ?? 5).toFixed(2)}s`,
  }
  return (
    <span
      key={leaving ? 'leave' : hop}
      className={`plant-bee${leaving ? ' leaving' : stop?.check ? ' check' : ''}`}
      data-stops={stops.length}
      style={at as CSSProperties}
      onAnimationEnd={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.animationName === 'plant-bee') setHop((n) => n + 1)
        else if (e.animationName === 'plant-bee-leave') setGone(true)
      }}
    >
      <svg viewBox="0 0 30 24">
        <ellipse className="wing" cx="11" cy="7" rx="5" ry="4.2" />
        <ellipse className="wing" cx="17" cy="6.5" rx="5" ry="4.2" />
        <ellipse className="body" cx="14" cy="15" rx="10" ry="7" stroke="none" />
        <path d="M11.5 8.6v12.8M16.5 8.6v12.8" strokeWidth="2.6" />
        <ellipse cx="14" cy="15" rx="10" ry="7" fill="none" />
        <circle cx="24.5" cy="14.5" r="3.6" fill="currentColor" />
      </svg>
    </span>
  )
}

// The layer sits exactly over the plant's picture, so a flower's share of the picture is where its bee goes.
function Bugs({ blooms, leafy, w, h, seed, style }: { blooms: Point[]; leafy: boolean; w: number; h: number; seed: string; style?: CSSProperties }) {
  const [darted, setDarted] = useState<string[]>([])
  const [reply, setReply] = useState(false)
  return (
    <span
      className={`plant-bugs${reply ? ' replying' : ''}`}
      aria-hidden
      style={style}
      onAnimationEnd={(e) => e.animationName === 'plant-reply' && setReply(false)}
    >
      {BEES.slice(0, Math.min(2, blooms.length)).map(([from, dir]) => (
        <Bee key={from} startShare={from} dir={dir} blooms={blooms} w={w} h={h} seed={seed} />
      ))}
      {/* A tapped firefly flashes and darts off past the near edge, and the others blink back. */}
      {leafy &&
        FLIES.map(([x, y, t]) => (
          <span
            key={t}
            className={`plant-fly${darted.includes(t) ? ' darting' : ''}`}
            style={{ '--x': x, '--y': y, '--t': t, '--away': x > 0.5 ? 1 : -1 } as CSSProperties}
            onClick={() => {
              setDarted((d) => [...d, t])
              setReply(true)
            }}
          >
            <i />
          </span>
        ))}
    </span>
  )
}

// A seeded spot on the stem, new each day and fixed when the note opens, so growth never moves it.
function Snail({ stem, w, h, seed, style }: { stem: Point[]; w: number; h: number; seed: string; style?: CSSProperties }) {
  const [spot] = useState(() => {
    if (stem.length < 2) return undefined
    const f = (0.15 + 0.7 * rng(hashStr(`${seed}:snail:${new Date().toDateString()}`))()) * (stem.length - 1)
    const i = Math.min(Math.floor(f), stem.length - 2)
    const [a, b] = [stem[i], stem[i + 1]]
    const u = f - i
    const deg = (Math.atan2((b.y - a.y) * h, (b.x - a.x) * w) * 180) / Math.PI
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, angle: `${deg.toFixed(1)}deg` }
  })
  const [hides, setHides] = useState(0)
  if (!spot) return null

  const at = { '--sx': share(spot.x), '--sy': share(spot.y), '--angle': spot.angle } as CSSProperties
  return (
    <span className="plant-bugs" aria-hidden style={style}>
      <svg className="plant-snail" viewBox="0 0 28 22" style={at}>
        <g key={hides} className={hides ? 'plant-snail-hiding' : undefined} onAnimationEnd={() => setHides(0)}>
          <path className="stalk" d="M21 15.8L20.5 11.2M23.5 16L26 12.2" fill="none" strokeLinecap="round" />
          <circle className="eye" cx="20.4" cy="10.8" r="1.4" />
          <circle className="eye" cx="26.2" cy="11.8" r="1.4" />
          <path
            className="foot"
            d="M1.8 20C3.8 17.5 6.8 16.8 12 16.6C17.2 16.3 19.6 15.2 22.3 15.2C24.6 15.2 25.8 16.8 25.3 18.6C25 19.6 24 20 22.4 20Z"
            strokeLinejoin="round"
          />
        </g>
        <ellipse className="shell" cx="11.5" cy="12.2" rx="7.8" ry="7.4" />
        <path className="stripe" d="M5.7 10.6A6 5.7 0 1 1 16.6 15.2" fill="none" strokeLinecap="round" />
        <ellipse className="shell-ink" cx="11.5" cy="12.2" rx="7.8" ry="7.4" fill="none" />
        <path
          className="spiral"
          d="M9.9 12.2A1.6 1.5 0 0 1 13.1 12.2A3.1 2.9 0 0 1 6.9 12.2A4.6 4.4 0 0 1 16.1 12.2A5.6 5.3 0 0 1 14.5 16.4"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      {/* A finger-sized target, so a tap on the snail tucks it in instead of watering the plant. */}
      <span className="plant-snail-tap" style={at} onClick={() => setHides((n) => n + 1)} />
    </span>
  )
}

function Moon() {
  const [phase] = useState(() => moonPhase())
  const r = 8
  const c = Math.cos(phase * 2 * Math.PI)
  const lit = Math.min(phase, 1 - phase) >= 0.03
  const waxing = phase < 0.5
  const rx = r * Math.abs(c)
  const d =
    `M${r} 0A${r} ${r} 0 0 ${waxing ? 1 : 0} ${r} ${r * 2}` +
    (rx < 0.05 ? `L${r} 0Z` : `A${rx.toFixed(2)} ${r} 0 0 ${waxing !== (c > 0) ? 1 : 0} ${r} 0Z`)
  return (
    <span className="plant-moon" aria-hidden>
      <svg viewBox="0 0 16 16">
        <circle className="disc" cx={r} cy={r} r={r} />
        {lit && <path className="lit" d={d} />}
      </svg>
    </span>
  )
}

function Ladybug({ leaves, seed, allDone, style }: { leaves: Perch[]; seed: string; allDone: boolean; style?: CSSProperties }) {
  const [phase, setPhase] = useState<'gone' | 'arrive' | 'sit' | 'leave'>(allDone ? 'sit' : 'gone')
  const [seen, setSeen] = useState(allDone)
  const [flutters, setFlutters] = useState(0)
  if (allDone !== seen) {
    setSeen(allDone)
    setFlutters(0)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    setPhase(allDone ? (reduced ? 'sit' : 'arrive') : reduced ? 'gone' : 'leave')
  }
  if (phase === 'gone') return null

  const spot = leaves[Math.floor(rng(hashStr(`${seed}:ladybug`))() * leaves.length)]
  // Approach from the plant's open side so the landing arc stays inside the margin.
  const side = spot.x > 0.5 ? -1 : 1
  const at = {
    '--x': share(spot.x),
    '--y': share(spot.y),
    '--deg': `${Math.round(spot.deg + 90)}deg`,
    '--fly-x': `${side * 16}px`,
    '--bank': `${side * 24}deg`,
  } as CSSProperties

  return (
    <span className="plant-bugs" aria-hidden style={style}>
      <span
        key={flutters}
        className={`plant-ladybug${phase === 'arrive' ? ' arriving' : phase === 'leave' ? ' leaving' : flutters ? ' fluttering' : ''}`}
        style={at}
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return
          if (phase === 'arrive') setPhase('sit')
          else if (phase === 'leave') setPhase('gone')
          else setFlutters(0)
        }}
      >
        <svg viewBox="0 0 32 32">
          <path className="rim" d="M10.6 12.6C10.9 7.8 21.1 7.8 21.4 12.6C23 14.2 23.7 16.5 23.7 19C23.7 23.1 20.5 25.9 16 26C11.5 25.9 8.3 23.1 8.3 19C8.3 16.5 9 14.2 10.6 12.6Z" />
          <ellipse cx="16" cy="18.8" rx="6" ry="6.2" />
          <g className="wing-l">
            <path className="shell" d="M16 12.2C11 12.2 8.3 15 8.3 19C8.3 23.1 11.5 25.9 16 26Z" />
            <circle cx="11.3" cy="15.8" r="1.25" />
            <circle cx="13.2" cy="19.6" r="1.25" />
            <circle cx="11.6" cy="22.8" r="1.15" />
          </g>
          <g className="wing-r">
            <path className="shell" d="M16 12.2C21 12.2 23.7 15 23.7 19C23.7 23.1 20.5 25.9 16 26Z" />
            <circle cx="20.7" cy="15.8" r="1.25" />
            <circle cx="18.8" cy="19.6" r="1.25" />
            <circle cx="20.4" cy="22.8" r="1.15" />
          </g>
          <circle cx="16" cy="13.9" r="1.25" />
          <path className="head" d="M10.6 12.6C10.9 7.8 21.1 7.8 21.4 12.6Q16 13.7 10.6 12.6Z" />
          <circle className="dot" cx="13.3" cy="10.3" r="1.25" />
          <circle className="dot" cx="18.7" cy="10.3" r="1.25" />
        </svg>
      </span>
      {phase === 'sit' && <span className="plant-ladybug-tap" style={at} onClick={() => setFlutters((n) => n + 1)} />}
    </span>
  )
}

function Owl({ owl, style }: { owl: Point & { w: number }; style?: CSSProperties }) {
  const [blinks, setBlinks] = useState(0)
  const at = { '--x': share(owl.x), '--y': share(owl.y), '--w': share(owl.w) } as CSSProperties
  return (
    <span className="plant-bugs" aria-hidden style={style}>
      {/* The owl's body in its own units, from its top left, so the lids land on the eyes the drawing put there. */}
      <svg className="plant-owl" viewBox="0 0 7.6 9.6" style={at}>
        <g key={blinks} className={blinks ? 'blinking' : undefined} onAnimationEnd={() => setBlinks(0)}>
          <circle cx="2.35" cy="2.9" r="1.6" />
          <circle cx="5.25" cy="2.9" r="1.6" />
        </g>
      </svg>
      <span className="plant-owl-tap" style={at} onClick={() => setBlinks((n) => n + 1)} />
    </span>
  )
}

function Water({ growth }: { growth?: { id: number; n: number } }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [rain, setRain] = useState(0)
  const [plus, setPlus] = useState<{ id: number; n: number; x: string; y: string }>()
  const [seen, setSeen] = useState(growth?.id)
  const tap = useRef<{ x: string; y: string } | undefined>(undefined)

  // Growth floats how many steps it grew, at the tap that caused it or else the button's middle.
  if (growth && growth.id !== seen) {
    setSeen(growth.id)
    setPlus({ id: growth.id, n: growth.n, x: tap.current?.x ?? '50%', y: tap.current?.y ?? '50%' })
  }

  // x and y are where the tap landed on the button.
  const water = (x: number, y: number) => {
    tap.current = { x: `${x}px`, y: `${y}px` }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setRain((n) => n + 1)
    waterPlant()
  }

  // A tall plant stands over the note's right edge, so a drag or a wheel there scrolls the note as a drag on a grip does.
  useEffect(() => {
    const button = ref.current!
    const note = button.parentElement!.querySelector<HTMLElement>(':scope > [data-body]')
    if (!note) return
    const wheel = (e: WheelEvent) => note.scrollBy({ top: e.deltaY })
    button.addEventListener('wheel', wheel, { passive: true })
    // The note's own scrollbar, where a desktop shows one, stays draggable.
    const bar = new ResizeObserver(() => (button.style.right = `${note.offsetWidth - note.clientWidth}px`))
    bar.observe(note)
    const untouch = dragByTouch(
      button,
      (at) => {
        const box = button.getBoundingClientRect()
        water(at.clientX - box.left, at.clientY - box.top)
      },
      () => null,
      note,
    )
    return () => {
      button.removeEventListener('wheel', wheel)
      bar.disconnect()
      untouch?.()
    }
  }, [])

  return (
    <button
      ref={ref}
      type="button"
      aria-label="Water the plant"
      className="plant-water"
      onClick={(e) => water(e.nativeEvent.offsetX, e.nativeEvent.offsetY)}
    >
      {rain > 0 && (
        <span
          key={`rain${rain}`}
          className="plant-rain"
          aria-hidden
          onAnimationEnd={() => {
            tap.current = undefined
            setRain(0)
          }}
        />
      )}
      {plus && (
        <span
          key={`float${plus.id}`}
          className="plant-float"
          aria-hidden
          style={{ left: `clamp(1rem, ${plus.x}, calc(100% - 1rem))`, top: plus.y }}
          onAnimationEnd={() => setPlus(undefined)}
        >
          +{plus.n}
        </span>
      )}
    </button>
  )
}

interface Props {
  id: string
  hadTasks: boolean
  allDone: boolean
}

function usePlant({ id, hadTasks }: Props) {
  const look = useContext(Look)
  const prefs = settings()
  useY(prefs)
  const shows = prefs.get('plantShows') as string | undefined
  const show = look === 'organic' && !store.me?.guest && shows !== 'hide' && (shows === 'all' || hadTasks)
  const steps = plantSteps()
  const [growth, setGrowth] = useState<{ id: number; n: number }>()
  const [glowing, setGlowing] = useState(false)
  const [seen, setSeen] = useState(steps)
  if (steps !== seen) {
    setSeen(steps)
    if (steps > seen) {
      setGrowth((g) => ({ id: (g?.id ?? 0) + 1, n: steps - seen }))
      setGlowing(true)
    }
  }
  const life = Math.floor(steps / STEPS_A_LIFE)
  const species = SPECIES[life % SPECIES.length]
  const step = steps - life * STEPS_A_LIFE
  const color = noteTheme(id).color
  const glow = {
    key: growth?.id,
    className: glowing ? 'plant-glow' : undefined,
    onAnimationEnd: () => setGlowing(false),
  }
  return { show, species, step, season: seasonOf(step), growth, glow, seed: `${id}:${life}`, color }
}

export function VineBand(props: Props) {
  const { show, species, step, season, growth, glow, seed, color } = usePlant(props)
  const visible = show && VINES.has(species)
  const ref = useRef<HTMLImageElement>(null)
  const [box, setBox] = useState<{ w: number; r0: number; r1: number }>()

  useLayoutEffect(() => {
    const header = visible ? ref.current?.parentElement : null
    if (!header) return
    const measure = () => {
      const scale = 16 / (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)
      const rect = header.getBoundingClientRect()
      const title = header.querySelector<HTMLElement>('input, [data-title]')?.getBoundingClientRect()
      const w = Math.round(rect.width * scale)
      const r0 = title ? Math.round((title.left - rect.left) * scale) : 0
      const r1 = title ? Math.round((title.right - rect.left) * scale) : w
      setBox((prev) => (prev && prev.w === w && prev.r0 === r0 && prev.r1 === r1 ? prev : { w, r0, r1 }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    return () => observer.disconnect()
  }, [visible])

  const drawn = useMemo(
    () => {
      if (!visible || !box || box.w <= 0) return undefined
      const { svg, blooms, stem, leaves } = vineSvg(species, step, box.w, [box.r0, box.r1], seed, color)
      return { src: dataUri(svg), blooms, stem, leaves, w: box.w, h: 72 }
    },
    [visible, species, step, box, seed, color],
  )

  if (!visible) return null
  return (
    <>
      <img
        ref={ref}
        key={glow.key}
        alt=""
        aria-hidden
        className={`vine-band ${glow.className ?? ''}`}
        src={drawn?.src}
        onAnimationEnd={glow.onAnimationEnd}
      />
      {drawn && season !== 'sprout' && <Snail stem={drawn.stem} w={drawn.w} h={drawn.h} seed={seed} />}
      {drawn && <Bugs key={`bugs${glow.key}`} blooms={drawn.blooms} leafy={season !== 'sprout'} w={drawn.w} h={drawn.h} seed={seed} />}
      {drawn && <Ladybug leaves={drawn.leaves} seed={seed} allDone={props.allDone} />}
      <Water growth={growth} />
    </>
  )
}

export function Planted({ id, hadTasks, allDone, children }: Props & { children: ReactNode }) {
  const { show, species, step, season, growth, glow, seed, color } = usePlant({ id, hadTasks, allDone })
  const tall = show && !VINES.has(species)
  const boxRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number }>()

  useLayoutEffect(() => {
    const el = tall ? boxRef.current : null
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (!w || !h) return
      // On a touch screen the keyboard shortens the box without changing its width. The plant keeps its height and place
      // then, so the keyboard covers its foot.
      const touch = matchMedia('(pointer: coarse)').matches
      setSize((prev) => {
        const nextH = touch && prev?.w === w ? Math.max(prev.h, h) : h
        return prev && prev.w === w && prev.h === nextH ? prev : { w, h: nextH }
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [tall])

  const tickStyle = useMemo(
    () =>
      show
        ? ({
            '--tick-ink': `url("${dataUri(tickSvg(species, season, color))}") center / 100% 100% no-repeat`,
            '--tick-mask': 'none',
          } as CSSProperties)
        : undefined,
    [show, species, season, color],
  )

  const drawn = useMemo(
    () => {
      if (!tall || !size) return undefined
      const { svg, blooms, stem, leaves, owl } = tallSvg(species, step, size.w, size.h, seed, color)
      return { src: dataUri(svg), blooms, stem, leaves, owl }
    },
    [tall, species, step, size, seed, color],
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-tall={tall || undefined} style={tickStyle}>
      {tall && (
        <div ref={boxRef} className="plant-box" aria-hidden>
          <Moon />
          {drawn && size && (
            <>
              <img
                key={glow.key}
                alt=""
                src={drawn.src}
                className={glow.className}
                style={{ '--glow': color, width: size.w, height: size.h } as CSSProperties}
                onAnimationEnd={glow.onAnimationEnd}
              />
              {season !== 'sprout' && <Snail stem={drawn.stem} w={size.w} h={size.h} seed={seed} style={{ width: size.w, height: size.h }} />}
              <Bugs key={`bugs${glow.key}`} blooms={drawn.blooms} leafy={season !== 'sprout'} w={size.w} h={size.h} seed={seed} style={{ width: size.w, height: size.h }} />
              <Ladybug leaves={drawn.leaves} seed={seed} allDone={allDone} style={{ width: size.w, height: size.h }} />
              {drawn.owl && <Owl owl={drawn.owl} style={{ width: size.w, height: size.h }} />}
            </>
          )}
        </div>
      )}
      {children}
      {tall && <Water growth={growth} />}
    </div>
  )
}
