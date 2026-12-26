/** Duration of knockscout-LogoMark-on-black.mp4 (~4.14s) + small buffer. */
export const LOGO_SPLASH_ANIM_MS = 4200

/**
 * Splash media strategy (Capacitor iOS):
 * - Prefer H.264 MP4 <video>: hardware decode, smooth, native 16:9 plate.
 * - Animated WebP is a soft fallback only (software decode + CSS scale = laggy).
 * - On autoplay failure: static poster (never leave a paused <video> — iOS play button).
 */
export const LOGO_SPLASH_MP4_SRC = '/brand/knockscout-LogoMark-on-black.mp4'
export const LOGO_SPLASH_WEBP_SRC = '/brand/knockscout-LogoMark-on-black.webp'
export const LOGO_SPLASH_POSTER_SRC = '/brand/knockscout-LogoMark-on-black-poster.png'

const PLAYED_KEY = '__logoSplashPlayed'

/** @deprecated Cover path removed; kept for older imports/tests. */
export const LOGO_SPLASH_SCALE_MOBILE = 1
export const LOGO_SPLASH_SCALE_DESKTOP = 1
export const LOGO_SPLASH_DESKTOP_MIN_WIDTH_PX = 768
export const BOOT_LOGO_LAYOUT_KEY = '__bootLogoLayout'

export function prefersDirectLogoVideo() {
  return true
}

export function prefersLogoSplashImage() {
  return false
}

export function hasLogoSplashPlayed() {
  return typeof window !== 'undefined' && Boolean(window[PLAYED_KEY])
}

export function markLogoSplashPlayed() {
  if (typeof window === 'undefined') return
  window[PLAYED_KEY] = true
}

export function getBootLogoLayout() {
  if (typeof window === 'undefined') return null
  const layout = window[BOOT_LOGO_LAYOUT_KEY]
  if (!layout || !(layout.w > 0) || !(layout.h > 0)) return null
  return { w: layout.w, h: layout.h }
}

export function setBootLogoLayout(w, h) {
  if (typeof window === 'undefined') return null
  const existing = getBootLogoLayout()
  if (existing) return existing
  if (!(w > 0) || !(h > 0)) return null
  const layout = { w: Math.round(w), h: Math.round(h) }
  window[BOOT_LOGO_LAYOUT_KEY] = layout
  return layout
}

export function clearBootLogoLayout() {
  if (typeof window === 'undefined') return
  try {
    delete window[BOOT_LOGO_LAYOUT_KEY]
  } catch {
    window[BOOT_LOGO_LAYOUT_KEY] = undefined
  }
}

/** @deprecated */
export function logoDrawRect({ lockedW, lockedH, videoW, videoH, scale, dpr }) {
  const fit = Math.min(lockedW / videoW, lockedH / videoH) * scale
  const dw = videoW * fit * dpr
  const dh = videoH * fit * dpr
  const dx = (lockedW * dpr - dw) / 2
  const dy = (lockedH * dpr - dh) / 2
  return { dx, dy, dw, dh, fit }
}

export function isLogoSplashGreyPlaceholder(r, g, b) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max <= 12) return false
  return (max - min) <= 28 && max <= 220
}

export function isUsableLogoSplashPlateSample(r, g, b) {
  return !isLogoSplashGreyPlaceholder(r, g, b)
}

export function getLogoSplashScale() {
  return 1
}

export function applyDirectLogoVideoLayout() {}

/**
 * Configure boot logo video for a single muted autoplay pass (never loop).
 * Never enable controls — iOS shows a giant play button over paused videos.
 * @param {HTMLVideoElement | null | undefined} video
 */
export function configureLogoVideoElement(video) {
  if (!video) return
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.controls = false
  try {
    video.disableRemotePlayback = true
  } catch {
    /* ignore */
  }
  video.setAttribute('playsinline', '')
  video.setAttribute('webkit-playsinline', '')
  video.setAttribute('muted', '')
  video.setAttribute('autoplay', '')
  video.removeAttribute('controls')
  video.loop = false
  video.removeAttribute('loop')
  video.preload = 'auto'
  video.setAttribute('preload', 'auto')
}

/**
 * Swap a failed/paused boot <video> for the static poster so WKWebView cannot
 * paint its system play button over the mark.
 * Keeps the same layout slot / classes so size does not jump.
 * @param {HTMLVideoElement | null | undefined} video
 * @param {{ freeze?: boolean, pulse?: boolean }} [opts]
 *   freeze=true marks animation complete (do not remount video later).
 *   freeze=false is a soft fallback that also must not remount (avoids 2-step size jump).
 * @returns {HTMLImageElement | null}
 */
