/**
 * Native photo library read helpers for the in-app Upload picker.
 * Uses the App-target CameraPermission plugin (iOS).
 */

import { Capacitor, registerPlugin } from '@capacitor/core'
import { isNativeApp } from '@/utils/apiBase'
import { photoLog, photoLogWarn } from './photoDebug'

const CameraPermission = registerPlugin('CameraPermission')

function normalizePhotos(result) {
  const status = String(result?.photos || '').toLowerCase()
  if (status === 'granted' || status === 'denied' || status === 'prompt') return status
  return 'prompt'
}

/** True when the App-target library read APIs can run (iOS native). */
export function isNativePhotoLibraryAvailable() {
  return isNativeApp() && Capacitor.getPlatform() === 'ios'
}

/**
 * Start the Photos read/write permission sheet. Call synchronously from a
 * tap so iOS still treats it as a user gesture.
 *
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export function beginNativePhotoLibraryPermissionRequest() {
  if (!isNativePhotoLibraryAvailable()) return Promise.resolve('unavailable')
  return CameraPermission.requestLibrary()
    .then((result) => {
      photoLog('capture.library', 'CameraPermission.requestLibrary', {
        status: result?.photos,
        hasUsageDescription: result?.hasUsageDescription,
      })
      return normalizePhotos(result)
    })
    .catch((err) => {
      photoLogWarn('capture.library', 'requestLibrary failed', {
        message: String(err?.message || err),
      })
      return 'prompt'
    })
}

/**
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export async function checkNativePhotoLibraryPermission() {
  if (!isNativePhotoLibraryAvailable()) return 'unavailable'
  try {
    return normalizePhotos(await CameraPermission.checkLibrary())
  } catch (err) {
    photoLogWarn('capture.library', 'checkLibrary failed', {
      message: String(err?.message || err),
    })
    return 'prompt'
  }
}

/**
 * Resolve a pending requestLibrary promise (or request now). Opens Settings when denied.
 *
 * @param {Promise<string>|null} [pendingRequest]
 * @returns {Promise<{ ok: boolean, status: string, openedSettings?: boolean }>}
 */
export async function resolveNativePhotoLibraryPermission(pendingRequest = null) {
  if (!isNativePhotoLibraryAvailable()) {
    return { ok: true, status: 'unavailable' }
  }

  let status = pendingRequest
    ? await pendingRequest
    : await beginNativePhotoLibraryPermissionRequest()

  if (status === 'prompt' || status === 'unavailable') {
    const checked = await checkNativePhotoLibraryPermission()
    if (checked === 'granted') status = 'granted'
    else if (checked === 'denied') status = 'denied'
  }

  if (status === 'granted') {
    return { ok: true, status }
  }

  if (status === 'denied') {
    try {
      await CameraPermission.openSettings()
      return { ok: false, status, openedSettings: true }
    } catch {
      return { ok: false, status, openedSettings: false }
    }
  }

  return { ok: true, status: status || 'prompt' }
}

/**
 * @param {{ limit?: number }} [opts]
 * @returns {Promise<{ status: string, items: Array<{ id: string, thumbDataUrl: string, width?: number, height?: number }> }>}
 */
export async function listNativePhotoLibrary(opts = {}) {
  if (!isNativePhotoLibraryAvailable()) {
    return { status: 'unavailable', items: [] }
  }
  try {
    const result = await CameraPermission.listLibrary({ limit: opts.limit ?? 80 })
    const items = Array.isArray(result?.items)
      ? result.items.filter((item) => item?.id && item?.thumbDataUrl)
      : []
    return { status: normalizePhotos(result), items }
  } catch (err) {
    photoLogWarn('capture.library', 'listLibrary failed', {
      message: String(err?.message || err),
    })
    return { status: 'denied', items: [] }
  }
}

/**
 * @param {string} assetId
 * @param {{ quality?: number }} [opts]
 * @returns {Promise<string|null>} data URL
 */
export async function loadNativePhotoLibraryAsset(assetId, opts = {}) {
  if (!isNativePhotoLibraryAvailable() || !assetId) return null
  try {
    const result = await CameraPermission.loadLibraryAsset({
      id: assetId,
      quality: opts.quality ?? 0.9,
    })
    const dataUrl = result?.dataUrl
    return typeof dataUrl === 'string' && dataUrl.startsWith('data:') ? dataUrl : null
  } catch (err) {
    photoLogWarn('capture.library', 'loadLibraryAsset failed', {
      message: String(err?.message || err),
      assetId,
    })
    return null
  }
}
