// Films the app for the README. Each step of a scene is one frame with its own hold time, so a GIF never depends on how
// fast the machine is. Needs ffmpeg.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

async function signIn(browser, baseURL, device, name, { width = 1120, height = 700, phone = false, motion = false, web = {} } = {}) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, reducedMotion: motion ? 'no-preference' : 'reduce', locale: 'en-US' })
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
function settleAnimations(ms) {
  for (const animation of document.getAnimations()) {
    const at = animation.playState === 'paused' ? animation.currentTime + (window.held ?? 0) : 0
    if (at >= animation.effect.getComputedTiming().endTime) animation.finish()
    else {
      animation.pause()
      animation.currentTime = at
    }
  }
  window.held = ms
}

// Phones side by side on a sheet of `color`, each with a few words above it. With `alive`, the pages' own timers run on
// the film's time too, which bees need and a page still syncing can't have.
async function film(browser, { color, ink = '#fff', phones, scale = 1.5, alive = false }) {
  const frames = mkdtempSync(join(tmpdir(), 'readme-'))
  const sizes = phones.map(({ page }) => page.viewportSize())
  const width = sizes.reduce((sum, s) => sum + s.width + GAP, GAP)
  const height = LABEL + BAR + Math.max(...sizes.map((s) => s.height)) + GAP
  const stage = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })).newPage()
  await stage.setContent(`<style>
    @font-face { font-family: hand; src: url(data:font/woff2;base64,${font.toString('base64')}); font-weight: 300 800 }
    body { margin: 0; background: ${color}; color: ${INK}; font: 700 14px hand; display: flex; gap: ${GAP}px; padding: 0 ${GAP}px; box-sizing: border-box }
    h1 { margin: 0; height: ${LABEL}px; display: grid; place-items: center; font: 700 23px hand; white-space: nowrap }
    .phone { position: relative }
    .glass { position: relative; overflow: hidden }
    .bar { height: ${BAR}px; box-sizing: border-box; padding: 4px 18px 0; display: flex; align-items: center; gap: 5px }
    .bar span { flex: 1 }
    .edge { position: absolute; inset: 0; overflow: visible }
    img { display: block }
    .finger { position: absolute; width: 34px; height: 34px; margin: -17px; border-radius: 50%; background: #27231f55; border: 2px solid #fffc; box-sizing: border-box }
    .shade { position: absolute; inset: 0 0 auto; background: ${INK}; color: #fff; padding: ${BAR + 14}px 22px 24px; display: flex; justify-content: space-between }
    .shade i { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; background: #ffffff26 }
    .shade i.on { background: #FFD23F; color: ${INK} }
    [hidden] { display: none !important }
  </style>${phones
    .map(({ label, ink: own }, i) => {
      const [w, h] = [sizes[i].width, sizes[i].height + BAR]
      return `<section><h1 style="color:${own ?? ink}">${label}</h1><div class="phone" style="width:${w}px;height:${h}px">
        <div class="glass" style="height:${h}px;clip-path:path('${pen.blobPath(w, h, `glass${i}`, { amp: 1.5, r: 26 })}')">
          <div class="bar"><span>9:41</span><b class="net">${icon('wifi')}</b>${icon('battery', 19)}</div>
          <img width="${w}">
          <div class="shade" hidden><i class="on wifi">${icon('wifi', 26)}</i><i class="plane">${icon('plane', 26)}</i><i>${icon('bell', 26)}</i><i>${icon('sun', 26)}</i></div>
        </div>
        <svg class="edge" width="${w}" height="${h}"><path fill="${own ?? INK}" d="${pen.ringPath(w, h, `glass${i}`, { amp: 1.5, r: 26, width: 5 })}"/></svg>
        <div class="finger" hidden></div></div></section>`
    })
    .join('')}`)
  await stage.evaluate(() => document.fonts.load('700 14px hand'))
  const phone = (page) => stage.locator('.phone').nth(phones.findIndex((p) => p.page === page))
  const shots = []
  if (alive) for (const { page } of phones) await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)))

  const point = (page, spot) =>
    phone(page).locator('.finger').evaluate((el, [spot, bar]) => {
      el.hidden = !spot
      if (spot) Object.assign(el.style, { left: `${spot.x}px`, top: `${spot.y + bar}px` })
    }, [spot, BAR])

  const cut = {
    // One frame, held for `ms`.
    async frame(ms) {
      await Promise.all(
        phones.map(async ({ page }) => {
          if (alive && shots.length) await page.clock.runFor(shots.at(-1).ms)
          await page.evaluate(settleAnimations, ms)
          const png = await page.screenshot({ caret: 'initial' })
          await phone(page).evaluate(async (el, src) => {
            const img = el.querySelector('img')
            img.src = src
            await img.decode()
            // The status bar wears whatever the app shows below it, as on a phone.
            const canvas = new OffscreenCanvas(1, 1).getContext('2d')
            canvas.drawImage(img, -40, -4)
            const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
            Object.assign(el.querySelector('.bar').style, { background: `rgb(${r} ${g} ${b})`, color: r * 0.3 + g * 0.6 + b * 0.1 > 165 ? '#27231f' : '#fff' })
          }, `data:image/png;base64,${png.toString('base64')}`)
        }),
      )
      const file = join(frames, `${String(shots.length).padStart(4, '0')}.png`)
      await stage.screenshot({ path: file })
      shots.push({ file, ms })
    },
    // Everyone acts at once: each frame takes the next step of every actor.
    async play(...actors) {
      for (;;) {
        const steps = await Promise.all(actors.map((actor) => actor.next()))
        if (steps.every((step) => step.done)) return
        // Long enough for a keystroke to reach the other phones.
        await phones[0].page.waitForTimeout(phones.length > 1 ? 90 : 40)
        await cut.frame(Math.max(...steps.map((step) => step.value ?? 0)))
      }
    },
    async *type(page, text) {
      for (const letter of text) {
        await page.keyboard.type(letter)
        yield 70
      }
    },
    async *press(page, key, ms = 200) {
      await page.keyboard.press(key)
      yield ms
    },
    async *wait(frames) {
      while (frames--) yield 70
    },
    // Stands still until something shows up, such as what the other person is about to write.
    async *until(target) {
      for (let i = 0; i < 150; i++) {
        if (await target.count()) return
        yield 70
      }
      throw new Error(`${target} never came`)
    },
    // `at` is where on the thing the finger lands, from 0 to 1 across it.
    async *tap(page, target, { at = 0.5, after = 450 } = {}) {
      const aim = async () => {
        const box = await target.boundingBox()
        return { x: box.x + box.width * at, y: box.y + box.height / 2 }
      }
      yield* cut.touch(page, aim, after)
    },
    // Aims again before touching, since what the other person does can move things.
    async *touch(page, aim, after) {
      await point(page, await aim())
      yield 260
      const spot = await aim()
      await page.touchscreen.tap(spot.x, spot.y)
      await page.waitForTimeout(120)
      await point(page, null)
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
        await point(page, type === 'touchEnd' ? null : { x, y })
      }
      await touch('touchStart', y0)
      await page.waitForTimeout(600)
      yield 300
      const steps = Math.max(6, Math.round(Math.abs(y1 - y0) / 14))
      for (let i = 1; i <= steps; i++) {
        await touch('touchMove', y0 + ((y1 - y0) * i) / steps)
        yield 45
      }
      await touch('touchMove', y1 + 1)
      yield 500
      await touch('touchEnd')
      await page.waitForTimeout(300)
      yield 600
    },
    // Pulls the shade down and taps airplane mode, which takes the page off the network for real.
    async *airplane(page, on) {
      const shade = phone(page).locator('.shade')
      await shade.evaluate((el) => (el.hidden = false))
      yield 600
      const [tile, glass] = [await shade.locator('.plane').boundingBox(), await phone(page).boundingBox()]
      await point(page, { x: tile.x - glass.x + tile.width / 2, y: tile.y - glass.y + tile.height / 2 - BAR })
      yield 300
      await page.context().setOffline(on)
      await phone(page).evaluate((el, [on, net]) => {
        el.querySelector('.plane').classList.toggle('on', on)
        el.querySelector('.wifi').classList.toggle('on', !on)
        el.querySelector('.net').innerHTML = net
      }, [on, icon(on ? 'plane' : 'wifi')])
      yield 700
      await point(page, null)
      await shade.evaluate((el) => (el.hidden = true))
      yield 500
    },
    async save(path) {
      const list = [...shots, shots.at(-1)].map(({ file, ms }) => `file '${file}'\nduration ${ms / 1000}`).join('\n')
      writeFileSync(join(frames, 'list.txt'), list)
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-fps_mode', 'vfr', '-filter_complex',
        'split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', path])
      rmSync(frames, { recursive: true })
      await stage.context().close()
      console.log(path, `${shots.length} frames, ${Math.round(shots.reduce((t, s) => t + s.ms, 0) / 100) / 10} s`)
    },
  }
  return cut
}
