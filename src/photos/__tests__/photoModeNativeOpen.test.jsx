/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

const { beginNativeCameraPermissionRequest, resolveNativeCameraPermission, startNativeCameraPreview } = vi.hoisted(() => ({
  beginNativeCameraPermissionRequest: vi.fn(() => Promise.resolve('granted')),
  resolveNativeCameraPermission: vi.fn(async () => ({ ok: true, status: 'granted' })),
  startNativeCameraPreview: vi.fn(async () => true),
}))

vi.mock('@/utils/apiBase', () => ({
  isNativeApp: vi.fn(() => true),
  resolveApiUrl: (path) => path,
}))

vi.mock('@/photos/nativeCameraPermission', () => ({
  CAMERA_PERMISSION_EPOCH: 4,
  checkNativeCameraPermission: vi.fn(async () => 'granted'),
  beginNativeCameraPermissionRequest,
  resolveNativeCameraPermission,
  setNativeWebViewOpaque: vi.fn(async () => true),
  openNativeAppSettings: vi.fn(async () => false),
}))

vi.mock('@/photos/nativeCameraPreview', () => ({
  NATIVE_CAMERA_BODY_CLASS: 'photo-native-camera-active',
  isNativeCameraPreviewAvailable: () => true,
  startNativeCameraPreview,
  stopNativeCameraPreview: vi.fn(async () => {}),
  captureNativeStill: vi.fn(async () => null),
  flipNativeCamera: vi.fn(async () => true),
  setNativeFlashMode: vi.fn(async () => true),
  setNativeZoom: vi.fn(async () => true),
  setNativeCameraHolePunch: vi.fn(),
}))

vi.mock('@/photos/photoDebug', () => ({
  photoLog: vi.fn(),
  photoLogWarn: vi.fn(),
  photoLogError: vi.fn(),
  photoLogCameraEnvironment: vi.fn(),
}))

import { PhotoCaptureModal } from '@/photos/PhotoCaptureModal'
import { PhotoUploadProvider } from '@/photos/PhotoUploadProvider'

function mountPhotoMode(entity, extraProps = {}) {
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
          autoOpenCamera
          {...extraProps}
        />
      </PhotoUploadProvider>,
    )
  })
  return root
}

describe('Photo Mode native open', () => {
  beforeEach(() => {
    beginNativeCameraPermissionRequest.mockReset()
    resolveNativeCameraPermission.mockReset()
    startNativeCameraPreview.mockReset()
    beginNativeCameraPermissionRequest.mockResolvedValue('granted')
    resolveNativeCameraPermission.mockResolvedValue({ ok: true, status: 'granted' })
    startNativeCameraPreview.mockResolvedValue(true)
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('starts the live feed when camera is already allowed', async () => {
    mountPhotoMode({ id: 'lead_1', photos: [] })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(startNativeCameraPreview).toHaveBeenCalled()
    expect(document.body.textContent).not.toMatch(/Allow Camera Access/)
  })

  it('keeps the feed running when a draft lead gets an id', async () => {
    const root = mountPhotoMode({ photos: [], address: '1 Main' })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(startNativeCameraPreview).toHaveBeenCalledTimes(1)

    act(() => {
      root.render(
        <PhotoUploadProvider getToken={async () => 'token'}>
          <PhotoCaptureModal
            open
            entityType="lead"
            entity={{ id: 'lead_created', photos: [], address: '1 Main' }}
            getToken={async () => 'token'}
            currentUser={{ uid: 'u1', email: 'a@test.com' }}
            onClose={() => {}}
            autoOpenCamera
          />
        </PhotoUploadProvider>,
      )
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.body.textContent).not.toMatch(/Allow Camera Access/)
    expect(startNativeCameraPreview).toHaveBeenCalledTimes(1)
  })

  it('closes photo mode immediately when Done is clicked', async () => {
    const onClose = vi.fn()
    mountPhotoMode({ id: 'lead_1', photos: [] }, { onClose })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const done = [...document.querySelectorAll('button')].find((btn) => btn.textContent === 'Done')
    expect(done).toBeTruthy()
    act(() => {
      done.click()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.photo-mode-overlay')).toBeNull()
    expect(document.querySelector('.photo-mode-done-btn')).toBeNull()
  })

  it('closes to the map on Back instead of showing Upload/Camera', async () => {
    const onClose = vi.fn()
    mountPhotoMode({ id: 'lead_1', photos: [] }, { onClose })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector('.photo-add-popover')).toBeNull()
    const back = document.querySelector('.photo-mode-icon-btn[aria-label="Back"]')
    expect(back).toBeTruthy()
    act(() => {
      back.click()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.photo-add-popover')).toBeNull()
    expect(document.querySelector('.photo-mode-overlay')).toBeNull()
  })

  it('requests the system camera prompt without an Allow button', async () => {
    mountPhotoMode({ id: 'lead_1', photos: [] }, {
      cameraPermissionPromise: Promise.resolve('prompt'),
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.body.textContent).not.toMatch(/Allow Camera Access/)
    expect(resolveNativeCameraPermission).toHaveBeenCalled()
    expect(document.querySelector('.photo-mode-overlay--camera')).not.toBeNull()
  })
})
