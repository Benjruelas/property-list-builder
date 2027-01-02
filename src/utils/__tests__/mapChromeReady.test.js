import { describe, expect, it } from 'vitest'
import {
  isPhoneMapChromeReady,
  shouldShowMapActionBar,
  shouldShowMapOffice,
} from '../mapChromeReady'

describe('map chrome readiness', () => {
  it('keeps the phone action bar and Office button on the same gate', () => {
    const waiting = isPhoneMapChromeReady({ bootSplashVisible: true })
    const onboarding = isPhoneMapChromeReady({ locationOnboarding: true })
    const ready = isPhoneMapChromeReady({})

    expect(shouldShowMapActionBar({ showMap: true, phoneChromeReady: waiting })).toBe(false)
    expect(shouldShowMapOffice({ phoneChromeReady: waiting })).toBe(false)
    expect(shouldShowMapActionBar({ showMap: true, phoneChromeReady: onboarding })).toBe(false)
    expect(shouldShowMapOffice({ phoneChromeReady: onboarding })).toBe(false)
    expect(shouldShowMapActionBar({ showMap: true, phoneChromeReady: ready })).toBe(true)
    expect(shouldShowMapOffice({ phoneChromeReady: ready })).toBe(true)
  })

  it('leaves the desktop action bar on the map-page condition', () => {
    expect(shouldShowMapActionBar({
      showMap: true,
      desktopShell: true,
      phoneChromeReady: false,
    })).toBe(true)
    expect(shouldShowMapOffice({ desktopShell: true, phoneChromeReady: true })).toBe(false)
  })
})
