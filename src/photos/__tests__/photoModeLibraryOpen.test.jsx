/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

const {
  beginNativePhotoLibraryPermissionRequest,
  resolveNativePhotoLibraryPermission,
  listNativePhotoLibrary,
  isNativePhotoLibraryAvailable,
} = vi.hoisted(() => ({
  beginNativePhotoLibraryPermissionRequest: vi.fn(() => Promise.resolve('granted')),
  resolveNativePhotoLibraryPermission: vi.fn(async () => ({ ok: true, status: 'granted' })),
  listNativePhotoLibrary: vi.fn(async () => ({
    status: 'granted',
    items: [
      { id: 'p1', thumbDataUrl: 'data:image/jpeg;base64,aaa' },
      { id: 'p2', thumbDataUrl: 'data:image/jpeg;base64,bbb' },
    ],
  })),
  isNativePhotoLibraryAvailable: vi.fn(() => true),
}))

vi.mock('@/utils/apiBase', () => ({
  isNativeApp: vi.fn(() => true),
  resolveApiUrl: (path) => path,
}))

vi.mock('@/photos/nativeCameraPermission', () => ({
  CAMERA_PERMISSION_EPOCH: 4,
  checkNativeCameraPermission: vi.fn(async () => 'granted'),
  beginNativeCameraPermissionRequest: vi.fn(() => Promise.resolve('granted')),
  resolveNativeCameraPermission: vi.fn(async () => ({ ok: true, status: 'granted' })),
  setNativeWebViewOpaque: vi.fn(async () => true),
  openNativeAppSettings: vi.fn(async () => false),
}))

vi.mock('@/photos/nativeCameraPreview', () => ({
  NATIVE_CAMERA_BODY_CLASS: 'photo-native-camera-active',
  isNativeCameraPreviewAvailable: () => true,
  startNativeCameraPreview: vi.fn(async () => true),
  stopNativeCameraPreview: vi.fn(async () => {}),
  captureNativeStill: vi.fn(async () => null),
  flipNativeCamera: vi.fn(async () => true),
  setNativeFlashMode: vi.fn(async () => true),
  setNativeZoom: vi.fn(async () => true),
  setNativeCameraHolePunch: vi.fn(),
}))

vi.mock('@/photos/nativePhotoLibrary', () => ({
  isNativePhotoLibraryAvailable,
  beginNativePhotoLibraryPermissionRequest,
  resolveNativePhotoLibraryPermission,
  listNativePhotoLibrary,
  loadNativePhotoLibraryAsset: vi.fn(async () => 'data:image/jpeg;base64,full'),
  checkNativePhotoLibraryPermission: vi.fn(async () => 'granted'),
}))

vi.mock('@/photos/photoDebug', () => ({
  photoLog: vi.fn(),
  photoLogWarn: vi.fn(),
  photoLogError: vi.fn(),
  photoLogCameraEnvironment: vi.fn(),
}))

import { PhotoCaptureModal } from '@/photos/PhotoCaptureModal'
import { PhotoUploadProvider } from '@/photos/PhotoUploadProvider'

function mountPhotoMode(entity) {
  document.body.innerHTML = '<div id="modal-root"></div><div id="root"></div>'
  const container = document.getElementById('root')
  const root = createRoot(container)
  act(() => {
    root.render(
      <PhotoUploadProvider getToken={async () => 'token'}>
        <PhotoCaptureModal
          open
          entityType="lead"
          entity={entity}
          getToken={async () => 'token'}
          currentUser={{ uid: 'u1', email: 'a@test.com' }}
          onClose={() => {}}
        />
      </PhotoUploadProvider>,
    )
  })
  return root
}

describe('Photo Mode library Upload', () => {
  beforeEach(() => {
    beginNativePhotoLibraryPermissionRequest.mockReset()
    resolveNativePhotoLibraryPermission.mockReset()
    listNativePhotoLibrary.mockReset()
    isNativePhotoLibraryAvailable.mockReturnValue(true)
    beginNativePhotoLibraryPermissionRequest.mockResolvedValue('granted')
    resolveNativePhotoLibraryPermission.mockResolvedValue({ ok: true, status: 'granted' })
    listNativePhotoLibrary.mockResolvedValue({
      status: 'granted',
      items: [
        { id: 'p1', thumbDataUrl: 'data:image/jpeg;base64,aaa' },
        { id: 'p2', thumbDataUrl: 'data:image/jpeg;base64,bbb' },
      ],
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('starts library permission on Upload tap then shows our grid UI', async () => {
    const root = mountPhotoMode({ id: 'lead-1', photos: [] })

    const uploadBtn = Array.from(document.querySelectorAll('.photo-add-popover-option'))
      .find((el) => el.textContent?.includes('Upload'))
    expect(uploadBtn).toBeTruthy()

    await act(async () => {
      uploadBtn.click()
    })

    expect(beginNativePhotoLibraryPermissionRequest).toHaveBeenCalled()
    expect(resolveNativePhotoLibraryPermission).toHaveBeenCalled()

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(listNativePhotoLibrary).toHaveBeenCalled()
    const overlay = document.querySelector('.photo-mode-overlay--library')
    expect(overlay).toBeTruthy()
    expect(document.querySelectorAll('.photo-mode-library-cell')).toHaveLength(2)
    // Must not auto-open a hidden file input as the primary path.
    expect(document.querySelector('input[type="file"]')?.classList.contains('hidden')).toBe(true)

    await act(async () => {
      root.unmount()
    })
  })

  it('shows our Upload shell with Browse when native library is unavailable', async () => {
    isNativePhotoLibraryAvailable.mockReturnValue(false)
    const root = mountPhotoMode({ id: 'lead-1', photos: [] })

    const uploadBtn = Array.from(document.querySelectorAll('.photo-add-popover-option'))
      .find((el) => el.textContent?.includes('Upload'))

    await act(async () => {
      uploadBtn.click()
    })

    expect(beginNativePhotoLibraryPermissionRequest).not.toHaveBeenCalled()
    expect(document.querySelector('.photo-mode-overlay--library')).toBeTruthy()
    expect(
      Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('Browse photos')),
    ).toBe(true)

    await act(async () => {
      root.unmount()
    })
  })
})
