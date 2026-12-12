/**
 * Web Push subscription + local notification helpers.
 * On Capacitor native, delegates to APNs/FCM via nativePush.js.
 */

import { getApiBase, isNativeApp } from './apiBase'
import { beginNativePushPermissionRequest, subscribeToNativePush, unsubscribeNativePush } from './nativePush'

export { beginNativePushPermissionRequest }

const SW_SCRIPT_URL = '/sw.js'

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

/**
 * After "Clear site data" the page can keep running without a registered SW.
 * Re-register and wait for an active worker before PushManager calls.
 */
export async function ensurePushServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service workers not supported')
  }

  const existing = await navigator.serviceWorker.getRegistration()
  if (!existing?.active) {
    await navigator.serviceWorker.register(SW_SCRIPT_URL)
  }

  const registration = await navigator.serviceWorker.ready
  if (!registration.active) {
    throw new Error('No active service worker')
  }
  return registration
}

/**
 * @param {() => Promise<string|null>} getToken
 * @returns {Promise<boolean>}
 */
export async function subscribeToWebPush(getToken, pendingRequest) {
  if (isNativeApp()) {
    return subscribeToNativePush(getToken, pendingRequest)
  }

  const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY
  if (!vapid || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false
  }
  const token = await getToken()
  if (!token) return false

  const reg = await ensurePushServiceWorker()
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapid),
  })

  const res = await fetch(`${getApiBase()}/push-subscribe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  })
  return res.ok
}

/** Alias used by Settings / NotificationPrompt / App. */
export async function subscribeToPush(getToken) {
  return subscribeToWebPush(getToken)
}

/**
 * @param {() => Promise<string|null>} getToken
 */
export async function unsubscribeWebPush(getToken) {
  if (isNativeApp()) {
    await unsubscribeNativePush(getToken)
    return
  }

  const token = await getToken()
  if (!token) return
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) await sub.unsubscribe()
  } catch {
    /* ignore */
  }
  await fetch(`${getApiBase()}/push-subscribe`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {})
}

export async function unsubscribeFromPush(getToken) {
  return unsubscribeWebPush(getToken)
}

/**
 * Whether this environment can request notification permission.
 */
export function canRequestPushPermission() {
  if (isNativeApp()) return true
  return typeof Notification !== 'undefined'
}

/**
 * Show a local notification (e.g. task deadlines) when permission granted.
 */
export async function showLocalNotification(title, options = {}) {
  if (typeof window === 'undefined') return

  if (isNativeApp()) {
    // Native local notifications would need a separate plugin; skip when backgrounded.
    // Foreground toasts already cover deadline UX in-app.
    return
  }

  if (!('Notification' in window)) return
  if (Notification.permission !== 'granted') return
  try {
    const reg = await ensurePushServiceWorker()
    await reg.showNotification(title, {
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      ...options,
    })
  } catch {
    try {
      new Notification(title, options)
    } catch {
      /* ignore */
    }
  }
}
