import { computeOwnerOccupied } from './ownerOccupied'

export const OCCUPANCY_LIMIT_NOTE = 'Occupancy limit reached today'

/** A tile BUSINESS owner is likely absentee. No details lookup. */
export function ownerTypeSkipsOccupancyLookup(ownerType) {
  return String(ownerType || '').trim().toUpperCase() === 'BUSINESS'
}

/**
 * Decide whether a single-parcel tap already knows occupancy.
 * action 'lookup' is the only path that may call the occupancy API.
 */
export function tapOccupancyPlan({ ownerType, properties, lrid, known } = {}) {
  const type = ownerType || properties?.OWNER_TYPE || properties?.ownertype
  if (ownerTypeSkipsOccupancyLookup(type)) {
    return { action: 'local', ownerOccupied: 'No', occupancyLabel: 'Likely absentee' }
  }
  const fromProps = computeOwnerOccupied(properties)
  if (fromProps) return { action: 'local', ownerOccupied: fromProps }
  if (lrid && known && typeof known.get === 'function' && known.has(lrid)) {
    const code = known.get(lrid)
    if (code === 1 || code === 0) {
      return { action: 'session', ownerOccupied: code === 1 ? 'Yes' : 'No' }
    }
  }
  return { action: 'lookup' }
}

/**
 * Run the tap plan. The fetcher runs only for action 'lookup'.
 */
export async function resolveTapOccupancy(input, fetchOccupancy) {
  const plan = tapOccupancyPlan(input)
  if (plan.action !== 'lookup') return { ...plan, lookedUp: false }
  const result = await fetchOccupancy(input)
  return { action: 'lookup', lookedUp: true, ...(result || {}) }
}
