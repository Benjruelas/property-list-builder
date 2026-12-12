import { Capacitor } from '@capacitor/core'
import { blobToBase64 } from '@/utils/imageCompress'
import { ensureImageFileName } from '@/utils/filePreview'
import { Media } from '@capacitor-community/media'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { savePhotoToAppLibrary } from '@/utils/nativePhotoLibraryPermission'

export class SavePhotoNativeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SavePhotoNativeError'
    this.code = code
  }
}

/**
 * Save an image blob to the device Photos / Gallery (Capacitor native only).
 */
export async function savePhotoToNativeGallery(blob, fileName) {
  if (!(blob instanceof Blob)) {
    throw new SavePhotoNativeError('save_failed', 'Invalid image data')
  }

  const mime = blob.type || 'image/jpeg'
  const name = ensureImageFileName(fileName, mime)
  const dataUrl = await blobToBase64(blob)

  if (Capacitor.getPlatform() === 'ios') {
    try {
      const result = await savePhotoToAppLibrary(dataUrl, name)
      if (result.ok) return { ok: true }
      if (result.status === 'denied') {
        throw new SavePhotoNativeError('permission_denied', 'Photos access is needed to save images')
      }
      throw new SavePhotoNativeError('save_failed', 'Could not save to Photos')
    } catch (e) {
      if (e instanceof SavePhotoNativeError) throw e
      const msg = String(e?.message || 'Could not save to Photos')
      if (/denied|permission|access/i.test(msg)) {
        throw new SavePhotoNativeError('permission_denied', 'Photos access is needed to save images')
      }
      throw new SavePhotoNativeError('save_failed', msg)
    }
  }

  try {
    await Media.savePhoto({ path: dataUrl, fileName: name.replace(/\.[^.]+$/, '') })
    return { ok: true }
  } catch (firstErr) {
    try {
      const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '')
      const written = await Filesystem.writeFile({
        path: name,
        data: base64,
        directory: Directory.Cache,
      })
      await Media.savePhoto({ path: written.uri, fileName: name.replace(/\.[^.]+$/, '') })
      await Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => {})
      return { ok: true }
    } catch (secondErr) {
      const code = secondErr?.code || firstErr?.code
      const msg = String(secondErr?.message || firstErr?.message || 'Could not save to Photos')
      if (code === 'accessDenied' || /denied|permission|access/i.test(msg)) {
        throw new SavePhotoNativeError('permission_denied', 'Photos access is needed to save images')
      }
      throw new SavePhotoNativeError('save_failed', msg)
    }
  }
}
