/**
 * Viewport occupancy lookups are off. A bbox that requests owner mailing
 * fields bills one details lookup per returned parcel, so this never calls
 * /api/parcel-bbox.
 */
export async function fetchViewportOccupancy() {
  return { occupancy: {}, key: '', fetched: false }
}
