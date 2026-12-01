import { spawn } from 'node:child_process'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const serverDir = resolve(clientDir, '../server')
const outDir = join(serverDir, 'priv/e2e-static')
const indexHtml = join(outDir, 'index.html')

const port = process.env.E2E_PORT || '5199'
const dbPath = process.env.DATABASE_PATH || `/tmp/niche-notes-e2e-${port}.db`

function latestMtime(paths) {
  let latest = 0
  const walk = (p) => {
    if (!existsSync(p)) return
    const st = statSync(p)
    if (st.mtimeMs > latest) latest = st.mtimeMs
    if (st.isDirectory()) {
      for (const entry of readdirSync(p)) walk(join(p, entry))
    }
  }
  for (const p of paths) walk(p)
  return latest
}

function run(cmd, args, opts) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', ...opts })
    child.on('exit', (code, signal) => {
      if (code === 0) resolvePromise()
      else reject(new Error(`${cmd} ${args.join(' ')} failed (${code ?? signal})`))
    })
    child.on('error', reject)
  })
}

const cleanDb = () => {
  for (const suffix of ['', '-wal', '-shm']) rmSync(`${dbPath}${suffix}`, { force: true })
}

const inputs = ['src', 'public', 'index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'package-lock.json'].map((p) =>
  join(clientDir, p),
)
const needsBuild = !existsSync(indexHtml) || latestMtime(inputs) > statSync(indexHtml).mtimeMs

cleanDb()

const mixEnv = {
  ...process.env,
  E2E: '1',
  MIX_BUILD_ROOT: '_build/e2e',
  DATABASE_PATH: dbPath,
  PORT: port,
  GOOGLE_CLIENT_ID: 'e2e',
}

let phxArgs
if (needsBuild) {
  await Promise.all([
    run('mix', ['do', 'ecto.create', '--quiet', '+', 'ecto.migrate', '--quiet'], { cwd: serverDir, env: mixEnv }),
    run(join(clientDir, 'node_modules/.bin/vite'), ['build'], {
      cwd: clientDir,
      env: { ...process.env, E2E_BUILD: '1' },
    }),
  ])
  phxArgs = ['phx.server', '--no-compile']
} else {
  phxArgs = ['do', 'ecto.create', '--quiet', '+', 'ecto.migrate', '--quiet', '+', 'phx.server']
}

// Stay in Playwright's process group (no detached: true) so Playwright's teardown kills BEAM cleanly with zero hang.
const phx = spawn('mix', phxArgs, { cwd: serverDir, env: mixEnv, stdio: 'inherit' })

let shuttingDown = false
const shutdown = (signal) => {
  shuttingDown = true
  phx.kill(signal)
  cleanDb()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

phx.on('exit', (code) => {
  cleanDb()
  process.exit(shuttingDown ? 0 : (code ?? 1))
})
