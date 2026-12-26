/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { pushPlugin } = vi.hoisted(() => ({
  pushPlugin: {
    requestPermissions: vi.fn(),
    checkPermissions: vi.fn(),
    register: vi.fn(async () => {}),
    addListener: vi.fn(async () => ({ remove: vi.fn() })),
  },
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: vi.fn(() => 'ios') },
}))

vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: pushPlugin,
}))

vi.mock('../apiBase.js', () => ({
  getApiBase: () => '/api',
  isNativeApp: vi.fn(() => true),
}))

import { isNativeApp } from '../apiBase.js'
import { beginNativePushPermissionRequest, subscribeToNativePush } from '../nativePush.js'

describe('nativePush permission request', () => {
  beforeEach(() => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    pushPlugin.requestPermissions.mockReset()
    pushPlugin.checkPermissions.mockReset()
    pushPlugin.register.mockReset()
    pushPlugin.addListener.mockReset()
    pushPlugin.addListener.mockResolvedValue({ remove: vi.fn() })
    pushPlugin.register.mockResolvedValue(undefined)
    pushPlugin.checkPermissions.mockResolvedValue({ receive: 'prompt' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('requests notification permission immediately from the plugin', async () => {
    pushPlugin.requestPermissions.mockResolvedValue({ receive: 'granted' })
    await expect(beginNativePushPermissionRequest()).resolves.toBe('granted')
    expect(pushPlugin.requestPermissions).toHaveBeenCalledTimes(1)
  })

  it('reuses a pending request started from the Enable tap', async () => {
    pushPlugin.requestPermissions.mockResolvedValue({ receive: 'granted' })
    pushPlugin.addListener.mockImplementation(async (event, cb) => {
      if (event === 'registration') queueMicrotask(() => cb({ value: 'device-token' }))
      return { remove: vi.fn() }
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })))

    const pending = beginNativePushPermissionRequest()
    expect(pushPlugin.requestPermissions).toHaveBeenCalledTimes(1)

    await expect(subscribeToNativePush(async () => 'auth', pending)).resolves.toBe(true)
    expect(pushPlugin.requestPermissions).toHaveBeenCalledTimes(1)
  })

  it('does not show the OS sheet when refreshing an existing grant', async () => {
    pushPlugin.checkPermissions.mockResolvedValue({ receive: 'granted' })
    pushPlugin.addListener.mockImplementation(async (event, cb) => {
      if (event === 'registration') queueMicrotask(() => cb({ value: 'device-token' }))
      return { remove: vi.fn() }
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })))

    await expect(subscribeToNativePush(async () => 'auth')).resolves.toBe(true)
    expect(pushPlugin.requestPermissions).not.toHaveBeenCalled()
    expect(pushPlugin.checkPermissions).toHaveBeenCalledTimes(1)
  })

  it('does not prompt when permission is still undecided', async () => {
    pushPlugin.checkPermissions.mockResolvedValue({ receive: 'prompt' })
    await expect(subscribeToNativePush(async () => 'auth')).resolves.toBe(false)
    expect(pushPlugin.requestPermissions).not.toHaveBeenCalled()
    expect(pushPlugin.register).not.toHaveBeenCalled()
  })
})
