import { expect, type Page } from '@playwright/test'
import { localRows, newNote, signIn, test, uid } from './helpers'

const surface = (page: Page) => page.evaluate(() => getComputedStyle(document.querySelector('[role=dialog]')!).backgroundColor)

test('appearance follows the device until told otherwise', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect.poll(() => surface(page)).toBe('rgb(30, 30, 30)')

  await page.getByRole('button', { name: 'Light' }).click()
  await expect.poll(() => surface(page)).toBe('rgb(255, 255, 255)')
  await page.getByRole('button', { name: 'Dark' }).click()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => surface(page)).toBe('rgb(30, 30, 30)')
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect.poll(() => surface(page)).toBe('rgb(30, 30, 30)')
})

test('density scales the whole interface and stays on this device', async ({ browser }) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  const rootSize = (p = page) => p.evaluate(() => getComputedStyle(document.documentElement).fontSize)
  expect(await rootSize()).toBe('16px')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Compact' }).click()
  await expect.poll(() => rootSize()).toBe('14px')
  await page.getByRole('button', { name: 'Large' }).click()
  await page.getByRole('button', { name: 'Dark' }).click()
  await expect.poll(() => rootSize()).toBe('18px')
  await page.reload()
  await expect.poll(() => rootSize()).toBe('18px')

  // Appearance arriving shows the other device has the settings.
  const other = await signIn(browser, name)
  await expect.poll(() => other.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  expect(await rootSize(other)).toBe('16px')
})

test('Retro 95 follows the person to every device, with bitmaps for the stripes and pixels for the icons', async ({
  browser,
}) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await newNote(page, 'Groceries')
  const look = (p: Page) => p.evaluate(() => document.documentElement.dataset.look)
  const stripes = page.locator('aside nav [data-stripe]')
  await expect(stripes).toHaveCount(1)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Retro 95' }).click()
  await expect.poll(() => look(page)).toBe('retro')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.reload()
  await expect.poll(() => look(page)).toBe('retro')

  await expect(page.locator('aside nav [data-note-bitmap="doc"]')).toHaveCount(1)
  await expect(stripes).toBeHidden()
  const plus = page.getByRole('button', { name: 'New note', exact: true }).locator('svg')
  await expect(plus).toHaveAttribute('shape-rendering', 'crispEdges')
  await expect(plus.locator('path')).toHaveAttribute('d', /^M\d+ \d+h2v2h-2z/)
  await expect(plus).toHaveAttribute('viewBox', '0 0 24 24')
  expect((await plus.boundingBox())!.width).toBe(24)
  expect((await page.locator('svg[data-note-bitmap]').first().boundingBox())!.width).toBe(16)

  // A phone draws its icons at 24 pixels too.
  const phone = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  const other = await phone.newPage()
  await other.goto(`/auth/login?as=${name}`)
  await expect.poll(() => look(other)).toBe('retro')
  const phonePlus = other.getByRole('button', { name: 'New note', exact: true }).locator('svg')
  await expect(phonePlus).toHaveAttribute('viewBox', '0 0 24 24')
  expect((await phonePlus.boundingBox())!.width).toBe(24)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Confetti' }).click()
  await expect.poll(() => look(page)).toBeUndefined()
  await expect.poll(() => look(other)).toBeUndefined()
  await expect(page.locator('aside nav [data-note-bitmap]')).toHaveCount(0)
})

test('a look that arrives while a new device is still drawing the app shows there', async ({ browser }) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Retro 95' }).click()
  await expect.poll(() => localRows(page)).toMatchObject({ unsent: 0 })

  const other = await (await browser.newContext()).newPage()
  // React runs its plain effects through a message port, so a slow port keeps them waiting after the app is drawn.
  await other.addInitScript(() => {
    const post = MessagePort.prototype.postMessage
    MessagePort.prototype.postMessage = function (this: MessagePort, message: unknown) {
      setTimeout(() => post.call(this, message), 1000)
    }
  })
  await other.routeWebSocket(/\/socket\//, (ws) => {
    const server = ws.connectToServer()
    server.onMessage(async (message) => {
      await other.getByPlaceholder('Search notes').waitFor()
      ws.send(message)
    })
  })
  await other.goto(`/auth/login?as=${name}`)
  await expect.poll(() => other.evaluate(() => document.documentElement.dataset.look)).toBe('retro')
})

test('Settings offers alerts only on a device with Web Push', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Alerts', { exact: true })).toBeVisible()

  // The desktop app's window has none.
  await page.addInitScript(() => delete (window as { PushManager?: unknown }).PushManager)
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Calendar', { exact: true })).toBeVisible()
  await expect(page.getByText('Alerts', { exact: true })).toBeHidden()
})

test('Settings turns alerts off for this device and back on, and a launch in between leaves them off', async ({
  browser,
}) => {
  const page = await signIn(browser, `alice-${uid()}`)
  // The dev server has no service worker and the test browser no push service, so this device's subscription is a
  // stand-in that says when it is gone, on a device that allows notifications.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    // The example keys from RFC 8291, since the server refuses ones it couldn't encrypt an alert with.
    const keys = {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    }
    const json = { endpoint: 'https://push.example/e2e', keys }
    const subscription = { toJSON: () => json, unsubscribe: async () => !localStorage.setItem('unsubscribed', 'yes') }
    const pushManager = {
      getSubscription: async () => (localStorage.getItem('unsubscribed') ? null : subscription),
      subscribe: async () => {
        localStorage.removeItem('unsubscribed')
        return subscription
      },
    }
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: async () => ({ pushManager }) })
  })
  await page.reload()
  const settings = async () => {
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByText('Alerts', { exact: true })).toBeVisible()
  }
  const unsubscribed = () => page.evaluate(() => localStorage.getItem('unsubscribed'))
  await settings()
  await expect(page.getByText('On for this device.')).toBeVisible()

  await page.getByRole('button', { name: 'Turn off', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Turn on alerts' })).toBeVisible()
  expect(await unsubscribed()).toBe('yes')

  await page.reload()
  await settings()
  await expect(page.getByRole('button', { name: 'Turn on alerts' })).toBeVisible()
  expect(await unsubscribed()).toBe('yes')

  await page.getByRole('button', { name: 'Turn on alerts' }).click()
  await expect(page.getByText('On for this device.')).toBeVisible()
  expect(await unsubscribed()).toBeNull()
})

