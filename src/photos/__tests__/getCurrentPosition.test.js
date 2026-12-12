import { beforeEach, describe, expect, it, vi } from 'vitest'

const checkLocationPermission = vi.fn()
const getCurrentPositionWithFallback = vi.fn()
const LOCATION_PERMISSION = Object.freeze({
  GRANTED: 'granted',
  PROMPT: 'prompt',
  DENIED: 'denied',
  UNSUPPORTED: 'unsupported',
})

vi.mock('@/utils/geolocation', () => ({
  checkLocationPermission: (...args) => checkLocationPermission(...args),
  getCurrentPositionWithFallback: (...args) => getCurrentPositionWithFallback(...args),
  LOCATION_PERMISSION,
}))

describe('photosClient.getCurrentPosition', () => {
  beforeEach(() => {
    vi.resetModules()
    checkLocationPermission.mockReset()
    getCurrentPositionWithFallback.mockReset()
  })

  it('does not request GPS when permission is still prompt', async () => {
    checkLocationPermission.mockResolvedValue(LOCATION_PERMISSION.PROMPT)
    const { getCurrentPosition } = await import('../photosClient')
    await expect(getCurrentPosition()).resolves.toBeNull()
    expect(getCurrentPositionWithFallback).not.toHaveBeenCalled()
  })

  it('does not request GPS when permission is denied', async () => {
    checkLocationPermission.mockResolvedValue(LOCATION_PERMISSION.DENIED)
    const { getCurrentPosition } = await import('../photosClient')
    await expect(getCurrentPosition()).resolves.toBeNull()
    expect(getCurrentPositionWithFallback).not.toHaveBeenCalled()
  })

  it('returns coords only when location is already granted', async () => {
    checkLocationPermission.mockResolvedValue(LOCATION_PERMISSION.GRANTED)
    getCurrentPositionWithFallback.mockResolvedValue({
      coords: { latitude: 32.77, longitude: -96.79 },
    })
    const { getCurrentPosition } = await import('../photosClient')
    await expect(getCurrentPosition()).resolves.toEqual({ lat: 32.77, lng: -96.79 })
  })
})
