import { useEffect, useRef } from 'react'
import { upsertLivePath, clearLivePath, metersBetween } from '../utils/teamLivePaths'

const HEARTBEAT_MS = 4000
const MIN_MOVE_M = 15
const MAX_SEND_POINTS = 600

/**
 * While path tracking is active on a team, publish a throttled live trail for admins.
 */
export function useTeamLivePathPublish({
  enabled,
  isTracking,
  teamId,
  getToken,
  pathTrackerRef,
  displayName = '',
}) {
  const lastSentRef = useRef({ at: 0, lat: null, lng: null })
  const getTokenRef = useRef(getToken)
  getTokenRef.current = getToken
  const nameRef = useRef(displayName)
  nameRef.current = displayName

  useEffect(() => {
    if (!enabled || !isTracking || !teamId) return undefined

    let cancelled = false

    const tick = async () => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      const tracker = pathTrackerRef?.current
      if (!tracker) return
      const points = tracker.getFilteredPoints?.() || tracker.getRawPoints?.() || []
      if (!points.length) return
      const last = points[points.length - 1]
      if (!last || typeof last.lat !== 'number') return

      const now = Date.now()
      const prev = lastSentRef.current
      const moved = metersBetween(prev, last)
      const due = now - prev.at >= HEARTBEAT_MS
      if (!due && moved < MIN_MOVE_M) return

      const slim = points.length > MAX_SEND_POINTS
        ? points.slice(points.length - MAX_SEND_POINTS)
        : points

      const ok = await upsertLivePath(getTokenRef.current, {
        teamId,
        lat: last.lat,
        lng: last.lng,
        accuracy: last.accuracy ?? null,
        points: slim.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          timestamp: p.timestamp,
        })),
        name: nameRef.current || '',
      })
      if (ok) {
        lastSentRef.current = { at: now, lat: last.lat, lng: last.lng }
      }
    }

    const id = setInterval(tick, 1000)
    tick()

    return () => {
      cancelled = true
      clearInterval(id)
      lastSentRef.current = { at: 0, lat: null, lng: null }
      clearLivePath(getTokenRef.current, teamId)
    }
  }, [enabled, isTracking, teamId, pathTrackerRef])
}

export default useTeamLivePathPublish
