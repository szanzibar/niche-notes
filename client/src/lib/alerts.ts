import { api } from './api'

// Turned off on this device in Settings, though the browser still allows them, as where the desktop app alerts too.
const OFF = 'alertsOff'

// Null where the browser has no Web Push, so alerts can't be turned on here.
export const alertState = () =>
  'PushManager' in window ? (Notification.permission === 'granted' && localStorage.getItem(OFF) ? 'off' : Notification.permission) : null

// Asked when the first date is set on this device, since that is when alerts start to matter.
export async function enableAlerts() {
  if (alertState() === 'default') await Notification.requestPermission()
  await registerAlerts()
}

export async function turnOnAlerts() {
  localStorage.removeItem(OFF)
  await enableAlerts()
}

// The push service then refuses the server's next alert for this device, and the server forgets it.
export async function turnOffAlerts() {
  localStorage.setItem(OFF, 'yes')
  const { pushManager } = await navigator.serviceWorker.ready
  await (await pushManager.getSubscription())?.unsubscribe()
}

// Uses getRegistration instead of .ready, since .ready never resolves without a service worker.
export async function unsubscribeAlerts() {
  const registration = await navigator.serviceWorker?.getRegistration()
  await (await registration?.pushManager?.getSubscription())?.unsubscribe()
}

// Every launch sends this device's subscription again, so the server knows its current time zone.
export async function registerAlerts() {
  if (alertState() !== 'granted') return
  const { pushManager } = await navigator.serviceWorker.ready
  const subscription =
    (await pushManager.getSubscription()) ??
    (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (await api.pushKey()).key }))
  await api.subscribe(subscription.toJSON(), Intl.DateTimeFormat().resolvedOptions().timeZone)
}

// Closes any standing web notifications for a task that was just marked off in this browser.
export function dismissAlerts(note: string, text: string) {
  if (!('serviceWorker' in navigator)) return
  const match = text.slice(0, 200)
  void navigator.serviceWorker
    .getRegistration()
    .then((reg) => reg?.getNotifications())
    .then((list) => {
      for (const n of list ?? []) {
        const data = n.data as { note?: string; text?: string } | null
        if (data?.note === note && data?.text === match) n.close()
      }
    })
}
