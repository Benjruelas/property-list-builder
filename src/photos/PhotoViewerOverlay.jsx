import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronRight,
  Download,
  Info,
  Loader2,
  MessageCircle,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import { Button } from '../components/ui/button'
import { showToast } from '../components/ui/toast'
import {
  createPreviewSource,
  getFilePreviewPortalContainer,
  isMobileDevice,
  isNativeApp,
  saveBlobToDevice,
} from '@/utils/filePreview'
import {
  formatPhotoCapturedAt,
  initialsFromName,
  photoAuthorName,
  photoCaptionText,
  photoViewerTitle,
  sanitizePhotoCaption,
} from './photoViewerMeta'
import { normalizePreviewLoadResult } from './previewLoadResult'
import { beginPhotoLibraryPermissionRequest } from '@/utils/nativePhotoLibraryPermission'

const SWIPE_THRESHOLD_PX = 48
const PREFETCH_RADIUS = 2

function itemCacheKey(item, index) {
  const base = item?.id != null && item.id !== '' ? String(item.id) : `idx:${index}`
  const version = item?.photo?.annotatedKey || item?.photo?.key || item?.cacheVersion || ''
  return version ? `${base}:${version}` : base
}

export function PhotoViewerOverlay({
  open,
  onClose,
  items = [],
  initialIndex = 0,
  readOnly = false,
  authorFallback = '',
  onAnnotate,
  onDelete,
  onCaptionSave,
}) {
  const [index, setIndex] = useState(initialIndex)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [blob, setBlob] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [captionDraft, setCaptionDraft] = useState('')
  const [captionEditing, setCaptionEditing] = useState(false)
  const revokeRef = useRef(null)
  const itemCacheRef = useRef(new Map())
  const swipeRef = useRef({ x: 0, y: 0, active: false, pinched: false })
  const captionRef = useRef(null)
  const captionDraftRef = useRef('')
  const savedCaptionRef = useRef('')

  const item = items[index]
  const photo = item?.photo
  const hasGallery = items.length > 1
  const author = photoAuthorName(photo, authorFallback)
  const capturedLabel = formatPhotoCapturedAt(photo?.capturedAt || photo?.createdAt)
  const title = photoViewerTitle(item?.name)

  const cleanup = useCallback(() => {
    if (revokeRef.current) {
      revokeRef.current()
      revokeRef.current = null
    }
    setPreviewUrl(null)
    setBlob(null)
    setError(null)
  }, [])

  const applyCachedEntry = useCallback((entry) => {
    if (revokeRef.current) {
      revokeRef.current()
      revokeRef.current = null
    }
    if (entry.dataUrl) {
      setBlob(null)
      setPreviewUrl(entry.dataUrl)
      return
    }
    const { url, revoke } = createPreviewSource(entry.blob)
    setBlob(entry.blob)
    setPreviewUrl(url)
    revokeRef.current = revoke
  }, [])

  const loadItemIntoCache = useCallback(async (targetItem, targetIndex) => {
    if (!targetItem?.loadBlob) return null
    const key = itemCacheKey(targetItem, targetIndex)
    const hit = itemCacheRef.current.get(key)
    if (hit) return hit
    const result = await targetItem.loadBlob()
    const normalized = normalizePreviewLoadResult(result)
    if (!normalized) throw new Error('Could not load photo')
    const entry = normalized.blob
      ? { blob: normalized.blob }
      : { dataUrl: normalized.url }
    itemCacheRef.current.set(key, entry)
    return entry
  }, [])

  const prefetchAdjacent = useCallback((centerIndex) => {
    if (!open || items.length <= 1) return
    for (let offset = 1; offset <= PREFETCH_RADIUS; offset += 1) {
      for (const i of [centerIndex - offset, centerIndex + offset]) {
        if (i < 0 || i >= items.length) continue
        const adj = items[i]
        if (itemCacheRef.current.has(itemCacheKey(adj, i))) continue
        void loadItemIntoCache(adj, i).catch(() => {})
      }
    }
  }, [open, items, loadItemIntoCache])

  const loadCurrent = useCallback(async () => {
    if (!open || !item?.loadBlob) return
    const key = itemCacheKey(item, index)
    const cached = itemCacheRef.current.get(key)
    if (cached) {
      applyCachedEntry(cached)
      setError(null)
      setLoading(false)
      prefetchAdjacent(index)
      return
    }

    cleanup()
    setLoading(true)
    try {
      const entry = await loadItemIntoCache(item, index)
      applyCachedEntry(entry)
      setError(null)
    } catch (e) {
      setError(e.message || 'Could not load photo')
    } finally {
      setLoading(false)
      prefetchAdjacent(index)
    }
  }, [open, item, index, cleanup, applyCachedEntry, loadItemIntoCache, prefetchAdjacent])

  useEffect(() => {
    if (open) setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)))
  }, [open, initialIndex, items.length])

  useEffect(() => {
    if (!open) {
      cleanup()
      itemCacheRef.current.clear()
      setInfoOpen(false)
      setCaptionEditing(false)
      return undefined
    }
    loadCurrent()
    return cleanup
  }, [open, index, loadCurrent, cleanup])

  useEffect(() => {
    const next = photoCaptionText(photo)
    setCaptionDraft(next)
    captionDraftRef.current = next
    savedCaptionRef.current = next
    setCaptionEditing(false)
  }, [photo?.id, photo?.caption, photo?.note])

  const flushCaption = useCallback(() => {
    if (readOnly || !photo?.id || !onCaptionSave) return
    const next = sanitizePhotoCaption(captionDraftRef.current)
    if (next === savedCaptionRef.current) return
    savedCaptionRef.current = next
    onCaptionSave(photo, next)
  }, [photo, readOnly, onCaptionSave])

  useEffect(() => () => flushCaption(), [flushCaption])

  const goPrev = useCallback(() => {
    if (index > 0) setIndex(index - 1)
  }, [index])

  const goNext = useCallback(() => {
    if (index < items.length - 1) setIndex(index + 1)
  }, [index, items.length])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (infoOpen) {
          setInfoOpen(false)
          return
        }
        onClose?.()
      } else if (e.key === 'ArrowLeft' && hasGallery && document.activeElement?.tagName !== 'TEXTAREA') {
        goPrev()
      } else if (e.key === 'ArrowRight' && hasGallery && document.activeElement?.tagName !== 'TEXTAREA') {
        goNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, goPrev, goNext, hasGallery, infoOpen])

  const handleTouchStart = (e) => {
    if (e.touches.length > 1) {
      swipeRef.current = { ...swipeRef.current, active: false, pinched: true }
      return
    }
    if (e.target?.closest?.('textarea, input, button, a')) {
      swipeRef.current.active = false
      return
    }
    const t = e.touches[0]
    if (!t) return
    swipeRef.current = { x: t.clientX, y: t.clientY, active: true, pinched: false }
  }

  const handleTouchEnd = (e) => {
    if (e.touches.length === 0 && swipeRef.current.pinched) {
      swipeRef.current = { ...swipeRef.current, active: false, pinched: false }
      return
    }
    if (!hasGallery || !swipeRef.current.active) return
    if (swipeRef.current.pinched) {
      swipeRef.current.active = false
      return
    }
    const t = e.changedTouches[0]
    swipeRef.current.active = false
    if (!t) return
    const dx = t.clientX - swipeRef.current.x
    const dy = t.clientY - swipeRef.current.y
    if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) < Math.abs(dy)) return
    if (dx > 0) goPrev()
    else goNext()
  }

  const handleDownload = async () => {
    if (downloading) return
    const pendingPhotos = isNativeApp() ? beginPhotoLibraryPermissionRequest() : null
    setDownloading(true)
    try {
      if (pendingPhotos) {
        const status = await pendingPhotos
        if (status === 'denied') {
          showToast('Enable Photos access in Settings to save images', 'error')
          return
        }
      }
      if (blob) {
        await saveBlobToDevice(blob, item?.name || 'photo.jpg', {
          contentType: item?.contentType || blob.type,
          onToast: showToast,
        })
        return
      }
      if (previewUrl?.startsWith('data:') || previewUrl?.startsWith('blob:')) {
        const res = await fetch(previewUrl)
        const dataBlob = await res.blob()
        await saveBlobToDevice(dataBlob, item?.name || 'photo.jpg', {
          contentType: item?.contentType || dataBlob.type,
          onToast: showToast,
        })
        return
      }
      if (item?.loadBlob) {
        const result = await item.loadBlob()
        const file = result instanceof Blob ? result : null
        if (file) {
          await saveBlobToDevice(file, item?.name || 'photo.jpg', {
            contentType: item?.contentType || file.type,
            onToast: showToast,
          })
        }
      }
    } catch (e) {
      if (e?.name === 'AbortError' || e?.code === 'permission_denied') return
      setError(e.message || 'Could not save photo')
    } finally {
      setDownloading(false)
    }
  }

  const focusCaption = () => {
    if (readOnly) return
    setInfoOpen(false)
    setCaptionEditing(true)
    requestAnimationFrame(() => captionRef.current?.focus())
  }

  const handleAnnotate = () => {
    if (!photo?.key || photo._annotationSaving) return
    flushCaption()
    onAnnotate?.(photo)
  }

  const handleDelete = () => {
    if (!photo) return
    flushCaption()
    onDelete?.(photo)
  }

  const downloadDisabled = loading || downloading || (!blob && !previewUrl && !photo?.key)
  const downloadLabel = isNativeApp() || isMobileDevice() ? 'Save to Photos' : 'Download'
  const portalTarget = getFilePreviewPortalContainer()
  if (!open || !item || !portalTarget) return null

  const coords = Number.isFinite(photo?.lat) && Number.isFinite(photo?.lng)
    ? `${Number(photo.lat).toFixed(5)}, ${Number(photo.lng).toFixed(5)}`
    : ''
  const captionVisible = captionEditing || !!captionDraft.trim()

  return createPortal(
    <div
      className="photo-viewer-overlay"
      role="dialog"
      aria-label="Photo"
      aria-roledescription={hasGallery ? 'carousel' : undefined}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <header className="photo-viewer-header">
        <button type="button" className="photo-viewer-icon-btn" onClick={onClose} aria-label="Close">
          <X strokeWidth={1.75} />
        </button>
        <button type="button" className="photo-viewer-title" onClick={onClose}>
          <span className="photo-viewer-title-text">{title}</span>
          <ChevronRight className="photo-viewer-title-chevron" strokeWidth={2.25} />
        </button>
        {readOnly ? (
          <button
            type="button"
            className="photo-viewer-icon-btn"
            onClick={handleDownload}
            disabled={downloadDisabled}
            aria-label={downloadLabel}
          >
            {downloading ? <Loader2 strokeWidth={1.75} className="animate-spin" /> : <Download strokeWidth={1.75} />}
          </button>
        ) : (
          <button
            type="button"
            className="photo-viewer-icon-btn"
            onClick={() => {
              setInfoOpen((v) => !v)
            }}
            aria-label="Photo details"
            aria-expanded={infoOpen}
          >
            <Info strokeWidth={1.75} />
          </button>
        )}
      </header>

      <div className="photo-viewer-stage">
        {hasGallery && (
          <button
            type="button"
            className="photo-viewer-nav photo-viewer-nav--prev"
            onClick={goPrev}
            disabled={index === 0}
            aria-label="Previous photo"
          >
            <ChevronRight className="photo-viewer-nav-icon photo-viewer-nav-icon--prev" />
          </button>
        )}

        <div className="photo-viewer-frame">
          {loading && (
            <div className="photo-viewer-state">
              <Loader2 className="h-8 w-8 animate-spin opacity-50" />
            </div>
          )}
          {error && !loading && (
            <div className="photo-viewer-state">
              <p className="text-sm opacity-80 mb-4">{error}</p>
              <Button type="button" size="sm" variant="outline" onClick={loadCurrent}>
                Retry
              </Button>
            </div>
          )}
          {!loading && !error && previewUrl && (
            <img
              src={previewUrl}
              alt={title}
              className="photo-viewer-image"
              draggable={false}
            />
          )}
        </div>

        {hasGallery && (
          <button
            type="button"
            className="photo-viewer-nav photo-viewer-nav--next"
            onClick={goNext}
            disabled={index === items.length - 1}
            aria-label="Next photo"
          >
            <ChevronRight className="photo-viewer-nav-icon" />
          </button>
        )}
      </div>

      {infoOpen && (
        <div className="photo-viewer-info" role="region" aria-label="Photo details">
          {photo?.addressLabel ? <p>{photo.addressLabel}</p> : null}
          {author ? <p>Taken by {author}</p> : null}
          {capturedLabel ? <p>{capturedLabel}</p> : null}
          {coords ? <p>{coords}</p> : null}
          {!photo?.addressLabel && !coords && !capturedLabel ? (
            <p>No extra details for this photo.</p>
          ) : null}
        </div>
      )}

      {(!readOnly || captionVisible) ? (
      <footer className="photo-viewer-footer">
        {!readOnly ? (
          <div className="photo-viewer-author">
            <div className="photo-viewer-avatar" aria-hidden>
              {initialsFromName(author)}
            </div>
            <div className="photo-viewer-author-meta">
              <div className="photo-viewer-author-name">{author}</div>
              {capturedLabel ? <div className="photo-viewer-author-date">{capturedLabel}</div> : null}
            </div>
          </div>
        ) : null}

        {captionVisible ? (
          <label className="photo-viewer-caption">
            <textarea
              ref={captionRef}
              className="photo-viewer-caption-input"
              rows={1}
              value={captionDraft}
              readOnly={readOnly}
              maxLength={2000}
              onChange={(e) => {
                if (readOnly) return
                const next = sanitizePhotoCaption(e.target.value)
                captionDraftRef.current = next
                setCaptionDraft(next)
                e.target.style.height = 'auto'
                e.target.style.height = `${Math.min(e.target.scrollHeight, 88)}px`
              }}
              onBlur={() => {
                if (readOnly) return
                flushCaption()
                if (!captionDraftRef.current.trim()) setCaptionEditing(false)
              }}
              aria-label="Photo description"
            />
          </label>
        ) : null}

        {!readOnly ? (
        <div className="photo-viewer-actions">
          <button
            type="button"
            className="photo-viewer-action"
            onClick={focusCaption}
            aria-label="Add a description"
          >
            <MessageCircle strokeWidth={1.6} />
          </button>
          <button
            type="button"
            className="photo-viewer-action"
            onClick={handleAnnotate}
            disabled={!photo?.key || photo?._annotationSaving}
            aria-label="Annotate photo"
          >
            <Pencil strokeWidth={1.6} />
          </button>
          <button
            type="button"
            className="photo-viewer-action"
            onClick={handleDownload}
            disabled={downloadDisabled}
            aria-label={downloadLabel}
          >
            <Download strokeWidth={1.6} />
          </button>
          <button
            type="button"
            className="photo-viewer-action photo-viewer-action--danger"
            onClick={handleDelete}
            disabled={!photo?.key}
            aria-label="Delete photo"
          >
            <Trash2 strokeWidth={1.6} />
          </button>
        </div>
        ) : null}
      </footer>
      ) : null}
    </div>,
    portalTarget,
  )
}
