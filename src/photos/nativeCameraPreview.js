/**
 * Capacitor Camera Preview wrapper for native still capture.
 * On web this module reports unavailable so callers fall back to getUserMedia.
 */

import { registerPlugin } from '@capacitor/core'
import { isNativeApp } from '@/utils/apiBase'
import { setNativeWebViewOpaque } from '@/photos/nativeCameraPermission'
import { setNativeStatusBarHidden } from '@/utils/nativeShell'

const AppCamera = registerPlugin('CameraPermission')

export const NATIVE_CAMERA_BODY_CLASS = 'photo-native-camera-active'

let CameraPreview = null
let started = false
let usedAppCamera = false
let activeFacing = 'rear'
/** Bumps on every start so a leftover stop/restore cannot black out a new feed. */
let sessionGen = 0

/**
 * Load the community preview plugin. Never return the plugin from this async
 * function: the iOS proxy implements then() by throwing, and an async return
 * adopts that thenable ("CameraPreview.then() is not implemented on ios").
 * Callers use the module-level CameraPreview ref after this resolves.
 */
async function ensureCommunityPreview() {
  if (CameraPreview) return true
  if (!isNativeApp()) return false
  try {
    const mod = await import('@capacitor-community/camera-preview')
    CameraPreview = mod?.CameraPreview || null
    return Boolean(CameraPreview)
  } catch {
    return false
  }
}

export function isNativeCameraPreviewAvailable() {
  return isNativeApp()
}

export function setNativeCameraHolePunch(active) {
  setNativeCameraChromeActive(active)
}

function setNativeCameraChromeActive(active) {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle(NATIVE_CAMERA_BODY_CLASS, !!active)
  document.body?.classList.toggle(NATIVE_CAMERA_BODY_CLASS, !!active)
  if (active) {
    document.documentElement.style.colorScheme = 'normal'
    document.documentElement.style.background = 'transparent'
    if (document.body) {
      document.body.style.colorScheme = 'normal'
      document.body.style.background = 'transparent'
    }
  } else {
    document.documentElement.style.colorScheme = ''
    document.documentElement.style.background = ''
    if (document.body) {
      document.body.style.colorScheme = ''
      document.body.style.background = ''
    }
  }
  // index.html sets isolation:isolate inline on #modal-root — that forces an
  // opaque WKWebView compositing layer. Toggle it in JS so hole-punch works
  // even if stylesheet order races.
  const modalRoot = document.getElementById('modal-root')
  if (modalRoot) {
    if (active) {
      if (modalRoot.dataset.prevIsolation === undefined) {
        modalRoot.dataset.prevIsolation = modalRoot.style.isolation || 'isolate'
      }
      modalRoot.style.isolation = 'auto'
      modalRoot.style.background = 'transparent'
    } else if (modalRoot.dataset.prevIsolation !== undefined) {
      modalRoot.style.isolation = modalRoot.dataset.prevIsolation || 'isolate'
      delete modalRoot.dataset.prevIsolation
    }
  }
  void setNativeWebViewOpaque(!active)
}

const START_TIMEOUT_MS = 20000

function withTimeout(promise, ms, code = 'camera/timeout') {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      const err = new Error('Camera start timed out.')
      err.code = code
      reject(err)
    }, ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        window.clearTimeout(timer)
        reject(err)
      },
    )
  })
}

/** Full-window size at start; iOS patch keeps the layer matched through rotate. */
export function previewCoverSize() {
  const w = Math.round(window.innerWidth || window.screen?.width || 1)
  const h = Math.round(window.innerHeight || window.screen?.height || 1)
  return { width: Math.max(w, 1), height: Math.max(h, 1) }
}

function toDataUrl(base64) {
  if (!base64) return null
  if (typeof base64 === 'string' && base64.startsWith('data:')) return base64
  return `data:image/jpeg;base64,${base64}`
}

/**
 * Start native camera preview behind the WebView.
 * @param {{ position?: 'rear' | 'front', enableHighResolution?: boolean }} [opts]
 * @returns {Promise<boolean>} true if native preview started
 */
