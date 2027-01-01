/**
 * List blob mutations applied to the array loaded inside the KV lock.
 * Callers must return a new array so a concurrent write is not replaced
 * by a snapshot taken before the lock.
 */

import { parcelsToAdd } from './listParcels.js'

export function appendList(current, list) {
  return [...(current || []), list]
}

export function mergeListUpdate(current, list, { newParcels, removeParcels } = {}) {
  const i = (current || []).findIndex((row) => row.id === list.id)
  if (i === -1) return [...(current || [])]
  const fresh = current[i]
  let parcels = [...(fresh.parcels || [])]
  if (Array.isArray(removeParcels) && removeParcels.length) {
    const ids = new Set(removeParcels)
    parcels = parcels.filter((p) => !ids.has(p.id || p))
  }
  const toAdd = parcelsToAdd(parcels, newParcels)
  if (toAdd.length) parcels = [...parcels, ...toAdd]
  const next = [...current]
  next[i] = { ...fresh, ...list, parcels, updatedAt: list.updatedAt || fresh.updatedAt }
  return next
}

export function removeList(current, listId) {
  return (current || []).filter((row) => row.id !== listId)
}
