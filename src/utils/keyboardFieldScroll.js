/**
 * Keep focused inputs visible above an overlaying native keyboard
 * (Capacitor KeyboardResize.None — WebView does not shrink).
 */

/**
 * Height to keep clear when the native keyboard plugin has not reported yet.
 * visualViewport does not shrink while KeyboardResize is None.
 */
export function resolveKeyboardInset({ reportedHeight = 0, viewportHeight = 0, native = false } = {}) {
  const reported = Number(reportedHeight)
  if (Number.isFinite(reported) && reported > 0) return reported
  if (!native) return 0
  const height = Number(viewportHeight) || 0
  if (!(height > 0)) return 320
  return Math.max(300, Math.round(height * 0.42))
}

export function isKeyboardFocusableField(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false
  const tag = el.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable === true
  )
}

/** Multi-line fields that should scroll as a whole unit above the keyboard. */
export function isLongTextField(el) {
  if (!el) return false
  return el.tagName === 'TEXTAREA' || el.isContentEditable === true
}

/**
 * Bottom edge that must sit above the keyboard.
 * Long text fields use the full element bottom so the whole box stays visible.
 * @param {Element} el
 * @returns {number}
 */
export function getFieldFocusBottom(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return 0
  return el.getBoundingClientRect().bottom
}

/**
 * Top edge for long fields — used so we don't scroll the top off-screen
 * when the field is taller than the visible band above the keyboard.
 * @param {Element} el
 * @returns {number}
 */
export function getFieldFocusTop(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return 0
  return el.getBoundingClientRect().top
}

/**
 * Collect overflow-y scroll ancestors between el and documentElement.
 * @param {Element} el
 * @returns {Element[]}
 */
export function findScrollParents(el) {
  const out = []
  let node = el?.parentElement
  while (node && node !== document.documentElement) {
    if (node === document.body) {
      node = node.parentElement
      continue
    }
    try {
      const style = window.getComputedStyle(node)
      const oy = style.overflowY
      const canScroll =
        (oy === 'auto' || oy === 'scroll' || oy === 'overlay')
        && node.scrollHeight > node.clientHeight + 1
      if (canScroll) out.push(node)
    } catch {
      /* ignore */
    }
    node = node.parentElement
  }
  return out
}

function applyScrollDelta(parents, delta) {
  let remaining = delta
  let scrolled = false
  for (const parent of parents) {
    if (remaining <= 0) break
    const before = parent.scrollTop
    const maxScroll = Math.max(0, parent.scrollHeight - parent.clientHeight)
    const next = Math.min(maxScroll, before + remaining)
    const applied = next - before
    if (applied > 0.5) {
      parent.scrollTop = next
      scrolled = true
      remaining -= applied
    }
  }
  return { scrolled, remaining }
}

/**
 * Scroll focused field so the whole control sits above the keyboard.
 * For tall textareas that cannot fit, pin the top in view and fill the band.
 *
 * @param {number} keyboardHeight
 * @param {{ margin?: number, activeElement?: Element | null, topMargin?: number }} [opts]
 * @returns {boolean}
 */
export function scrollFocusedFieldAboveKeyboard(keyboardHeight, opts = {}) {
  const el = opts.activeElement ?? (typeof document !== 'undefined' ? document.activeElement : null)
  if (!isKeyboardFocusableField(el)) return false

  const kb = Math.max(0, Number(keyboardHeight) || 0)
  const margin = opts.margin ?? 16
  const topMargin = opts.topMargin ?? 12
  const viewportH = typeof window !== 'undefined'
    ? (window.visualViewport?.height || window.innerHeight || 0)
    : 0
  if (!(viewportH > 0)) return false

  const safeTop = topMargin
  const safeBottom = viewportH - kb - margin
  const available = Math.max(80, safeBottom - safeTop)

  // Cap tall textareas while focused so the whole box can fit above the keyboard.
  if (isLongTextField(el) && el.tagName === 'TEXTAREA') {
    const natural = el.scrollHeight || el.getBoundingClientRect().height
    if (natural > available) {
      el.style.maxHeight = `${Math.floor(available)}px`
      el.dataset.keyboardMaxHeight = '1'
    }
  }

  const rectBottom = getFieldFocusBottom(el)
  const rectTop = getFieldFocusTop(el)
  const parents = findScrollParents(el)

  let scrolled = false

  if (rectBottom > safeBottom) {
    const result = applyScrollDelta(parents, rectBottom - safeBottom)
    scrolled = result.scrolled || scrolled
    // Padding on the dialog body creates the room; scrollIntoView uses it
    // even when the parent could not absorb the whole delta.
    try {
      el.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: 'auto',
      })
      scrolled = true
    } catch {
      try {
        el.scrollIntoView(false)
        scrolled = true
      } catch {
        /* ignore */
      }
    }
  }

  // If scrolling for the bottom pushed the top off-screen, nudge back down a bit
  // is wrong — we need the top visible. Re-read rect after scroll.
  const topAfter = getFieldFocusTop(el)
  if (topAfter < safeTop && isLongTextField(el)) {
    // Scroll parents upward (negative) isn't available the same way; scrollIntoView start.
    try {
      el.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'auto' })
      scrolled = true
    } catch {
      /* ignore */
    }
  }

  return scrolled
}

/** Clear temporary max-height applied while the keyboard was open. */
export function clearKeyboardFieldMaxHeight(root = typeof document !== 'undefined' ? document : null) {
  if (!root?.querySelectorAll) return
  root.querySelectorAll('textarea[data-keyboard-max-height="1"]').forEach((el) => {
    el.style.maxHeight = ''
    delete el.dataset.keyboardMaxHeight
  })
}
