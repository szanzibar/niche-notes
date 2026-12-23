// A checkbox line's date is wall-clock time, "2026-11-14" or "2026-11-14T15:30", so it reads the same in every
// time zone and each device alerts at its own 9:00 or 15:30.

// A repeat is the calendar standard's rule (RFC 5545), in the shapes the date box writes: FREQ=WEEKLY;BYDAY=MO,TH,
// FREQ=MONTHLY;BYDAY=1SU,3SU or BYMONTHDAY=15, and FREQ=YEARLY, each with an optional INTERVAL and UNTIL. Google
// Calendar takes it as it is, with UNTIL rewritten to UTC date-time for timed events.
export const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const
export type Day = (typeof DAYS)[number]
// The week starts on Monday, as it does in Switzerland.
export const WEEK = [...DAYS.slice(1), DAYS[0]]
export interface Rule {
  freq: 'WEEKLY' | 'MONTHLY' | 'YEARLY'
  interval: number
  days: Day[]
  // Which of a month's weekdays: 1 to 4, or -1 for the last. Empty for a monthly rule on a day of the month.
  weeks: number[]
  monthDay: number | null
  until: string | null
}

export function parseRule(text: string | null | undefined): Rule | null {
  const parts = Object.fromEntries((typeof text === 'string' ? text : '').split(';').map((part) => part.split('=')))
  if (!['WEEKLY', 'MONTHLY', 'YEARLY'].includes(parts.FREQ)) return null
  const byDay: string[] = parts.BYDAY?.split(',') ?? []
  const rawUntil = parts.UNTIL && /^\d{8}$/.test(parts.UNTIL)
    ? `${parts.UNTIL.slice(0, 4)}-${parts.UNTIL.slice(4, 6)}-${parts.UNTIL.slice(6, 8)}`
    : null
  return {
    freq: parts.FREQ,
    interval: Number(parts.INTERVAL ?? 1),
    days: WEEK.filter((day) => byDay.some((entry) => entry.endsWith(day))),
    weeks: [...new Set(byDay.map((entry) => Number(entry.slice(0, -2))).filter(Boolean))].sort(
      (a, b) => (a < 0 ? 9 : a) - (b < 0 ? 9 : b),
    ),
    monthDay: parts.BYMONTHDAY ? Number(parts.BYMONTHDAY) : null,
    until: rawUntil && dayOf(parseDay(rawUntil)) === rawUntil ? rawUntil : null,
  }
}

export function formatRule({ freq, interval, days, weeks, monthDay, until }: Rule) {
  const byDay = freq === 'WEEKLY' ? days : weeks.flatMap((week) => days.map((day) => `${week}${day}`))
  return [
    `FREQ=${freq}`,
    interval > 1 && `INTERVAL=${interval}`,
    byDay.length && `BYDAY=${byDay.join(',')}`,
    monthDay && `BYMONTHDAY=${monthDay}`,
    until && `UNTIL=${until.replace(/-/g, '')}`,
  ]
    .filter(Boolean)
    .join(';')
}

const pad = (n: number) => String(n).padStart(2, '0')
export const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
export const parseDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// Today plus `days`, as a day.
export function inDays(days: number, today = new Date()) {
  const date = new Date(today)
  date.setDate(date.getDate() + days)
  return dayOf(date)
}

const monday = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7))

