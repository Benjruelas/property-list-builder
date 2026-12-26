/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { cameraPermission } = vi.hoisted(() => ({
  cameraPermission: {
    checkLibrary: vi.fn(),
    requestLibrary: vi.fn(),
    listLibrary: vi.fn(),
    loadLibraryAsset: vi.fn(),
    openSettings: vi.fn(),
  },
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: vi.fn(() => 'ios') },
  registerPlugin: vi.fn(() => cameraPermission),
}))

vi.mock('@/utils/apiBase', () => ({
  isNativeApp: vi.fn(() => true),
}))

vi.mock('@/photos/photoDebug', () => ({
  photoLog: vi.fn(),
  photoLogWarn: vi.fn(),
}))

import { Capacitor } from '@capacitor/core'
import { isNativeApp } from '@/utils/apiBase'
import {
  beginNativePhotoLibraryPermissionRequest,
  checkNativePhotoLibraryPermission,
  isNativePhotoLibraryAvailable,
  listNativePhotoLibrary,
  loadNativePhotoLibraryAsset,
  resolveNativePhotoLibraryPermission,
} from '@/photos/nativePhotoLibrary'

describe('nativePhotoLibrary', () => {
  beforeEach(() => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios')
    cameraPermission.checkLibrary.mockReset()
    cameraPermission.requestLibrary.mockReset()
    cameraPermission.listLibrary.mockReset()
    cameraPermission.loadLibraryAsset.mockReset()
    cameraPermission.openSettings.mockReset()
  })

  it('is available only on iOS native', () => {
    expect(isNativePhotoLibraryAvailable()).toBe(true)
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android')
    expect(isNativePhotoLibraryAvailable()).toBe(false)
  })

  it('starts the library permission request from a gesture turn', async () => {
    cameraPermission.requestLibrary.mockResolvedValue({ photos: 'granted' })
    await expect(beginNativePhotoLibraryPermissionRequest()).resolves.toBe('granted')
    expect(cameraPermission.requestLibrary).toHaveBeenCalled()
  })

  it('resolves granted without opening Settings', async () => {
    cameraPermission.requestLibrary.mockResolvedValue({ photos: 'granted' })
    await expect(resolveNativePhotoLibraryPermission()).resolves.toEqual({
      ok: true,
      status: 'granted',
    })
    expect(cameraPermission.openSettings).not.toHaveBeenCalled()
  })

  it('opens Settings when library access is denied', async () => {
    cameraPermission.requestLibrary.mockResolvedValue({ photos: 'denied' })
    cameraPermission.openSettings.mockResolvedValue({})
    await expect(resolveNativePhotoLibraryPermission()).resolves.toEqual({
      ok: false,
      status: 'denied',
      openedSettings: true,
    })
    expect(cameraPermission.openSettings).toHaveBeenCalled()
  })

  it('lists library assets after grant', async () => {
    cameraPermission.listLibrary.mockResolvedValue({
      photos: 'granted',
      items: [{ id: 'a1', thumbDataUrl: 'data:image/jpeg;base64,abc' }],
    })
    await expect(listNativePhotoLibrary({ limit: 40 })).resolves.toEqual({
      status: 'granted',
      items: [{ id: 'a1', thumbDataUrl: 'data:image/jpeg;base64,abc' }],
    })
    expect(cameraPermission.listLibrary).toHaveBeenCalledWith({ limit: 40 })
  })

  it('loads a full-size asset as a data URL', async () => {
    cameraPermission.loadLibraryAsset.mockResolvedValue({
      photos: 'granted',
      dataUrl: 'data:image/jpeg;base64,full',
    })
    await expect(loadNativePhotoLibraryAsset('a1')).resolves.toBe('data:image/jpeg;base64,full')
    expect(cameraPermission.loadLibraryAsset).toHaveBeenCalledWith({ id: 'a1', quality: 0.9 })
  })

  it('checks current library permission without requesting', async () => {
    cameraPermission.checkLibrary.mockResolvedValue({ photos: 'denied' })
    await expect(checkNativePhotoLibraryPermission()).resolves.toBe('denied')
    expect(cameraPermission.requestLibrary).not.toHaveBeenCalled()
  })
})