test('Sign out unsubscribes Web Push on this browser', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.addInitScript(() => {
    const subscription = {
      unsubscribe: async () => {
        localStorage.setItem('unsubscribed', 'yes')
        return true
      },
    }
    const pushManager = {
      getSubscription: async () => (localStorage.getItem('unsubscribed') ? null : subscription),
    }
    Object.defineProperty(navigator.serviceWorker, 'getRegistration', {
      value: async () => ({ pushManager }),
    })
  })
  await page.reload()
  await page.route('**/auth/login', (route) => route.fulfill({ body: 'signed out' }))

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByText('signed out')).toBeVisible()
  expect(
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()),
  ).toBeNull()
})

test("Settings ends with the server's build, and the app's in the Android or desktop app", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.getByRole('button', { name: 'Settings' }).click()
  // The test server is a local build, which has no number.
  await expect(page.getByText('Server dev', { exact: true })).toBeVisible()

  // What the apps' window tells the page.
  await page.addInitScript(() => Object.assign(window, { nicheNotesApp: { version: 131 } }))
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Server dev · App 131', { exact: true })).toBeVisible()
})

test('Settings offers Update once a new build has taken over, and Update reloads onto it', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  // The page loads under a service worker, as a built app does.
  await page.addInitScript(() => Object.defineProperty(navigator.serviceWorker, 'controller', { get: () => ({}) }))
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Server dev', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update' })).toBeHidden()

  // A new build's worker takes over while Settings is open.
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')))
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Update' }).click()])
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Server dev', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update' })).toBeHidden()
})

test("a fresh install's first service worker offers no Update", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')))
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Server dev', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update' })).toBeHidden()
})

test('Settings connects Google Calendar through Google, then shows the account with Disconnect', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await page.context().route('https://accounts.google.com/**', (route) => route.fulfill({ body: 'Google' }))
  await page.getByRole('button', { name: 'Settings' }).click()
  const consent = page.waitForRequest(/^https:\/\/accounts\.google\.com\//)
  await page.getByRole('button', { name: 'Connect Google Calendar' }).click()
  expect(new URL((await consent).url()).searchParams.get('scope')).toContain('calendar.app.created')

  // Google's side can't run here, so the server's answer stands in for a connected account.
  await page.route('**/api/google_calendar', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { email: 'alice@example.com' } })
      : route.fulfill({ status: 204 }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('alice@example.com')).toBeVisible()
  await page.getByRole('button', { name: 'About the calendar' }).click()
  await expect(page.getByText(/changes made in Google Calendar don't come back/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByRole('button', { name: 'Connect Google Calendar' })).toBeEnabled()
})

test('density changes the rows and text under Retro 95, whose sizes are pixels', async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Retro 95' }).click()
  const height = async () => (await page.locator('aside [data-row]').first().boundingBox())!.height
  const normal = await height()
  await page.getByRole('button', { name: 'Compact' }).click()
  await expect.poll(height).toBeLessThan(normal)
  await page.getByRole('button', { name: 'Large' }).click()
  await expect.poll(height).toBeGreaterThan(normal)
})

test("Retro 95 draws a list line's grip and the handle beside other lines at its text's size, in boxes that stay as big to grab", async ({ browser }) => {
  const page = await signIn(browser, `alice-${uid()}`)
  await newNote(page, 'Groceries', 'Plain words\n[] Milk')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Retro 95' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  const grip = page.locator('.editor-body .line-grip').first()
  await expect.poll(() => grip.evaluate((el) => getComputedStyle(el, '::before').width)).toBe('12px')
  expect((await grip.boundingBox())!.width).toBeGreaterThanOrEqual(24)
  await page.locator('.editor-body p').getByText('Plain words').hover()
  const handle = page.locator('.drag-handle')
  await expect(handle).toBeVisible()
  expect((await handle.locator('svg').boundingBox())!.width).toBe(12)
  expect((await handle.boundingBox())!.width).toBeGreaterThanOrEqual(24)
})

test('the nightly reminder turns on at 21:00, takes another time and follows the person to every device', async ({ browser }) => {
  const name = `alice-${uid()}`
  const page = await signIn(browser, name)
  await page.getByRole('button', { name: 'Settings' }).click()
  const time = page.getByLabel('Reminder time')
  await expect(page.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(time).toHaveCount(0)

  await page.getByRole('button', { name: 'On', exact: true }).click()
  await expect(time).toHaveValue('21:00')
  await time.fill('22:30')

  const other = await signIn(browser, name)
  await other.getByRole('button', { name: 'Settings' }).click()
  await expect(other.getByLabel('Reminder time')).toHaveValue('22:30')
  await other.getByRole('button', { name: 'Off', exact: true }).click()
  await expect(time).toHaveCount(0)
})
