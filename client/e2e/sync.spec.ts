import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { openSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { expect, type Page } from '@playwright/test'
import { newNote, row, signIn, test, typeAtEnd, uid } from './helpers'

// Rows in the local update log, and how many the server has not acknowledged yet.
const localRows = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ total: number; unsent: number }>((resolve) => {
        const open = indexedDB.open('niche-notes')
        open.onsuccess = () => {
          const all = open.result.transaction('updates').objectStore('updates').getAll()
          all.onsuccess = () => {
            const rows = all.result as { seq: number | null }[]
            resolve({ total: rows.length, unsent: rows.filter((r) => r.seq == null).length })
          }
        }
      }),
  )

// One row per keystroke, so a few hundred characters cross the device's limit.
test('a long edit history is folded into one row and the note survives it everywhere', async ({ browser }) => {
  test.slow()
  const name = `alice-${uid()}`
  const text = 'x'.repeat(600)
  const page = await signIn(browser, name)
  await newNote(page, 'Long')
  await page.keyboard.press('Enter')
  await expect(page.locator('.editor-body')).toBeFocused()
  await page.keyboard.type(text)
  await expect.poll(() => localRows(page)).toMatchObject({ unsent: 0 })
  expect((await localRows(page)).total).toBeGreaterThan(600)

  await page.reload()
  await expect(page.locator('.editor-body')).toContainText(text)
  await expect.poll(async () => (await localRows(page)).total).toBeLessThan(50)
  await page.reload()
  await expect(page.locator('.editor-body')).toContainText(text)

  const other = await signIn(browser, name)
  await row(other, 'Long').click()
  await expect(other.locator('.editor-body')).toContainText(text)
})

// Topics the page joins from now on, read off the socket.
const joins = (page: Page) => {
  const topics: string[] = []
  page.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      const [, , topic, event] = JSON.parse(String(payload)) as string[]
      if (event === 'phx_join') topics.push(topic)
    }),
  )
  return topics
}

test('a launch loads only the tree, and notes it never opened still show, search and keep up', async ({ browser }) => {
  const name = `alice-${uid()}`
  const phone = await signIn(browser, name)
  await newNote(phone, 'Groceries', 'oat milk')
  await newNote(phone, 'Packing', 'wool socks')
  await expect.poll(() => localRows(phone)).toMatchObject({ unsent: 0 })

  const laptop = await signIn(browser, name)
  await expect(row(laptop, 'Packing')).toBeVisible()
  const topics = joins(laptop)
  await laptop.reload()
  await laptop.getByPlaceholder('Search notes').fill('wool')
  await expect(laptop.getByRole('option')).toHaveText(/Packing/)
  await laptop.getByRole('button', { name: 'Clear search' }).click()

  await row(phone, 'Groceries').click()
  await expect(phone.getByPlaceholder('Title')).toHaveValue('Groceries')
  await phone.getByPlaceholder('Title').fill('Groceries for Sunday')
  await expect(row(laptop, 'Groceries for Sunday')).toBeVisible()
  const tree = topics.find((topic) => topic.startsWith('user:'))!.replace('user:', 'doc:')
  expect(topics.filter((topic) => topic.startsWith('doc:') && topic !== tree)).toEqual([])

  await row(laptop, 'Packing').click()
  await expect(laptop.locator('.editor-body')).toContainText('wool socks')
})

// A restore stops the server, so this test runs its own Phoenix on a free port (serving the prebuilt e2e client
// directly, so the browser keeps the device's notes under one origin without needing a separate Vite server).
const servers = new Set<() => Promise<unknown>>()
const tempFiles = new Set<string>()
test.afterEach(async () => {
  await Promise.all([...servers].map((stop) => stop()))
  for (const file of tempFiles) rmSync(file, { force: true })
  tempFiles.clear()
})

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })
}

// Its output lands beside the test's trace.
async function serve(name: string, command: string, args: string[], env: Record<string, string>, port: number, path = '/') {
  const log = openSync(test.info().outputPath(`${name}.log`), 'a')
  const child = spawn(command, args, { cwd: '../server', env: { ...process.env, ...env }, stdio: ['ignore', log, log], detached: true })
  const exited = once(child, 'exit')
  const stop = async () => {
    servers.delete(stop)
    try {
      process.kill(-child.pid!, 'SIGKILL')
    } catch {
      // Already exited.
    }
    await exited
  }
  servers.add(stop)
  const url = `http://localhost:${port}${path}`
  await expect.poll(() => fetch(url).then(() => true, () => false), { timeout: 60_000 }).toBe(true)
  return stop
}

