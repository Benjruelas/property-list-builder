import { Capacitor, registerPlugin } from '@capacitor/core'
import { isNativeApp } from '@/utils/apiBase'

const CameraPermission = registerPlugin('CameraPermission')

function normalizePhotos(result) {
  const status = String(result?.photos || '').toLowerCase()
  if (status === 'granted' || status === 'denied' || status === 'prompt') return status
  return 'prompt'
}

/**
 * Start the iOS Photos add-only prompt. Call this synchronously from a
 * download tap so the system sheet still counts as a user gesture.
 *
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export function beginPhotoLibraryPermissionRequest() {
  if (!isNativeApp()) return Promise.resolve('unavailable')
  return CameraPermission.requestPhotos()
    .then((result) => normalizePhotos(result))
    .catch(() => 'prompt')
}

/**
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export async function checkPhotoLibraryAddAccess() {
  if (!isNativeApp()) return 'unavailable'
  try {
    return normalizePhotos(await CameraPermission.checkPhotos())
  } catch {
    return 'prompt'
  }
}

/**
 * Request add-only Photos access when status is still undetermined.
 * Does not open Settings.
 *
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unavailable'>}
 */
export async function ensurePhotoLibraryAddAccess() {
  if (!isNativeApp()) return 'unavailable'
  const current = await checkPhotoLibraryAddAccess()
  if (current === 'granted' || current === 'denied') return current
  return beginPhotoLibraryPermissionRequest()
}

/**
 * Ask for add-only access (if needed) and save the image on iOS.
 * @param {string} dataUrl
 * @param {string} [fileName]
 * @returns {Promise<{ ok: true } | { ok: false, status: string }>}
 */
export async function savePhotoToAppLibrary(dataUrl, fileName) {
  if (!isNativeApp() || Capacitor.getPlatform() !== 'ios') {
    return { ok: false, status: 'unavailable' }
  }
  const result = await CameraPermission.savePhoto({ data: dataUrl, fileName: fileName || 'photo' })
  if (result?.saved) return { ok: true, status: 'granted' }
  return { ok: false, status: normalizePhotos(result) }
}
