import { Capacitor } from '@capacitor/core'

/** True inside the iPhone app (Capacitor); false in Safari and the home screen web app. */
export const isNative = Capacitor.isNativePlatform()

/**
 * The web address of the app, ending in "/". Links that customers and teammates open (proposals,
 * invites, email confirmations) must use it. Inside the iPhone app the page's own address is
 * capacitor://localhost, which nobody else can open, so the app uses VITE_PUBLIC_APP_URL instead.
 */
export function webAppUrl(): string {
  const configured = (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.trim()
  if (isNative && configured) return configured.replace(/\/*$/, '/')
  return `${window.location.origin}${window.location.pathname}`
}
