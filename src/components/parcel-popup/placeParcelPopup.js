function rectsOverlap(a, b, pad = 0) {
  return !(
    a.right <= b.left - pad
    || a.left >= b.right + pad
    || a.bottom <= b.top - pad
    || a.top >= b.bottom + pad
  )
}

/**
 * Keep the parcel card on the tapped point. Nudge only when it would cover
 * the side tool bar or Office button.
 */
export function placeParcelPopup({
  anchorX,
  anchorY,
  width,
  height,
  viewportWidth,
  viewportHeight,
  searchBottom = 0,
  blockers = [],
  gap = 40,
  pad = 10,
}) {
  const safeLeft = 12
  const safeRight = viewportWidth - 12
  const safeTop = Math.max(12, searchBottom + 8)
  const safeBottom = viewportHeight - 12

  let left = anchorX - width / 2
  let top = anchorY - height - gap

  if (top < safeTop) {
    const below = anchorY + 28
    top = below + height <= safeBottom ? below : safeTop
  }
  if (top + height > safeBottom) {
    top = Math.max(safeTop, safeBottom - height)
  }

  const cardRect = () => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
  })

  for (const blocker of blockers) {
    if (!blocker || !rectsOverlap(cardRect(), blocker, pad)) continue
    const blockerOnLeft = (blocker.left + blocker.right) / 2 < viewportWidth / 2
    if (blockerOnLeft) {
      const minLeft = blocker.right + pad
      if (left < minLeft) left = minLeft
    } else {
      const maxRight = blocker.left - pad
      if (left + width > maxRight) left = maxRight - width
    }
  }

  if (left < safeLeft) left = safeLeft
  if (left + width > safeRight) left = Math.max(safeLeft, safeRight - width)

  for (const blocker of blockers) {
    if (!blocker || !rectsOverlap(cardRect(), blocker, pad)) continue
    const above = blocker.top - pad - height
    if (above >= safeTop) top = above
  }

  for (const blocker of blockers) {
    if (!blocker || !rectsOverlap(cardRect(), blocker, pad)) continue
    const blockerOnLeft = (blocker.left + blocker.right) / 2 < viewportWidth / 2
    if (blockerOnLeft) {
      const minLeft = blocker.right + pad
      if (left < minLeft) left = minLeft
    } else {
      const maxRight = blocker.left - pad
      if (left + width > maxRight) left = maxRight - width
    }
  }

  if (left < safeLeft) left = safeLeft
  if (left + width > safeRight) left = Math.max(safeLeft, safeRight - width)

  return { left, top }
}
