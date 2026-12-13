import { useEffect, useState } from 'react'
import { isNativeApp } from '../utils/apiBase'
import { DESKTOP_HOME_MIN_WIDTH, resolveDesktopSurface, shouldUseDesktopHome } from './desktopHome'

function readWidth() {
  if (typeof window === 'undefined') return DESKTOP_HOME_MIN_WIDTH
  return window.innerWidth
}

function readInitialPage() {
  if (typeof window === 'undefined') return 'home'
  return resolveDesktopSurface({
    width: readWidth(),
    native: isNativeApp(),
    search: window.location.search,
    hash: window.location.hash,
  }) || 'home'
}

export function useDesktopShell() {
  const [width, setWidth] = useState(readWidth)
  const native = isNativeApp()
  const [page, setPage] = useState(readInitialPage)

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const enabled = shouldUseDesktopHome({ width, native })

  useEffect(() => {
    if (!enabled) {
      document.documentElement.removeAttribute('data-desktop-shell')
      return undefined
    }
    document.documentElement.dataset.desktopShell = '1'
    return () => {
      document.documentElement.removeAttribute('data-desktop-shell')
    }
  }, [enabled])

  return {
    enabled,
    page: enabled ? page : 'map',
    setPage,
  }
}
