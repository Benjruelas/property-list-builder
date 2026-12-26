import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { canRequestPushPermission, subscribeToWebPush, unsubscribeWebPush } from '../pushNotifications.js'

vi.mock('../apiBase.js', () => ({
  getApiBase: () => '/api',
  isNativeApp: vi.fn(() => false),
}))

vi.mock('../nativePush.js', () => ({
  beginNativePushPermissionRequest: vi.fn(() => Promise.resolve('granted')),
  subscribeToNativePush: vi.fn(async () => true),
  unsubscribeNativePush: vi.fn(async () => {}),
}))

import { isNativeApp } from '../apiBase.js'
import { subscribeToNativePush, unsubscribeNativePush } from '../nativePush.js'

describe('pushNotifications native branch', () => {
  beforeEach(() => {
    vi.mocked(isNativeApp).mockReturnValue(false)
    vi.mocked(subscribeToNativePush).mockClear()
    vi.mocked(unsubscribeNativePush).mockClear()
  })

  afterEach(() => {
    vi.mocked(isNativeApp).mockReturnValue(false)
  })

  it('reports push permission available on native without Notification API', () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    expect(canRequestPushPermission()).toBe(true)
  })

  it('routes subscribe/unsubscribe to native push when Capacitor is active', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    const getToken = async () => 'tok'
    await expect(subscribeToWebPush(getToken)).resolves.toBe(true)
    expect(subscribeToNativePush).toHaveBeenCalledWith(getToken, undefined)
    await unsubscribeWebPush(getToken)
    expect(unsubscribeNativePush).toHaveBeenCalledWith(getToken)
  })
})
