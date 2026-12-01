import { celebrate } from './celebrate'
import { settings } from '../sync/tree'

const TEN_MINUTES = 10 * 60e3
const TWELVE_HOURS = 12 * 3600e3

interface Plant {
  steps: number
  tick: number
  water: number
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

const latest = (field: 'tick' | 'water') => Math.max(0, ...plants().map((plant) => plant[field] ?? 0))

function add(steps: number, field: 'tick' | 'water') {
  const mine = key()
  const own = (settings().get(mine) as Partial<Plant> | undefined) ?? {}
  settings().set(mine, { tick: 0, water: 0, ...own, steps: (own.steps ?? 0) + steps, [field]: Date.now() })
}

// Each line's checkbox, so two lines with the same text count apart. Known and accepted: this lives in memory, so
// after a reload or on another device the same line grows it again.
const ticked = new WeakMap<Element, number>()

// A person ticking a line is 1 step if the last tick on any device was under 10 minutes ago, 2 if under 12 hours,
// and 3 otherwise. Unticking takes nothing back, and the same line grows the plant once every 10 minutes.
export function tickPlant(box: Element) {
  if (Date.now() - (ticked.get(box) ?? 0) < TEN_MINUTES) return
  ticked.set(box, Date.now())
  const since = Date.now() - latest('tick')
  const steps = since < TEN_MINUTES ? 1 : since < TWELVE_HOURS ? 2 : 3
  const before = plantSteps()
  add(steps, 'tick')
  celebrate(box, steps, before)
}

// Watering grows the plant 1 step, once every 10 minutes on any device. It returns whether it grew.
export function waterPlant() {
  if (Date.now() - latest('water') < TEN_MINUTES) return false
  add(1, 'water')
  return true
}
