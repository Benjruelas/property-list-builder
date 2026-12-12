export function isBlobLike(value) {
  if (value == null || typeof value !== 'object') return false
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true
  return typeof value.size === 'number'
    && typeof value.arrayBuffer === 'function'
    && (typeof value.type === 'string' || value.type == null)
}

export function isPreviewUrl(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed.startsWith('data:') || trimmed.startsWith('blob:')
}

/** Turn loadBlob() output into { blob } or { url } for the photo viewer. */
export function normalizePreviewLoadResult(result) {
  if (result == null) return null
  if (isPreviewUrl(result)) return { url: result.trim() }
  if (isBlobLike(result)) return { blob: result }
  if (typeof result === 'object') {
    if (isBlobLike(result.full)) return { blob: result.full }
    if (isBlobLike(result.thumb)) return { blob: result.thumb }
    if (isPreviewUrl(result.full)) return { url: result.full.trim() }
    if (isPreviewUrl(result.thumb)) return { url: result.thumb.trim() }
    if (isPreviewUrl(result.previewUrl)) return { url: result.previewUrl.trim() }
  }
  return null
}
