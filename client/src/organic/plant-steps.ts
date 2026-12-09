import { settings } from '../sync/tree'

const TEN_MINUTES = 10 * 60e3
const TWELVE_HOURS = 12 * 3600e3
export const STEPS_A_LIFE = 100

interface Plant {
  steps: number
  tick: number
}

// Each install writes only its own key, so two devices ticking offline both count. The server's ticks from an alert
// or the Due widget go under `plant:server`.
const key = () => {
  let device = localStorage.getItem('device')
  if (!device) localStorage.setItem('device', (device = crypto.randomUUID()))
  return `plant:${device}`
}
const plants = () => [...settings()].filter(([name]) => name.startsWith('plant:')).map(([, plant]) => plant as Partial<Plant>)

// Every device's steps, which is what the plant shows.
export const plantSteps = () => plants().reduce((sum, plant) => sum + (plant.steps ?? 0), 0)

// Each line's checkbox, so two lines with the same text count apart. Known and accepted: this lives in memory, so
// after a reload or on another device the same line grows it again.
const ticked = new WeakMap<Element, number>()

// A person ticking a line is 1 step if the last tick on any device was under 10 minutes ago, 2 if under 12 hours,
// and 3 otherwise. Unticking takes nothing back, and the same line grows the plant once every 10 minutes.
export function tickPlant(box: Element) {
  const now = Date.now()
  if (now - (ticked.get(box) ?? 0) < TEN_MINUTES) return
  ticked.set(box, now)
  const since = now - Math.max(0, ...plants().map((plant) => plant.tick ?? 0))
  const steps = since < TEN_MINUTES ? 1 : since < TWELVE_HOURS ? 2 : 3
  const mine = key()
  const own = (settings().get(mine) as Partial<Plant> | undefined) ?? {}
  settings().set(mine, { steps: (own.steps ?? 0) + steps, tick: now })
}
