/**
 * Capacitor shell polish: status bar + keyboard on native iOS/Android.
 *
 * Keyboard must overlay (resize: none). Native WebView resize shrinks the map,
 * lifts the fixed action bar, and shows black below the cropped shell.
 * We set --keyboard-height and scroll the focused field within panel overflow.
 */

import { isNativeApp } from './apiBase'
import {
  clearKeyboardFieldMaxHeight,
  isKeyboardFocusableField,
  resolveKeyboardInset,
  scrollFocusedFieldAboveKeyboard,
} from './keyboardFieldScroll'

let shellReady = false
let keyboardListenersBound = false
let keyboardOpenHeight = 0
let keyboardHeightIsEstimate = false
let focusInBound = false
let inputScrollBound = false

function setKeyboardOpen(height) {
  const kb = Math.max(0, Number(height) || 0)
  keyboardOpenHeight = kb
  document.documentElement.style.setProperty('--keyboard-height', `${kb}px`)
  document.documentElement.classList.toggle('native-keyboard-open', kb > 0)
}

function scheduleScrollAboveKeyboard(height) {
  const kb = Math.max(0, Number(height) || 0)
  // Double rAF + short delay: wait for keyboard animation / layout + CSS padding.
  requestAnimationFrame(() => {
    scrollFocusedFieldAboveKeyboard(kb)
    requestAnimationFrame(() => {
      scrollFocusedFieldAboveKeyboard(kb)
      window.setTimeout(() => scrollFocusedFieldAboveKeyboard(kb), 80)
      window.setTimeout(() => scrollFocusedFieldAboveKeyboard(kb), 220)
    })
  })
}

function onFocusIn(event) {
  if (!isKeyboardFocusableField(event?.target)) return
  if (keyboardOpenHeight > 0 && !keyboardHeightIsEstimate) {
    scheduleScrollAboveKeyboard(keyboardOpenHeight)
    return
  }
  const viewportH = window.visualViewport?.height || window.innerHeight || 0
  const kb = resolveKeyboardInset({ viewportHeight: viewportH, native: true })
  keyboardHeightIsEstimate = true
  setKeyboardOpen(kb)
  scheduleScrollAboveKeyboard(kb)
}

function onFocusOut(e) {
  const leaving = e?.target
  if (leaving?.dataset?.keyboardMaxHeight === '1') {
    leaving.style.maxHeight = ''
    delete leaving.dataset.keyboardMaxHeight
  }
}

function onFieldInput() {
  if (!(keyboardOpenHeight > 0)) return
  scrollFocusedFieldAboveKeyboard(keyboardOpenHeight)
}

export async function initNativeShell() {
  if (!isNativeApp() || shellReady) return
  shellReady = true

  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    await StatusBar.setStyle({ style: Style.Dark })
    await StatusBar.setBackgroundColor({ color: '#000000' }).catch(() => {})
    await StatusBar.show().catch(() => {})
  } catch (err) {
    console.warn('[nativeShell] status bar', err?.message || err)
  }

  try {
    const { Keyboard, KeyboardResize, KeyboardStyle } = await import('@capacitor/keyboard')
    await Keyboard.setResizeMode({ mode: KeyboardResize.None }).catch(() => {})
    await Keyboard.setStyle({ style: KeyboardStyle.Dark }).catch(() => {})
    await Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => {})
    // Capacitor's auto-scroll fights fixed map chrome; we scroll fields ourselves.
    await Keyboard.setScroll({ isDisabled: true }).catch(() => {})

    if (!keyboardListenersBound) {
      keyboardListenersBound = true
      await Keyboard.addListener('keyboardWillShow', (info) => {
        keyboardHeightIsEstimate = false
        setKeyboardOpen(info?.keyboardHeight)
        scheduleScrollAboveKeyboard(info?.keyboardHeight)
      })
      await Keyboard.addListener('keyboardDidShow', (info) => {
        keyboardHeightIsEstimate = false
        setKeyboardOpen(info?.keyboardHeight)
        scheduleScrollAboveKeyboard(info?.keyboardHeight)
      })
      await Keyboard.addListener('keyboardWillHide', () => {
        keyboardHeightIsEstimate = false
        setKeyboardOpen(0)
        clearKeyboardFieldMaxHeight()
      })
      await Keyboard.addListener('keyboardDidHide', () => {
        keyboardHeightIsEstimate = false
        setKeyboardOpen(0)
        clearKeyboardFieldMaxHeight()
      })
    }

    if (!focusInBound) {
      focusInBound = true
      document.addEventListener('focusin', onFocusIn, true)
      document.addEventListener('focusout', onFocusOut, true)
    }
    if (!inputScrollBound) {
      inputScrollBound = true
      // Keep caret visible as Notes / long textareas grow downward.
      document.addEventListener('input', onFieldInput, true)
    }
  } catch (err) {
    console.warn('[nativeShell] keyboard', err?.message || err)
  }
}

/** Hide the status bar while native Photo Mode preview is full-bleed. */
export async function setNativeStatusBarHidden(hidden) {
  if (!isNativeApp()) return
  try {
    const { StatusBar } = await import('@capacitor/status-bar')
    if (hidden) await StatusBar.hide()
    else await StatusBar.show()
  } catch {
    /* ignore */
  }
}
