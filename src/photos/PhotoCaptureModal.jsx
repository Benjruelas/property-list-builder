import { useState, useRef, useEffect, useCallback, useMemo, lazy, Suspense } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Loader2, ChevronLeft, RotateCw, Zap, ZapOff, Image as ImageIcon, Camera, Check } from 'lucide-react'
import {
  sumPhotoBytes,
  LEAD_STORAGE_LIMIT_BYTES,
  DEAL_STORAGE_LIMIT_BYTES,
  getCurrentPosition,
  deletePhoto,
  fetchPhotoPreviewBlob,
  invalidatePhotoBlobCache,
  savePhotoCaption,
} from '@/photos/photosClient'
import { usePhotoUpload, useEntityUploadJobs } from './PhotoUploadProvider'
import { updatePhotoInList } from './annotationSave'
import { stripClientPhotoFields } from '@/utils/photoDisplay'
import { bindSessionItemsToPhotos, sessionPhotoFromItem } from './bindSessionPhotos'

const PhotoAnnotator = lazy(() =>
  import('../components/photos/PhotoAnnotator').then((m) => ({ default: m.PhotoAnnotator })),
)
const DealPhotoAnnotator = lazy(() =>
  import('../components/photos/DealPhotoAnnotator').then((m) => ({ default: m.DealPhotoAnnotator })),
)
import { draftSessionId, entityKey } from './entityRef'
import { getBlobs } from './photoStoreIdb'
import { isBlobLike, isPreviewUrl } from './previewLoadResult'
import { VISIBILITY } from '@/utils/access'
import { getTeamForMembership } from '@/utils/profile'
import { showToast } from '../components/ui/toast'
import { createLead, displayLeadName, findLeadByParcelId, formatLeadAddress, loadLocalLeads } from '@/utils/leads'
import { FilePreviewOverlay } from '../components/ui/FilePreviewOverlay'
import { cn } from '@/lib/utils'
import { getModalPortalContainer } from '@/utils/modalPortal'
import { logLeadPhotosAdded } from '@/utils/leadActivity'
import { photoLog, photoLogError, photoLogCameraEnvironment, photoLogWarn } from './photoDebug'
import {
  isNativeCameraPreviewAvailable,
  startNativeCameraPreview,
  stopNativeCameraPreview,
  captureNativeStill,
  flipNativeCamera,
  setNativeFlashMode,
  setNativeZoom,
  setNativeCameraHolePunch,
} from './nativeCameraPreview'
import {
  beginNativeCameraPermissionRequest,
  resolveNativeCameraPermission,
} from './nativeCameraPermission'
import {
  beginNativePhotoLibraryPermissionRequest,
  isNativePhotoLibraryAvailable,
  listNativePhotoLibrary,
  loadNativePhotoLibraryAsset,
  resolveNativePhotoLibraryPermission,
} from './nativePhotoLibrary'

function canUseWebCamera() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

function canUseCamera() {
  return isNativeCameraPreviewAvailable() || canUseWebCamera()
}

function isCameraNotFoundError(err) {
  const name = err?.name || ''
  const msg = String(err?.message || '')
  return name === 'NotFoundError'
    || name === 'DevicesNotFoundError'
    || /device not found/i.test(msg)
}

function isCameraPermissionError(err) {
  const name = err?.name || ''
  const msg = String(err?.message || '')
  return name === 'NotAllowedError'
    || name === 'PermissionDeniedError'
    || /permission|denied|not authorized|access/i.test(msg)
}

async function hasVideoInputDevice() {
  if (!navigator.mediaDevices?.enumerateDevices) return true
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices.some((d) => d.kind === 'videoinput')
  } catch {
    return true
  }
}

async function requestCameraStream(facingMode = 'environment') {
  const portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth
  const idealW = portrait ? 1080 : 1920
  const idealH = portrait ? 1920 : 1080
  const attempts = [
    { video: { facingMode: { ideal: facingMode }, width: { ideal: idealW }, height: { ideal: idealH } }, audio: false },
    { video: { facingMode: facingMode === 'environment' ? 'user' : 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: true, audio: false },
  ]
  let lastErr
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch (e) {
      lastErr = e
      if (isCameraNotFoundError(e)) break
    }
  }
  throw lastErr || new Error('Camera unavailable')
}

async function bindStreamToVideo(video, stream) {
  video.srcObject = stream
  await video.play()
}

/**
 * Crop the video frame to match what the user sees through the viewport
 * (object-fit: cover into the window), then apply any remaining digital zoom
 * that hardware track zoom could not cover.
 */
function captureCoverFrame(video, zoomScale = 1) {
  if (!video?.videoWidth) return null
  const vw = video.videoWidth
  const vh = video.videoHeight
  const elW = window.innerWidth || video.clientWidth || vw
  const elH = window.innerHeight || video.clientHeight || vh
  if (!(elW > 0 && elH > 0)) return null

  const videoAspect = vw / vh
  const elAspect = elW / elH
  let sx = 0
  let sy = 0
  let sw = vw
  let sh = vh
  if (videoAspect > elAspect) {
    sw = vh * elAspect
    sx = (vw - sw) / 2
  } else if (videoAspect < elAspect) {
    sh = vw / elAspect
    sy = (vh - sh) / 2
  }

  const scale = Math.max(1, zoomScale)
  if (scale > 1) {
    const zw = sw / scale
    const zh = sh / scale
    sx += (sw - zw) / 2
    sy += (sh - zh) / 2
    sw = zw
    sh = zh
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sw))
  canvas.height = Math.max(1, Math.round(sh))
  const ctx = canvas.getContext('2d')
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.92)
}

