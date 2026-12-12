import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { APP_LOADING_MESSAGES } from '@/config/appLoadingMessages'
import {
  beginLogoSplashPlayback,
  clearBootLogoLayout,
  configureLogoVideoElement,
  ensureBootLogoSplashVideo,
  freezeLogoSplashToPoster,
  hasLogoSplashPlayed,
  LOGO_SPLASH_ANIM_MS,
  LOGO_SPLASH_MP4_SRC,
  LOGO_SPLASH_POSTER_SRC,
  watchLogoSplashProgress,
} from '@/utils/logoSplashPlayback'

/** Match `.app-loading-screen.is-exiting` / `#initial-loader.is-exiting` duration. */
const FADE_OUT_MS = 700
/** Absolute ceiling so a hung basemap/leads fetch cannot trap the splash forever. */
const BOOT_HOLD_MAX_MS = 20000
const BOOT_LOADER_ID = 'initial-loader'
const LOGO_PLATE = '#000000'

function loadingPortalTarget() {
  return document.getElementById('modal-root') || document.body
}

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Full-screen KnockScout boot splash.
 * Plays the logo MP4 once, freezes on the last frame / poster, and only fades
 * out once `hold` is false (auth + map + leads ready) so the app reveals ready.
 *
 * @param {{
 *   active: boolean,
 *   hold?: boolean,
 *   holdForAuth?: boolean,
 *   message?: string,
 *   onVisibleChange?: (visible: boolean) => void,
 * }} props
 */