export function replaceLogoVideoWithPoster(video, opts = {}) {
  if (!video?.parentNode) return null
  const freeze = opts.freeze !== false
  const pulse = opts.pulse !== false && !freeze
  const img = document.createElement('img')
  img.id = video.id || 'boot-logo-anim'
  const baseClass = String(video.className || 'boot-logo-anim')
    .replace(/\bboot-logo-anim--pulse\b/g, '')
    .trim() || 'boot-logo-anim'
  img.className = pulse ? `${baseClass} boot-logo-anim--pulse` : baseClass
  img.src = video.getAttribute('poster') || LOGO_SPLASH_POSTER_SRC
  img.alt = ''
  img.setAttribute('aria-hidden', 'true')
  // Soft fallback: tell React not to tear this down and restart the MP4.
  img.dataset.softPoster = '1'
  if (freeze) img.dataset.posterFrozen = '1'
  video.parentNode.replaceChild(img, video)
  return img
}

/**
 * Freeze splash media on the last frame / static poster.
 * Prefer seeking a finished <video> (no layout flash) over swapping to <img>.
 * @param {HTMLElement | null | undefined} el
 * @returns {HTMLElement | null}
 */
export function freezeLogoSplashToPoster(el) {
  if (!el?.parentNode) return null
  if (el.tagName === 'IMG') {
    el.dataset.posterFrozen = '1'
    if (!String(el.getAttribute('src') || '').includes('poster')) {
      el.src = LOGO_SPLASH_POSTER_SRC
    }
    return el
  }
  if (el.tagName === 'VIDEO') {
    if (el.dataset.posterFrozen === '1') return el
    el.dataset.posterFrozen = '1'
    try {
      el.pause()
      if (Number.isFinite(el.duration) && el.duration > 0) {
        el.currentTime = Math.max(0, el.duration - 0.05)
      }
    } catch {
      return replaceLogoVideoWithPoster(el)
    }
    return el
  }
  return null
}

/**
 * Adopt the boot media already in #initial-loader.
 * Never remount over a soft/frozen poster — that caused logo size jump + replay.
 * @param {HTMLElement} host
 * @returns {HTMLVideoElement | null} video to drive, or null when poster-only
 */
export function ensureBootLogoSplashVideo(host) {
  if (!host) return null
  host.querySelectorAll('canvas').forEach((node) => node.remove())

  const existingVideo = host.querySelector('video.boot-logo-anim, video#boot-logo-anim, video')
  if (existingVideo) {
    existingVideo.id = 'boot-logo-anim'
    if (!/\bboot-logo-anim\b/.test(existingVideo.className)) {
      existingVideo.className = `${existingVideo.className} boot-logo-anim`.trim()
    }
    existingVideo.setAttribute('aria-hidden', 'true')
    if (!existingVideo.getAttribute('poster')) existingVideo.poster = LOGO_SPLASH_POSTER_SRC
    configureLogoVideoElement(existingVideo)
    return existingVideo
  }

  const img = host.querySelector('img.boot-logo-anim, img#boot-logo-anim, #boot-logo-anim')
  if (img) {
    // Soft or frozen poster — keep it. Remounting a new <video> is the 2-step flash.
    return null
  }

  const slot = host.querySelector('.boot-logo-slot') || host
  const video = document.createElement('video')
  video.id = 'boot-logo-anim'
  video.className = 'boot-logo-anim'
  video.setAttribute('aria-hidden', 'true')
  video.poster = LOGO_SPLASH_POSTER_SRC
  video.src = LOGO_SPLASH_MP4_SRC
  configureLogoVideoElement(video)
  slot.appendChild(video)
  return video
}

/** @deprecated Use ensureBootLogoSplashVideo */
export function ensureBootLogoSplashImage(host) {
  return ensureBootLogoSplashVideo(host)
}

export function isLogoSplashActivelyPlaying(video) {
  if (!video || video.tagName !== 'VIDEO') return false
  return !video.paused && !video.ended && video.readyState >= 2
}

export function clearLogoSplashBlobCache() {}

export async function fetchLogoSplashBlobUrl() {
  return ''
}

export function attachLogoSplashBlobSource() {}

async function waitForVideoData(media, ms = 600) {
  if (!media || media.readyState >= 2) return
  // Never call media.load() — that aborts boot autoplay and replays (2-step flash).
  await new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      media.removeEventListener('loadeddata', onReady)
      media.removeEventListener('canplay', onReady)
      resolve()
    }
    const onReady = () => finish()
    const timer = window.setTimeout(finish, ms)
    media.addEventListener('loadeddata', onReady, { once: true })
    media.addEventListener('canplay', onReady, { once: true })
  })
}

async function tryPlayMuted(media) {
  configureLogoVideoElement(media)
  await media.play()
  return true
}

/**
 * Start splash playback once (muted inline MP4).
 * Adopt in-flight boot playback — never rewind / remount / blob-swap a video
 * that already started (that was the logo size jump + duplicate animation).
 * @param {HTMLVideoElement | HTMLImageElement | null | undefined} media
 * @returns {Promise<boolean>}
 */
