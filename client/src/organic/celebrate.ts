import { GREENS } from './plant'

const AUTUMN = ['#f2b33d', '#e8700a', '#d9442e', '#c2302a']
const PETALS = [['#d94b3b', '#f2b33d'], ['#FF8AD0', '#C3A3FF', '#8B3DFF'], ['#FFD23F', '#f2b33d']]

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// A short label that rises from a point and fades.
export function floatLabel(text: string, x: number, y: number) {
  if (still()) return
  const label = Object.assign(document.createElement('span'), { className: 'plant-float', textContent: text })
  Object.assign(label.style, { left: `${x}px`, top: `${y}px` })
  document.body.append(label)
  setTimeout(() => label.remove(), 950)
}

// A tick sheds leaves and petals in the plant's season from its checkbox, and floats the steps it gave. Nothing here
// takes a tap, so the next checkbox is always reachable.
export function celebrate(from: Element | undefined, steps: number, step: number) {
  if (!from || document.documentElement.dataset.look !== 'organic' || still()) return
  const box = from.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const season = step % 100
  const leaves = season >= 70 && season < 93 ? AUTUMN : GREENS
  const colors = [...leaves, ...leaves, ...PETALS[Math.floor(step / 100) % 3]]
  // Only the area the bits reach, since a canvas the size of the screen is a third of a slow phone's frame to show.
  const [W, H, left, top] = [440, 440, x - 220, y - 190]
  const dpr = Math.min(devicePixelRatio, 2)
  const canvas = Object.assign(document.createElement('canvas'), { width: W * dpr, height: H * dpr })
  canvas.className = 'plant-burst'
  Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${W}px`, height: `${H}px` })
  document.body.append(canvas)
  const g = canvas.getContext('2d')!
  let bits = Array.from({ length: 10 + steps * 4 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4
    const v = 2 + Math.random() * 3.4
    return { x: x - left, y: y - top, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, ph: Math.random() * 6, c: colors[i % colors.length], s: 4 + Math.random() * 4, age: 0 }
  })
  const frame = () => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, H)
    bits = bits.filter((b) => b.age++ < 80)
    for (const b of bits) {
      b.vy = Math.min(b.vy + 0.09, 1.9)
      b.vx = b.vx * 0.97 + Math.sin(b.age * 0.09 + b.ph) * 0.16
      b.x += b.vx
      b.y += b.vy
      g.save()
      g.translate(b.x, b.y)
      g.rotate(b.r + Math.sin(b.age * 0.08 + b.ph) * 0.9)
      g.scale(Math.cos(b.age * 0.12 + b.ph), 1)
      g.globalAlpha = Math.min(1, (80 - b.age) / 25)
      g.fillStyle = b.c
      g.beginPath()
      g.moveTo(-b.s, 0)
      g.quadraticCurveTo(0, -b.s * 0.55, b.s, 0)
      g.quadraticCurveTo(0, b.s * 0.55, -b.s, 0)
      g.fill()
      g.restore()
    }
    if (bits.length) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
  floatLabel(`+${steps}`, x, y - 10)
}
