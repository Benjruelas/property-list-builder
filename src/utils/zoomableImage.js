export const MIN_SCALE = 1
export const MAX_SCALE = 6
export const DOUBLE_TAP_SCALE = 2
export const ZOOMED_THRESHOLD = 1.01
export const ZOOM_BUTTON_FACTOR = 1.25
export const ZOOM_PRESETS = [1, 2, 4]

export function touchDistance(t1, t2) {
  const dx = t2.clientX - t1.clientX
  const dy = t2.clientY - t1.clientY
  return Math.hypot(dx, dy)
}

export function touchCenter(t1, t2) {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  }
}

export function clampScale(scale) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

export function isZoomed(scale) {
  return scale > ZOOMED_THRESHOLD
}

export function shouldAllowGallerySwipe({ scale, touchCount }) {
  return touchCount === 1 && !isZoomed(scale)
}

export function clampPan({
  translateX,
  translateY,
  scale,
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
}) {
  if (scale <= MIN_SCALE || !containerWidth || !containerHeight || !imageWidth || !imageHeight) {
    return { translateX: 0, translateY: 0 }
  }

  const scaledW = imageWidth * scale
  const scaledH = imageHeight * scale
  const maxX = Math.max(0, (scaledW - containerWidth) / 2)
  const maxY = Math.max(0, (scaledH - containerHeight) / 2)

  return {
    translateX: Math.min(maxX, Math.max(-maxX, translateX)),
    translateY: Math.min(maxY, Math.max(-maxY, translateY)),
  }
}

export function applyPinchScale({
  startScale,
  startDistance,
  currentDistance,
}) {
  if (!startDistance) return clampScale(startScale)
  return clampScale(startScale * (currentDistance / startDistance))
}

/** Keep the pinch point under the fingers while scale changes. Origins are relative to the stage center. */
export function translateForPinch({
  startScale,
  nextScale,
  startTranslateX,
  startTranslateY,
  startOriginX,
  startOriginY,
  currentOriginX = startOriginX,
  currentOriginY = startOriginY,
}) {
  const ratio = startScale > 0 ? nextScale / startScale : 1
  return {
    translateX: startOriginX * (1 - ratio) + startTranslateX * ratio + (currentOriginX - startOriginX),
    translateY: startOriginY * (1 - ratio) + startTranslateY * ratio + (currentOriginY - startOriginY),
  }
}

export function stepZoomScale(currentScale, direction) {
  const factor = direction < 0 ? 1 / ZOOM_BUTTON_FACTOR : ZOOM_BUTTON_FACTOR
  return clampScale(currentScale * factor)
}

export function formatZoomLabel(scale) {
  const rounded = Math.round(scale * 10) / 10
  const display = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  return `${display}×`
}

export function wheelScaleDelta(deltaY, currentScale) {
  const factor = deltaY < 0 ? 1.1 : 0.9
  return clampScale(currentScale * factor)
}
