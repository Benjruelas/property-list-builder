import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'

export const LOCATION_PERMISSION = Object.freeze({
  GRANTED: 'granted',
  PROMPT: 'prompt',
  DENIED: 'denied',
  UNSUPPORTED: 'unsupported',
})

/** Persists that the user previously attained a successful location grant. */
export const LOCATION_ACCESS_ATTAINED_KEY = 'location_access_attained'

const POSITION_ATTEMPTS = [
  { enableHighAccuracy: false, timeout: 28000, maximumAge: 300000 },
  { enableHighAccuracy: true, timeout: 35000, maximumAge: 0 },
]

export function hasAttainedLocationAccess() {
  try {
    return localStorage.getItem(LOCATION_ACCESS_ATTAINED_KEY) === '1'
  } catch {
    return false
  }
}

export function setLocationAccessAttained(attained = true) {
  try {
    if (attained) localStorage.setItem(LOCATION_ACCESS_ATTAINED_KEY, '1')
    else localStorage.removeItem(LOCATION_ACCESS_ATTAINED_KEY)
  } catch {
    /* ignore quota / private mode */
  }
}

/** Persist or clear the attained flag from a resolved permission state. */
export function syncLocationAccessAttained(state) {
  if (state === LOCATION_PERMISSION.GRANTED) setLocationAccessAttained(true)
  else if (state === LOCATION_PERMISSION.DENIED) setLocationAccessAttained(false)
}

/**
 * Whether a returning visit may silently probe getCurrentPosition when the
 * non-prompting permission check reports "prompt" (e.g. Safari without the
 * Permissions API). Never probes when access was never attained.
 */
export function shouldProbeLocationOnStartup(checkedState, attained = hasAttainedLocationAccess()) {
  return checkedState === LOCATION_PERMISSION.PROMPT && attained === true
}

export function normalizeNativeLocationPermission(result = {}) {
  const values = [result.location, result.coarseLocation].filter(Boolean)
  if (values.includes('granted')) return LOCATION_PERMISSION.GRANTED
  if (values.includes('prompt') || values.includes('prompt-with-rationale')) {
    return LOCATION_PERMISSION.PROMPT
  }
  return values.includes('denied')
    ? LOCATION_PERMISSION.DENIED
    : LOCATION_PERMISSION.UNSUPPORTED
}

export function isLocationPermissionDenied(error) {
  return error?.code === 1 ||
    error?.code === 'OS-PLUG-GLOC-0003' ||
    /denied|permission/i.test(error?.message || '')
}

/**
 * Inspect permission state without triggering browser or OS permission UI.
 */
export async function checkLocationPermission() {
  if (Capacitor.isNativePlatform()) {
    try {
      return normalizeNativeLocationPermission(await Geolocation.checkPermissions())
    } catch {
      return LOCATION_PERMISSION.UNSUPPORTED
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return LOCATION_PERMISSION.UNSUPPORTED
  }

  if (!navigator.permissions?.query) return LOCATION_PERMISSION.PROMPT

  try {
    const result = await navigator.permissions.query({ name: 'geolocation' })
    if (result.state === 'granted') return LOCATION_PERMISSION.GRANTED
    if (result.state === 'denied') return LOCATION_PERMISSION.DENIED
    return LOCATION_PERMISSION.PROMPT
  } catch {
    // Safari versions without geolocation Permissions API support can still
    // request access from a user gesture.
    return LOCATION_PERMISSION.PROMPT
  }
}

/**
 * Request foreground location from a user gesture and return the first fix so
 * callers do not need to immediately request it a second time.
 */
export async function requestLocationAccess() {
  if (Capacitor.isNativePlatform()) {
    try {
      const state = normalizeNativeLocationPermission(
        await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] })
      )
      if (state !== LOCATION_PERMISSION.GRANTED) {
        syncLocationAccessAttained(state)
        return { state, position: null }
      }
      const position = await getCurrentPositionWithFallback()
      syncLocationAccessAttained(LOCATION_PERMISSION.GRANTED)
      return { state: LOCATION_PERMISSION.GRANTED, position }
    } catch (error) {
      const state = isLocationPermissionDenied(error)
        ? LOCATION_PERMISSION.DENIED
        : await checkLocationPermission()
      syncLocationAccessAttained(state)
      return { state, position: null, error }
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { state: LOCATION_PERMISSION.UNSUPPORTED, position: null }
  }

  try {
    const position = await getCurrentPositionWithFallback()
    syncLocationAccessAttained(LOCATION_PERMISSION.GRANTED)
    return { state: LOCATION_PERMISSION.GRANTED, position }
  } catch (error) {
    const state = isLocationPermissionDenied(error)
      ? LOCATION_PERMISSION.DENIED
      : await checkLocationPermission()
    syncLocationAccessAttained(state)
    return { state, position: null, error }
  }
}

/**
 * Desktop browsers often time out with high accuracy because GPS is absent.
 * Retry recoverable failures with high accuracy, but never retry denial.
 */
export async function getCurrentPositionWithFallback() {
  if (Capacitor.isNativePlatform()) {
    let lastError
    for (const options of POSITION_ATTEMPTS) {
      try {
        return await Geolocation.getCurrentPosition(options)
      } catch (error) {
        lastError = error
        if (isLocationPermissionDenied(error)) throw error
      }
    }
    throw lastError || new Error('Geolocation failed after retries')
  }

  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation not supported'))
      return
    }
    let i = 0
    let lastError
    const run = () => {
      if (i >= POSITION_ATTEMPTS.length) {
        reject(lastError || new Error('Geolocation failed after retries'))
        return
      }
      const opts = POSITION_ATTEMPTS[i++]
      navigator.geolocation.getCurrentPosition(
        resolve,
        (error) => {
          lastError = error
          if (isLocationPermissionDenied(error)) {
            reject(error)
            return
          }
          console.warn('[geolocation] getCurrentPosition attempt failed', error?.code, opts)
          run()
        },
        opts
      )
    }
    run()
  })
}