export function AppLoadingScreen({
  active,
  hold = false,
  holdForAuth = false,
  message = APP_LOADING_MESSAGES.mapAuth,
  onVisibleChange,
}) {
  const reduceMotion = prefersReducedMotion()
  const alreadyPlayed = !reduceMotion && hasLogoSplashPlayed()
  const keepHeld = hold || holdForAuth
  const [mounted, setMounted] = useState(active || keepHeld)
  const [exiting, setExiting] = useState(false)
  const [playCompleted, setPlayCompleted] = useState(() => reduceMotion || alreadyPlayed)
  const [host, setHost] = useState(() => (
    typeof document !== 'undefined'
    && document.getElementById(BOOT_LOADER_ID)
    && !prefersReducedMotion()
      ? 'boot'
      : 'portal'
  ))

  const screenRef = useRef(null)
  const videoRef = useRef(null)
  const activeRef = useRef(active)
  const holdRef = useRef(keepHeld)
  const playCompletedRef = useRef(playCompleted)
  const exitingRef = useRef(false)
  const onVisibleChangeRef = useRef(onVisibleChange)
  onVisibleChangeRef.current = onVisibleChange
  activeRef.current = active
  holdRef.current = keepHeld
  playCompletedRef.current = playCompleted

  const tryExit = () => {
    if (exitingRef.current) return
    if (!playCompletedRef.current) return
    // Cover until the shell is ready — otherwise users see black map → tiles → leads.
    if (holdRef.current || activeRef.current) return
    exitingRef.current = true
    setExiting(true)
  }

  const freezeLogo = (root) => {
    const hostEl = root || screenRef.current || document.getElementById(BOOT_LOADER_ID)
    if (!hostEl) return
    const media = hostEl.querySelector('video, img.boot-logo-anim, #boot-logo-anim')
    if (media) freezeLogoSplashToPoster(media)
  }

  useLayoutEffect(() => {
    if (reduceMotion) {
      window.__removeInitialLoader?.()
      clearBootLogoLayout()
      setHost('portal')
      return undefined
    }

    const markCompleted = () => {
      if (playCompletedRef.current) return
      playCompletedRef.current = true
      setPlayCompleted(true)
      freezeLogo()
      tryExit()
    }

    const boot = document.getElementById(BOOT_LOADER_ID)
    if (boot) {
      setHost('boot')
      window.__bootSplashOwnedByReact = true
      window.__removeInitialLoader = null
      boot.classList.add(
        'app-loading-screen',
        'app-loading-screen--visible',
        'app-loading-screen--video',
      )
      boot.setAttribute('role', 'status')
      boot.setAttribute('aria-live', 'polite')
      boot.setAttribute('aria-label', message)
      screenRef.current = boot

      const video = ensureBootLogoSplashVideo(boot)
      videoRef.current = video

      if (!video) {
        // Poster-only boot (reduced-motion / prior freeze) — still wait the brand beat.
        const cancelWatch = watchLogoSplashProgress(
          boot.querySelector('img.boot-logo-anim, #boot-logo-anim'),
          { onDone: () => markCompleted(), failsafeMs: LOGO_SPLASH_ANIM_MS },
        )
        return () => cancelWatch()
      }

      if (hasLogoSplashPlayed() || video.ended) {
        markCompleted()
        return undefined
      }

      const cancelWatch = watchLogoSplashProgress(video, {
        onDone: () => markCompleted(),
        failsafeMs: LOGO_SPLASH_ANIM_MS,
      })
      beginLogoSplashPlayback(video)
      return () => cancelWatch()
    }

    setHost('portal')
    window.__removeInitialLoader?.()
    return undefined
  }, [message, reduceMotion])

  useEffect(() => {
    onVisibleChangeRef.current?.(mounted)
  }, [mounted])

  useEffect(() => {
    if (playCompletedRef.current || playCompleted) {
      if (!exiting && mounted) tryExit()
      return undefined
    }
    if (active || keepHeld) {
      exitingRef.current = false
      setExiting(false)
      setMounted(true)
      return undefined
    }
    if (!mounted || exiting) return undefined
    tryExit()
    return undefined
  }, [active, keepHeld, mounted, exiting, playCompleted, reduceMotion])

  // Absolute failsafe: never trap behind a hung network forever.
  useEffect(() => {
    if (reduceMotion || exiting) return undefined
    const t = window.setTimeout(() => {
      playCompletedRef.current = true
      setPlayCompleted(true)
      holdRef.current = false
      activeRef.current = false
      tryExit()
    }, BOOT_HOLD_MAX_MS)
    return () => window.clearTimeout(t)
  }, [reduceMotion, exiting])

  useLayoutEffect(() => {
    if (host !== 'portal' || reduceMotion || playCompleted) return undefined
    const video = videoRef.current
    if (!video) return undefined
    if (hasLogoSplashPlayed()) {
      playCompletedRef.current = true
      setPlayCompleted(true)
      return undefined
    }
    configureLogoVideoElement(video)
    const cancelWatch = watchLogoSplashProgress(video, {
      onDone: () => {
        if (playCompletedRef.current) return
        playCompletedRef.current = true
        setPlayCompleted(true)
        freezeLogoSplashToPoster(video)
        tryExit()
      },
      failsafeMs: LOGO_SPLASH_ANIM_MS,
    })
    beginLogoSplashPlayback(video)
    return () => cancelWatch()
  }, [host, reduceMotion, playCompleted])

  useLayoutEffect(() => {
    if (!exiting) return undefined

    const el = host === 'boot'
      ? (screenRef.current || document.getElementById(BOOT_LOADER_ID))
      : screenRef.current
    if (!el) return undefined

    el.classList.remove('is-exiting')
    void el.offsetHeight

    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        el.classList.add('is-exiting')
        el.setAttribute('aria-hidden', 'true')
      })
    })

    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [exiting, host])

  useEffect(() => {
    if (!exiting) return undefined
    const t = window.setTimeout(
      () => {
        if (host === 'boot') {
          const boot = document.getElementById(BOOT_LOADER_ID) || screenRef.current
          boot?.remove()
        }
        setMounted(false)
        setExiting(false)
        exitingRef.current = false
        clearBootLogoLayout()
      },
      reduceMotion ? 0 : FADE_OUT_MS
    )
    return () => window.clearTimeout(t)
  }, [exiting, host, reduceMotion])

  if (typeof document === 'undefined' || !mounted) return null

  if (host === 'boot' && !reduceMotion) return null

  const showStatic = reduceMotion || playCompleted || hasLogoSplashPlayed()

  return createPortal(
    <div
      ref={screenRef}
      className="app-loading-screen app-loading-screen--visible app-loading-screen--video"
      role="status"
      aria-live="polite"
      aria-label={message}
      aria-hidden={exiting || undefined}
      style={{ background: LOGO_PLATE }}
    >
      <div className="app-loading-screen__content app-loading-screen__content--video">
        <div className="app-loading-screen__video-slot">
          <div className="boot-logo-slot">
            {showStatic ? (
              <img
                src={LOGO_SPLASH_POSTER_SRC}
                alt="KnockScout"
                className="app-loading-screen__logo-anim app-loading-screen__logo-anim--static"
              />
            ) : (
              <video
                ref={videoRef}
                className="app-loading-screen__logo-anim"
                src={LOGO_SPLASH_MP4_SRC}
                poster={LOGO_SPLASH_POSTER_SRC}
                muted
                playsInline
                preload="auto"
                aria-hidden="true"
              />
            )}
          </div>
        </div>
      </div>
    </div>,
    loadingPortalTarget()
  )
}

export default AppLoadingScreen
