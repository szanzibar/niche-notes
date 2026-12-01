import type { CSSProperties } from 'react'
import rough from 'roughjs'
import { hashStr } from './noise'

const generator = rough.generator()
// The same object every time, since React sets the HTML again for a new one, which re-styles the whole page.
const drawn = new Map<string, { __html: string }>()

// An icon's own path drawn with one pen stroke, the same way every time since its path seeds the wobble. A filled
// one is hatched instead.
function pen(d: string, filled: boolean) {
  const key = `${filled}${d}`
  if (!drawn.has(key)) {
    const sketch = generator.path(d, {
      seed: (hashStr(d) % 2147483646) + 1,
      roughness: 0.85,
      bowing: 0.9,
      strokeWidth: 2,
      maxRandomnessOffset: 0.77,
      disableMultiStroke: true,
      fill: filled ? '#000' : undefined,
      fillStyle: 'hachure',
      hachureGap: 2.4,
      hachureAngle: -40,
      fillWeight: 1.2,
    })
    drawn.set(key, {
      __html: generator
        .toPaths(sketch)
        .map((p) => (p.fill && p.fill !== 'none' ? `<path d="${p.d}" fill="currentColor"/>` : `<path d="${p.d}" stroke-width="${p.strokeWidth}"/>`))
        .join(''),
    })
  }
  return drawn.get(key)!
}

export function RoughIcon({ d, fill = false, className, style }: { d: string; fill?: boolean; className: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden
      dangerouslySetInnerHTML={pen(d, fill)}
    />
  )
}