export function isLocationWatchTimeout(error) {
  const code = error?.code
  if (code === 3 || code === 10 || code === 'OS-PLUG-GLOC-0010') return true
  return /could not obtain location in time|timeout/i.test(String(error?.message || ''))
}

/** Continuous updates: prefer low accuracy on non-touch devices to avoid flaky watch on desktop. */
export function getWatchPositionOptions() {
  if (Capacitor.isNativePlatform()) {
    // Omit timeout. iOS applies it to watchPosition and stops the location
    // manager when it fires (180s), so a path records 0 points until relaunch.
    return {
      enableHighAccuracy: true,
      maximumAge: 10000,
    }
  }
  const touch =
    typeof navigator !== 'undefined' &&
    (navigator.maxTouchPoints > 0 ||
      (typeof window !== 'undefined' && 'ontouchstart' in window))
  return {
    enableHighAccuracy: touch,
    timeout: 25000,
    maximumAge: 15000,
  }
}

/** Ask for foreground location without waiting on a position fix. */
export async function ensureNativeLocationGranted() {
  const state = await checkLocationPermission()
  if (state === LOCATION_PERMISSION.GRANTED) return true
  if (state !== LOCATION_PERMISSION.PROMPT) return false
  const next = normalizeNativeLocationPermission(
    await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] })
  )
  syncLocationAccessAttained(next)
  return next === LOCATION_PERMISSION.GRANTED
}

/**
 * Seed a fix, then watch. On native the watch starts without waiting for the
 * one-shot request: that request can time out for a minute on iOS 27 while
 * CLLocationManager is already producing the route.
 */
export async function startLocationUpdates({ isNative, hasFix, seed, onPosition, onError }) {
  if (isNative) {
    if (!hasFix && typeof seed === 'function') void seed()
  } else if (!hasFix && typeof seed === 'function') {
    await seed()
  }
  return watchLocation(onPosition, onError)
}

/**
 * Start native or browser tracking and return an idempotent cleanup callback.
 */
export async function watchLocation(onPosition, onError) {
  if (Capacitor.isNativePlatform()) {
    const granted = await ensureNativeLocationGranted()
    if (!granted) {
      const error = Object.assign(new Error('Location permission denied'), { code: 1 })
      onError?.(error)
      throw error
    }
    let cleared = false
    let currentId = null
    let watchGen = 0

    const startWatch = async () => {
      const gen = ++watchGen
      const id = await Geolocation.watchPosition(
        getWatchPositionOptions(),
        (position, error) => {
          if (cleared || gen !== watchGen) return
          if (position) {
            onPosition(position)
            return
          }
          if (error && isLocationWatchTimeout(error)) {
            void restartAfterTimeout(gen)
            return
          }
          if (error) onError?.(error)
        }
      )
      if (cleared || gen !== watchGen) {
        void Geolocation.clearWatch({ id })
        return
      }
      currentId = id
    }

    const restartAfterTimeout = async (fromGen) => {
      if (cleared || fromGen !== watchGen) return
      const previous = currentId
      watchGen += 1
      currentId = null
      if (previous != null) {
        try { await Geolocation.clearWatch({ id: previous }) } catch { /* already cleared */ }
      }
      if (cleared) return
      try {
        await startWatch()
      } catch (error) {
        if (!cleared) onError?.(error)
      }
    }

    await startWatch()
    return () => {
      if (cleared) return
      cleared = true
      watchGen += 1
      if (currentId != null) void Geolocation.clearWatch({ id: currentId })
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation not supported')
  }
  const id = navigator.geolocation.watchPosition(
    onPosition,
    onError,
    getWatchPositionOptions()
  )
  let cleared = false
  return () => {
    if (cleared) return
    cleared = true
    navigator.geolocation.clearWatch(id)
  }
}

/**
 * One location watch that can be torn down and started again.
 * Recording start and app resume call restart() so a watch that began
 * before the device had a fix is not left running for the rest of the process.
 */
export function createLocationWatchController({
  isNative,
  hasFix,
  seed,
  onPosition,
  onError,
}) {
  let generation = 0
  let stop = null
  let stopped = false
  let running = false
  let pending = false

  async function startOnce() {
    const gen = ++generation
    const previous = stop
    stop = null
    try { previous?.() } catch { /* already stopped */ }
    if (stopped || gen !== generation) return
    const next = await startLocationUpdates({
      isNative,
      hasFix: Boolean(typeof hasFix === 'function' ? hasFix() : hasFix),
      seed,
      onPosition: (position) => {
        if (stopped || gen !== generation) return
        onPosition?.(position)
      },
      onError: (error) => {
        if (stopped || gen !== generation) return
        onError?.(error)
      },
    })
    if (stopped || gen !== generation) {
      try { next?.() } catch { /* ignore */ }
      return
    }
    stop = next
  }

  return {
    async restart() {
      if (stopped) return
      if (running) {
        pending = true
        return
      }
      running = true
      try {
        do {
          pending = false
          await startOnce()
        } while (pending && !stopped)
      } finally {
        running = false
      }
    },
    stop() {
      stopped = true
      generation += 1
      pending = false
      const previous = stop
      stop = null
      try { previous?.() } catch { /* ignore */ }
    },
  }
}