export async function startNativeCameraPreview(opts = {}) {
  const gen = ++sessionGen
  if (!isNativeApp()) return false
  if (gen !== sessionGen) return false

  const position = opts.position === 'front' ? 'front' : 'rear'
  const { width, height } = previewCoverSize()

  if (started) {
    try {
      if (usedAppCamera) await AppCamera.stopPreview({ restoreOpaque: false })
      else {
        await ensureCommunityPreview()
        if (CameraPreview) await CameraPreview.stop()
      }
    } catch {
      /* already stopped */
    }
    if (gen !== sessionGen) return false
    started = false
    usedAppCamera = false
  }

  setNativeCameraChromeActive(true)
  void setNativeStatusBarHidden(true)

  try {
    await withTimeout(AppCamera.startPreview({ position }), START_TIMEOUT_MS)
    if (gen !== sessionGen) {
      try { await AppCamera.stopPreview({ restoreOpaque: false }) } catch { /* superseded */ }
      return false
    }
    started = true
    usedAppCamera = true
    activeFacing = position
    void setNativeWebViewOpaque(false)
    window.setTimeout(() => {
      if (gen === sessionGen && started) void setNativeWebViewOpaque(false)
    }, 50)
    return true
  } catch {
    usedAppCamera = false
    /* Older binary — fall through to community CameraPreview. */
  }

  await ensureCommunityPreview()
  const plugin = CameraPreview
  if (!plugin) {
    if (gen === sessionGen) {
      setNativeCameraChromeActive(false)
      void setNativeStatusBarHidden(false)
    }
    return false
  }

  try {
    await withTimeout(
      plugin.start({
        position,
        toBack: true,
        disableAudio: true,
        enableHighResolution: opts.enableHighResolution !== false,
        enableZoom: true,
        // Patched iOS plugin: fill container bounds + defer videoOrientation so
        // rotation only reflows chrome without black letterboxing / session reset.
        rotateWhenOrientationChanged: true,
        lockAndroidOrientation: false,
        x: 0,
        y: 0,
        width,
        height,
      }),
      START_TIMEOUT_MS,
    )
    if (gen !== sessionGen) {
      try { await plugin.stop() } catch { /* superseded */ }
      return false
    }
    started = true
    usedAppCamera = false
    activeFacing = position
    void setNativeWebViewOpaque(false)
    window.setTimeout(() => {
      if (gen === sessionGen && started) void setNativeWebViewOpaque(false)
    }, 50)
    return true
  } catch (err) {
    if (gen === sessionGen) {
      setNativeCameraChromeActive(false)
      void setNativeStatusBarHidden(false)
      started = false
    }
    // Best-effort stop if native started but the bridge never resolved.
    if (gen === sessionGen) {
      try {
        await plugin.stop()
      } catch {
        /* ignore */
      }
    }
    throw err
  }
}

/**
 * Stop native preview and restore opaque WebView chrome.
 * @param {{ restoreChrome?: boolean, deferNative?: boolean }} [opts]
 *   restoreChrome:false when immediately restarting so the map does not flash.
 *   deferNative:true restores chrome now and tears the session down after paint
 *   so Done can show the map without waiting on AVCapture stopRunning.
 */
