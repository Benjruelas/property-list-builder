export function isValidWebPushSubscription(subscription) {
  if (!subscription || typeof subscription !== 'object') return false
  let url
  try {
    url = new URL(String(subscription.endpoint || ''))
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  if (url.hostname === 'example.invalid' || url.hostname.endsWith('.invalid')) return false
  const p256 = subscription.keys?.p256dh
  const auth = subscription.keys?.auth
  return typeof p256 === 'string' && p256.length >= 20
    && typeof auth === 'string' && auth.length >= 10
}

export function claimShouldNotifyOwner(ownerId, claimerId) {
  return Boolean(ownerId && claimerId && ownerId !== claimerId)
}