const phoenix = (database: string, port: number, migrate: boolean) =>
  serve(
    'phoenix',
    'mix',
    migrate
      ? ['do', 'ecto.create', '--quiet', '--no-compile', '+', 'ecto.migrate', '--quiet', '--no-compile', '+', 'phx.server', '--no-compile']
      : ['phx.server', '--no-compile'],
    { E2E: '1', MIX_BUILD_ROOT: '_build/e2e', DATABASE_PATH: database, PORT: String(port), GOOGLE_CLIENT_ID: 'e2e' },
    port,
    '/api/me',
  )

test('a server restored from a backup gets back what the backup lacks from a phone, which keeps up with it after', async ({
  browser,
}) => {
  test.slow()
  const port = await freePort()
  const restoreApp = `http://localhost:${port}`
  const liveDb = `/tmp/niche-notes-e2e-restore-${port}.db`
  const backupDb = `/tmp/niche-notes-e2e-restore-${port}-backup.db`
  for (const base of [liveDb, backupDb]) {
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(`${base}${suffix}`, { force: true })
      tempFiles.add(`${base}${suffix}`)
    }
  }
  const live = await phoenix(liveDb, port, true)

  const name = `alice-${uid()}`
  const device = async () => {
    const page = await (await browser.newContext({ baseURL: restoreApp })).newPage()
    await page.goto(`/auth/login?as=${name}`)
    await expect(page.getByPlaceholder('Search notes')).toBeVisible()
    return page
  }
  const phone = await device()
  await newNote(phone, 'Groceries', 'oat milk')
  await expect.poll(() => localRows(phone)).toMatchObject({ unsent: 0 })

  // The README's backup and restore. What is written after the backup reached the old server, so only the phone
  // still has it.
  execFileSync('sqlite3', [liveDb, `.backup ${backupDb}`])
  await typeAtEnd(phone, ' and eggs')
  await newNote(phone, 'Packing', 'wool socks')
  // A tablet, gone by the restore, writes a note the phone holds only as one row, so the old server numbered
  // rows far past what the phone sends back.
  const tablet = await device()
  await newNote(tablet, 'Recipes', 'enough for the whole week, so nobody goes back to the shop on Thursday')
  await expect.poll(() => localRows(tablet)).toMatchObject({ unsent: 0 })
  await tablet.context().close()
  await phone.getByPlaceholder('Search notes').fill('Thursday')
  await expect(phone.getByRole('option')).toHaveText(/Recipes/)
  await phone.getByRole('button', { name: 'Clear search' }).click()
  await expect.poll(() => localRows(phone)).toMatchObject({ unsent: 0 })
  await live()
  await phoenix(backupDb, port, false)

  // The phone reconnects by itself and sends it all again.
  const laptop = await device()
  await expect(row(laptop, 'Packing')).toBeVisible({ timeout: 20_000 })
  await row(laptop, 'Groceries').click()
  await expect(laptop.locator('.editor-body')).toContainText('oat milk and eggs')
  await row(laptop, 'Recipes').click()
  await expect(laptop.locator('.editor-body')).toContainText('on Thursday')
  await row(laptop, 'Packing').click()
  await expect(laptop.locator('.editor-body')).toContainText('wool socks')

  // The restored server numbers new rows from where the backup ended, below what the phone saw from the old one.
  await typeAtEnd(laptop, ' and boots')
  await expect(phone.locator('.editor-body')).toContainText('wool socks and boots')
  await phone.context().setOffline(true)
  await row(laptop, 'Recipes').click()
  await expect(laptop.getByPlaceholder('Title')).toHaveValue('Recipes')
  await laptop.getByPlaceholder('Title').fill('Recipes for the week')
  await typeAtEnd(laptop, ' or Friday')
  await expect.poll(() => localRows(laptop)).toMatchObject({ unsent: 0 })
  await phone.context().setOffline(false)
  await row(phone, 'Recipes for the week').click()
  await expect(phone.locator('.editor-body')).toContainText('on Thursday or Friday')

  // The phone sent what the backup has too, and the log holds each of those once.
  const doubled = execFileSync('sqlite3', [
    '-cmd',
    '.timeout 5000',
    backupDb,
    'select count(*) from (select 1 from doc_updates group by doc_id, "update" having count(*) > 1)',
  ])
  expect(doubled.toString().trim()).toBe('0')
})
