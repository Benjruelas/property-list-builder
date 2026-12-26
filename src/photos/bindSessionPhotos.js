/**
 * Attach in-flight job photoIds and completed lead/deal photos to
 * photo-mode session items so the viewer can enable edit/delete/download
 * without closing photo mode.
 */
export function bindSessionItemsToPhotos(sessionItems = [], photos = [], jobs = [], opts = {}) {
  const knownPhotoIds = opts.knownPhotoIds instanceof Set
    ? opts.knownPhotoIds
    : new Set(opts.knownPhotoIds || [])
  const claimed = new Set()

  const withIds = sessionItems.map((item) => {
    const job = jobs.find((j) => j.jobId === item.jobId)
    const photoId = item.photoId || job?.photoId || null
    if (photoId) claimed.add(photoId)
    return photoId === item.photoId ? item : { ...item, photoId }
  })

  const unused = (photos || []).filter((p) => (
    p?.id && p.key && !claimed.has(p.id) && !knownPhotoIds.has(p.id)
  ))
  unused.sort((a, b) => {
    const tb = new Date(b.capturedAt || b.createdAt || 0).getTime()
    const ta = new Date(a.capturedAt || a.createdAt || 0).getTime()
    return tb - ta
  })

  let nextUnused = 0
  return withIds.map((item) => {
    if (item.photoId) {
      const uploaded = (photos || []).find((p) => p.id === item.photoId) || null
      return uploaded === item.uploadedPhoto ? item : { ...item, uploadedPhoto: uploaded }
    }
    const fallback = unused[nextUnused]
    if (!fallback) return item.uploadedPhoto ? { ...item, uploadedPhoto: null } : item
    nextUnused += 1
    claimed.add(fallback.id)
    return { ...item, photoId: fallback.id, uploadedPhoto: fallback }
  })
}

export function sessionPhotoFromItem(item, author = '') {
  const uploaded = item?.uploadedPhoto
  if (uploaded?.key) {
    return {
      ...uploaded,
      capturedByName: uploaded.capturedByName || author,
      capturedAt: uploaded.capturedAt || uploaded.createdAt || item.createdAt,
    }
  }
  return {
    id: item?.photoId || item?.jobId,
    capturedByName: author,
    capturedAt: item?.createdAt,
  }
}
