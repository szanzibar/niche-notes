import * as Dialog from '@radix-ui/react-dialog'
import { useEffect, useState } from 'react'
import { alertState, turnOffAlerts, turnOnAlerts, unsubscribeAlerts } from '../lib/alerts'
import { api } from '../lib/api'
import { inAndroidApp } from '../lib/keys'
import { useStore, useY } from '../sync/hooks'
import { wipeLocal } from '../sync/store'
import { settings } from '../sync/tree'
import { Button, IconButton } from './Button'
import { CloseIcon, SettingsIcon } from './icons'
import { TitleStripes } from './pixels'
import { Info } from './Popover'

const APPEARANCES: [string, string | undefined][] = [
  ['Follow device', undefined],
  ['Light', 'light'],
  ['Dark', 'dark'],
]

const LOOKS: [string, string | undefined][] = [
  ['Confetti', undefined],
  ['Retro 95', 'retro'],
  ['Organic', 'organic'],
]

// A new build takes over the service worker as soon as it downloads, and this page runs the old one until it
// reloads. The first worker on a fresh install takes over too, with nothing newer behind it.
let controlled = Boolean(navigator.serviceWorker?.controller)
let updated = false
navigator.serviceWorker?.addEventListener('controllerchange', () => {
  updated = controlled
  controlled = true
})

const PLANTS: [string, string | undefined][] = [
  ['Task notes', undefined],
  ['All notes', 'all'],
  ['Hide', 'hide'],
]

const DENSITIES: [string, string | undefined][] = [
  ['Compact', 'compact'],
  ['Default', undefined],
  ['Large', 'large'],
]

