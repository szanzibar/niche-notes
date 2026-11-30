import { useEffect, useRef, useState } from 'react'
import { useY } from '../sync/hooks'
import { plantSteps, waterPlant } from '../sync/plant'
import { settings } from '../sync/tree'
import { floatLabel } from './celebrate'
import { blobPath, ringPath } from './noise'
import { plantSvg, STEPS_A_LIFE } from './plant'

const CLOUD = `<svg class="cloud" viewBox="-4 -4 104 48" aria-hidden="true"><path d="${blobPath(96, 40, 'cloud', { amp: 3.2, r: 20 })}" style="fill:var(--surface)"/><path d="${ringPath(96, 40, 'cloud', { amp: 2.6, r: 20 })}" style="fill:var(--ink)"/></svg>`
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

  useEffect(() => {
    const draw = () => {
      const life = Math.floor(shown.current / STEPS_A_LIFE)
      const s = shown.current - life * STEPS_A_LIFE
      pot.current!.innerHTML = plantSvg(life, s)
      root.current!.classList.toggle('blooming', s > 36 && s < 76)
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

  const water = () => {
    setRain((n) => n + 1)
    if (!waterPlant()) return
    const box = root.current!.getBoundingClientRect()
    setTimeout(() => floatLabel('+1', box.left + box.width / 2, box.top + box.height * 0.35), 900)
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
    </div>
  )
}
