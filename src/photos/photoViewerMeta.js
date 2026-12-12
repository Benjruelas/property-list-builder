const CAPTION_MAX_LENGTH = 2000

export function formatPhotoCapturedAt(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const day = date.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  })
  const time = date
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s+/g, '')
    .replace(/am$/i, 'AM')
    .replace(/pm$/i, 'PM')
  return `${day} • ${time}`
}

export function initialsFromName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) {
    const token = parts[0]
    if (token.length >= 2) return token.slice(0, 2).toUpperCase()
    return token[0].toUpperCase()
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function photoAuthorName(photo, fallback = '') {
  const fromPhoto = String(photo?.capturedByName || '').trim()
  if (fromPhoto) return fromPhoto
  const fromFallback = String(fallback || '').trim()
  return fromFallback || 'Unknown'
}

export function photoCaptionText(photo) {
  return String(photo?.caption || photo?.note || '')
}

export function sanitizePhotoCaption(value) {
  return String(value ?? '').slice(0, CAPTION_MAX_LENGTH)
}

export function photoViewerTitle(name) {
  return String(name || '').replace(/\s+/g, ' ').trim() || 'Photo'
}
