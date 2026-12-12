/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { appCamera } = vi.hoisted(() => ({
  appCamera: {
    startPreview: vi.fn(async () => { throw new Error('UNIMPLEMENTED') }),
    stopPreview: vi.fn(async () => {}),
    capture: vi.fn(async () => ({ value: 'x' })),
    flip: vi.fn(async () => {}),
    setFlashMode: vi.fn(async () => {}),
    setZoom: vi.fn(async () => {}),
  },
}))

vi.mock('@capacitor/core', () => ({
  registerPlugin: vi.fn(() => appCamera),
}))

vi.mock('@/utils/apiBase', () => ({
  isNativeApp: vi.fn(() => false),
}))

vi.mock('@/photos/nativeCameraPermission', () => ({
  setNativeWebViewOpaque: vi.fn(async () => true),
}))

vi.mock('@capacitor-community/camera-preview', () => ({
  CameraPreview: {
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    capture: vi.fn(async () => ({ value: 'abc123base64' })),
    flip: vi.fn(async () => {}),
    setFlashMode: vi.fn(async () => {}),
  },
}))

import { isNativeApp } from '@/utils/apiBase'
import {
  __resetNativeCameraPreviewStateForTests,
  __setCameraPreviewPluginForTests,
  captureNativeStill,
  flipNativeCamera,
  isNativeCameraPreviewAvailable,
  isNativeCameraPreviewStarted,
  NATIVE_CAMERA_BODY_CLASS,
  resizeNativeCameraPreview,
  setNativeFlashMode,
  setNativeZoom,
  startNativeCameraPreview,
  stopNativeCameraPreview,
} from '@/photos/nativeCameraPreview'
import { setNativeWebViewOpaque } from '@/photos/nativeCameraPermission'

