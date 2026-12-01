import { execFileSync } from 'node:child_process'
import { cpus } from 'node:os'
import { defineConfig } from '@playwright/test'

// Pick a guaranteed-free port once in the main Playwright process and pass it to workers via process.env,
// so parallel worktrees never collide on ports or SQLite files (e2e:app sets E2E_PORT=5199 for Tauri).
function pickPort() {
  if (process.env.E2E_PORT) return Number(process.env.E2E_PORT)
  const out = execFileSync(
    process.execPath,
    ['-e', "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"],
    { encoding: 'utf8' },
  ).trim()
  process.env.E2E_PORT = out
  return Number(out)
}

const port = pickPort()

const isChromium = !process.argv.some((arg) => arg.includes('webkit') || arg.includes('firefox'))

// Runs a single Phoenix serving the prebuilt e2e client with its own tmpfs SQLite DB and _build/e2e,
// keeping the dev loop on :4100/:5173 and other worktrees untouched.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  // Checked lines take 5 seconds to hide.
  expect: { timeout: 8_000 },
  // Each test signs in its own people, so tests run side by side.
  fullyParallel: true,
  // Physical cores (~cpus/2 on SMT laptops) avoids Chromium CPU/context-switch thrashing while keeping cores saturated.
  workers: process.env.PW_WORKERS ? Number(process.env.PW_WORKERS) : Math.max(4, Math.min(8, Math.floor(cpus().length / 2))),
  retries: process.env.PW_RETRIES ? Number(process.env.PW_RETRIES) : 1,
  use: {
    baseURL: `http://localhost:${port}`,
    // Recording traces on every passing test adds heavy screenshot/DOM snapshot overhead; capture on retry instead.
    trace: process.env.PW_TRACE ? 'retain-on-failure' : 'on-first-retry',
    ...(isChromium
      ? {
          launchOptions: {
            args: [
              '--disable-background-networking',
              '--disable-background-timer-throttling',
              '--disable-backgrounding-occluded-windows',
              '--disable-renderer-backgrounding',
              '--disable-ipc-flooding-protection',
              '--disable-extensions',
              '--disable-sync',
              '--metrics-recording-only',
              '--mute-audio',
              '--no-first-run',
            ],
          },
        }
      : {}),
  },
  webServer: {
    command: `E2E_PORT=${port} node e2e/serve.mjs`,
    url: `http://localhost:${port}/api/me`,
    timeout: 180_000,
  },
})
