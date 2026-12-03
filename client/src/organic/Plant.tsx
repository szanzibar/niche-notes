import { useEffect, useRef, useState } from 'react'
import { useY } from '../sync/hooks'
import { plantSteps, waterPlant } from './plant-steps'
import { settings } from '../sync/tree'
import { blobPath } from './noise'
import { plantSvg, STEPS_A_LIFE } from './plant'

// A flat pill with scallops along its top. The pen outlines the whole shape, so the shapes are drawn twice: all of
// them in ink a little fatter, then all of them in paper on top.
const SHAPES = [
  `<path d="${blobPath(96, 24, 'cloud', { amp: 2, r: 12 })}" transform="translate(0 16)"/>`,
  ...[[4, 10, 22], [22, 2, 30], [48, 0, 28], [70, 8, 24]].map(([x, y, d], i) => `<path d="${blobPath(d, d, 'puff' + i, { amp: 1.2, r: d / 2 })}" transform="translate(${x} ${y})"/>`),
].join('')
const CLOUD = `<svg class="cloud" viewBox="-4 -4 104 54" aria-hidden="true"><g class="cloud-ink">${SHAPES}</g><g class="cloud-fill">${SHAPES}</g></svg>`
const DROPS = Array.from({ length: 12 }, (_, i) => `<span class="plant-drop" style="left:${26 + ((i * 37) % 48)}%;--d:${((i * 0.13) % 0.55).toFixed(2)}s"></span>`).join('')
const FLIES = [[20, 30, '14px', '-10px', '3.1s'], [96, 18, '-12px', '12px', '4.2s'], [116, 80, '-16px', '-8px', '3.6s'], [10, 96, '12px', '9px', '4.8s']]

const Bee = ({ reverse }: { reverse?: boolean }) => (
  <span className={`plant-bee ${reverse ? 'plant-bee-b' : ''}`}>
    <svg viewBox="0 0 30 24" aria-hidden="true">
      <ellipse className="wing" cx="11" cy="7" rx="5" ry="4" />
      <ellipse className="wing" cx="17" cy="6" rx="5" ry="4" />
      <ellipse className="body" cx="14" cy="14" rx="9" ry="6.5" />
      <path d="M11 8.5v11M15.5 8v12" strokeWidth="2.4" />
      <circle cx="22" cy="13" r="1.3" fill="currentColor" />
    </svg>
  </span>
)

// The person's plant, one for every device. It catches up with the steps a little each frame, so a tick grows it
// where it stands, and a tap waters it.
export function Plant() {
  const prefs = settings()
  useY(prefs)
  const steps = plantSteps()
  const root = useRef<HTMLDivElement>(null)
  const pot = useRef<HTMLDivElement>(null)
  const shown = useRef(steps)
  const [rain, setRain] = useState(0)
  const [plus, setPlus] = useState(0)
  const plusTimer = useRef<number>(undefined)

  useEffect(() => {
    const draw = () => {
      const life = Math.floor(shown.current / STEPS_A_LIFE)
      const s = shown.current - life * STEPS_A_LIFE
      pot.current!.innerHTML = plantSvg(life, s)
      // However wide it has grown, the drawing's right edge meets the box's, so it sits close to the page's edge.
      const svg = pot.current!.firstElementChild as SVGSVGElement
      const { x, width } = svg.getBBox()
      root.current!.style.translate = `${((svg.viewBox.baseVal.width - x - width) / svg.viewBox.baseVal.width) * 100}%`
      root.current!.classList.toggle('blooming', s > 36 && s < 76)
      root.current!.classList.toggle('leafy', s > 20)
    }
    if (shown.current === steps || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.current = steps
      return draw()
    }
    root.current!.classList.remove('wiggle')
    void root.current!.offsetWidth
    root.current!.classList.add('wiggle')
    let frame = 0
    const go = () => {
      const diff = steps - shown.current
      shown.current = Math.abs(diff) < 0.02 ? steps : shown.current + Math.sign(diff) * Math.min(Math.abs(diff), Math.max(0.045, Math.abs(diff) * 0.07))
      draw()
      if (shown.current !== steps) frame = requestAnimationFrame(go)
    }
    frame = requestAnimationFrame(go)
    return () => cancelAnimationFrame(frame)
  }, [steps])

  useEffect(() => {
    if (!rain) return
    const done = setTimeout(() => setRain(0), 1900)
    return () => clearTimeout(done)
  }, [rain])

  useEffect(() => () => clearTimeout(plusTimer.current), [])

  const water = () => {
    setRain((n) => n + 1)
    if (!waterPlant() || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    clearTimeout(plusTimer.current)
    plusTimer.current = window.setTimeout(() => {
      setPlus((n) => n + 1)
      plusTimer.current = window.setTimeout(() => setPlus(0), 950)
    }, 900)
  }

  return (
    <div ref={root} data-plant data-step={steps} data-wet={rain ? '' : undefined} className="plant">
      <Bee />
      <Bee reverse />
      <div className="plant-flies" aria-hidden>
        {FLIES.map(([x, y, dx, dy, t]) => (
          <span key={`${x}${y}`} className="plant-fly" style={{ left: `${x}%`, top: `${y}%`, '--dx': dx, '--dy': dy, '--t': t } as React.CSSProperties} />
        ))}
      </div>
      <div ref={pot} className="plant-pot" />
      <button type="button" aria-label="Water the plant" className="plant-water" onClick={water} />
      {rain > 0 && <div key={rain} className="plant-rain" dangerouslySetInnerHTML={{ __html: CLOUD + DROPS }} />}
      {plus > 0 && (
        <span key={plus} className="plant-float" aria-hidden>
          +1
        </span>
      )}
    </div>
  )
}
