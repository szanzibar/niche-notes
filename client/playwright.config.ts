import { execFileSync } from 'node:child_process'
import { defineConfig } from '@playwright/test'

// Picked once in the main Playwright process and passed to workers through process.env, so worktrees don't collide
// on ports or SQLite files. Two runs in one checkout still share priv/e2e-static and _build/e2e.
// Known and accepted: another process can take the port before Phoenix binds it, which just fails that run.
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

// Runs a single Phoenix serving the prebuilt e2e client with its own SQLite file and _build/e2e, keeping the dev loop
// on :4100 and :5173 untouched.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  // Checked lines take 5 seconds to hide.
  expect: { timeout: 8_000 },
  // Each test signs in its own people, so tests run side by side.
  fullyParallel: true,
  // No trace, since recording one for every test costs a third of the run. Rerun a failure with --trace on.
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `E2E_PORT=${port} node e2e/serve.mjs`,
    url: `http://localhost:${port}/api/me`,
    timeout: 180_000,
    // serve.mjs removes its SQLite files on SIGTERM.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
})