export function SettingsDialog({ onExportNote }: { onExportNote: () => void }) {
  // The Android and desktop apps say which build they are. A build without a number is a local one.
  const app = (window as { nicheNotesApp?: { version: number } }).nicheNotesApp
  const s = useStore()
  const prefs = settings()
  useY(prefs)
  const theme = prefs.get('theme') as string | undefined
  const look = prefs.get('look') as string | undefined
  const plant = prefs.get('plantShows') as string | undefined
  const nightly = prefs.get('nightly') as { time: string } | undefined
  // Density stays on this device, since a phone and a desktop want different sizes.
  const [density, setDensity] = useState(localStorage.getItem('density') ?? undefined)
  const chooseDensity = (value: string | undefined) => {
    if (value) localStorage.setItem('density', value)
    else localStorage.removeItem('density')
    setDensity(value)
  }
  useEffect(() => {
    document.documentElement.dataset.density = density ?? ''
  }, [density])
  // The Google account whose calendar holds the dated lines, or null before Settings hears from the server.
  const [google, setGoogle] = useState<{ email: string | null } | null>(null)
  const [alerts, setAlerts] = useState(alertState)
  const [stale, setStale] = useState(updated)
  useEffect(() => {
    const check = () => setStale(updated)
    navigator.serviceWorker?.addEventListener('controllerchange', check)
    return () => navigator.serviceWorker?.removeEventListener('controllerchange', check)
  }, [])
  const open = (opened: boolean) => {
    if (!opened) return
    setAlerts(alertState())
    // An app in the tray never navigates, which is when the browser would look for a new build itself.
    navigator.serviceWorker
      ?.getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {})
    api
      .googleCalendar()
      .then(setGoogle)
      .catch(() => {})
  }

  const signOut = async () => {
    await unsubscribeAlerts().catch(() => {})
    await api.logout()
    await wipeLocal()
    // The app starts again signed out and goes to the login from there. A login that opens in another window,
    // as the desktop app's does, would leave the notes on this page.
    window.location.reload()
  }

  return (
    <Dialog.Root onOpenChange={open}>
      <Dialog.Trigger asChild>
        <IconButton label="Settings">
          <SettingsIcon className="h-5 w-5" />
        </IconButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay data-overlay className="fixed inset-0 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          data-window
          className="fixed left-1/2 top-1/2 max-h-[92dvh] w-[min(92vw,24rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border-2 border-border bg-surface p-5"
        >
          <div data-titlebar className="mb-3 flex items-center justify-between">
            <TitleStripes icon={<SettingsIcon />}>
              <Dialog.Title className="text-lg font-bold">Settings</Dialog.Title>
            </TitleStripes>
            <Dialog.Close asChild>
              <IconButton label="Close" className="-mr-2.5">
                <CloseIcon />
              </IconButton>
            </Dialog.Close>
          </div>
          <section data-group data-section className="border-t-2 border-border pt-2">
            <p data-section-label className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Appearance</p>
            <div className="flex flex-wrap gap-2">
              {APPEARANCES.map(([name, value]) => (
                <Button
                  key={name}
                  aria-pressed={theme === value}
                  onClick={() => (value ? prefs.set('theme', value) : prefs.delete('theme'))}
                >
                  {name}
                </Button>
              ))}
            </div>
          </section>
          <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
            <p data-section-label className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Theme</p>
            <div className="flex flex-wrap gap-2">
              {LOOKS.map(([name, value]) => (
                <Button
                  key={name}
                  aria-pressed={look === value}
                  onClick={() => (value ? prefs.set('look', value) : prefs.delete('look'))}
                >
                  {name}
                </Button>
              ))}
            </div>
            {look === 'organic' && (
              <>
                <p data-section-label className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-ink-muted">Plant</p>
                <div className="flex flex-wrap gap-2">
                  {PLANTS.map(([name, value]) => (
                    <Button
                      key={name}
                      aria-pressed={plant === value}
                      onClick={() => (value ? prefs.set('plantShows', value) : prefs.delete('plantShows'))}
                    >
                      {name}
                    </Button>
                  ))}
                </div>
              </>
            )}
          </section>
          <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
            <p data-section-label className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Density</p>
            <div className="flex flex-wrap gap-2">
              {DENSITIES.map(([name, value]) => (
                <Button
                  key={name}
                  aria-pressed={density === value}
                  onClick={() => chooseDensity(value)}
                >
                  {name}
                </Button>
              ))}
            </div>
          </section>
          {alerts && (
            <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
              <div className="mb-2 flex items-center">
                <p data-section-label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Alerts</p>
                {alerts === 'denied' && (
                  <Info label="About alerts">
                    Allow notifications for Niche Notes in your phone's settings, then close the app and open it again.
                  </Info>
                )}
              </div>
              {alerts === 'granted' && (
                <>
                  <p className="mb-2 text-sm text-ink-muted">On for this device.</p>
                  <Button onClick={() => void turnOffAlerts().then(() => setAlerts(alertState()))}>Turn off</Button>
                </>
              )}
              {(alerts === 'default' || alerts === 'off') && (
                <Button onClick={() => void turnOnAlerts().then(() => setAlerts(alertState()))}>Turn on alerts</Button>
              )}
              {alerts === 'denied' && <p className="text-sm text-ink-muted">Blocked on this device.</p>}
            </section>
          )}
          <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
            <div className="mb-2 flex items-center">
              <p data-section-label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Nightly reminder</p>
              <Info label="About the nightly reminder">
                An alert at this time while tasks are due that day or overdue, to finish or move them. It turns itself
                off after three nights in a row that find tasks overdue.
              </Info>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button aria-pressed={!nightly} onClick={() => prefs.delete('nightly')}>
                Off
              </Button>
              <Button aria-pressed={Boolean(nightly)} onClick={() => nightly || prefs.set('nightly', { time: '21:00' })}>
                On
              </Button>
              {nightly && (
                <input
                  type="time"
                  data-field
                  aria-label="Reminder time"
                  value={nightly.time}
                  onChange={(e) => e.target.value && prefs.set('nightly', { time: e.target.value })}
                  className="h-9 border-2 border-border bg-bg px-2 outline-none focus:border-accent-ink"
                />
              )}
            </div>
          </section>
          <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
            <div className="mb-2 flex items-center">
              <p data-section-label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Calendar</p>
              <Info label="About the calendar">
                Dated tasks go to a Niche Notes calendar in your Google Calendar, a minute after each change.
                Edit them here, since changes made in Google Calendar don't come back.
              </Info>
            </div>
            {google?.email ? (
              <>
                <p className="mb-2 text-sm text-ink-muted">{google.email}</p>
                <Button onClick={() => void api.disconnectGoogleCalendar().then(() => setGoogle({ email: null }))}>
                  Disconnect
                </Button>
              </>
            ) : (
              <Button
                disabled={!google}
                onClick={() => {
                  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
                  window.location.href = `/auth/google?${new URLSearchParams({ time_zone: timeZone })}`
                }}
              >
                Connect Google Calendar
              </Button>
            )}
          </section>
          <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
            <p data-section-label className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Account</p>
            <p className="mb-2 text-sm text-ink-muted">{s.me!.name}</p>
            <Button onClick={() => void signOut()}>Sign out</Button>
          </section>
          {/* Android's WebView drops downloads. */}
          {!inAndroidApp() && (
            <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
              <p data-section-label className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Advanced</p>
              <div className="flex flex-wrap gap-x-3">
                <Dialog.Close asChild>
                  <Button onClick={onExportNote}>Export note</Button>
                </Dialog.Close>
                <Button onClick={() => void import('./markdown').then(({ exportAll }) => exportAll())}>
                  Export all notes
                </Button>
              </div>
            </section>
          )}
          <section data-group data-section className="mt-4 border-t-2 border-border pt-2">
            <p data-section-label className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Version</p>
            <div className="flex flex-wrap items-baseline gap-x-3">
              <p className="text-sm text-ink-muted">
                Server {import.meta.env.VITE_BUILD || 'dev'}
                {app && ` · App ${app.version || 'dev'}`}
              </p>
              {stale && <Button onClick={() => location.reload()}>Update</Button>}
            </div>
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