async function captureStillFromTrack(stream) {
  const track = stream?.getVideoTracks?.()?.[0]
  if (!track || typeof ImageCapture === 'undefined') return null
  try {
    const imageCapture = new ImageCapture(track)
    if (typeof imageCapture.takePhoto !== 'function') return null
    const blob = await imageCapture.takePhoto()
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/** UI zoom presets (.5x when ultra-wide exists; 1x is true main-lens FOV). */
export const ZOOM_PRESETS = [0.5, 1, 2, 3, 5]
export const MAX_ZOOM = 5
const ZOOM_BUTTON_FACTOR = 1.25

function touchDistance(t1, t2) {
  const dx = t1.clientX - t2.clientX
  const dy = t1.clientY - t2.clientY
  return Math.hypot(dx, dy)
}

function clampZoom(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function getTrackZoomRange(stream) {
  const track = stream?.getVideoTracks?.()?.[0]
  const caps = track?.getCapabilities?.()
  if (!caps?.zoom) return null
  return {
    min: caps.zoom.min ?? 1,
    max: caps.zoom.max ?? 1,
    step: caps.zoom.step ?? 0.1,
  }
}

async function applyTrackZoom(stream, zoom) {
  const track = stream?.getVideoTracks?.()?.[0]
  if (!track?.applyConstraints) return false
  const range = getTrackZoomRange(stream)
  if (!range) return false
  const z = clampZoom(zoom, range.min, range.max)
  try {
    await track.applyConstraints({ advanced: [{ zoom: z }] })
    return true
  } catch {
    return false
  }
}

/**
 * CSS digital scale on top of hardware track zoom.
 * Keep scale >= 1 so object-fit: cover stays full-bleed. Below 1x is hardware
 * ultra-wide only. Within the track's range, hardware does the work; CSS only
 * amplifies past track.max.
 */
export function displayScaleForZoom(zoomFactor, range = null) {
  if (!(zoomFactor > 1)) return 1
  if (range && range.max > 1) {
    if (zoomFactor <= range.max) return 1
    return zoomFactor / range.max
  }
  return zoomFactor
}

/** Map UI zoom factor onto the MediaStreamTrack zoom constraint. */
export function trackZoomForFactor(zoomFactor, range) {
  if (!range) return null
  return clampZoom(zoomFactor, range.min, range.max)
}

/** Two-blade shutter close + open. Keep in sync with `.photo-mode-lens` CSS. */
export const LENS_CLOSE_MS = 320

function nearestPresetLabel(zoomFactor) {
  let best = ZOOM_PRESETS[1]
  let bestDist = Infinity
  for (const p of ZOOM_PRESETS) {
    const dist = Math.abs(zoomFactor - p)
    if (dist < bestDist) {
      bestDist = dist
      best = p
    }
  }
  return String(best)
}

function formatZoomPresetLabel(level) {
  if (level === 0.5) return '.5x'
  return `${level}x`
}

function facingToNativePosition(facingMode) {
  return facingMode === 'user' ? 'front' : 'rear'
}

/** @deprecated Cleared on stop so older sessions don't leave a mega-crop stage size. */
export const PHOTO_CAMERA_COVER_VAR = '--photo-camera-cover'

function clearWebCameraCoverSize() {
  if (typeof document === 'undefined') return
  document.documentElement.style.removeProperty(PHOTO_CAMERA_COVER_VAR)
}

/** Hide photo-mode chrome in this click so the map can paint before React/native teardown. */
function hidePhotoModeDom() {
  if (typeof document === 'undefined') return
  document.querySelectorAll(
    '.photo-mode-overlay, .photo-add-popover-layer, .photo-viewer-overlay, .file-preview-overlay',
  ).forEach((el) => {
    el.style.display = 'none'
  })
}

function PhotoCaptureModalInner({
  open,
  entityType = 'lead',
  entity,
  pipelineId = null,
  parcelId = null,
  addressLabel = '',
  getToken,
  currentUser,
  onClose,
  onEntityUpdate,
  onPhotosAdded,
  onLeadCreated,
  teams = [],
  teamMembership = null,
  existingLeads = [],
  /** Skip the Upload/Camera chooser and jump straight into the camera (Quick Photo Mode). */
  autoOpenCamera = false,
  /** Permission request started from the same tap that opened Photo Mode. */
  cameraPermissionPromise = null,
}) {
  const { enqueueCapture, reassignDraftJobs, getCachedBlobs } = usePhotoUpload()
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const libraryInputRef = useRef(null)
  const draftIdRef = useRef(null)
  const cameraFallbackNotifiedRef = useRef(false)
  const promotingLeadRef = useRef(false)
  const savedLeadRef = useRef(null)
  const galleryLongPressRef = useRef(null)
  const pinchRef = useRef({ active: false, startDist: 0, startZoom: 1 })
  const zoomFactorRef = useRef(1)
  const viewportRef = useRef(null)
  const trackZoomRangeRef = useRef(null)
  const useNativePreviewRef = useRef(false)
  const flashEnabledRef = useRef(false)
  const startCameraRef = useRef(null)
  const startGenRef = useRef(0)
  const cameraReadyRef = useRef(false)
  const cameraStartingRef = useRef(false)
  const exitingRef = useRef(false)

  const [mode, setMode] = useState('chooser')
  const [exiting, setExiting] = useState(false)
  const [sessionItems, setSessionItems] = useState([])
  const [flash, setFlash] = useState(false)
  const [lensClose, setLensClose] = useState(false)
  const lensCloseTimerRef = useRef(null)
  const [promotingLead, setPromotingLead] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [useCamera, setUseCamera] = useState(false)
  const [useNativePreview, setUseNativePreview] = useState(false)
  const [cameraStarting, setCameraStarting] = useState(false)
  const [viewerIndex, setViewerIndex] = useState(null)
  const [annotating, setAnnotating] = useState(null)
  const knownPhotoIdsRef = useRef(new Set())
  const [facingMode, setFacingMode] = useState('environment')
  const [flashEnabled, setFlashEnabled] = useState(false)
  const [zoomFactor, setZoomFactor] = useState(1)
  const [pinching, setPinching] = useState(false)
  const [trackZoomRange, setTrackZoomRange] = useState(null)
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryItems, setLibraryItems] = useState([])
  const [librarySelected, setLibrarySelected] = useState(() => new Set())
  const [libraryError, setLibraryError] = useState(null)
  const [libraryAdding, setLibraryAdding] = useState(false)
  const libraryGenRef = useRef(0)

  const displayScale = displayScaleForZoom(zoomFactor, trackZoomRange)
  const activePreset = nearestPresetLabel(zoomFactor)
  const wideZoomAvailable = !useNativePreview && trackZoomRange != null && trackZoomRange.min < 1
  const minZoom = trackZoomRange?.min != null && trackZoomRange.min < 1 ? trackZoomRange.min : 1
  const maxZoom = Math.max(MAX_ZOOM, trackZoomRange?.max ?? MAX_ZOOM)

  const syncTrackZoom = useCallback((stream, factor, range) => {
    if (!stream || !range) return
    const trackZoom = trackZoomForFactor(factor, range)
    if (trackZoom == null) return
    void applyTrackZoom(stream, trackZoom)
  }, [])

  const setZoom = useCallback((next, range = trackZoomRange) => {
    if (useNativePreviewRef.current) {
      const clamped = clampZoom(next, 1, MAX_ZOOM)
      zoomFactorRef.current = clamped
      setZoomFactor(clamped)
      void setNativeZoom(clamped)
      return
    }
    const lo = range?.min != null && range.min < 1 ? range.min : 1
    const hi = Math.max(MAX_ZOOM, range?.max ?? MAX_ZOOM)
    const clamped = clampZoom(next, lo, hi)
    zoomFactorRef.current = clamped
    setZoomFactor(clamped)
    syncTrackZoom(streamRef.current, clamped, range)
  }, [trackZoomRange, syncTrackZoom])

  useEffect(() => {
    zoomFactorRef.current = zoomFactor
  }, [zoomFactor])

  useEffect(() => {
    trackZoomRangeRef.current = trackZoomRange
  }, [trackZoomRange])

  useEffect(() => {
    useNativePreviewRef.current = useNativePreview
  }, [useNativePreview])

  useEffect(() => {
    flashEnabledRef.current = flashEnabled
  }, [flashEnabled])

  // Revoke session preview blob URLs when the modal closes or unmounts so each
  // capture session doesn't leak thumbnail bitmaps.
  const sessionItemsRef = useRef(sessionItems)
  sessionItemsRef.current = sessionItems
  const revokeSessionPreviews = useCallback(() => {
    for (const item of sessionItemsRef.current) {
      if (item?.previewUrl?.startsWith?.('blob:')) URL.revokeObjectURL(item.previewUrl)
    }
    sessionItemsRef.current = []
    setSessionItems([])
  }, [])
  useEffect(() => {
    if (!open && sessionItemsRef.current.length > 0) revokeSessionPreviews()
  }, [open, revokeSessionPreviews])
  useEffect(() => () => {
    for (const item of sessionItemsRef.current) {
      if (item?.previewUrl?.startsWith?.('blob:')) URL.revokeObjectURL(item.previewUrl)
    }
  }, [])

  const activeTeam = getTeamForMembership(teams, teamMembership) || teams?.[0] || null

  if (entity?.id) savedLeadRef.current = entity
  const resolvedEntity = savedLeadRef.current?.id ? savedLeadRef.current : entity
  const isLead = entityType === 'lead'
  const isDraft = isLead && !resolvedEntity?.id

  const entityRef = useMemo(() => {
    if (entityType === 'deal') {
      const dealId = resolvedEntity?.id
      if (!dealId) return null
      return { entityType: 'deal', pipelineId, dealId, entityId: dealId }
    }
    if (isDraft) {
      if (!draftIdRef.current) draftIdRef.current = draftSessionId()
      return { entityType: 'lead', leadId: draftIdRef.current, entityId: draftIdRef.current }
    }
    const leadId = resolvedEntity?.id
    if (!leadId) return null
    return { entityType: 'lead', leadId, entityId: leadId }
  }, [entityType, resolvedEntity?.id, pipelineId, isDraft])

  const entityUploadJobs = useEntityUploadJobs(entityRef || { entityType: 'lead', leadId: '', entityId: '' })

  const limitBytes = entityType === 'deal' ? DEAL_STORAGE_LIMIT_BYTES : LEAD_STORAGE_LIMIT_BYTES
  const photosUsed = sumPhotoBytes(resolvedEntity?.photos || [])
  const storageFull = photosUsed >= limitBytes

  const activeUploadCount = useMemo(
    () => entityUploadJobs.filter((j) => j.status !== 'done').length,
    [entityUploadJobs],
  )

  const stopCamera = useCallback((opts = {}) => {
    startGenRef.current += 1
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
    // Always clear hole-punch + restore opaque WebView — do not gate on refs.
    // A failed/partial start can leave the shell transparent with #root hidden.
    setNativeCameraHolePunch(false)
    void stopNativeCameraPreview({
      restoreChrome: true,
      deferNative: !!opts.deferNative,
    })
    useNativePreviewRef.current = false
    cameraReadyRef.current = false
    cameraStartingRef.current = false
    if (lensCloseTimerRef.current) {
      window.clearTimeout(lensCloseTimerRef.current)
      lensCloseTimerRef.current = null
    }
    clearWebCameraCoverSize()
    // Skip React camera-state updates when the overlay is already leaving —
    // those commits paint a black "not ready" frame before unmount.
    if (opts.silent || exitingRef.current) return
    setUseNativePreview(false)
    setCameraReady(false)
    setCameraStarting(false)
    setUseCamera(false)
    setLensClose(false)
  }, [])

  const showLibraryFallback = useCallback((message) => {
    setUseCamera(false)
    cameraStartingRef.current = false
    setCameraStarting(false)
    setUseNativePreview(false)
    useNativePreviewRef.current = false
    setNativeCameraHolePunch(false)
    clearWebCameraCoverSize()
    if (!cameraFallbackNotifiedRef.current) {
      cameraFallbackNotifiedRef.current = true
      showToast(message, 'info')
    }
  }, [])

  const startWebCamera = useCallback(async (facing) => {
    if (!canUseWebCamera()) {
      showLibraryFallback('Camera not supported here — use Upload photos instead')
      return
    }

    const hasCamera = await hasVideoInputDevice()
    if (!hasCamera) {
      photoLogWarn('capture.camera', 'No video input devices detected')
      showLibraryFallback('No camera on this device — use Upload photos instead')
      return
    }

    // Viewport-sized stage: object-fit:cover matches true 1x FOV (no oversized square crop).
    clearWebCameraCoverSize()

    const stream = await requestCameraStream(facing)
    streamRef.current = stream
    const range = getTrackZoomRange(stream)
    setTrackZoomRange(range)
    trackZoomRangeRef.current = range
    zoomFactorRef.current = 1
    setZoomFactor(1)
    if (videoRef.current) await bindStreamToVideo(videoRef.current, stream)
    if (range) void applyTrackZoom(stream, trackZoomForFactor(1, range) ?? 1)
    setUseNativePreview(false)
    useNativePreviewRef.current = false
    cameraReadyRef.current = true
    cameraStartingRef.current = false
    setCameraReady(true)
    setCameraStarting(false)
    photoLog('capture.camera', 'Web camera ready', { trackZoom: range })
  }, [showLibraryFallback])

  const startCamera = useCallback(async (facing = facingMode, options = {}) => {
    if (!canUseCamera()) {
      showLibraryFallback('Camera not supported here — use Upload photos instead')
      return
    }

    // Kick off the iOS permission sheet in this call stack when possible.
    // Awaiting anything before requestAccess can suppress the system prompt.
    const permissionPromise = options.alreadyGranted
      ? Promise.resolve('granted')
      : (options.permissionPromise
        || (isNativeCameraPreviewAvailable()
          ? beginNativeCameraPermissionRequest()
          : null))

    // Soft-reset only. Do NOT call stopCamera() here — that fire-and-forgets
    // plugin.stop()/restoreOpaqueWebView, which finishes after Allow and paints
    // the WebView black over the live feed.
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
    const gen = ++startGenRef.current
    cameraReadyRef.current = false
    setCameraReady(false)
    setUseCamera(true)
    cameraStartingRef.current = true
    setCameraStarting(true)
    photoLog('capture.camera', 'Requesting camera', {
      facing,
      native: isNativeCameraPreviewAvailable(),
    })

    try {
      if (isNativeCameraPreviewAvailable()) {
        try {
          if (options.alreadyGranted) {
            flushSync(() => {
              setUseNativePreview(true)
              useNativePreviewRef.current = true
            })
            setNativeCameraHolePunch(true)
          }

          const permission = options.alreadyGranted
            ? { ok: true, status: 'granted' }
            : await resolveNativeCameraPermission(permissionPromise)
          if (gen !== startGenRef.current) return
          if (!permission.ok) {
            setUseNativePreview(false)
            useNativePreviewRef.current = false
            setNativeCameraHolePunch(false)
            setCameraStarting(false)
            cameraStartingRef.current = false
            if (permission.openedSettings) {
              showLibraryFallback('Turn on Camera for KnockScout in Settings, then return here')
            } else {
              showLibraryFallback('Camera permission denied — use Upload photos instead')
            }
            return
          }

          // Hole-punch after Allow — keep the spinner until the native session
          // is actually running so we do not flash an empty black stage.
          flushSync(() => {
            setUseNativePreview(true)
            useNativePreviewRef.current = true
          })
          setNativeCameraHolePunch(true)

          const ok = await startNativeCameraPreview({
            position: facingToNativePosition(facing),
            enableHighResolution: true,
          })
          if (gen !== startGenRef.current) {
            // A newer start owns the preview — do not stop it or clear hole-punch.
            return
          }
          if (ok) {
            setTrackZoomRange(null)
            zoomFactorRef.current = 1
            setZoomFactor(1)
            cameraReadyRef.current = true
            cameraStartingRef.current = false
            setCameraStarting(false)
            setCameraReady(true)
            if (flashEnabledRef.current) {
              void setNativeFlashMode('on')
            }
            photoLog('capture.camera', 'Native camera preview ready')
            return
          }
          setUseNativePreview(false)
          useNativePreviewRef.current = false
          setNativeCameraHolePunch(false)
        } catch (nativeErr) {
          if (gen !== startGenRef.current) return
          photoLogWarn('capture.camera', 'Native preview failed', {
            message: String(nativeErr?.message || nativeErr),
          })
          setUseNativePreview(false)
          useNativePreviewRef.current = false
          await stopNativeCameraPreview({ restoreChrome: true })
        }
        if (gen !== startGenRef.current) return
        // Native shell: do not fall back to getUserMedia (unreliable in WKWebView).
        showLibraryFallback('Camera unavailable — use Upload photos instead')
        return
      }

      await startWebCamera(facing)
    } catch (err) {
      if (gen !== startGenRef.current) return
      if (isCameraNotFoundError(err)) {
        showLibraryFallback('No camera on this device — use Upload photos instead')
      } else if (isCameraPermissionError(err)) {
        showLibraryFallback('Camera permission denied — use Upload photos instead')
      } else {
        photoLogError('capture.camera', 'Camera failed', err)
        showLibraryFallback('Camera unavailable — use Upload photos instead')
      }
    }
  }, [facingMode, showLibraryFallback, startWebCamera])

  startCameraRef.current = startCamera

  // Close / unmount only. Do not depend on entity.id — promoting a draft
  // used to remount this effect, call stopCamera(), and put the Allow button back.
  useEffect(() => {
    if (open) return undefined
    stopCamera()
    setMode('chooser')
    setSessionItems([])
    draftIdRef.current = null
    savedLeadRef.current = null
    cameraFallbackNotifiedRef.current = false
    promotingLeadRef.current = false
    setAnnotating(null)
    setFacingMode('environment')
    setFlashEnabled(false)
    setZoomFactor(1)
    setTrackZoomRange(null)
    zoomFactorRef.current = 1
    return undefined
  }, [open, stopCamera])

  useEffect(() => () => { stopCamera({ silent: true, deferNative: true }) }, [stopCamera])

  useEffect(() => {
    if (!open) return undefined
    knownPhotoIdsRef.current = new Set((entity?.photos || []).map((p) => p.id).filter(Boolean))
    photoLog('capture.open', 'Photo capture modal opened', {
      entityType,
      entityId: entity?.id || 'draft',
      isDraft: isLead && !entity?.id,
      autoOpenCamera,
    })
    photoLogCameraEnvironment()

    if (!window.isSecureContext && !isNativeCameraPreviewAvailable()) {
      photoLogWarn('capture.camera', 'Insecure context — camera blocked on mobile LAN. Use: npm run dev:mobile')
    }

    if (!autoOpenCamera) return undefined

    setMode('camera')
    void startCameraRef.current?.('environment', {
      permissionPromise: cameraPermissionPromise || undefined,
    })
    return undefined
  }, [open, autoOpenCamera, cameraPermissionPromise])

  // Stop camera when the native app backgrounds — but NOT while starting
  // (the first-run permission sheet briefly marks the app inactive and would
  // otherwise cancel the in-flight start, leaving a stuck loading state).
  useEffect(() => {
    if (!open || !isNativeCameraPreviewAvailable()) return undefined
    let remove = null
    let cancelled = false
    ;(async () => {
      try {
        const { App } = await import('@capacitor/app')
        if (cancelled) return
        remove = await App.addListener('appStateChange', ({ isActive }) => {
          if (
            !isActive
            && cameraReadyRef.current
            && !cameraStartingRef.current
            && (useNativePreviewRef.current || streamRef.current)
          ) {
            stopCamera()
            // Map Photo Mode: stay closed from camera UI (no Upload/Camera popup).
            // Lead/deal add: return to the chooser when the app backgrounds.
            if (!autoOpenCamera) setMode('chooser')
          }
        })
      } catch {
        /* web / plugin missing */
      }
    })()
    return () => {
      cancelled = true
      remove?.remove?.()
    }
  }, [open, stopCamera, autoOpenCamera])

  // Keep the web <video> playing across iOS Safari orientation changes.
  useEffect(() => {
    if (!open || !cameraReady || useNativePreview) return undefined
    const resume = () => {
      const video = videoRef.current
      if (!video || !streamRef.current) return
      if (video.srcObject !== streamRef.current) {
        video.srcObject = streamRef.current
      }
      if (video.paused) {
        void video.play().catch(() => {})
      }
    }
    window.addEventListener('orientationchange', resume)
    window.addEventListener('resize', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('orientationchange', resume)
      window.removeEventListener('resize', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [open, cameraReady, useNativePreview])

  const triggerFlash = (kind = 'white') => {
    setFlash(kind)
    window.setTimeout(() => setFlash(false), kind === 'black' ? 120 : 300)
  }

  const playLensClose = useCallback(() => {
    if (lensCloseTimerRef.current) window.clearTimeout(lensCloseTimerRef.current)
    setLensClose(false)
    // Retrigger CSS animation if the user double-taps shutter.
    requestAnimationFrame(() => {
      setLensClose(true)
      lensCloseTimerRef.current = window.setTimeout(() => {
        setLensClose(false)
        lensCloseTimerRef.current = null
      }, LENS_CLOSE_MS)
    })
  }, [])

  const buildMetadata = useCallback(async () => {
    const pos = await getCurrentPosition()
    const name = currentUser?.displayName || currentUser?.email?.split('@')[0] || 'User'
    return {
      capturedByUid: currentUser?.uid ?? null,
      capturedByName: name,
      lat: pos?.lat ?? resolvedEntity?.lat ?? null,
      lng: pos?.lng ?? resolvedEntity?.lng ?? null,
      addressLabel: addressLabel || formatLeadAddress(resolvedEntity) || resolvedEntity?.address || '',
      parcelId: parcelId || resolvedEntity?.parcelId || null,
    }
  }, [currentUser, resolvedEntity, parcelId, addressLabel])

  /** Create a real lead from draft prefill so uploads can start immediately. */
  const ensureLeadSaved = useCallback(async () => {
    if (!isDraft || savedLeadRef.current?.id) return savedLeadRef.current
    if (promotingLeadRef.current) {
      while (promotingLeadRef.current) {
        await new Promise((r) => setTimeout(r, 50))
      }
      return savedLeadRef.current
    }

    const source = entity || {}
    const findExistingForSource = () => (
      findLeadByParcelId(existingLeads, source, { matchCoords: false })
      || (source.parcelId
        ? existingLeads.find((l) => l?.parcelId != null && String(l.parcelId) === String(source.parcelId))
        : null)
    )

    const adoptExistingLead = async (lead) => {
      if (!lead?.id) return null
      photoLog('capture.promote', 'Reusing existing lead for parcel', { leadId: lead.id })
      savedLeadRef.current = lead
      if (draftIdRef.current) {
        const newRef = { entityType: 'lead', leadId: lead.id, entityId: lead.id }
        await reassignDraftJobs(draftIdRef.current, newRef)
      }
      onLeadCreated?.(lead, { keepOpen: true })
      onEntityUpdate?.(lead)
      return lead
    }

    // If this parcel is already linked, reuse that lead instead of failing.
    // Photo mode must never error just because a lead already exists.
    const existing = findExistingForSource()
    if (existing?.id) return adoptExistingLead(existing)

    let firstName = (source.firstName ?? '').trim()
    let lastName = (source.lastName ?? '').trim()
    if (!firstName && !lastName) lastName = 'Property'

    promotingLeadRef.current = true
    setPromotingLead(true)
    try {
      photoLog('capture.promote', 'Auto-creating lead for immediate upload')
      const created = await createLead(getToken, {
        firstName,
        lastName,
        address: (source.address ?? '').trim(),
        phone: (source.phone ?? '').trim() || null,
        email: (source.email ?? '').trim() || null,
        notes: (source.notes ?? '').trim(),
        parcelId: source.parcelId,
        lat: source.lat,
        lng: source.lng,
        properties: source.properties,
        visibility: VISIBILITY.PRIVATE,
        sharedMemberUids: [],
        teamId: activeTeam?.id || null,
        teamShares: [],
      })
      savedLeadRef.current = created
      if (draftIdRef.current) {
        const newRef = { entityType: 'lead', leadId: created.id, entityId: created.id }
        await reassignDraftJobs(draftIdRef.current, newRef)
      }
      onLeadCreated?.(created, { keepOpen: true })
      onEntityUpdate?.(created)
      photoLog('capture.promote', 'Lead auto-created', { leadId: created.id })
      return created
    } catch (e) {
      const msg = String(e?.message || '')
      if (/lead already exists/i.test(msg)) {
        const fallback = findExistingForSource()
          || findLeadByParcelId(loadLocalLeads(), source, { matchCoords: false })
        if (fallback?.id) return adoptExistingLead(fallback)
      }
      throw e
    } finally {
      promotingLeadRef.current = false
      setPromotingLead(false)
    }
  }, [isDraft, entity, existingLeads, getToken, activeTeam, reassignDraftJobs, onLeadCreated, onEntityUpdate])

  const resolveCaptureRef = useCallback(async () => {
    if (entityType === 'deal') {
      return {
        ref: { entityType: 'deal', pipelineId, dealId: resolvedEntity.id, entityId: resolvedEntity.id },
        photos: resolvedEntity?.photos || [],
        leadId: null,
      }
    }
    if (isDraft) {
      const saved = await ensureLeadSaved()
      return {
        ref: { entityType: 'lead', leadId: saved.id, entityId: saved.id },
        photos: saved?.photos || [],
        leadId: saved.id,
      }
    }
    return {
      ref: { entityType: 'lead', leadId: resolvedEntity.id, entityId: resolvedEntity.id },
      photos: resolvedEntity?.photos || [],
      leadId: resolvedEntity.id,
    }
  }, [entityType, pipelineId, resolvedEntity, isDraft, ensureLeadSaved])

  const addCapture = useCallback(async (source, { withFlash = false, flashKind = 'white' } = {}) => {
    if (storageFull) {
      photoLogWarn('capture.add', 'Storage full — capture blocked')
      showToast('Photo storage is full', 'error')
      return
    }
    try {
      const { ref, photos, leadId } = await resolveCaptureRef()
      const metadata = await buildMetadata()
      photoLog('capture.add', 'Enqueueing capture', { entityKey: entityKey(ref) })
      const job = await enqueueCapture(source, ref, metadata, photos)
      const cached = getCachedBlobs?.(job.jobId)
      const stored = await getBlobs(job.jobId)
      const thumb = cached?.thumb || stored?.thumb
      const full = cached?.full || stored?.full
      const previewSource = isBlobLike(thumb) ? thumb : isBlobLike(full) ? full : null
      const previewUrl = previewSource ? URL.createObjectURL(previewSource) : null
      setSessionItems((prev) => [{
        jobId: job.jobId,
        previewUrl,
        sessionBlob: isBlobLike(full) ? full : isBlobLike(thumb) ? thumb : null,
        createdAt: Date.now(),
      }, ...prev])
      if (withFlash) triggerFlash(flashKind)
      if (leadId) {
        onPhotosAdded?.()
        void logLeadPhotosAdded(getToken, leadId, 1).catch(() => {})
      }
    } catch (e) {
      photoLogError('capture.add', 'Capture failed', e)
      showToast(e.message || 'Could not add photo', 'error')
    }
  }, [storageFull, resolveCaptureRef, buildMetadata, enqueueCapture, getCachedBlobs, onPhotosAdded, getToken])

  const captureFromVideo = useCallback(async () => {
    const scale = displayScaleForZoom(zoomFactorRef.current, trackZoomRangeRef.current)
    // ImageCapture stills follow hardware zoom, but not CSS digital crop.
    if (scale <= 1) {
      const still = await captureStillFromTrack(streamRef.current)
      if (still) return still
    }
    return captureCoverFrame(videoRef.current, scale)
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!open || mode !== 'camera' || !cameraReady || !el) return undefined

    const onStart = (e) => {
      if (e.touches.length < 2) return
      e.preventDefault()
      pinchRef.current = {
        active: true,
        startDist: touchDistance(e.touches[0], e.touches[1]),
        startZoom: zoomFactorRef.current,
      }
      setPinching(true)
    }
    const onMove = (e) => {
      if (!pinchRef.current.active || e.touches.length < 2) return
      e.preventDefault()
      const dist = touchDistance(e.touches[0], e.touches[1])
      if (!pinchRef.current.startDist) return
      setZoom(pinchRef.current.startZoom * (dist / pinchRef.current.startDist))
    }
    const onEnd = (e) => {
      if (e.touches.length >= 2) return
      pinchRef.current.active = false
      setPinching(false)
    }

    el.addEventListener('touchstart', onStart, { passive: false })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: false })
    el.addEventListener('touchcancel', onEnd)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
    }
  }, [open, mode, cameraReady, setZoom])

  const handlePresetZoom = (preset) => {
    if (useNativePreview) {
      // Wide (.5x) needs ultra-wide; native preview opens the wide camera only.
      if (preset < 1) {
        setZoom(1)
        return
      }
      setZoom(preset)
      return
    }
    if (preset === 0.5 && !wideZoomAvailable) {
      setZoom(1)
      return
    }
    setZoom(preset)
  }

  const handleCapture = async () => {
    if (promotingLead) return
    try {
      playLensClose()
      if (useNativePreviewRef.current) {
        const dataUrl = await captureNativeStill({ quality: 92 })
        if (!dataUrl) return
        await addCapture(dataUrl, { withFlash: false })
        return
      }
      const dataUrl = await captureFromVideo()
      if (!dataUrl) return
      await addCapture(dataUrl, { withFlash: false })
    } catch (e) {
      photoLogError('capture.shutter', 'Shutter failed', e)
      showToast(e.message || 'Could not take photo', 'error')
    }
  }

  const resetLibraryState = useCallback(() => {
    libraryGenRef.current += 1
    setLibraryLoading(false)
    setLibraryItems([])
    setLibrarySelected(new Set())
    setLibraryError(null)
    setLibraryAdding(false)
  }, [])

  const startLibrary = useCallback(async (options = {}) => {
    const gen = ++libraryGenRef.current
    setLibraryLoading(true)
    setLibraryItems([])
    setLibrarySelected(new Set())
    setLibraryError(null)

    if (!isNativePhotoLibraryAvailable()) {
      // Web / Android: our shell + file input (no native PHPicker).
      if (gen !== libraryGenRef.current) return
      setLibraryLoading(false)
      return
    }

    const permission = options.alreadyGranted
      ? { ok: true, status: 'granted' }
      : await resolveNativePhotoLibraryPermission(options.permissionPromise || null)
    if (gen !== libraryGenRef.current) return

    if (!permission.ok) {
      setLibraryLoading(false)
      setLibraryError(
        permission.openedSettings
          ? 'Turn on Photos for KnockScout in Settings, then return here'
          : 'Photos permission denied — enable access in Settings to upload',
      )
      showToast(
        permission.openedSettings
          ? 'Turn on Photos for KnockScout in Settings, then return here'
          : 'Photos permission denied',
        'info',
      )
      return
    }

    try {
      const { items } = await listNativePhotoLibrary({ limit: 100 })
      if (gen !== libraryGenRef.current) return
      setLibraryItems(items)
      if (items.length === 0) {
        setLibraryError('No photos found in your library')
      }
    } catch (err) {
      if (gen !== libraryGenRef.current) return
      photoLogError('capture.library', 'Failed to list library', err)
      setLibraryError('Could not load photos')
    } finally {
      if (gen === libraryGenRef.current) setLibraryLoading(false)
    }
  }, [])

  const handleFilePick = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return

    for (const file of files) {
      await addCapture(file)
    }
    showToast(
      files.length === 1 ? '1 photo uploading' : `${files.length} photos uploading`,
      'success',
    )
  }

  const handleDone = () => {
    if (exitingRef.current) return
    exitingRef.current = true
    photoLog('capture.done', 'Closing capture modal', { sessionCount: sessionItems.length })
    hidePhotoModeDom()
    setNativeCameraHolePunch(false)
    flushSync(() => {
      setViewerIndex(null)
      setExiting(true)
      onClose?.()
    })
    stopCamera({ silent: true, deferNative: true })
    resetLibraryState()
  }

  /** Leave the camera. Map Photo Mode closes to the map; lead/deal add returns to Upload/Camera. */
  const handleBackFromCamera = () => {
    if (autoOpenCamera) {
      handleDone()
      return
    }
    stopCamera()
    cameraFallbackNotifiedRef.current = false
    setMode('chooser')
  }

  const handleBackFromLibrary = () => {
    resetLibraryState()
    setMode('chooser')
  }

  const toggleLibrarySelect = (id) => {
    setLibrarySelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleAddLibrarySelection = async () => {
    if (libraryAdding || librarySelected.size === 0 || storageFull) return
    setLibraryAdding(true)
    try {
      const ids = Array.from(librarySelected)
      let added = 0
      for (const id of ids) {
        const dataUrl = await loadNativePhotoLibraryAsset(id)
        if (!dataUrl) continue
        await addCapture(dataUrl)
        added += 1
      }
      if (added > 0) {
        showToast(
          added === 1 ? '1 photo uploading' : `${added} photos uploading`,
          'success',
        )
        setLibrarySelected(new Set())
      } else {
        showToast('Could not load selected photos', 'error')
      }
    } catch (err) {
      photoLogError('capture.library', 'Add from library failed', err)
      showToast(err?.message || 'Could not add photos', 'error')
    } finally {
      setLibraryAdding(false)
    }
  }

  const handleChooseUpload = () => {
    // Mirror camera: start permission in this click turn, then open our UI.
    const permissionPromise = isNativePhotoLibraryAvailable()
      ? beginNativePhotoLibraryPermissionRequest()
      : null
    setMode('library')
    startLibrary({ permissionPromise })
  }

  const handleChooseCamera = () => {
    // Start the permission bridge call in this click turn before any awaits.
    const permissionPromise = isNativeCameraPreviewAvailable()
      ? beginNativeCameraPermissionRequest()
      : null
    setMode('camera')
    startCamera('environment', { permissionPromise })
  }

  const handleFlipCamera = async () => {
    const next = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    setZoomFactor(1)
    zoomFactorRef.current = 1
    if (useNativePreviewRef.current) {
      try {
        await flipNativeCamera()
        void setNativeZoom(1)
        return
      } catch (err) {
        photoLogWarn('capture.camera', 'Native flip failed — restarting', {
          message: String(err?.message || err),
        })
      }
    }
    startCamera(next)
  }

  const handleToggleFlash = async () => {
    const next = !flashEnabled
    setFlashEnabled(next)
    if (useNativePreviewRef.current) {
      await setNativeFlashMode(next ? 'on' : 'off')
    }
  }

  const livePhotos = entity?.photos || resolvedEntity?.photos || []
  const boundSessionItems = useMemo(
    () => bindSessionItemsToPhotos(sessionItems, livePhotos, entityUploadJobs, {
      knownPhotoIds: knownPhotoIdsRef.current,
    }),
    [sessionItems, livePhotos, entityUploadJobs],
  )

  useEffect(() => {
    setSessionItems((prev) => {
      const next = bindSessionItemsToPhotos(prev, livePhotos, entityUploadJobs, {
        knownPhotoIds: knownPhotoIdsRef.current,
      })
      const changed = next.some((item, i) => (
        item.photoId !== prev[i]?.photoId || item.uploadedPhoto?.key !== prev[i]?.uploadedPhoto?.key
      ))
      return changed ? next : prev
    })
  }, [livePhotos, entityUploadJobs])

  const sessionPreviewItems = useMemo(
    () => {
      const author = currentUser?.displayName || currentUser?.email?.split('@')[0] || ''
      const title = displayLeadName(resolvedEntity || entity)
      return boundSessionItems.map((item) => {
        const photo = sessionPhotoFromItem(item, author)
        return {
          id: photo.id || item.jobId,
          name: title,
          contentType: 'image/jpeg',
          cacheVersion: photo.annotatedKey || photo.key || item.jobId,
          photo,
          loadBlob: async () => {
            if (isBlobLike(item.sessionBlob)) return item.sessionBlob
            const cached = getCachedBlobs?.(item.jobId)
            if (isBlobLike(cached?.full)) return cached.full
            if (isBlobLike(cached?.thumb)) return cached.thumb
            const stored = await getBlobs(item.jobId)
            if (isBlobLike(stored?.full)) return stored.full
            if (isBlobLike(stored?.thumb)) return stored.thumb
            if (isPreviewUrl(item.previewUrl)) return item.previewUrl
            if (photo?.key) {
              return fetchPhotoPreviewBlob(getToken, photo, photo.updatedAt || photo.createdAt || '')
            }
            return stored
          },
        }
      })
    },
    [boundSessionItems, currentUser, resolvedEntity, entity, getCachedBlobs, getToken],
  )

  const handleSessionAnnotate = useCallback((photo) => {
    if (!photo?.key || photo._annotationSaving) return
    setAnnotating(photo)
  }, [])

  const handleSessionDelete = useCallback(async (photo) => {
    if (!photo?.id || !photo?.key || !entityRef) return
    setViewerIndex((idx) => {
      const remaining = boundSessionItems.filter((item) => (
        item.photoId !== photo.id && item.jobId !== photo.id
      ))
      if (remaining.length === 0) return null
      return Math.min(idx ?? 0, remaining.length - 1)
    })
    setSessionItems((prev) => prev.filter((item) => item.photoId !== photo.id && item.jobId !== photo.id))
    invalidatePhotoBlobCache(photo)
    const current = entity || resolvedEntity
    if (current?.id) {
      const prevPhotoCount = typeof current.photoCount === 'number'
        ? current.photoCount
        : (current.photos || []).length
      onEntityUpdate?.({
        ...current,
        photos: (current.photos || []).filter((p) => p.id !== photo.id),
        photoCount: Math.max(0, prevPhotoCount - 1),
        updatedAt: new Date().toISOString(),
      })
    }
    try {
      const result = await deletePhoto(getToken, entityRef, photo.id)
      if (result.notFound) return
      const updated = entityType === 'deal' ? result.deal : result.lead
      if (updated) onEntityUpdate?.(updated)
    } catch {
      showToast('Could not delete photo', 'error')
    }
  }, [boundSessionItems, entity, resolvedEntity, entityRef, entityType, getToken, onEntityUpdate])

  const handleSessionCaptionSave = useCallback(async (photo, caption) => {
    if (!photo?.id || !photo?.key || !entityRef) return
    const current = entity || resolvedEntity
    if (current?.id) {
      const existing = (current.photos || []).find((p) => p.id === photo.id) || photo
      onEntityUpdate?.({
        ...current,
        photos: updatePhotoInList(current.photos || [], photo.id, { ...existing, caption }),
      })
    }
    try {
      const result = await savePhotoCaption(getToken, entityRef, photo.id, caption)
      const updated = entityType === 'deal' ? result.deal : result.lead
      if (updated) onEntityUpdate?.(updated)
    } catch {
      showToast('Could not save description', 'error')
    }
  }, [entity, resolvedEntity, entityRef, entityType, getToken, onEntityUpdate])

  const handleAnnotatorSave = useCallback((updatedEntity, { complete = true } = {}) => {
    const payload = complete
      ? {
          ...updatedEntity,
          photos: (updatedEntity.photos || []).map((p) => stripClientPhotoFields(p)),
        }
      : updatedEntity
    onEntityUpdate?.(payload)
    if (!complete) setAnnotating(null)
  }, [onEntityUpdate])

  const openLibrary = () => {
    // Upload / library pick is only for lead/deal add — not map Photo Mode.
    if (autoOpenCamera) return
    const permissionPromise = isNativePhotoLibraryAvailable()
      ? beginNativePhotoLibraryPermissionRequest()
      : null
    stopCamera()
    setMode('library')
    startLibrary({ permissionPromise })
  }

  const handleGalleryPointerDown = () => {
    if (autoOpenCamera) return
    galleryLongPressRef.current = window.setTimeout(() => {
      galleryLongPressRef.current = null
      openLibrary()
    }, 500)
  }

  const handleGalleryPointerUp = () => {
    if (galleryLongPressRef.current) {
      window.clearTimeout(galleryLongPressRef.current)
      galleryLongPressRef.current = null
    }
  }

  const handleGalleryClick = () => {
    if (sessionItems.length > 0) setViewerIndex(0)
    else openLibrary()
  }
  const lastThumb = sessionItems[0]?.previewUrl ?? null

  if (!open || !entity || !entityRef || exiting) return null

  return createPortal(
    <>
      <input
        ref={libraryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleFilePick}
      />

      {mode === 'chooser' && !autoOpenCamera && (
        <div className="photo-add-popover-layer">
          <button
            type="button"
            className="photo-add-popover-backdrop"
            onClick={handleDone}
            aria-label="Close add photos menu"
          />
          <div className="photo-add-popover" role="dialog" aria-label="Add photos">
            <button
              type="button"
              className="photo-add-popover-option"
              onClick={handleChooseUpload}
              disabled={storageFull || promotingLead}
            >
              <ImageIcon className="photo-add-popover-icon" strokeWidth={1.75} />
              <span className="photo-add-popover-label">Upload</span>
            </button>
            <button
              type="button"
              className="photo-add-popover-option"
              onClick={handleChooseCamera}
              disabled={storageFull || promotingLead}
            >
              <Camera className="photo-add-popover-icon" strokeWidth={1.75} />
              <span className="photo-add-popover-label">Camera</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'library' && (
        <div
          className="photo-mode-overlay photo-mode-overlay--library"
          role="dialog"
          aria-label="Upload photos"
        >
          <div className="photo-mode-library-header">
            <button
              type="button"
              className="photo-mode-icon-btn"
              onClick={handleBackFromLibrary}
              aria-label="Back"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <span className="photo-mode-library-title">Upload</span>
            <button
              type="button"
              className="photo-mode-done-btn photo-mode-done-btn--header"
              onClick={handleDone}
            >
              Done
            </button>
          </div>

          <div className="photo-mode-library-body">
            {libraryLoading ? (
              <div className="photo-mode-library-status">
                <Loader2 className="h-8 w-8 animate-spin opacity-60" />
                <p>Loading photos…</p>
              </div>
            ) : libraryError && libraryItems.length === 0 ? (
              <div className="photo-mode-library-status">
                <ImageIcon className="h-10 w-10 opacity-40 mb-2" />
                <p>{libraryError}</p>
                {!isNativePhotoLibraryAvailable() ? (
                  <button
                    type="button"
                    className="photo-mode-btn photo-mode-btn--primary mt-4"
                    onClick={() => libraryInputRef.current?.click()}
                    disabled={storageFull || promotingLead}
                  >
                    Browse photos
                  </button>
                ) : null}
              </div>
            ) : !isNativePhotoLibraryAvailable() ? (
              <div className="photo-mode-library-status">
                <ImageIcon className="h-10 w-10 opacity-40 mb-2" />
                <p>Choose photos from your device</p>
                <button
                  type="button"
                  className="photo-mode-btn photo-mode-btn--primary mt-4"
                  onClick={() => libraryInputRef.current?.click()}
                  disabled={storageFull || promotingLead}
                >
                  Browse photos
                </button>
              </div>
            ) : (
              <div className="photo-mode-library-grid" role="listbox" aria-label="Photo library" aria-multiselectable>
                {libraryItems.map((item) => {
                  const selected = librarySelected.has(item.id)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={cn(
                        'photo-mode-library-cell',
                        selected && 'photo-mode-library-cell--selected',
                      )}
                      onClick={() => toggleLibrarySelect(item.id)}
                      disabled={storageFull || libraryAdding}
                    >
                      <img src={item.thumbDataUrl} alt="" className="photo-mode-library-thumb" />
                      {selected ? (
                        <span className="photo-mode-library-check" aria-hidden>
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="photo-mode-library-footer">
            {sessionItems.length > 0 ? (
              <button
                type="button"
                className="photo-mode-gallery-btn"
                onClick={() => setViewerIndex(0)}
                aria-label="View session photos"
              >
                {lastThumb ? (
                  <img src={lastThumb} alt="" className="photo-mode-gallery-thumb" />
                ) : (
                  <ImageIcon className="h-6 w-6" />
                )}
                {sessionItems.length > 1 && (
                  <span className="photo-mode-gallery-count">{sessionItems.length}</span>
                )}
              </button>
            ) : (
              <span className="photo-mode-library-footer-spacer" aria-hidden />
            )}
            <div className="photo-mode-library-footer-actions">
              {activeUploadCount > 0 && (
                <div className="photo-mode-upload-badge" role="status">
                  {activeUploadCount} uploading
                </div>
              )}
              {isNativePhotoLibraryAvailable() ? (
                <button
                  type="button"
                  className="photo-mode-btn photo-mode-btn--primary"
                  onClick={handleAddLibrarySelection}
                  disabled={
                    storageFull
                    || promotingLead
                    || libraryAdding
                    || librarySelected.size === 0
                  }
                >
                  {libraryAdding
                    ? 'Adding…'
                    : librarySelected.size > 0
                      ? `Add ${librarySelected.size}`
                      : 'Select photos'}
                </button>
              ) : (
                <button
                  type="button"
                  className="photo-mode-btn photo-mode-btn--primary"
                  onClick={() => libraryInputRef.current?.click()}
                  disabled={storageFull || promotingLead}
                >
                  Browse photos
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {mode === 'camera' && (
        <div
          className={cn(
            'photo-mode-overlay photo-mode-overlay--camera',
            useNativePreview && 'photo-mode-overlay--native-preview',
          )}
          role="dialog"
          aria-label="Photo mode"
        >
          <div
            ref={viewportRef}
            className={cn(
              'photo-mode-viewport photo-mode-viewport--immersive',
              useCamera && cameraReady && 'photo-mode-viewport--pinchable',
            )}
          >
            {flash === 'white' && (
              <div className="photo-mode-flash photo-mode-flash--white absolute inset-0 z-20 pointer-events-none" />
            )}
            {flash === 'black' && (
              <div className="photo-mode-flash photo-mode-flash--black absolute inset-0 z-20 pointer-events-none" />
            )}
            <div
              className={cn('photo-mode-lens', lensClose && 'is-closing')}
              aria-hidden
            >
              <span className="photo-mode-lens-blade photo-mode-lens-blade--top" />
              <span className="photo-mode-lens-blade photo-mode-lens-blade--bottom" />
            </div>
            {useCamera && !useNativePreview && (
              <div className="photo-mode-video-stage" aria-hidden="true">
                <video
                  ref={videoRef}
                  className={cn(
                    'photo-mode-video photo-mode-video--immersive',
                    !cameraReady && 'photo-mode-video--hidden',
                    pinching && 'photo-mode-video--pinching',
                  )}
                  style={{
                    transform: facingMode === 'user'
                      ? `scale(${displayScale}) scaleX(-1)`
                      : `scale(${displayScale})`,
                  }}
                  playsInline
                  muted
                  autoPlay
                />
              </div>
            )}
            {cameraStarting && !useNativePreview && (
              <div className="photo-mode-camera-loading">
                <Loader2 className="h-8 w-8 animate-spin opacity-60" />
              </div>
            )}
            {!useCamera && !cameraStarting && (
              <div className="photo-mode-upload-zone">
                <ImageIcon className="h-10 w-10 opacity-40 mb-3" />
                <p className="text-sm opacity-70 mb-4">
                  {autoOpenCamera
                    ? 'Camera unavailable'
                    : 'No camera — use Upload photos instead'}
                </p>
                <button type="button" className="photo-mode-btn" onClick={handleBackFromCamera}>
                  {autoOpenCamera ? 'Close' : 'Back to options'}
                </button>
              </div>
            )}

            <div className="photo-mode-top-bar">
              <button type="button" className="photo-mode-icon-btn" onClick={handleBackFromCamera} aria-label="Back">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <div className="photo-mode-top-bar-right">
                <button
                  type="button"
                  className="photo-mode-icon-btn"
                  onClick={handleFlipCamera}
                  disabled={!useCamera || cameraStarting}
                  aria-label="Flip camera"
                >
                  <RotateCw className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  className="photo-mode-icon-btn"
                  onClick={handleToggleFlash}
                  aria-label={flashEnabled ? 'Flash on' : 'Flash off'}
                >
                  {flashEnabled ? <Zap className="h-5 w-5" /> : <ZapOff className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {useCamera && cameraReady && (
              <div className="photo-mode-zoom-bar">
                <button
                  type="button"
                  className="photo-mode-zoom-btn photo-mode-zoom-btn--step"
                  onClick={() => setZoom(zoomFactorRef.current / ZOOM_BUTTON_FACTOR)}
                  disabled={zoomFactor <= (useNativePreview ? 1 : minZoom) + 0.01}
                  aria-label="Zoom out"
                >
                  −
                </button>
                {ZOOM_PRESETS.filter((level) => {
                  if (level === 0.5) return !useNativePreview && wideZoomAvailable
                  return true
                }).map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={cn('photo-mode-zoom-btn', activePreset === String(level) && 'photo-mode-zoom-btn--active')}
                    onClick={() => handlePresetZoom(level)}
                    aria-label={`Zoom ${level === 0.5 ? '.5' : level}x`}
                    aria-pressed={activePreset === String(level)}
                  >
                    {formatZoomPresetLabel(level)}
                  </button>
                ))}
                <button
                  type="button"
                  className="photo-mode-zoom-btn photo-mode-zoom-btn--step"
                  onClick={() => setZoom(zoomFactorRef.current * ZOOM_BUTTON_FACTOR)}
                  disabled={zoomFactor >= maxZoom - 0.01}
                  aria-label="Zoom in"
                >
                  +
                </button>
              </div>
            )}

            <div className="photo-mode-bottom-bar">
              <button
                type="button"
                className="photo-mode-gallery-btn"
                onClick={handleGalleryClick}
                onPointerDown={handleGalleryPointerDown}
                onPointerUp={handleGalleryPointerUp}
                onPointerLeave={handleGalleryPointerUp}
                disabled={storageFull || promotingLead || (autoOpenCamera && sessionItems.length === 0)}
                aria-label={
                  sessionItems.length
                    ? (autoOpenCamera ? 'View captured photos' : 'View captured photos (hold for library)')
                    : (autoOpenCamera ? 'No photos yet' : 'Choose from library')
                }
              >
                {lastThumb ? (
                  <img src={lastThumb} alt="" className="photo-mode-gallery-thumb" />
                ) : (
                  <ImageIcon className="h-6 w-6" />
                )}
                {sessionItems.length > 1 && (
                  <span className="photo-mode-gallery-count">{sessionItems.length}</span>
                )}
              </button>

              {useCamera && cameraReady ? (
                <button
                  type="button"
                  className="photo-mode-shutter photo-mode-shutter--camera"
                  onClick={handleCapture}
                  disabled={storageFull || promotingLead}
                  aria-label="Take photo"
                >
                  <span className="photo-mode-shutter-inner" />
                </button>
              ) : (
                <button
                  type="button"
                  className="photo-mode-shutter photo-mode-shutter--camera photo-mode-shutter--disabled"
                  onClick={autoOpenCamera ? undefined : openLibrary}
                  disabled={storageFull || autoOpenCamera}
                  aria-label={autoOpenCamera ? 'Camera unavailable' : 'Choose from library'}
                >
                  <ImageIcon className="h-7 w-7" />
                </button>
              )}

              <button
                type="button"
                className="photo-mode-done-btn"
                onClick={handleDone}
              >
                Done
              </button>
            </div>

            {activeUploadCount > 0 && (
              <div className="photo-mode-upload-badge" role="status">
                {activeUploadCount} uploading
              </div>
            )}
          </div>
        </div>
      )}

      <FilePreviewOverlay
        open={viewerIndex != null && !annotating}
        onClose={() => setViewerIndex(null)}
        items={sessionPreviewItems}
        initialIndex={viewerIndex ?? 0}
        authorFallback={currentUser?.displayName || currentUser?.email?.split('@')[0] || ''}
        onAnnotate={handleSessionAnnotate}
        onDelete={handleSessionDelete}
        onCaptionSave={handleSessionCaptionSave}
      />

      {annotating && (entity || resolvedEntity)?.id ? (
        <Suspense fallback={null}>
          {entityType === 'deal' ? (
            <DealPhotoAnnotator
              key={annotating.id}
              open
              deal={entity || resolvedEntity}
              pipelineId={pipelineId}
              photo={annotating}
              getToken={getToken}
              onClose={() => setAnnotating(null)}
              onSaved={handleAnnotatorSave}
            />
          ) : (
            <PhotoAnnotator
              key={annotating.id}
              open
              lead={entity || resolvedEntity}
              photo={annotating}
              getToken={getToken}
              onClose={() => setAnnotating(null)}
              onSaved={handleAnnotatorSave}
            />
          )}
        </Suspense>
      ) : null}
    </>,
    getModalPortalContainer(),
  )
}

/** Guard invalid entity ids before running capture hooks (shared/list-view leads). */
export function PhotoCaptureModal(props) {
  const { open, entity, entityType = 'lead' } = props
  if (!open || !entity) return null
  const isDraftLead = entityType === 'lead' && !entity.id
  const hasEntityId = !!entity.id
  if (!hasEntityId && !isDraftLead) return null
  return <PhotoCaptureModalInner {...props} />
}
