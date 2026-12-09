import { useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { Look } from '../components/look'
import { noteTheme } from '../components/themes'
import { useY } from '../sync/hooks'
import { store } from '../sync/store'
import { settings } from '../sync/tree'
import { plantSteps, STEPS_A_LIFE, waterPlant } from './plant-steps'
import { seasonOf, SPECIES, tallSvg, tickSvg, VINES, vineSvg } from './plants'

const dataUri = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`

function Water({ img }: { img: RefObject<HTMLImageElement | null> }) {
  const [plus, setPlus] = useState<{ id: number; x: number; y: number }>()

  const tap = (e: MouseEvent<HTMLButtonElement>) => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      img.current?.animate(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-2.5deg)' },
          { transform: 'rotate(2.5deg)' },
          { transform: 'rotate(-1deg)' },
          { transform: 'rotate(0deg)' },
        ],
        { duration: 700, easing: 'ease-in-out' },
      )
    if (waterPlant()) setPlus((p) => ({ id: (p?.id ?? 0) + 1, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY }))
  }

  return (
    <button type="button" aria-label="Water the plant" className="plant-water" onClick={tap}>
      {plus && (
        <span
          key={plus.id}
          className="plant-float"
          aria-hidden
          style={{ left: `clamp(1rem, ${plus.x}px, calc(100% - 1rem))`, top: plus.y }}
          onAnimationEnd={() => setPlus(undefined)}
        >
          +1
        </span>
      )}
    </button>
  )
}

interface Props {
  id: string
  life: number
  hadTasks: boolean
}

function usePlant({ id, life, hadTasks }: Props) {
  const look = useContext(Look)
  const prefs = settings()
  useY(prefs)
  const shows = prefs.get('plantShows') as string | undefined
  const show = look === 'organic' && !store.me?.guest && shows !== 'hide' && (shows === 'all' || hadTasks)
  const species = SPECIES[life % SPECIES.length]
  const step = Math.min(99.99, Math.max(0, plantSteps() - life * STEPS_A_LIFE))
  return { show, species, step, seed: `${id}:${life}`, color: noteTheme(id).color }
}

export function VineBand(props: Props) {
  const { show, species, step, seed, color } = usePlant(props)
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

  const src = useMemo(
    () => (visible && box && box.w > 0 ? dataUri(vineSvg(species, step, box.w, [box.r0, box.r1], seed, color)) : undefined),
    [visible, species, step, box, seed, color],
  )

  if (!visible) return null
  return (
    <>
      <img ref={ref} alt="" aria-hidden className="vine-band" src={src} />
      <Water img={ref} />
    </>
  )
}

export function Planted({ id, life, hadTasks, children }: Props & { children: ReactNode }) {
  const { show, species, step, seed, color } = usePlant({ id, life, hadTasks })
  const tall = show && !VINES.has(species)
  const boxRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [size, setSize] = useState<{ w: number; h: number }>()

  useLayoutEffect(() => {
    const el = tall ? boxRef.current : null
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (!w || !h) return
      // Keep the tallest height so the keyboard shrinking the box clips the top instead of jumping.
      setSize((prev) => {
        const nextH = Math.max(prev?.h ?? 0, h)
        return prev && prev.w === w && prev.h === nextH ? prev : { w, h: nextH }
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [tall])

  const season = seasonOf(step)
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

  const tallSrc = useMemo(
    () => (tall && size ? dataUri(tallSvg(species, step, size.w, size.h, seed, color)) : undefined),
    [tall, species, step, size, seed, color],
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-tall={tall || undefined} style={tickStyle}>
      {tall && (
        <div ref={boxRef} className="plant-box" aria-hidden>
          {tallSrc && size && <img ref={imgRef} alt="" src={tallSrc} style={{ width: size.w, height: size.h }} />}
        </div>
      )}
      {children}
      {tall && <Water img={imgRef} />}
    </div>
  )
}