describe('nativeCameraPreview', () => {
  beforeEach(() => {
    __resetNativeCameraPreviewStateForTests()
    document.documentElement.className = ''
    document.body.className = ''
    vi.mocked(isNativeApp).mockReturnValue(false)
    appCamera.startPreview.mockReset()
    appCamera.startPreview.mockRejectedValue(new Error('UNIMPLEMENTED'))
    appCamera.stopPreview.mockReset()
    appCamera.stopPreview.mockResolvedValue(undefined)
  })

  it('reports unavailable and skips start on web', async () => {
    expect(isNativeCameraPreviewAvailable()).toBe(false)
    await expect(startNativeCameraPreview()).resolves.toBe(false)
    expect(isNativeCameraPreviewStarted()).toBe(false)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(false)
  })

  it('starts, captures a data URL, flips, sets flash, and stops on native', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      capture: vi.fn(async () => ({ value: 'abc123base64' })),
      flip: vi.fn(async () => {}),
      setFlashMode: vi.fn(async () => {}),
      setZoom: vi.fn(async () => {}),
    }
    __setCameraPreviewPluginForTests(plugin)

    await expect(startNativeCameraPreview({ position: 'rear' })).resolves.toBe(true)
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({
      position: 'rear',
      toBack: true,
      disableAudio: true,
      enableZoom: true,
      rotateWhenOrientationChanged: true,
    }))
    const startArg = plugin.start.mock.calls[0][0]
    expect(startArg.width).toBeGreaterThan(0)
    expect(startArg.height).toBeGreaterThan(0)
    expect(isNativeCameraPreviewStarted()).toBe(true)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)

    await expect(captureNativeStill({ quality: 90 })).resolves.toBe('data:image/jpeg;base64,abc123base64')
    expect(plugin.capture).toHaveBeenCalledWith({ quality: 90 })

    await expect(flipNativeCamera()).resolves.toBe(true)
    expect(plugin.flip).toHaveBeenCalled()

    await expect(setNativeFlashMode('on')).resolves.toBe(true)
    expect(plugin.setFlashMode).toHaveBeenCalledWith({ flashMode: 'on' })

    await expect(setNativeZoom(3)).resolves.toBe(true)
    expect(plugin.setZoom).toHaveBeenCalledWith({ factor: 3 })
    await expect(setNativeZoom(0.5)).resolves.toBe(false)
    expect(plugin.setZoom).toHaveBeenCalledTimes(1)

    await stopNativeCameraPreview()
    expect(plugin.stop).toHaveBeenCalled()
    expect(isNativeCameraPreviewStarted()).toBe(false)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(false)
  })

  it('times out when plugin.start never resolves', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    vi.useFakeTimers()
    const plugin = {
      start: vi.fn(() => new Promise(() => {})),
      stop: vi.fn(async () => {}),
    }
    __setCameraPreviewPluginForTests(plugin)
    const pending = startNativeCameraPreview()
    const assertion = expect(pending).rejects.toMatchObject({ code: 'camera/timeout' })
    await vi.advanceTimersByTimeAsync(20000)
    await assertion
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(false)
    vi.useRealTimers()
  })

  it('returns false for setNativeZoom when the plugin rejects', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      capture: vi.fn(async () => ({ value: 'x' })),
      flip: vi.fn(async () => {}),
      setFlashMode: vi.fn(async () => {}),
      setZoom: vi.fn(async () => { throw new Error('unsupported') }),
    }
    __setCameraPreviewPluginForTests(plugin)
    await startNativeCameraPreview()
    await expect(setNativeZoom(2)).resolves.toBe(false)
  })

  it('prefixes data URLs only when capture returns raw base64', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      capture: vi.fn(async () => ({ value: 'data:image/jpeg;base64,already' })),
      flip: vi.fn(async () => {}),
      setFlashMode: vi.fn(async () => {}),
    }
    __setCameraPreviewPluginForTests(plugin)
    await startNativeCameraPreview()
    await expect(captureNativeStill()).resolves.toBe('data:image/jpeg;base64,already')
  })

  it('does not restart the session on resizeNativeCameraPreview', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      capture: vi.fn(async () => ({ value: 'x' })),
      flip: vi.fn(async () => {}),
      setFlashMode: vi.fn(async () => {}),
    }
    __setCameraPreviewPluginForTests(plugin)
    await startNativeCameraPreview()
    await expect(resizeNativeCameraPreview()).resolves.toBe(true)
    expect(plugin.stop).not.toHaveBeenCalled()
    expect(plugin.start).toHaveBeenCalledTimes(1)
  })

  it('restores chrome immediately when native stop is deferred', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    vi.useFakeTimers()
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
    }
    __setCameraPreviewPluginForTests(plugin)
    await startNativeCameraPreview()
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)

    await stopNativeCameraPreview({ restoreChrome: true, deferNative: true })
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(false)
    expect(plugin.stop).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(0)
    expect(plugin.stop).toHaveBeenCalled()
    expect(isNativeCameraPreviewStarted()).toBe(false)
    vi.useRealTimers()
  })

  it('can stop the plugin without restoring opaque chrome', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
    }
    __setCameraPreviewPluginForTests(plugin)
    await startNativeCameraPreview()
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)
    await stopNativeCameraPreview({ restoreChrome: false })
    expect(plugin.stop).toHaveBeenCalled()
    expect(isNativeCameraPreviewStarted()).toBe(false)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)
    await stopNativeCameraPreview({ restoreChrome: true })
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(false)
  })

  it('does not adopt a community plugin whose then() throws', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    appCamera.startPreview.mockRejectedValue(new Error('UNIMPLEMENTED'))
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      then() {
        throw new Error('CameraPreview.then() is not implemented on ios')
      },
    }
    __setCameraPreviewPluginForTests(plugin)
    await expect(startNativeCameraPreview({ position: 'rear' })).resolves.toBe(true)
    expect(plugin.start).toHaveBeenCalled()
    expect(isNativeCameraPreviewStarted()).toBe(true)
  })

  it('uses the App-target preview when startPreview is available', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    appCamera.startPreview.mockResolvedValue({ camera: 'granted' })
    await expect(startNativeCameraPreview({ position: 'rear' })).resolves.toBe(true)
    expect(appCamera.startPreview).toHaveBeenCalledWith({ position: 'rear' })
    expect(isNativeCameraPreviewStarted()).toBe(true)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)
  })

  it('ignores a leftover restore so it cannot black out a newer start', async () => {
    vi.mocked(isNativeApp).mockReturnValue(true)
    let releaseRestore
    const plugin = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      restoreOpaqueWebView: vi.fn(() => new Promise((resolve) => { releaseRestore = resolve })),
    }
    __setCameraPreviewPluginForTests(plugin)

    const staleStop = stopNativeCameraPreview({ restoreChrome: true })
    await startNativeCameraPreview()
    expect(isNativeCameraPreviewStarted()).toBe(true)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)

    releaseRestore?.()
    await staleStop
    expect(isNativeCameraPreviewStarted()).toBe(true)
    expect(document.documentElement.classList.contains(NATIVE_CAMERA_BODY_CLASS)).toBe(true)
    expect(setNativeWebViewOpaque).toHaveBeenCalledWith(false)
  })
})