// Whether `date` is one of the rule's days, counting intervals from `start`. Like a calendar, a monthly rule
// on the 31st skips shorter months. The server's `occurs?` in reminders.ex alerts by the same rules, so a new
// shape needs both.
function occurs(rule: Rule, start: Date, date: Date) {
  if (rule.until && dayOf(date) > rule.until) return false
  const months = (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth()
  const weekday = DAYS[date.getDay()]
  if (rule.freq === 'WEEKLY') {
    const weeks = Math.round((monday(date).getTime() - monday(start).getTime()) / (7 * 86_400_000))
    return weeks % rule.interval === 0 && (rule.days.length ? rule.days : [DAYS[start.getDay()]]).includes(weekday)
  }
  if (rule.freq === 'YEARLY') return months % (12 * rule.interval) === 0 && date.getDate() === start.getDate()
  if (months % rule.interval !== 0) return false
  if (!rule.weeks.length) return date.getDate() === (rule.monthDay ?? start.getDate())
  const nth = Math.ceil(date.getDate() / 7)
  const last = date.getDate() + 7 > new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  return rule.days.includes(weekday) && rule.weeks.some((week) => week === nth || (week === -1 && last))
}

// The rule's first day after `from`. Five years without one means the rule never comes round, which the date
// box can't write.
function after(rule: Rule, start: Date, from: Date) {
  const date = new Date(from)
  for (let i = 0; i < 5 * 366; i++) {
    date.setDate(date.getDate() + 1)
    if (rule.until && dayOf(date) > rule.until) return null
    if (occurs(rule, start, date)) return date
  }
  return null
}

const withTime = (date: Date, due: string) => {
  const time = due.split('T')[1]
  return `${dayOf(date)}${time ? `T${time}` : ''}`
}

// The rule's first day after the line's own that hasn't gone by, or null when no occurrence remains on or before
// `until`. Today hasn't gone by while its time is still to come.
export function nextDue(due: string, repeat: string, today = new Date()): string | null {
  const rule = parseRule(repeat)
  if (!rule) return null
  const [day, time] = due.split('T')
  const start = parseDay(day)
  const from = parseDay(dayOf(today))
  if (time && today.toTimeString().slice(0, 5) < time) from.setDate(from.getDate() - 1)
  const next = after(rule, start, from > start ? from : start)
  return next ? withTime(next, due) : null
}

// A line given a repeat moves to the rule's first day from its own date, so its date is always one of the rule's days.
// An end date before that day is no end, so callers raise it with `ruleOn`.
export function onRule(due: string, repeat: string) {
  const rule = parseRule(repeat)
  if (!rule) return due
  const start = parseDay(due.split('T')[0])
  const from = new Date(start)
  from.setDate(from.getDate() - 1)
  const found = after({ ...rule, until: null }, start, from)
  return found ? withTime(found, due) : due
}

// A monthly rule on a day of the month repeats on the day the line moves to, and an end date never sits before it.
export function ruleOn(repeat: string | null | undefined, day: string) {
  const rule = parseRule(repeat)
  if (!rule) return null
  const d = day.slice(0, 10)
  const until = rule.until && rule.until < d ? d : rule.until
  return formatRule({ ...rule, monthDay: rule.monthDay ? Number(d.slice(8, 10)) : null, until })
}

// A date in the words of a line, the way Todoist reads one: "today", "friday at 5pm", "nov 20", "every other monday",
// "every day at 9:00", "every day until dec 31". `from` and `to` are where the words sit in the text. English, with
// weekdays spelled out, since "sun" and "sat" are words of their own.
export interface Typed {
  from: number
  to: number
  day?: string
  time?: string
  rule?: Rule
  until?: string
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAY = WEEKDAYS.join('|')
const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const NEAR: Record<string, number> = { today: 0, tonight: 0, tomorrow: 1, 'next week': 7 }
const EACH: Record<string, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }
const NTH = ['first', 'second', 'third', 'fourth', 'last']
const HOUR = '(?:[01]?\\d|2[0-3])'
// "at 1830" is how a phone types 18:30, so a time without a colon needs its "at". So do noon and midnight, since
// a midnight snack has no time.
const CLOCK = `(?:at (?:${HOUR}[0-5]\\d|noon|midnight)|(?:at )?(?:${HOUR}:[0-5]\\d(?: ?[ap]m)?|${HOUR} ?[ap]m))`
const TIME = `${CLOCK}|at ${HOUR}|noon|midnight`
const DAY = [
  'today|tonight|tomorrow|next week',
  `(?:next )?(?:${WEEKDAY})`,
  `(?:${MONTH}) \\d{1,2}(?:st|nd|rd|th)?(?:,? 20\\d\\d)?`,
  `\\d{1,2}(?:st|nd|rd|th)? (?:${MONTH})(?: 20\\d\\d)?`,
  '\\d{4}-\\d{2}-\\d{2}',
].join('|')
const REPEAT =
  `(?:every (?:(?<apart>other|\\d{1,2}) )?(?<each>day|weekday|weeks?|months?|years?|(?:${WEEKDAY})(?:(?:,| and|, and) (?:${WEEKDAY}))*)|(?<ly>daily|weekly|monthly|yearly))` +
  `(?: on the (?<nth>${NTH.join('|')}|\\d{1,2}(?:st|nd|rd|th)?)(?: (?<nthday>${WEEKDAY}))?)?`
// "at 5" is as likely a count as a time, so a bare hour only counts after a day or repeat. "today's" and "Monday:"
// are not dates. "Until" only ends a repeat, so "wait until tomorrow" dates the line tomorrow.
const TYPED = new RegExp(
  `(?<![\\w'’-])(?:` +
    `(?<day>${DAY})(?: (?<dtime>${TIME}))?|` +
    `(?<ptime>${TIME}) (?:on )?(?<pday>${DAY})|` +
    `(?:${REPEAT})(?: (?<rtime>${TIME})(?: until (?<runtil>${DAY}))?| until (?<runtil2>${DAY})(?: (?<rtime2>${TIME}))?)?|` +
    `(?<alone>${CLOCK})` +
    `)(?![\\w'’:-])`,
  'gi',
)
const MONTH_DAY = new RegExp(
  `^(?:(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?|(\\d{1,2})(?:st|nd|rd|th)? (${MONTH})(?: (\\d{4}))?)$`,
)

function parseTypedDay(raw: string, now: Date): string | null {
  const text = raw.toLowerCase()
  if (text in NEAR) return inDays(NEAR[text], now)
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return dayOf(parseDay(text)) === text ? text : null
  const weekday = /^(?:next )?([a-z]+)$/.exec(text)
  if (weekday && WEEKDAYS.includes(weekday[1])) {
    // The coming one, a week on when it is today.
    return inDays(((WEEKDAYS.indexOf(weekday[1]) - now.getDay() + 6) % 7) + 1, now)
  }
  const md = MONTH_DAY.exec(text)
  if (!md) return null
  const month = (md[1] ?? md[5]).slice(0, 3)
  const day = Number(md[2] ?? md[4])
  const year = md[3] ?? md[6]
  const at = (y: number) => new Date(y, MONTHS.indexOf(month), day)
  const date = year
    ? at(Number(year))
    : dayOf(at(now.getFullYear())) < dayOf(now)
      ? at(now.getFullYear() + 1)
      : at(now.getFullYear())
  // The 30th of February rolls into March.
  return MONTHS[date.getMonth()] === month ? dayOf(date) : null
}

export function typedDates(text: string, now = new Date()): Typed[] {
  const found: Typed[] = []
  for (const match of text.matchAll(TYPED)) {
    const g = Object.fromEntries(Object.entries(match.groups!).map(([name, value]) => [name, value?.toLowerCase()]))
    const typed: Typed = { from: match.index, to: match.index + match[0].length }

    const dayWord = g.day ?? g.pday
    if (dayWord) {
      const day = parseTypedDay(dayWord, now)
      if (!day) continue
      typed.day = day
    }

    const each = g.each ?? EACH[g.ly ?? '']
    if (each) {
      const interval = g.apart === 'other' ? 2 : Number(g.apart ?? 1)
      // A rule has no every other day.
      if (interval < 1 || (each === 'day' && interval > 1)) continue
      const named = WEEK.filter((day) => each.includes(WEEKDAYS[DAYS.indexOf(day)]))
      typed.rule = {
        freq: each.startsWith('month') ? 'MONTHLY' : each.startsWith('year') ? 'YEARLY' : 'WEEKLY',
        interval,
        days: each === 'day' ? WEEK : each === 'weekday' ? WEEK.slice(0, 5) : named,
        weeks: [],
        monthDay: null,
        until: null,
      }
      // "On the first" is a day of the month, "on the first monday" a week of it, as the date box writes them.
      if (g.nth) {
        const n = NTH.includes(g.nth) ? (g.nth === 'last' ? -1 : NTH.indexOf(g.nth) + 1) : parseInt(g.nth)
        const weekday = g.nthday && DAYS[WEEKDAYS.indexOf(g.nthday)]
        if (typed.rule.freq !== 'MONTHLY' || (weekday ? n > 4 : n < 1 || n > 31)) continue
        if (weekday) Object.assign(typed.rule, { days: [weekday], weeks: [n] })
        else typed.rule.monthDay = n
      }
      const rawUntil = g.runtil ?? g.runtil2
      if (rawUntil) {
        const until = parseTypedDay(rawUntil, now)
        if (!until) continue
        typed.until = until
      }
    }

    const words = g.dtime ?? g.ptime ?? g.rtime ?? g.rtime2 ?? g.alone ?? ''
    const clock = /^at (\d{1,2})(\d\d)$/.exec(words) ?? /(\d{1,2})(?::(\d\d))?(?: ?([ap])m)?$/.exec(words)
    if (words.endsWith('noon')) typed.time = '12:00'
    else if (words.endsWith('midnight')) typed.time = '00:00'
    else if (clock) {
      let hour = clock[3] ? (Number(clock[1]) % 12) + (clock[3] === 'p' ? 12 : 0) : Number(clock[1])
      const minute = clock[2] ?? '00'
      // A bare 1 to 6 is the afternoon, since nobody means "dentist at 3" as 3 AM. Tonight is the evening, and
      // a bare morning hour that has gone by today means the one tonight.
      if (!clock[3] && /^[1-6]$/.test(clock[1])) hour += 12
      const gone = hour * 60 + Number(minute) < now.getHours() * 60 + now.getMinutes()
      if (!clock[3] && hour >= 1 && hour < 12 && (dayWord === 'tonight' || (dayWord === 'today' && gone))) hour += 12
      typed.time = `${pad(hour)}:${minute}`
    }
    found.push(typed)
  }
  return found
}

// The line's date once the words are read into it. What they leave unsaid stays as the line had it: "at 9" keeps
// the day, and "friday" keeps the time and the repeat.
export function withTyped(line: { due?: string | null; repeat?: string | null }, typed: Typed, now = new Date()) {
  const [lineDay, lineTime] = line.due?.split('T') ?? []
  const time = typed.time ?? lineTime
  const at = (day: string) => (time ? `${day}T${time}` : day)
  let due = at(typed.day ?? lineDay ?? dayOf(now))
  let repeat = line.repeat ?? null
  if (typed.rule) {
    // "Every week" and "every month" take their day from the line's date, as the date box does.
    const start = parseDay(due.split('T')[0])
    const rule = { ...typed.rule, until: typed.until ?? null }
    if (rule.freq === 'WEEKLY' && !rule.days.length) rule.days = [DAYS[start.getDay()]]
    if (rule.freq === 'MONTHLY' && !rule.weeks.length) rule.monthDay ??= start.getDate()
    // Every other week counts from the first of its days, not from this week.
    due = onRule(due, formatRule({ ...rule, interval: 1 }))
    repeat = ruleOn(formatRule(rule), due)
  }
  // With no day said, a time that has gone by today means the next one.
  if (!typed.day && !lineDay && time && new Date(due) < now) {
    due = repeat ? (nextDue(due, repeat, now) ?? due) : at(inDays(1, now))
  }
  return { due, repeat }
}

const ORDINAL: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' }
const nth = (n: number) => (n < 0 ? 'last' : `${n}${ORDINAL[new Intl.PluralRules('en', { type: 'ordinal' }).select(n)]}`)
const list = (items: string[]) => new Intl.ListFormat('en', { type: 'conjunction' }).format(items)
// November 2026 starts on a Sunday.
const dayName = (day: Day, width: 'long' | 'short') =>
  new Date(2026, 10, 1 + DAYS.indexOf(day)).toLocaleDateString('en', { weekday: width })

const describeEvery = (rule: Rule, start: Date) => {
  const every = (unit: string) => (rule.interval > 1 ? `Every ${rule.interval} ${unit}s` : `Every ${unit}`)
  const days = rule.days.map((day) => dayName(day, rule.days.length > 1 ? 'short' : 'long'))
  if (rule.freq === 'WEEKLY') {
    if (rule.interval === 1 && rule.days.length === 7) return 'Every day'
    if (rule.interval === 1 && rule.days.join() === 'MO,TU,WE,TH,FR') return 'Every weekday'
    return `${every('week')} on ${list(days)}`
  }
  if (rule.freq === 'YEARLY') return `${every('year')} on ${start.toLocaleDateString('en', { month: 'long', day: 'numeric' })}`
  if (!rule.weeks.length) return `${every('month')} on the ${nth(rule.monthDay ?? start.getDate())}`
  return `${every('month')} on the ${list(rule.weeks.map(nth))} ${list(days)}`
}

export function describeRule(rule: Rule, start: Date) {
  if (!rule.until) return describeEvery(rule, start)
  const end = parseDay(rule.until)
  const until = end.toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    year: end.getFullYear() === start.getFullYear() ? undefined : 'numeric',
  })
  return `${describeEvery(rule, start)}, until ${until}`
}

export function overdue(due: string) {
  const [day, time] = due.split('T')
  return time ? new Date(due) < new Date() : day < dayOf(new Date())
}

// What a line's date chip says, with a mark for a repeating one.
export const chipLabel = (due: string, repeat: string | null | undefined) => `${parseRule(repeat) ? '↻ ' : ''}${dueLabel(due)}`

// Near days by name, the coming week by weekday, the rest by date.
export function dueLabel(due: string) {
  const [day, time] = due.split('T')
  const date = parseDay(day)
  const now = new Date()
  const days = Math.round((date.getTime() - parseDay(dayOf(now)).getTime()) / 86_400_000)
  const label =
    days === 0
      ? 'Today'
      : days === 1
        ? 'Tomorrow'
        : days === -1
          ? 'Yesterday'
          : days > 1 && days < 7
            ? date.toLocaleDateString(undefined, { weekday: 'short' })
            : date.toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
              })
  if (!time) return label
  const [h, m] = time.split(':').map(Number)
  return `${label} ${new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}
