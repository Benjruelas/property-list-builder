/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { cameraPermission } = vi.hoisted(() => ({
  cameraPermission: {
    check: vi.fn(),
    request: vi.fn(),
    openSettings: vi.fn(async () => {}),
    setWebViewOpaque: vi.fn(async () => ({ opaque: true })),
  },
}))

vi.mock('@capacitor/core', () => ({
  registerPlugin: vi.fn(() => cameraPermission),
}))

vi.mock('@/utils/apiBase', () => ({
  isNativeApp: vi.fn(() => true),
}))

vi.mock('@/photos/photoDebug', () => ({
  photoLog: vi.fn(),
  photoLogWarn: vi.fn(),
}))

vi.mock('@capacitor-community/camera-preview', () => ({
  CameraPreview: {
    getCameraAuthStatus: vi.fn(),
    requestCameraAccess: vi.fn(),
    openAppSettings: vi.fn(async () => {}),
  },
}))

import { isNativeApp } from '@/utils/apiBase'
import {
  beginNativeCameraPermissionRequest,
  resolveNativeCameraPermission,
  setNativeWebViewOpaque,
} from '@/photos/nativeCameraPermission'

function installMemoryLocalStorage() {
  const store = new Map()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(String(key), String(value)) },
      removeItem: (key) => { store.delete(String(key)) },
      clear: () => { store.clear() },
    },
  })
}

describe('nativeCameraPermission', () => {
  beforeEach(() => {
    installMemoryLocalStorage()
    vi.mocked(isNativeApp).mockReturnValue(true)
    cameraPermission.check.mockReset()
    cameraPermission.request.mockReset()
    cameraPermission.openSettings.mockReset()
    cameraPermission.openSettings.mockResolvedValue(undefined)
    cameraPermission.setWebViewOpaque.mockReset()
    cameraPermission.setWebViewOpaque.mockResolvedValue({ opaque: true })
  })

  it('requests camera access via the App-target plugin', async () => {
    cameraPermission.request.mockResolvedValue({ camera: 'granted', hasUsageDescription: true })
    const pending = beginNativeCameraPermissionRequest()
    await expect(pending).resolves.toBe('granted')
    const result = await resolveNativeCameraPermission(pending)
    expect(result.ok).toBe(true)
    expect(cameraPermission.request).toHaveBeenCalled()
  })

  it('opens Settings when camera access is denied', async () => {
    cameraPermission.request.mockResolvedValue({ camera: 'denied', hasUsageDescription: true })
    const result = await resolveNativeCameraPermission(beginNativeCameraPermissionRequest())
    expect(result.ok).toBe(false)
    expect(result.openedSettings).toBe(true)
    expect(cameraPermission.openSettings).toHaveBeenCalled()
  })

  it('clears the native WebView backing for toBack preview', async () => {
    cameraPermission.setWebViewOpaque.mockResolvedValue({ opaque: false })
    await expect(setNativeWebViewOpaque(false)).resolves.toBe(true)
    expect(cameraPermission.setWebViewOpaque).toHaveBeenCalledWith({ opaque: false })
  })
})
