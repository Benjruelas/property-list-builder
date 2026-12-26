/**
 * Native camera permission helpers.
 *
 * Prefer the App-target CameraPermission plugin (compiled into the iOS binary).
 * Fall back to camera-preview helpers only if that plugin is missing.
 *
 * iOS only shows the system camera sheet while status is "not determined", and
 * the request must start in the same user-gesture turn as the tap (before awaits).
 */

import { registerPlugin } from '@capacitor/core'
import { isNativeApp } from '@/utils/apiBase'
import { photoLog, photoLogWarn } from './photoDebug'

const STORAGE_KEY = 'knockscout.cameraPermissionEpoch'
/** Bump when we need every install to re-enter the request path. */
export const CAMERA_PERMISSION_EPOCH = 4

const CameraPermission = registerPlugin('CameraPermission')

let CameraPreview = null

async function loadPreviewPlugin() {
  if (CameraPreview) return CameraPreview
  if (!isNativeApp()) return null
  try {
    const mod = await import('@capacitor-community/camera-preview')
    CameraPreview = mod.CameraPreview
    return CameraPreview
  } catch {
    return null
  }
}

function readEpoch() {
  try {
    return Number(window.localStorage.getItem(STORAGE_KEY) || 0) || 0
  } catch {
    return 0
  }
}

function writeEpoch(epoch) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(epoch))
  } catch {
    /* private mode */
  }
}

function normalizeStatus(result) {
  const status = String(result?.camera || '').toLowerCase()
  if (status === 'granted' || status === 'denied' || status === 'prompt') return status
  return 'prompt'
}

/**
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export async function checkNativeCameraPermission() {
  if (!isNativeApp()) return 'unavailable'
  try {
    const result = await CameraPermission.check()
    photoLog('capture.camera', 'CameraPermission.check', {
      status: result?.camera,
      hasUsageDescription: result?.hasUsageDescription,
    })
    if (result?.hasUsageDescription === false) {
      photoLogWarn('capture.camera', 'NSCameraUsageDescription missing from built Info.plist')
    }
    return normalizeStatus(result)
  } catch (err) {
    photoLogWarn('capture.camera', 'CameraPermission.check failed — trying preview plugin', {
      message: String(err?.message || err),
    })
  }
  const preview = await loadPreviewPlugin()
  if (!preview?.getCameraAuthStatus) return 'prompt'
  try {
    return normalizeStatus(await preview.getCameraAuthStatus())
  } catch (err) {
    photoLogWarn('capture.camera', 'getCameraAuthStatus failed', {
      message: String(err?.message || err),
    })
    return 'prompt'
  }
}

/**
 * Start the native permission request. Call this synchronously from a click
 * handler (do not await anything before calling this) so iOS still treats it
 * as a user gesture.
 *
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export function beginNativeCameraPermissionRequest() {
  if (!isNativeApp()) return Promise.resolve('unavailable')
  // Fire the App-target plugin immediately in this turn.
  const primary = CameraPermission.request()
    .then((result) => {
      photoLog('capture.camera', 'CameraPermission.request result', {
        status: result?.camera,
        hasUsageDescription: result?.hasUsageDescription,
      })
      if (result?.hasUsageDescription === false) {
        photoLogWarn('capture.camera', 'NSCameraUsageDescription missing — system sheet will not appear')
      }
      const status = normalizeStatus(result)
      writeEpoch(CAMERA_PERMISSION_EPOCH)
      return status
    })
    .catch(async (err) => {
      photoLogWarn('capture.camera', 'CameraPermission.request failed — trying preview plugin', {
        message: String(err?.message || err),
      })
      const preview = await loadPreviewPlugin()
      if (!preview?.requestCameraAccess) return 'denied'
      try {
        const status = normalizeStatus(await preview.requestCameraAccess())
        writeEpoch(CAMERA_PERMISSION_EPOCH)
        return status
      } catch (previewErr) {
        photoLogWarn('capture.camera', 'requestCameraAccess failed', {
          message: String(previewErr?.message || previewErr),
        })
        return 'denied'
      }
    })
  return primary
}

/** Clear or restore the native WKWebView backing (toBack preview needs this). */
export async function setNativeWebViewOpaque(opaque) {
  if (!isNativeApp()) return false
  try {
    await CameraPermission.setWebViewOpaque({ opaque: !!opaque })
    return true
  } catch {
    /* plugin missing in older binaries */
  }
  const preview = await loadPreviewPlugin()
  if (!opaque) return false
  if (typeof preview?.restoreOpaqueWebView === 'function') {
    try {
      await preview.restoreOpaqueWebView()
      return true
    } catch {
      return false
    }
  }
  return false
}

export async function openNativeAppSettings() {
  if (!isNativeApp()) return false
  try {
    await CameraPermission.openSettings()
    return true
  } catch {
    /* fall through */
  }
  const preview = await loadPreviewPlugin()
  if (!preview?.openAppSettings) return false
  try {
    await preview.openAppSettings()
    return true
  } catch {
    return false
  }
}

/**
 * Resolve a permission promise (from beginNativeCameraPermissionRequest) or
 * request now. Opens Settings when denied.
 *
 * @param {Promise<string>|null} [pendingRequest]
 * @returns {Promise<{ ok: boolean, status: string, openedSettings?: boolean }>}
 */
export async function resolveNativeCameraPermission(pendingRequest = null) {
  if (!isNativeApp()) {
    return { ok: true, status: 'unavailable' }
  }

  let status = pendingRequest
    ? await pendingRequest
    : await beginNativeCameraPermissionRequest()

  if (status === 'prompt' || status === 'unavailable') {
    const checked = await checkNativeCameraPermission()
    if (checked === 'granted') status = 'granted'
    else if (checked === 'denied') status = 'denied'
  }

  writeEpoch(Math.max(readEpoch(), CAMERA_PERMISSION_EPOCH))

  if (status === 'granted') {
    return { ok: true, status }
  }

  if (status === 'denied') {
    const openedSettings = await openNativeAppSettings()
    return { ok: false, status, openedSettings }
  }

  return { ok: true, status: status || 'prompt' }
}

/** @deprecated Use beginNativeCameraPermissionRequest + resolveNativeCameraPermission */
export async function ensureNativeCameraPermissionEpoch() {
  return resolveNativeCameraPermission(beginNativeCameraPermissionRequest())
}

export async function requestNativeCameraPermission() {
  return beginNativeCameraPermissionRequest()
}