export async function stopNativeCameraPreview(opts = {}) {
  const restoreChrome = opts.restoreChrome !== false
  const deferNative = !!opts.deferNative
  const genAtCall = sessionGen

  const stillCurrent = () => genAtCall === sessionGen

  if (restoreChrome && stillCurrent()) {
    setNativeCameraChromeActive(false)
    void setNativeStatusBarHidden(false)
  }

  const runNativeStop = async () => {
    await ensureCommunityPreview()
    const plugin = CameraPreview

    // Never call native stop/restore after a newer start owns the session —
    // plugin.stop() always paints the WebView black and will kill a live feed.
    if (usedAppCamera && stillCurrent()) {
      try {
        await withTimeout(
          AppCamera.stopPreview({ restoreOpaque: restoreChrome }),
          5000,
          'camera/stop-timeout',
        )
      } catch {
        /* ignore */
      }
      if (stillCurrent()) {
        usedAppCamera = false
        started = false
      }
      return
    }

    if (plugin && stillCurrent()) {
      try {
        if (started) {
          await withTimeout(plugin.stop(), 5000, 'camera/stop-timeout')
        } else if (restoreChrome && typeof plugin.restoreOpaqueWebView === 'function') {
          await withTimeout(plugin.restoreOpaqueWebView(), 3000, 'camera/restore-timeout')
        } else if (restoreChrome) {
          await withTimeout(plugin.stop(), 5000, 'camera/stop-timeout')
        }
      } catch {
        /* ignore stop races / hangs */
        if (restoreChrome && stillCurrent() && typeof plugin.restoreOpaqueWebView === 'function') {
          try {
            await plugin.restoreOpaqueWebView()
          } catch {
            /* ignore */
          }
        }
      }
    }
    if (stillCurrent()) started = false
  }

  if (deferNative) {
    window.setTimeout(() => { void runNativeStop() }, 0)
    return
  }
  await runNativeStop()
}

export function isNativeCameraPreviewStarted() {
  return started
}

export function getNativeCameraFacing() {
  return activeFacing
}

/**
 * Capture a still via AVCapturePhotoOutput / CameraX (system shutter on iOS).
 * @param {{ quality?: number }} [opts]
 * @returns {Promise<string|null>} JPEG data URL
 */
export async function captureNativeStill(opts = {}) {
  if (!started) return null
  const quality = Number.isFinite(opts.quality) ? opts.quality : 92
  if (usedAppCamera) {
    const result = await AppCamera.capture({ quality })
    return toDataUrl(result?.value)
  }
  await ensureCommunityPreview()
  if (!CameraPreview) return null
  const result = await CameraPreview.capture({ quality })
  return toDataUrl(result?.value)
}

export async function flipNativeCamera() {
  if (!started) return false
  if (usedAppCamera) {
    await AppCamera.flip()
    activeFacing = activeFacing === 'rear' ? 'front' : 'rear'
    return true
  }
  await ensureCommunityPreview()
  if (!CameraPreview) return false
  await CameraPreview.flip()
  activeFacing = activeFacing === 'rear' ? 'front' : 'rear'
  return true
}

/**
 * @param {'off' | 'on' | 'auto' | 'torch'} mode
 */
export async function setNativeFlashMode(mode) {
  if (!started) return false
  try {
    if (usedAppCamera) {
      await AppCamera.setFlashMode({ flashMode: mode })
      return true
    }
    await ensureCommunityPreview()
    if (!CameraPreview) return false
    await CameraPreview.setFlashMode({ flashMode: mode })
    return true
  } catch {
    return false
  }
}

/**
 * Set optical/digital zoom factor (iOS patched setZoom; Android may no-op).
 * @param {number} factor
 */
export async function setNativeZoom(factor) {
  if (!started) return false
  const value = Number(factor)
  if (!Number.isFinite(value) || value < 1) return false
  try {
    if (usedAppCamera) {
      await AppCamera.setZoom({ factor: value })
      return true
    }
    await ensureCommunityPreview()
    if (!CameraPreview) return false
    await CameraPreview.setZoom({ factor: value })
    return true
  } catch {
    return false
  }
}

/**
 * No-op: never restart the JS session on rotate (causes black gaps).
 */
export async function resizeNativeCameraPreview() {
  return started
}

/** Test helpers */
export function __resetNativeCameraPreviewStateForTests() {
  started = false
  usedAppCamera = false
  activeFacing = 'rear'
  CameraPreview = null
  sessionGen = 0
  setNativeCameraChromeActive(false)
}

export function __getNativeCameraSessionGenForTests() {
  return sessionGen
}

export function __setCameraPreviewPluginForTests(plugin) {
  CameraPreview = plugin
}
