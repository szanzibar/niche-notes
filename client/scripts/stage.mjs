// Films the app for the README, on a clock of its own: the app's timers and animations go on by one frame per picture, so
// a GIF is as smooth on a slow machine as on a fast one. Needs ffmpeg.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { runnerImport } from 'vite'

process.once('SIGTERM', () => process.exit(1))

const clientDir = resolve(import.meta.dirname, '..')
const { module: pen } = await runnerImport(join(clientDir, 'src/organic/noise.ts'))
const font = readFileSync(join(clientDir, 'node_modules/@fontsource-variable/shantell-sans/files/shantell-sans-latin-wght-normal.woff2'))

// Every scene happens on this Thursday in June.
export const NOW = '2027-06-10T09:41:00'

export const INK = '#27231f'
const BAR = 30
const GAP = 34
// In milliseconds. A GIF counts in hundredths of a second, and browsers slow down anything under 20.
const FRAME = 50
const LABEL = 62

const ICONS = {
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5.5 13a10 10 0 0 1 13 0M9 16.8a5 5 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/>',
  plane: '<path d="M10.5 9.5V4.5a1.5 1.5 0 0 1 3 0v5l8 5v2l-8-2.5v4.5l2.5 2v1.5l-4-1-4 1v-1.5l2.5-2V14l-8 2.5v-2z" fill="currentColor"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10.5 21h3"/>',
  battery: '<path d="M3 8h16v8H3zM21 11v2"/><path d="M5 10h9v4H5z" fill="currentColor"/>',
}
const icon = (name, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`

// Runs `play` against its own server and database, so no scene sees another's notes.
export async function onStage(name, play) {
  let devices = 0
  const port = await new Promise((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => (({ port }) => s.close(() => done(port)))(s.address()))
  })
  const baseURL = `http://localhost:${port}`
  const server = spawn('node', ['e2e/serve.mjs'], { cwd: clientDir, env: { ...process.env, E2E_PORT: String(port) }, stdio: ['ignore', 'ignore', 'inherit'] })
  // One scene that fails ends the script, and with it the servers of the scenes beside it.
  const stop = () => server.kill('SIGTERM')
  process.once('exit', stop)
  const browser = await chromium.launch()
  try {
    while (!(await fetch(`${baseURL}/api/me`).then(() => true, () => false))) {
      if (server.exitCode !== null) throw new Error('The server stopped')
      await new Promise((r) => setTimeout(r, 300))
    }
    await play({ signIn: (person, options) => signIn(browser, baseURL, ++devices, person, options), film: (options) => film(browser, options) })
  } catch (error) {
    // What everyone saw when it went wrong.
    for (const [i, page] of browser.contexts().flatMap((context) => context.pages()).entries()) await page.screenshot({ path: join(tmpdir(), `readme-failed-${name}-${i}.png`) }).catch(() => {})
    throw error
  } finally {
    await browser.close()
    const gone = new Promise((done) => server.once('exit', done))
    stop()
    await gone
    process.off('exit', stop)
  }
}

async function signIn(browser, baseURL, device, name, { width = 1120, height = 700, phone = false, web = {} } = {}) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, reducedMotion: phone ? 'no-preference' : 'reduce', locale: 'en-US' })
  await context.clock.install({ time: new Date(NOW) })
  // The same ids on every run, since a note's id shapes its plant and its borders.
  await context.addInitScript(([device, caret]) => {
    crypto.randomUUID = () => {
      const n = Number(localStorage.getItem('ids') ?? 0) + 1
      localStorage.setItem('ids', String(n))
      return `00000000-0000-4000-8000-${String(device * 1e6 + n).padStart(12, '0')}`
    }
    let seed = device
    Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    // Chrome on Linux moves its mouse off the page after each tap, which a phone doesn't.
    addEventListener('mouseleave', (e) => e.stopPropagation(), true)
    // A blinking cursor would be in some frames by chance.
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      // The other person's cursor takes its color from an id the server makes up.
      style.textContent = `* { caret-animation: manual }
        .collaboration-carets__caret { border-color: ${caret} !important }
        .collaboration-carets__caret > * { background-color: ${caret} !important }`
      document.head.append(style)
    })
  }, [device, device % 2 ? '#8B3DFF' : '#E8700A'])
  // No scene reads the real web, except the pages it brings along.
  await context.route('**/api/page?**', (route) => {
    const page = web[new URL(route.request().url()).searchParams.get('url')]
    if (!page) return route.abort()
    return route.fulfill({ body: page.body, headers: { 'content-type': 'application/octet-stream', 'x-page-type': page.type, 'x-page-url': new URL(route.request().url()).searchParams.get('url') } })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`/auth/login?as=${name}`)
  await page.getByPlaceholder('Search notes').waitFor()
  return page
}

