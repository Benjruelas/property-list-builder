/**
 * Portaled options menus must render inside #modal-root above open dialogs.
 * Z-index is resolved dynamically from the trigger + open dialog stack.
 */

export const OPTIONS_MENU_MIN_Z = 10032
export const OPTIONS_MENU_Z_OFFSET = 10
export const VIEWPORT_PAD = 8

export function getOptionsMenuPortalContainer() {
  if (typeof document === 'undefined') return null
  return document.getElementById('modal-root') || document.body
}

function readZIndex(el) {
  if (!el) return NaN
  const z = parseInt(window.getComputedStyle(el).zIndex, 10)
  return Number.isNaN(z) ? NaN : z
}

/**
 * Highest relevant stacking z-index from trigger ancestors and open dialogs.
 */
export function resolveOptionsMenuZIndex(anchorEl) {
  let maxZ = 10021 // topLayer dialog content baseline

  const bump = (z) => {
    if (!Number.isNaN(z) && z > 0) maxZ = Math.max(maxZ, z)
  }

  const root = getOptionsMenuPortalContainer()
  if (root) {
    root.querySelectorAll('[data-app-dialog-backdrop], [role="dialog"]').forEach((node) => {
      bump(readZIndex(node))
    })
  }

  document.body?.querySelectorAll?.('[data-app-dialog-backdrop], [role="dialog"]').forEach((node) => {
    bump(readZIndex(node))
  })

  let node = anchorEl
  while (node && node !== document.documentElement) {
    bump(readZIndex(node))
    node = node.parentElement
  }

  const panel = Math.max(maxZ + OPTIONS_MENU_Z_OFFSET, OPTIONS_MENU_MIN_Z)
  const scrim = panel - 1
  return { panel, scrim, wrapper: scrim - 1 }
}

/**
 * Position menu below trigger, flip above if needed, clamp to viewport.
 */
export function computeOptionsMenuPosition(triggerEl, menuEl, menuWidth = 160) {
  if (!triggerEl) return null
  const rect = triggerEl.getBoundingClientRect()
  let left = rect.right - menuWidth
  if (left < VIEWPORT_PAD) left = VIEWPORT_PAD
  if (left + menuWidth > window.innerWidth - VIEWPORT_PAD) {
    left = window.innerWidth - menuWidth - VIEWPORT_PAD
  }

  let top = rect.bottom + 4
  const menuHeight = menuEl?.getBoundingClientRect?.().height || 88
  if (top + menuHeight > window.innerHeight - VIEWPORT_PAD) {
    top = Math.max(VIEWPORT_PAD, rect.top - menuHeight - 4)
  }

  return { top, left }
}

/** Responsive width for the CRM panel filter popup. */
export function getPanelFilterMenuWidth(viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 390) {
  const vw = Number(viewportWidth) || 390
  const pad = 24
  if (vw < 768) return Math.max(280, vw - pad)
  return Math.min(360, vw - pad)
}

/**
 * Position the filter popup so a tall menu stays fully in the viewport
 * (prefer below trigger; flip or clamp when needed).
 */
export function computeFilterMenuPosition(triggerEl, menuEl, menuWidth) {
  if (!triggerEl) return null
  const width = menuWidth || getPanelFilterMenuWidth()
  const rect = triggerEl.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const pad = VIEWPORT_PAD

  let left = rect.right - width
  if (vw < 768) {
    // Phone / iOS: nearly full-bleed, centered in the side padding.
    left = Math.max(pad, (vw - width) / 2)
  } else {
    if (left < pad) left = pad
    if (left + width > vw - pad) left = Math.max(pad, vw - width - pad)
  }

  const measured = menuEl?.getBoundingClientRect?.().height
  const menuHeight = measured && measured > 0 ? measured : Math.min(vh * 0.7, 520)
  const spaceBelow = vh - rect.bottom - pad
  const spaceAbove = rect.top - pad

  let top = rect.bottom + 4
  if (menuHeight > spaceBelow && spaceAbove > spaceBelow) {
    top = Math.max(pad, rect.top - menuHeight - 4)
  }
  // Final clamp so a max-height sheet never leaves the viewport.
  const maxTop = Math.max(pad, vh - menuHeight - pad)
  top = Math.min(Math.max(pad, top), maxTop)

  return { top, left, width }
}
