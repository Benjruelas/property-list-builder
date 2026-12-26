/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { cameraPermission } = vi.hoisted(() => ({
  cameraPermission: {
    checkPhotos: vi.fn(),
    requestPhotos: vi.fn(),
    savePhoto: vi.fn(),
  },
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: vi.fn(() => 'ios') },
  registerPlugin: vi.fn(() => cameraPermission),
}))

vi.mock('@/utils/apiBase', () => ({
  isNativeApp: vi.fn(() => true),
}))

import { isNativeApp } from '@/utils/apiBase'
import {
  beginPhotoLibraryPermissionRequest,
  checkPhotoLibraryAddAccess,
  ensurePhotoLibraryAddAccess,
  savePhotoToAppLibrary,
} from '@/utils/nativePhotoLibraryPermission'

describe('nativePhotoLibraryPermission', () => {
  beforeEach(() => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    cameraPermission.checkPhotos.mockReset()
    cameraPermission.requestPhotos.mockReset()
    cameraPermission.savePhoto.mockReset()
  })

  it('prompts for Photos add access when status is undetermined', async () => {
    cameraPermission.checkPhotos.mockResolvedValue({ photos: 'prompt' })
    cameraPermission.requestPhotos.mockResolvedValue({ photos: 'granted' })

    await expect(ensurePhotoLibraryAddAccess()).resolves.toBe('granted')
    expect(cameraPermission.requestPhotos).toHaveBeenCalled()
  })

  it('does not open Settings when Photos access is denied', async () => {
    cameraPermission.requestPhotos.mockResolvedValue({ photos: 'denied' })

    await expect(beginPhotoLibraryPermissionRequest()).resolves.toBe('denied')
    expect(cameraPermission.requestPhotos).toHaveBeenCalled()
  })

  it('skips the prompt when access is already granted', async () => {
    cameraPermission.checkPhotos.mockResolvedValue({ photos: 'granted' })

    await expect(ensurePhotoLibraryAddAccess()).resolves.toBe('granted')
    expect(cameraPermission.requestPhotos).not.toHaveBeenCalled()
  })

  it('reports denied from a check without requesting again', async () => {
    cameraPermission.checkPhotos.mockResolvedValue({ photos: 'denied' })

    await expect(checkPhotoLibraryAddAccess()).resolves.toBe('denied')
    expect(cameraPermission.requestPhotos).not.toHaveBeenCalled()
  })

  it('saves through the App-target plugin after the Photos prompt', async () => {
    cameraPermission.savePhoto.mockResolvedValue({ photos: 'granted', saved: true })

    await expect(savePhotoToAppLibrary('data:image/jpeg;base64,abc', 'shot.jpg')).resolves.toEqual({
      ok: true,
      status: 'granted',
    })
    expect(cameraPermission.savePhoto).toHaveBeenCalledWith({
      data: 'data:image/jpeg;base64,abc',
      fileName: 'shot.jpg',
    })
  })
})
