export const EMPTY_PATH_MESSAGE = 'No location points recorded — check location permission'

/**
 * What to do when a recording stops.
 * Zero points is not a save and not a silent stop: tell the user and let them discard.
 */
export function describePathStop(pointCount) {
  const count = Number(pointCount) || 0
  if (count <= 0) {
    return { action: 'confirm-discard', message: EMPTY_PATH_MESSAGE }
  }
  if (count < 2) {
    return { action: 'too-short', message: 'Path too short to save' }
  }
  return { action: 'save' }
}
