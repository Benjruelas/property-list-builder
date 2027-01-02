import { contrastRatio } from './contrast'

export const MIN_CROSSING_CONTRAST = 3

/** Best contrast of a stroke or its casings against one surface color. */
export function crossingContrast(stroke, casings, surface) {
  const colors = [stroke, casings?.outer, casings?.inner].filter(Boolean)
  return colors.reduce((best, color) => Math.max(best, contrastRatio(color, surface)), 1)
}

export function crossingContrastAgainstSurfaces(stroke, casings, surfaces) {
  return (surfaces || []).map((surface) => ({
    surface,
    contrast: crossingContrast(stroke, casings, surface),
  }))
}
