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
/** Hard ceiling so holdWhileActive / ownership leaks cannot trap the splash. */
const HARD_DISMISS_MS = LOGO_SPLASH_ANIM_MS + 12000
const BOOT_LOADER_ID = 'initial-loader'
const LOGO_PLATE = '#000000'

function loadingPortalTarget() {
  return document.getElementById('modal-root') || document.body
}

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function restoreInitialLoaderRemover() {
  window.__removeInitialLoader = function removeInitialLoader() {
    document.getElementById(BOOT_LOADER_ID)?.remove()
  }
}

/**
 * Release HTML boot splash ownership. Generation-gated so React Strict Mode
 * remounts can reclaim before a deferred cleanup runs.
 */
function releaseBootSplashOwnership(generation) {
  if (window.__bootSplashOwnerGen !== generation) return
  window.__bootSplashOwnedByReact = false
  document.getElementById(BOOT_LOADER_ID)?.remove()
  restoreInitialLoaderRemover()
  clearBootLogoLayout()
}

/**
 * Full-screen KnockScout boot splash.
 * Plays the logo MP4 once, freezes on the last frame / poster, and only fades
 * out once `hold` is false (auth + map + leads ready) so the app reveals ready.
 *
 * Keep this component mounted and toggle `active` — unmounting while it owns
 * `#initial-loader` used to leave the looping splash stuck forever (public
 * report/quote/form routes).
 *
 * @param {{
 *   active: boolean,
 *   hold?: boolean,
 *   holdForAuth?: boolean,
 *   message?: string,
 *   onVisibleChange?: (visible: boolean) => void,
 *   holdWhileActive?: boolean,
 * }} props
 */
export function AppLoadingScreen({
  active,
  hold = false,
  holdForAuth = false,
  message = APP_LOADING_MESSAGES.mapAuth,
  onVisibleChange,
  holdWhileActive = false,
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
  const hardDismissedRef = useRef(false)
  const ownershipGenRef = useRef(0)
  const holdWhileActiveRef = useRef(holdWhileActive)
  const onVisibleChangeRef = useRef(onVisibleChange)
  onVisibleChangeRef.current = onVisibleChange
  activeRef.current = active
  holdRef.current = keepHeld
  playCompletedRef.current = playCompleted
  holdWhileActiveRef.current = holdWhileActive

  const tryExit = ({ force = false } = {}) => {
    if (exitingRef.current) return
    if (!force && !playCompletedRef.current) return
    // Cover until the shell is ready — otherwise users see black map → tiles → leads.
    if (!force && (holdRef.current || activeRef.current)) return
    // Public routes pass holdWhileActive so we do not uncover an empty page.
    if (!force && holdWhileActiveRef.current && activeRef.current) return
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
      window.__bootSplashOwnedByReact = false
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
      const gen = (window.__bootSplashOwnerGen = (window.__bootSplashOwnerGen || 0) + 1)
      ownershipGenRef.current = gen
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
        return () => {
          cancelWatch()
          queueMicrotask(() => releaseBootSplashOwnership(gen))
        }
      }

      if (hasLogoSplashPlayed() || video.ended) {
        markCompleted()
        return () => {
          queueMicrotask(() => releaseBootSplashOwnership(gen))
        }
      }

      const cancelWatch = watchLogoSplashProgress(video, {
        onDone: () => markCompleted(),
        failsafeMs: LOGO_SPLASH_ANIM_MS,
      })
      beginLogoSplashPlayback(video)
      return () => {
        cancelWatch()
        // Defer so Strict Mode remount can reclaim ownership before teardown.
        queueMicrotask(() => releaseBootSplashOwnership(gen))
      }
    }

    setHost('portal')
    window.__removeInitialLoader?.()
    return undefined
  }, [message, reduceMotion])

  useEffect(() => {
    onVisibleChangeRef.current?.(mounted)
  }, [mounted])

  // Absolute dismiss: even with holdWhileActive, never leave the splash up forever
  // (hung public-report fetch / ownership bugs previously looped the logo endlessly).
  useEffect(() => {
    if (!mounted || reduceMotion) return undefined
    const t = window.setTimeout(() => {
      hardDismissedRef.current = true
      playCompletedRef.current = true
      setPlayCompleted(true)
      holdRef.current = false
      activeRef.current = false
      tryExit({ force: true })
    }, holdWhileActive ? HARD_DISMISS_MS : BOOT_HOLD_MAX_MS)
    return () => window.clearTimeout(t)
  }, [mounted, reduceMotion, holdWhileActive])

  useEffect(() => {
    if (hardDismissedRef.current) {
      if (!mounted || exiting) return undefined
      tryExit({ force: true })
      return undefined
    }
    if (playCompletedRef.current || playCompleted) {
      if (!exiting && mounted) tryExit()
    }
    if (active || keepHeld || (holdWhileActive && active)) {
      exitingRef.current = false
      setExiting(false)
      setMounted(true)
      return undefined
    }
    if (!mounted || exiting) return undefined
    tryExit()
    return undefined
  }, [active, keepHeld, mounted, exiting, playCompleted, reduceMotion, holdWhileActive])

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
          window.__bootSplashOwnedByReact = false
          restoreInitialLoaderRemover()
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