export async function beginLogoSplashPlayback(media) {
  if (!media) return false

  if (media.tagName === 'IMG') {
    if (hasLogoSplashPlayed() || media.dataset.posterFrozen === '1') {
      freezeLogoSplashToPoster(media)
    } else {
      media.classList.add('boot-logo-anim--pulse')
    }
    return true
  }

  if (media.tagName !== 'VIDEO') return false

  configureLogoVideoElement(media)
  if (hasLogoSplashPlayed() || media.ended || media.dataset.posterFrozen === '1') {
    markLogoSplashPlayed()
    freezeLogoSplashToPoster(media)
    return true
  }

  // Boot HTML already kicked this off — join it, do not restart from 0.
  const alreadyStarted = isLogoSplashActivelyPlaying(media)
    || (!media.paused && !media.ended)
    || (Number.isFinite(media.currentTime) && media.currentTime > 0.01)
  if (alreadyStarted) {
    if (media.paused && !media.ended) {
      try {
        await tryPlayMuted(media)
      } catch {
        replaceLogoVideoWithPoster(media, { freeze: false })
        return false
      }
    }
    return true
  }

  await waitForVideoData(media, 400)

  // Re-check after wait — boot autoplay may have started meanwhile.
  if (isLogoSplashActivelyPlaying(media) || (media.currentTime > 0.01)) {
    return true
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await tryPlayMuted(media)
      return true
    } catch {
      await new Promise((r) => window.setTimeout(r, 60 * (attempt + 1)))
    }
  }

  // Soft poster in the same slot — no remount later.
  replaceLogoVideoWithPoster(media, { freeze: false })
  return false
}

export async function remountLogoSplashSource() {}

export async function playLogoSplashFromBlob() {
  return ''
}

/**
 * Watch splash progress; fire onDone once on `ended` or after the brand beat.
 * Soft poster fallbacks must NOT skip the timer — that caused instant dismiss.
 * @param {HTMLVideoElement | HTMLImageElement | null | undefined} el
 * @param {{ onDone?: (ok: boolean) => void, failsafeMs?: number }} [opts]
 * @returns {() => void} cancel
 */
export function watchLogoSplashProgress(el, opts = {}) {
  const onDone = opts.onDone || (() => {})
  let done = false
  const failsafeMs = opts.failsafeMs ?? LOGO_SPLASH_ANIM_MS

  const remainingMs = () => {
    if (!el || el.tagName !== 'VIDEO' || !Number.isFinite(el.duration) || el.duration <= 0) {
      return failsafeMs
    }
    const left = Math.max(0, el.duration - (el.currentTime || 0))
    return Math.min(failsafeMs, left * 1000 + 400)
  }

  const finish = (ok) => {
    if (done) return
    done = true
    markLogoSplashPlayed()
    const media = el?.isConnected
      ? el
      : (typeof document !== 'undefined'
        ? document.querySelector('#boot-logo-anim, .boot-logo-anim')
        : null)
    if (media) freezeLogoSplashToPoster(media)
    cleanup()
    onDone(ok)
  }

  const onEnded = () => finish(true)
  const onError = () => {
    if (el?.tagName === 'VIDEO') replaceLogoVideoWithPoster(el, { freeze: false })
    // Keep the brand-beat timer running; do not finish early.
  }

  let failsafe = 0

  function cleanup() {
    window.clearTimeout(failsafe)
    if (el?.tagName === 'VIDEO') {
      el.removeEventListener('ended', onEnded)
      el.removeEventListener('error', onError)
    }
  }

  if (!el) {
    failsafe = window.setTimeout(() => finish(false), failsafeMs)
    return () => {
      if (done) return
      done = true
      cleanup()
    }
  }

  if (hasLogoSplashPlayed()) {
    finish(true)
    return () => {}
  }

  if (el.tagName === 'VIDEO') {
    if (el.ended) {
      finish(true)
      return () => {}
    }
    el.addEventListener('ended', onEnded)
    el.addEventListener('error', onError)
    failsafe = window.setTimeout(() => finish(true), remainingMs())
    const onMeta = () => {
      window.clearTimeout(failsafe)
      failsafe = window.setTimeout(() => finish(true), remainingMs())
    }
    if (Number.isFinite(el.duration) && el.duration > 0) onMeta()
    else el.addEventListener('loadedmetadata', onMeta, { once: true })
  } else {
    // Soft poster / reduced-motion img — still honor the brand beat.
    el.classList?.add?.('boot-logo-anim--pulse')
    failsafe = window.setTimeout(() => finish(true), failsafeMs)
  }

  return () => {
    if (done) return
    done = true
    cleanup()
  }
}

/**
 * Schedule splash completion after the logo animation duration (failsafe).
 *
 * @param {(completed: boolean) => void} onDone
 * @param {number} [ms]
 * @returns {() => void} cancel
 */
export function scheduleLogoSplashComplete(onDone, ms = LOGO_SPLASH_ANIM_MS) {
  if (hasLogoSplashPlayed()) {
    onDone(true)
    return () => {}
  }
  const t = window.setTimeout(() => {
    markLogoSplashPlayed()
    onDone(true)
  }, ms)
  return () => window.clearTimeout(t)
}