// Animations run on the film's time: each one stands where it would be after the frames since it began.
function stepAnimations(ms) {
  for (const animation of document.getAnimations()) {
    const at = animation.playState === 'paused' ? animation.currentTime + ms : 0
    if (at >= animation.effect.getComputedTiming().endTime) animation.finish()
    else {
      animation.pause()
      animation.currentTime = at
    }
  }
}

// Phones side by side on a sheet of `color`, each with a few words above it when it has a label. A `card` has a size of its
// own, which may cut the phones off at the bottom, and a title and text beside them.
async function film(browser, { color, ink = '#fff', phones, scale = 1.5, card }) {
  const frames = mkdtempSync(join(tmpdir(), 'readme-'))
  process.once('exit', () => rmSync(frames, { recursive: true, force: true }))
  const sizes = phones.map(({ page }) => page.viewportSize())
  const top = phones.some(({ label }) => label) ? LABEL : GAP
  const { width, height } = card ?? {
    width: sizes.reduce((sum, s) => sum + s.width + GAP, GAP),
    height: top + BAR + Math.max(...sizes.map((s) => s.height)) + GAP,
  }
  const stage = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })).newPage()
  await stage.setContent(`<style>
    @font-face { font-family: hand; src: url(data:font/woff2;base64,${font.toString('base64')}); font-weight: 300 800 }
    body { margin: 0; background: ${color}; color: ${INK}; font: 700 14px hand; display: flex; gap: ${GAP}px; padding: 0 ${GAP}px; box-sizing: border-box }
    h1 { margin: 0; height: ${top}px; display: grid; place-items: center; font: 700 23px/1.1 hand; color: ${ink}; text-align: center; white-space: pre-line }
    .card { flex: 1; align-self: center; font: 600 29px/1.3 hand }
    .card b { display: block; font: 800 104px/0.95 hand; margin-bottom: 28px }
    .phone { position: relative }
    .glass { position: relative; overflow: hidden }
    .bar { height: ${BAR}px; box-sizing: border-box; padding: 4px 18px 0; display: flex; align-items: center; gap: 5px }
    .bar span { flex: 1 }
    .edge { position: absolute; inset: 0; overflow: visible }
    img { display: block }
    .finger { position: absolute; width: 34px; height: 34px; margin: -17px; border-radius: 50%; background: #27231f55; border: 2px solid #fffc; box-sizing: border-box; opacity: 0 }
    .shade { position: absolute; inset: 0 0 auto; background: ${INK}; color: #fff; padding: ${BAR + 14}px 22px 24px; display: flex; justify-content: space-between; translate: 0 -100% }
    .shade i { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; background: #ffffff26 }
    .shade i.on { background: #FFD23F; color: ${INK} }
    .bar .plane, .offline .bar .wifi { display: none }
    .offline .bar .plane { display: block }
  </style>${card ? `<section class="card"><b>${card.title}</b>${card.text}</section>` : ''}${phones
    .map(({ label = '' }, i) => {
      const [w, h] = [sizes[i].width, sizes[i].height + BAR]
      return `<section><h1>${label}</h1><div class="phone" style="width:${w}px;height:${h}px">
        <div class="glass" style="height:${h}px;clip-path:path('${pen.blobPath(w, h, `glass${i}`, { amp: 1.5, r: 26 })}')">
          <div class="bar"><span>9:41</span><b class="wifi">${icon('wifi')}</b><b class="plane">${icon('plane')}</b>${icon('battery', 19)}</div>
          <img width="${w}">
          <div class="shade"><i class="wifi">${icon('wifi', 26)}</i><i class="plane">${icon('plane', 26)}</i><i>${icon('bell', 26)}</i><i>${icon('sun', 26)}</i></div>
        </div>
        <svg class="edge" width="${w}" height="${h}"><path fill="${INK}" d="${pen.ringPath(w, h, `glass${i}`, { amp: 1.5, r: 26, width: 5 })}"/></svg>
        <div class="finger"></div></div></section>`
    })
    .join('')}`)
  await stage.evaluate(() => document.fonts.load('700 14px hand'))
  const index = (page) => phones.findIndex((p) => p.page === page)
  // What the stage draws over each phone: the finger, how far the shade is pulled down, and airplane mode.
  const drawn = phones.map(() => ({ x: 0, y: 0, finger: 0, shade: 0, offline: false }))
  const draw = (page, change) => Object.assign(drawn[index(page)], change)

  const shots = []
  let seen
  let composing = Promise.resolve()
  let rolling = false

  // The pages' own clocks stop, and go on only with the film.
  async function roll() {
    if (rolling) return
    rolling = true
    for (const { page } of phones) await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)))
  }
  const pass = (ms) =>
    Promise.all(
      phones.map(async ({ page }) => {
        await page.clock.runFor(ms)
        await page.evaluate(stepAnimations, ms)
      }),
    )

  const cut = {
    // Takes one picture and holds it for `ms`. The stage is drawn while the app goes on with the next one.
    async frame(ms) {
      const screens = await Promise.all(phones.map(({ page }) => page.screenshot({ caret: 'initial' })))
      const now = JSON.stringify(drawn)
      if (seen && seen.now === now && seen.screens.every((screen, i) => screen.equals(screens[i]))) {
        shots.at(-1).ms += ms
        return
      }
      const changed = screens.map((screen, i) => (seen?.screens[i].equals(screen) ? null : `data:image/png;base64,${screen.toString('base64')}`))
      seen = { now, screens }
      const file = join(frames, `${String(shots.length).padStart(4, '0')}.png`)
      shots.push({ file, ms })
      const before = composing
      composing = (async () => {
        await before
        await stage.evaluate(
          ([changed, drawn, bar]) =>
            Promise.all(
              [...document.querySelectorAll('.phone')].map(async (el, i) => {
                const { x, y, finger, shade, offline } = drawn[i]
                Object.assign(el.querySelector('.finger').style, { left: `${x}px`, top: `${y + bar}px`, opacity: finger, scale: 1.4 - 0.4 * finger })
                el.querySelector('.shade').style.translate = `0 ${(shade - 1) * 100}%`
                el.classList.toggle('offline', offline)
                el.querySelector('.shade .plane').classList.toggle('on', offline)
                el.querySelector('.shade .wifi').classList.toggle('on', !offline)
                if (!changed[i]) return
                const img = el.querySelector('img')
                img.src = changed[i]
                await img.decode()
                // The status bar wears whatever the app shows below it, as on a phone.
                const canvas = new OffscreenCanvas(1, 1).getContext('2d')
                canvas.drawImage(img, -40, -4)
                const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
                Object.assign(el.querySelector('.bar').style, { background: `rgb(${r} ${g} ${b})`, color: r * 0.3 + g * 0.6 + b * 0.1 > 165 ? '#27231f' : '#fff' })
              }),
            ),
          [changed, JSON.parse(now), BAR],
        )
        await stage.screenshot({ path: file })
      })()
      await before
    },
    // Lets film time go by without filming, so the bees are out when it starts.
    async before(ms) {
      await roll()
      for (let at = 0; at < ms; at += FRAME) {
        await pass(FRAME)
        await phones[0].page.waitForTimeout(5)
      }
    },
    // Films until every actor is done. An actor is a generator that does something and yields how many milliseconds go by
    // before its next step, so everyone keeps their own pace.
    async play(...actors) {
      await roll()
      const cast = actors.map((actor) => ({ actor, wakes: 0 }))
      for (let at = 0; cast.some(({ wakes }) => wakes < Infinity); at += FRAME) {
        let acted = false
        for (const one of cast) {
          while (one.wakes <= at) {
            const { value, done } = await one.actor.next()
            acted = true
            one.wakes = done ? Infinity : one.wakes + value
          }
        }
        // Long enough for a keystroke to reach the other phone.
        if (acted && phones.length > 1) await phones[0].page.waitForTimeout(60)
        await cut.frame(FRAME)
        await pass(FRAME)
      }
    },
    // At the pace of someone in no hurry.
    async *type(page, text) {
      for (const { segment } of new Intl.Segmenter().segment(text)) {
        if (/^[\x20-\x7e]$/.test(segment)) await page.keyboard.type(segment)
        else await page.keyboard.insertText(segment)
        yield segment === ' ' ? 150 : /[.,?!]/.test(segment) ? 250 : 100
      }
    },
    async *press(page, key, ms = 400) {
      await page.keyboard.press(key)
      yield ms
    },
    // Stands still until something shows up, such as what the other person is about to write.
    async *until(target) {
      for (let i = 0; i < 600; i++) {
        if (await target.count()) return
        yield FRAME
      }
      throw new Error(`${target} never came`)
    },
    // Changes what the stage draws over a phone, over `ms`.
    async *ease(page, to, ms) {
      const from = { ...drawn[index(page)] }
      for (let at = FRAME; at <= ms; at += FRAME) {
        const t = at / ms
        const k = t * t * (3 - 2 * t)
        draw(page, Object.fromEntries(Object.entries(to).map(([key, value]) => [key, from[key] + (value - from[key]) * k])))
        yield FRAME
      }
    },
    // `at` is where on the thing the finger lands, from 0 to 1 across it. A `pace` under 1 is a faster finger.
    async *tap(page, target, { at = 0.5, after = 600, pace } = {}) {
      const aim = async () => {
        const box = await target.boundingBox()
        return { x: box.x + box.width * at, y: box.y + box.height / 2 }
      }
      yield* cut.touch(page, aim, after, pace)
    },
    // Aims again before touching, since what the other person does can move things.
    async *touch(page, aim, after, pace = 1) {
      draw(page, await aim())
      yield* cut.ease(page, { finger: 1 }, 200 * pace)
      yield 100 * pace
      const spot = await aim()
      draw(page, spot)
      await page.touchscreen.tap(spot.x, spot.y)
      yield 100 * pace
      yield* cut.ease(page, { finger: 0 }, 200 * pace)
      yield after
    },
    // A tap at the end of a line, which puts the cursor there.
    async *end(page, line) {
      const aim = () =>
        line.evaluate((el) => {
          const range = document.createRange()
          range.selectNodeContents(el.firstChild)
          const { right, top, height } = range.getBoundingClientRect()
          return { x: right - 1, y: top + height / 2 }
        })
      yield* cut.touch(page, aim, 200)
      await page.keyboard.press('End')
    },
    // Holds a thing, moves it onto another and lets go. `down` is how far down the other it lands, from 0 to 1.
    async *drag(page, from, to, { down = 0.5, by = 0.4 } = {}) {
      const [a, b] = [await from.boundingBox(), await to.boundingBox()]
      const x = a.x + a.width * by
      const [y0, y1] = [a.y + a.height / 2, b.y + b.height * down]
      const cdp = await page.context().newCDPSession(page)
      const touch = async (type, y) => {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
        draw(page, { x, y })
      }
      draw(page, { x, y: y0 })
      yield* cut.ease(page, { finger: 1 }, 200)
      await touch('touchStart', y0)
      yield 700
      const steps = Math.round((500 + Math.abs(y1 - y0) * 3) / FRAME)
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        await touch('touchMove', y0 + (y1 - y0) * t * t * (3 - 2 * t))
        yield FRAME
      }
      await touch('touchMove', y1 + 1)
      yield 500
      await touch('touchEnd', y1)
      yield* cut.ease(page, { finger: 0 }, 200)
      yield 700
    },
    // Pulls the shade down and taps airplane mode, which takes the page off the network for real.
    async *airplane(page, on) {
      yield* cut.ease(page, { shade: 1 }, 350)
      const tile = await stage.locator('.phone').nth(index(page)).locator('.shade .plane').evaluate((el) => ({ x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 }))
      draw(page, { x: tile.x, y: tile.y - BAR })
      yield 300
      yield* cut.ease(page, { finger: 1 }, 200)
      yield 100
      await page.context().setOffline(on)
      draw(page, { offline: on })
      yield 100
      yield* cut.ease(page, { finger: 0 }, 200)
      yield 500
      yield* cut.ease(page, { shade: 0 }, 350)
    },
    // One picture instead of a film.
    async still(path) {
      await cut.frame(0)
      await composing
      await stage.screenshot({ path })
      await stage.context().close()
      console.log(path)
    },
    async save(path) {
      await composing
      const list = [...shots, shots.at(-1)].map(({ file, ms }) => `file '${file}'\nduration ${ms / 1000}`).join('\n')
      writeFileSync(join(frames, 'list.txt'), list)
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-fps_mode', 'vfr', '-filter_complex',
        'split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', path])
      rmSync(frames, { recursive: true })
      await stage.context().close()
      console.log(path, `${shots.length} frames, ${Math.round(shots.reduce((t, s) => t + s.ms, 0) / 100) / 10} s, ${Math.round(statSync(path).size / 1024)} KB`)
    },
  }
  return cut
}
