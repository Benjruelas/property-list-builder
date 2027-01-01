const OFF_VALUES = new Set(['0', 'false', 'off', 'no'])

/**
 * Treat unset as enabled. `0` / `false` / `off` / `no` disable.
 * @param {unknown} value
 * @param {boolean} [defaultValue]
 */
export function parseOpenFreeMapFlag(value, defaultValue = true) {
  if (value === undefined || value === null || String(value).trim() === '') return defaultValue
  return !OFF_VALUES.has(String(value).trim().toLowerCase())
}
