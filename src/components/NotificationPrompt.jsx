import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Bell } from 'lucide-react'
import { beginNativePushPermissionRequest, canRequestPushPermission, subscribeToWebPush } from '../utils/pushNotifications'
import { isNativeApp } from '../utils/apiBase'
import { getSettings, updateSettings } from '../utils/settings'

const LS_KEY = 'notification_prompt_done'

export function hasCompletedNotificationOnboarding() {
  try { return localStorage.getItem(LS_KEY) === '1' } catch { return false }
}

function markHandled() {
  try { localStorage.setItem(LS_KEY, '1') } catch { /* ignore */ }
}

/**
 * Lightweight overlay shown once (after location/orientation prompt is done) to
 * ask for Notification permission. Dismissed permanently via localStorage flag.
 */
export function NotificationPrompt({ getToken, onComplete }) {
  const [visible, setVisible] = useState(false)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  const finish = () => {
    markHandled()
    setVisible(false)
    onCompleteRef.current?.()
  }

  useEffect(() => {
    if (hasCompletedNotificationOnboarding()) {
      onCompleteRef.current?.()
      return
    }
    if (!canRequestPushPermission()) {
      finish()
      return
    }
    if (!isNativeApp()) {
      if (typeof Notification === 'undefined') {
        finish()
        return
      }
      if (Notification.permission === 'granted' || Notification.permission === 'denied') {
        finish()
        return
      }
    }
    setVisible(true)
  }, [])

  if (!visible) return null

  async function handleEnable() {
    const pending = isNativeApp() ? beginNativePushPermissionRequest() : null
    try {
      if (pending) {
        const status = await pending
        if (status === 'granted') {
          const next = updateSettings(
            { notifications: { ...getSettings().notifications, pushEnabled: true } },
            getToken
          )
          void next
          if (typeof getToken === 'function') {
            try { await subscribeToWebPush(getToken, pending) } catch { /* ignore */ }
          }
        }
      } else {
        const perm = await Notification.requestPermission()
        if (perm === 'granted') {
          const next = updateSettings(
            { notifications: { ...getSettings().notifications, pushEnabled: true } },
            getToken
          )
          void next
          if (typeof getToken === 'function') {
            try { await subscribeToWebPush(getToken) } catch { /* ignore */ }
          }
        }
      }
    } catch { /* denied or unsupported */ }
    finish()
  }

  function handleSkip() {
    finish()
  }

  const ui = (
    <div className="permission-prompt-overlay">
      <div className="permission-prompt-card">
        <div className="permission-prompt-icons">
          <div className="permission-prompt-icon">
            <Bell className="h-8 w-8" />
          </div>
        </div>
        <h2 className="permission-prompt-title">Enable Notifications</h2>
        <p className="permission-prompt-desc">
          Get alerts for shares, deal stage changes, form and quote updates, and upcoming tasks.
        </p>
        <button
          type="button"
          className="permission-prompt-btn"
          onClick={handleEnable}
        >
          Enable
        </button>
        <button
          type="button"
          className="permission-prompt-skip-btn"
          onClick={handleSkip}
        >
          Not now
        </button>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(ui, document.body) : null
}
