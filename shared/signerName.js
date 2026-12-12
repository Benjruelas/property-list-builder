export const SIGNER_NAME_ERROR = 'Type your full name to accept this quote'

/**
 * At least two characters and one letter. Digits are allowed (QA Client R6).
 */
export function normalizeSignerName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 120)
  if (s.length < 2 || !/\p{L}/u.test(s)) return null
  if (!/^[\p{L}\p{M}\p{N}.'’ -]+$/u.test(s)) return null
  return s
}
