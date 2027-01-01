import { describe, expect, it, vi } from 'vitest'
import {
  createRecordingGpsSession,
  describePathStop,
  EMPTY_PATH_MESSAGE,
  GPS_WAIT_MS,
  resumeRestartsLocationWatch,
  WAITING_FOR_GPS,
} from '../pathRecording.js'

describe('describePathStop', () => {
  it('asks to discard a recording that captured no points', () => {
    expect(describePathStop(0)).toEqual({
      action: 'confirm-discard',
      message: EMPTY_PATH_MESSAGE,
    })
    expect(EMPTY_PATH_MESSAGE).toBe('No location points recorded — check location permission')
  })

  it('warns when a recording is too short to save', () => {
    expect(describePathStop(1).action).toBe('too-short')
  })

  it('saves a recording with at least two points', () => {
    expect(describePathStop(2).action).toBe('save')
  })
})

describe('recording GPS watch', () => {
  it('restarts on app resume only when the app is active again', () => {
    expect(resumeRestartsLocationWatch({ visibilityState: 'visible' })).toBe(true)
    expect(resumeRestartsLocationWatch({ isActive: true })).toBe(true)
    expect(resumeRestartsLocationWatch({ visibilityState: 'hidden' })).toBe(false)
    expect(resumeRestartsLocationWatch({ isActive: false })).toBe(false)
  })

  it('recreates the watch once when no fix arrives and then clears waiting', () => {
    vi.useFakeTimers()
    try {
      const restartWatch = vi.fn()
      const onWaiting = vi.fn()
      let listener = () => {}
      const session = createRecordingGpsSession({
        restartWatch,
        subscribeLocation: (fn) => {
          listener = fn
          return () => {}
        },
        onWaiting,
        now: () => 1_000,
      })

      expect(session.waiting).toBe(true)
      expect(onWaiting).toHaveBeenCalledWith(true)
      expect(restartWatch).toHaveBeenCalledTimes(1)
      expect(WAITING_FOR_GPS).toBe('Waiting for GPS')

      listener({ lat: 32.7, lng: -96.8, at: 500 })
      expect(session.waiting).toBe(true)

      vi.advanceTimersByTime(GPS_WAIT_MS)
      expect(restartWatch).toHaveBeenCalledTimes(2)
      expect(onWaiting).toHaveBeenCalledWith(true, { recreated: true })
      expect(session.waiting).toBe(true)

      vi.advanceTimersByTime(GPS_WAIT_MS)
      expect(restartWatch).toHaveBeenCalledTimes(2)

      listener({ lat: 32.8, lng: -96.7, at: 1_000 })
      expect(session.waiting).toBe(false)
      expect(onWaiting).toHaveBeenLastCalledWith(false)
      session.stop()
    } finally {
      vi.useRealTimers()
    }
  })
})
