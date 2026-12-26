/**
 * Capacitor native push (APNs / FCM token) — used instead of Web Push in the
 * native shell because WKWebView does not expose PushManager the same way Safari does.
 */

import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { getApiBase, isNativeApp } from './apiBase'

const TOKEN_STORAGE_KEY = 'knockscout.nativePushToken.v1'

let listenersAttached = false
let pendingActionHandler = null

function loadStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || null
  } catch {
    return null
  }
}

function storeToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token)
    else localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

function normalizeReceive(result) {
  const status = String(result?.receive || '').toLowerCase()
  if (status === 'granted' || status === 'denied' || status === 'prompt') return status
  return 'prompt'
}

/**
 * Read current notification permission without showing the OS sheet.
 *
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export function checkNativePushPermission() {
  if (!isNativeApp()) return Promise.resolve('unavailable')
  return PushNotifications.checkPermissions()
    .then((result) => normalizeReceive(result))
    .catch(() => 'prompt')
}

/**
 * Start the iOS/Android notification permission prompt. Call this
 * synchronously from the Enable tap so the system sheet still counts
 * as a user gesture.
 *
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export function beginNativePushPermissionRequest() {
  if (!isNativeApp()) return Promise.resolve('unavailable')
  return PushNotifications.requestPermissions()
    .then((result) => normalizeReceive(result))
    .catch(() => 'denied')
}

/**
 * Dispatch the same shape the service worker uses for notification taps.
 * @param {object} data
 */
export function dispatchNativeNotificationClick(data) {
  if (typeof window === 'undefined') return
  const payload = data && typeof data === 'object' ? data : {}
  window.dispatchEvent(new CustomEvent('knockscout:notification-click', { detail: payload }))
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    try {
      navigator.serviceWorker.controller.postMessage({
        type: 'NOTIFICATION_CLICK',
        data: payload,
      })
    } catch {
      /* ignore */
    }
  }
  if (typeof pendingActionHandler === 'function') {
    try {
      pendingActionHandler(payload)
    } catch {
      /* ignore */
    }
  }
}

/**
 * Register a tap handler (App.jsx / NotificationInbox). Replaces any previous handler.
 * @param {(data: object) => void} handler
 */
export function setNativePushActionHandler(handler) {
  pendingActionHandler = typeof handler === 'function' ? handler : null
}

async function ensureListeners() {
  if (listenersAttached) return
  listenersAttached = true

  await PushNotifications.addListener('registration', (token) => {
    const value = token?.value || token?.token || null
    if (value) storeToken(value)
  })

  await PushNotifications.addListener('registrationError', (err) => {
    console.warn('[nativePush] registration error', err?.error || err)
  })

  // Foreground deliveries: inbox is already written server-side; no extra banner.
  await PushNotifications.addListener('pushNotificationReceived', () => {})

  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const note = action?.notification || {}
    const data = {
      ...(note.data && typeof note.data === 'object' ? note.data : {}),
    }
    if (!data.type && note.data?.type) data.type = note.data.type
    dispatchNativeNotificationClick(data)
  })
}

async function postNativeToken(getToken, deviceToken) {
  const authToken = await getToken()
  if (!authToken || !deviceToken) return false

  const platform = Capacitor.getPlatform() === 'android' ? 'android' : 'ios'
  const res = await fetch(`${getApiBase()}/push-subscribe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ platform, token: deviceToken }),
  })
  return res.ok
}

/**
 * Register for APNs/FCM and POST the device token.
 * Never shows the OS permission sheet unless `pendingRequest` was started
 * from an Enable tap (or Settings toggle). Silent subscribe only continues
 * when permission is already granted.
 *
 * @param {() => Promise<string|null>} getToken
 * @param {Promise<string>|null} [pendingRequest] permission promise started from a tap
 * @returns {Promise<boolean>}
 */
export async function subscribeToNativePush(getToken, pendingRequest = null) {
  if (!isNativeApp()) return false

  const listeners = ensureListeners()

  let status
  if (pendingRequest) {
    status = await pendingRequest
    if (status === 'prompt') {
      status = await beginNativePushPermissionRequest()
    }
  } else {
    status = await checkNativePushPermission()
  }
  await listeners
  if (status !== 'granted') return false

  await PushNotifications.register()

  // Wait briefly for the registration event; fall back to last stored token.
  const token = await new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const timer = window.setTimeout(() => finish(loadStoredToken()), 4000)
    PushNotifications.addListener('registration', (t) => {
      window.clearTimeout(timer)
      const value = t?.value || t?.token || null
      if (value) storeToken(value)
      finish(value)
    }).then((handle) => {
      // If we already have a token from a prior register, use it after a short beat.
      window.setTimeout(() => {
        const existing = loadStoredToken()
        if (existing) {
          window.clearTimeout(timer)
          handle?.remove?.()
          finish(existing)
        }
      }, 250)
    }).catch(() => {})
  })

  if (!token) return false
  return postNativeToken(getToken, token)
}

/**
 * Remove native device token from the server (keeps OS permission as-is).
 * @param {() => Promise<string|null>} getToken
 */
export async function unsubscribeNativePush(getToken) {
  const authToken = await getToken()
  const deviceToken = loadStoredToken()
  storeToken(null)
  if (!authToken) return

  const headers = { Authorization: `Bearer ${authToken}` }
  if (deviceToken) {
    await fetch(`${getApiBase()}/push-subscribe`, {
      method: 'DELETE',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        platform: Capacitor.getPlatform() === 'android' ? 'android' : 'ios',
        token: deviceToken,
      }),
    }).catch(() => {})
    return
  }

  await fetch(`${getApiBase()}/push-subscribe`, {
    method: 'DELETE',
    headers,
  }).catch(() => {})
}

export function getStoredNativePushToken() {
  return loadStoredToken()
}
