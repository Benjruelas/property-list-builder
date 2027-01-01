import React from 'react'
import ReactDOM from 'react-dom/client'
import './config/maplibreSetup.js'
import App, { AppWithPublicFormRoute } from './App.jsx'
import './styles/ui-theme.css'
import './styles/ui-theme-light-readability.css'
import './index.css'
import './styles/lead-panel.css'
import './styles/panel-redesign.css'
import './styles/quote-panel-actions.css'
import './styles/map-chrome-redesign.css'
import { applyUiThemeFromStorage } from './utils/uiTheme'
import { isPublicDocumentPath, preparePublicDocumentShell } from './utils/publicDocumentShell'
import { AuthProvider } from './contexts/AuthContext'
import { initErrorTracking } from './utils/errorTracking'
import { installAuthSessionFetch } from './utils/authSession'
import { isIosStandalone } from './utils/isIosStandalone'
import { isNativeApp } from './utils/apiBase'
import { initNativeShell } from './utils/nativeShell'
import { firebaseStartupError } from './config/firebase'
import { renderFirebaseStartupError } from './config/firebaseEnv'

initErrorTracking()
installAuthSessionFetch()
if (typeof window !== 'undefined' && isPublicDocumentPath(window.location.pathname, window.location.search)) {
  preparePublicDocumentShell()
} else {
  applyUiThemeFromStorage()
}
void initNativeShell()
import { NavigationProvider } from './navigation/NavigationContext'
import { ErrorBoundary } from './components/ErrorBoundary'

// Production SW (Workbox + push) is built by vite-plugin-pwa from src/sw.js.
// Skip registration in Vite dev so HMR and the /api proxy stay clean.
// Skip on Capacitor native — origin is capacitor://localhost; use APNs instead.
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNativeApp()) {
  const registerServiceWorker = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        // Force an update check so iOS Home Screen picks up navigation/recover fixes.
        registration.update().catch(() => {})
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {})
          }
        })
      })
      .catch((err) => {
        console.warn('Service worker registration failed:', err?.message || err)
      })
  }
  // Defer registration slightly on iOS standalone so the first document paint
  // is not blocked by a half-activated worker (known WKWebView quirk).
  const start = () => {
    if (isIosStandalone()) {
      window.setTimeout(registerServiceWorker, 1500)
    } else {
      registerServiceWorker()
    }
  }
  if (document.readyState === 'complete') {
    start()
  } else {
    window.addEventListener('load', start)
  }
}

if (firebaseStartupError) {
  renderFirebaseStartupError(document, firebaseStartupError)
} else ReactDOM.createRoot(document.getElementById('root')).render(
  // StrictMode double-invokes effects in every build (including Capacitor). That
  // races native camera start/stop and leaves a transparent overlay on the map.
  import.meta.env.DEV ? (
    <React.StrictMode>
      <ErrorBoundary>
        <AuthProvider>
          <NavigationProvider>
            <AppWithPublicFormRoute />
          </NavigationProvider>
        </AuthProvider>
      </ErrorBoundary>
    </React.StrictMode>
  ) : (
    <ErrorBoundary>
      <AuthProvider>
        <NavigationProvider>
          <AppWithPublicFormRoute />
        </NavigationProvider>
      </AuthProvider>
    </ErrorBoundary>
  ),
)
