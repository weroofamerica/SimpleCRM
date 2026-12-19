import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from '../data/supabase'
import { isNative } from '../platform'
import { go } from '../router'

// Push notifications in the iPhone app: new leads, jobs sold and jobs scheduled (the database decides
// what to send and to whom: supabase/migrations/0006_push_and_account_deletion.sql).

export type PushStatus = 'unsupported' | 'ask' | 'on' | 'off' | 'blocked'

const TOKEN = 'simplecrm.pushToken'
const OFF = 'simplecrm.pushOff' // the person turned notifications off in Settings
const LATER = 'simplecrm.pushLater' // the person tapped "Not now" on the home screen

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())
export const onPushChange = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

let waiting: ((ok: boolean) => void) | null = null

/** Called once at start-up, so tapping a notification opens its deal or job even when the app was closed. */
export function startPush() {
  if (!isNative) return
  void PushNotifications.addListener('registration', async ({ value }) => {
    localStorage.setItem(TOKEN, value)
    const { error } = (await supabase?.rpc('register_push_device', { device_token: value })) ?? {}
    if (error) console.warn('Could not save this phone for notifications:', error.message)
    waiting?.(!error)
    waiting = null
    changed()
  })
  void PushNotifications.addListener('registrationError', (e) => {
    console.warn('Notifications unavailable:', e.error)
    waiting?.(false)
    waiting = null
  })
  void PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const path = (notification.data as { path?: unknown } | undefined)?.path
    if (typeof path === 'string' && /^#\/[\w/-]+$/.test(path)) go(path.slice(1))
  })
}

/** Asks Apple for this phone's push address; it arrives in the 'registration' listener above. */
function register(): Promise<boolean> {
  return new Promise((resolve) => {
    waiting = resolve
    void PushNotifications.register()
    setTimeout(() => { if (waiting === resolve) { waiting = null; resolve(false) } }, 15_000)
  })
}

export async function pushStatus(): Promise<PushStatus> {
  if (!isNative || !supabase) return 'unsupported'
  const { receive } = await PushNotifications.checkPermissions()
  if (receive === 'denied') return 'blocked'
  if (receive !== 'granted') return 'ask'
  return localStorage.getItem(OFF) || !localStorage.getItem(TOKEN) ? 'off' : 'on'
}

export async function turnOnPush(): Promise<PushStatus> {
  localStorage.removeItem(OFF)
  const { receive } = await PushNotifications.requestPermissions()
  if (receive === 'granted') await register()
  changed()
  return pushStatus()
}

export async function turnOffPush() {
  localStorage.setItem(OFF, '1')
  const token = localStorage.getItem(TOKEN)
  if (token) await supabase?.rpc('unregister_push_device', { device_token: token })
  changed()
}

/** After signing in: keeps this phone's push address saved for whoever is signed in now. */
export async function refreshPushOnSignIn() {
  if (!isNative || !supabase || localStorage.getItem(OFF)) return
  const { receive } = await PushNotifications.checkPermissions()
  if (receive === 'granted') await register()
}

/** Before signing out: this phone stops getting the team's notifications. */
export async function forgetPushOnSignOut() {
  const token = localStorage.getItem(TOKEN)
  if (isNative && token) await supabase?.rpc('unregister_push_device', { device_token: token })
}

export const pushAskedLater = () => !!localStorage.getItem(LATER)
export const askPushLater = () => { localStorage.setItem(LATER, '1'); changed() }

/** Signs out, after stopping this phone's notifications. */
export async function signOut() {
  await forgetPushOnSignOut().catch(() => undefined)
  await supabase?.auth.signOut()
}
