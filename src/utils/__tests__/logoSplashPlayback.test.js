/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  scheduleLogoSplashComplete,
  LOGO_SPLASH_ANIM_MS,
  LOGO_SPLASH_MP4_SRC,
  LOGO_SPLASH_WEBP_SRC,
  configureLogoVideoElement,
  replaceLogoVideoWithPoster,
  ensureBootLogoSplashImage,
  freezeLogoSplashToPoster,
  prefersLogoSplashImage,
  prefersDirectLogoVideo,
  hasLogoSplashPlayed,
  markLogoSplashPlayed,
  getLogoSplashScale,
  getBootLogoLayout,
  setBootLogoLayout,
  clearBootLogoLayout,
  logoDrawRect,
  isLogoSplashGreyPlaceholder,
  isUsableLogoSplashPlateSample,
  BOOT_LOGO_LAYOUT_KEY,
  LOGO_SPLASH_SCALE_DESKTOP,
  LOGO_SPLASH_SCALE_MOBILE,
} from '../logoSplashPlayback'

describe('logoSplashPlayback', () => {
  beforeEach(() => {
    clearBootLogoLayout()
    try { delete window.__logoSplashPlayed } catch { window.__logoSplashPlayed = undefined }
    vi.useFakeTimers()
  })

  afterEach(() => {
    clearBootLogoLayout()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('prefers muted MP4 video for smooth iOS hardware decode', () => {
    expect(prefersDirectLogoVideo()).toBe(true)
    expect(prefersLogoSplashImage()).toBe(false)
    expect(LOGO_SPLASH_MP4_SRC).toContain('.mp4')
    expect(LOGO_SPLASH_WEBP_SRC).toContain('.webp')
    expect(LOGO_SPLASH_ANIM_MS).toBe(4200)
  })

  it('ensures boot host keeps a configured MP4 video', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const video = ensureBootLogoSplashImage(host)
    expect(video.tagName).toBe('VIDEO')
    expect(video.getAttribute('src')).toContain('.mp4')
    expect(video.muted).toBe(true)
    expect(video.controls).toBe(false)
    freezeLogoSplashToPoster(video)
    expect(video.dataset.posterFrozen).toBe('1')
    host.remove()
  })

  it('does not remount a soft poster into a new video (avoids size jump + replay)', () => {
    const host = document.createElement('div')
    const slot = document.createElement('div')
    slot.className = 'boot-logo-slot'
    const img = document.createElement('img')
    img.id = 'boot-logo-anim'
    img.className = 'boot-logo-anim boot-logo-anim--pulse'
    img.dataset.softPoster = '1'
    img.src = '/brand/knockscout-LogoMark-on-black-poster.png'
    slot.appendChild(img)
    host.appendChild(slot)
    document.body.appendChild(host)
    expect(ensureBootLogoSplashImage(host)).toBeNull()
    expect(host.querySelector('video')).toBeNull()
    expect(host.querySelector('img#boot-logo-anim')).toBeTruthy()
    host.remove()
  })

  it('adopts an existing boot video without replacing it', () => {
    const host = document.createElement('div')
    const slot = document.createElement('div')
    slot.className = 'boot-logo-slot'
    const video = document.createElement('video')
    video.id = 'boot-logo-anim'
    video.className = 'boot-logo-anim'
    video.src = '/brand/knockscout-LogoMark-on-black.mp4'
    slot.appendChild(video)
    host.appendChild(slot)
    document.body.appendChild(host)
    const adopted = ensureBootLogoSplashImage(host)
    expect(adopted).toBe(video)
    expect(host.querySelectorAll('video')).toHaveLength(1)
    host.remove()
  })

  it('marks splash played at most once per page load', () => {
    expect(hasLogoSplashPlayed()).toBe(false)
    markLogoSplashPlayed()
    expect(hasLogoSplashPlayed()).toBe(true)
    markLogoSplashPlayed()
    expect(hasLogoSplashPlayed()).toBe(true)
  })

  it('configures video without loop or controls', () => {
    const video = document.createElement('video')
    video.loop = true
    video.setAttribute('loop', '')
    video.controls = true
    configureLogoVideoElement(video)
    expect(video.loop).toBe(false)
    expect(video.hasAttribute('loop')).toBe(false)
    expect(video.muted).toBe(true)
    expect(video.controls).toBe(false)
  })

  it('replaces a paused video with the poster image', () => {
    const wrap = document.createElement('div')
    const video = document.createElement('video')
    video.id = 'boot-logo-anim'
    video.className = 'boot-logo-anim'
    video.setAttribute('poster', '/brand/knockscout-LogoMark-on-black-poster.png')
    wrap.appendChild(video)
    document.body.appendChild(wrap)
    const img = replaceLogoVideoWithPoster(video)
    expect(img).toBeTruthy()
    expect(img.tagName).toBe('IMG')
    expect(img.src).toContain('knockscout-LogoMark-on-black-poster.png')
    expect(wrap.querySelector('video')).toBeNull()
    wrap.remove()
  })

  it('schedules splash completion after the animation duration', () => {
    const onDone = vi.fn()
    const cancel = scheduleLogoSplashComplete(onDone, 1000)
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(999)
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onDone).toHaveBeenCalledWith(true)
    expect(hasLogoSplashPlayed()).toBe(true)
    cancel()
  })

  it('cancel prevents late completion', () => {
    const onDone = vi.fn()
    // Fresh page flag for this case
    try { delete window.__logoSplashPlayed } catch { window.__logoSplashPlayed = undefined }
    const cancel = scheduleLogoSplashComplete(onDone, 500)
    cancel()
    vi.advanceTimersByTime(1000)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('uses unit cover scale', () => {
    expect(getLogoSplashScale()).toBe(1)
    expect(LOGO_SPLASH_SCALE_MOBILE).toBe(1)
    expect(LOGO_SPLASH_SCALE_DESKTOP).toBe(1)
  })

  it('locks boot logo layout once and clears it', () => {
    expect(getBootLogoLayout()).toBeNull()
    expect(setBootLogoLayout(390, 700)).toEqual({ w: 390, h: 700 })
    expect(window[BOOT_LOGO_LAYOUT_KEY]).toEqual({ w: 390, h: 700 })
    expect(setBootLogoLayout(390, 844)).toEqual({ w: 390, h: 700 })
    clearBootLogoLayout()
    expect(getBootLogoLayout()).toBeNull()
  })

  it('keeps logo dy anchored to locked height when the viewport grows', () => {
    const locked = { lockedW: 390, lockedH: 700, videoW: 1000, videoH: 1000, scale: 1, dpr: 2 }
    const first = logoDrawRect(locked)
    const taller = logoDrawRect({ ...locked, lockedH: 844 })
    expect(first.dy).toBe((700 * 2 - first.dh) / 2)
    expect(taller.dy).toBeGreaterThan(first.dy)
  })

  it('detects grey placeholder frames without blocking real frames', () => {
    expect(isLogoSplashGreyPlaceholder(0, 0, 0)).toBe(false)
    expect(isLogoSplashGreyPlaceholder(17, 17, 17)).toBe(true)
    expect(isLogoSplashGreyPlaceholder(17, 81, 239)).toBe(false)
    expect(isUsableLogoSplashPlateSample(0, 0, 0)).toBe(true)
    expect(isUsableLogoSplashPlateSample(17, 17, 17)).toBe(false)
  })
})
