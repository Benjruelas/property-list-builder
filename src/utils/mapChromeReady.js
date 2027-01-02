/**
 * Phone map chrome (action bar + Office button) shares one readiness gate.
 * Desktop keeps the action bar on its existing map-page condition; Office stays
 * hidden there because the sidebar owns those destinations.
 */
export function isPhoneMapChromeReady({
  bootSplashVisible = false,
  locationOnboarding = false,
  notificationOnboarding = false,
} = {}) {
  return !bootSplashVisible && !locationOnboarding && !notificationOnboarding
}

export function shouldShowMapActionBar({
  showMap = false,
  desktopShell = false,
  phoneChromeReady = false,
} = {}) {
  if (!showMap) return false
  if (desktopShell) return true
  return Boolean(phoneChromeReady)
}

export function shouldShowMapOffice({
  desktopShell = false,
  phoneChromeReady = false,
} = {}) {
  return !desktopShell && Boolean(phoneChromeReady)
}
