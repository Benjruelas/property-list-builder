export const EMPTY_PATH_MESSAGE = 'No location points recorded — check location permission'

/** How long a new recording waits for a fix before the watch is recreated once. */
export const GPS_WAIT_MS = 10000

export const WAITING_FOR_GPS = 'Waiting for GPS'

/** App resume (page visible, or Capacitor foreground) should start a fresh watch. */
export function resumeRestartsLocationWatch(state = {}) {
  if (state.visibilityState === 'visible') return true
  if (state.isActive === true) return true
  return false
}

/**
 * Recording GPS session.
 * Clears and recreates the process watch immediately, then once more if no
 * fix arrives within GPS_WAIT_MS. Waiting stays up until a fix stamped at or
 * after the session start.
 */
export function createRecordingGpsSession({
  restartWatch,
  subscribeLocation,
  onWaiting,
  waitMs = GPS_WAIT_MS,
  now = () => Date.now(),
  schedule = setTimeout,
  clear = clearTimeout,
} = {}) {
  const startedAt = now()
  let gotFix = false
  let retried = false
  onWaiting?.(true)
  const unsub = subscribeLocation?.((loc) => {
    if (gotFix) return
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return
    if (typeof loc.at === 'number' && loc.at < startedAt) return
    gotFix = true
    onWaiting?.(false)
  })
  void restartWatch?.()
  const timer = schedule(() => {
    if (gotFix || retried) return
    retried = true
    onWaiting?.(true, { recreated: true })
    void restartWatch?.()
  }, waitMs)
  return {
    get waiting() {
      return !gotFix
    },
    stop() {
      clear(timer)
      unsub?.()
    },
  }
}

/**
 * What to do when a recording stops.
 * Zero points is not a save and not a silent stop: tell the user and let them discard.
 */
export function describePathStop(pointCount) {
  const count = Number(pointCount) || 0
  if (count <= 0) {
    return { action: 'confirm-discard', message: EMPTY_PATH_MESSAGE }
  }
  if (count < 2) {
    return { action: 'too-short', message: 'Path too short to save' }
  }
  return { action: 'save' }
}
