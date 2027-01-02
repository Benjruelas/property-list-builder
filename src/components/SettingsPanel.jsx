import { useState, useCallback, useEffect } from 'react'
import { X, ChevronDown, ChevronRight, Map, Route, Mail, Database, RefreshCw, Trash2, Settings, Minus, Plus, Bell, HelpCircle, LogOut, Phone, Users, User, Palette, Building2, HardDrive, Camera } from 'lucide-react'
import { UI_THEME_OPTIONS, getUiThemeFromSettings } from '../utils/uiTheme'
import { Input } from './ui/input'
import { PanelHeader, PANEL_LIST_HEADER_CLASS, PANEL_LIST_HEADER_STYLE } from './ui/panel-header'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog'
import { ignoreRadixMapPanelDismiss } from './ui/panelDialogUtils'
import { showToast } from './ui/toast'
import { showConfirm } from './ui/confirm-dialog'
import { DEFAULT_SETTINGS } from '../utils/settings'
import { saveUserData, readLocalBlob } from '../utils/userDataSync'
import { beginNativePushPermissionRequest, canRequestPushPermission, subscribeToWebPush, unsubscribeWebPush } from '../utils/pushNotifications'
import { isNativeApp } from '../utils/apiBase'
import { isSkipTracingAvailable } from '../utils/skipTraceAvailability'
import { clearLocalAccountCaches, deleteAccount } from '../utils/accountDelete'
import {
  beginNativeCameraPermissionRequest,
  checkNativeCameraPermission,
  openNativeAppSettings,
} from '../photos/nativeCameraPermission'
import { resetSiteCache } from '../utils/resetSiteCache'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { TeamSettingsSection } from './TeamSettingsSection'
import { GoogleBusinessProfileSection } from './settings/GoogleBusinessProfileSection'
import { BillingSettingsSection } from './settings/BillingSettingsSection'
import { LegalFooterLinks } from './legal/LegalFooterLinks'
import { MAP_DATA_CREDITS } from '../config/mapCredits'

const MAP_STYLES = [
  { value: 'satellite', label: 'Satellite' },
  { value: 'street', label: 'Street' },
  { value: 'hybrid', label: 'Hybrid' },
]

const BOUNDARY_COLORS = [
  { value: '#2563eb', label: 'Blue' },
  { value: '#ef4444', label: 'Red' },
  { value: '#22c55e', label: 'Green' },
  { value: '#f97316', label: 'Orange' },
  { value: '#a855f7', label: 'Purple' },
  { value: '#eab308', label: 'Yellow' },
  { value: '#06b6d4', label: 'Cyan' },
  { value: '#ec4899', label: 'Pink' },
]

const SMOOTHING_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'light', label: 'Light' },
  { value: 'normal', label: 'Normal' },
  { value: 'heavy', label: 'Heavy' },
]

const UNIT_OPTIONS = [
  { value: 'miles', label: 'Miles' },
  { value: 'km', label: 'Km' },
]

const DEADLINE_LEAD_OPTIONS = [
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '1h' },
]

function Section({ icon: Icon, title, children, defaultOpen = false, dataTour, panelOpen }) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => {
    if (panelOpen) setOpen(defaultOpen)
  }, [panelOpen, defaultOpen])
  return (
    <div className="settings-section border border-white/10 rounded-lg overflow-hidden" data-tour={dataTour || undefined}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold hover:bg-white/5 transition-colors"
      >
        <Icon className="h-4 w-4 flex-shrink-0 opacity-70" />
        <span className="flex-1 text-left">{title}</span>
        {open ? <ChevronDown className="h-4 w-4 opacity-50" /> : <ChevronRight className="h-4 w-4 opacity-50" />}
      </button>
      {open && <div className="px-4 pb-4 space-y-4">{children}</div>}
    </div>
  )
}

function SettingRow({ label, description, children, stacked }) {
  if (stacked) {
    return (
      <div>
        <div className="mb-2">
          <div className="text-sm font-medium">{label}</div>
          {description && <div className="text-xs opacity-50 mt-0.5">{description}</div>}
        </div>
        {children}
      </div>
    )
  }
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        {description && <div className="text-xs opacity-50 mt-0.5">{description}</div>}
      </div>
      <div className="flex-shrink-0">{children}</div>
    </div>
  )
}

function Toggle({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={cn(
        'settings-toggle relative inline-flex h-7 w-12 items-center rounded-full transition-all duration-200',
        disabled && 'opacity-40 cursor-not-allowed'
      )}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 transform rounded-full transition-all duration-200",
          checked ? "translate-x-[24px] toggle-knob-on" : "translate-x-[4px] toggle-knob-off"
        )}
      />
    </button>
  )
}

function SegmentedControl({ value, onChange, options }) {
  return (
    <div className="settings-segmented inline-flex rounded-lg p-0.5 gap-0.5">
      {options.map(o => {
        const active = String(value) === String(o.value)
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cn(
              "px-3 py-1 text-xs font-medium rounded-md transition-all duration-150",
              active && "seg-active"
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function ZoomSlider({ value, min = 14, max = 19, onChange }) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className="settings-zoom-slider flex items-center gap-3 w-full">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex-shrink-0 h-7 w-7 flex items-center justify-center rounded-md border border-white/20 bg-white/5 hover:bg-white/10 transition-colors"
        disabled={value <= min}
      >
        <Minus className={cn("h-3.5 w-3.5", value <= min ? "opacity-25" : "opacity-70")} />
      </button>
      <div className="relative flex-1 h-7 flex items-center">
        <div className="absolute inset-x-0 h-1 rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-white/40"
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="settings-range-input absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <div
          className="absolute h-4 w-4 rounded-full bg-white border-2 border-white/60 pointer-events-none"
          style={{ left: `calc(${pct}% - 8px)` }}
        />
      </div>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex-shrink-0 h-7 w-7 flex items-center justify-center rounded-md border border-white/20 bg-white/5 hover:bg-white/10 transition-colors"
        disabled={value >= max}
      >
        <Plus className={cn("h-3.5 w-3.5", value >= max ? "opacity-25" : "opacity-70")} />
      </button>
    </div>
  )
}

function OpacitySlider({ value, onChange }) {
  const pct = value
  return (
    <div className="settings-zoom-slider flex items-center gap-3 w-full">
      <span className="flex-shrink-0 text-[11px] font-medium text-white/50 w-5 text-right">0</span>
      <div className="relative flex-1 h-7 flex items-center">
        <div className="absolute inset-x-0 h-1 rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-white/40"
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="settings-range-input absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <div
          className="absolute h-4 w-4 rounded-full bg-white border-2 border-white/60 pointer-events-none"
          style={{ left: `calc(${pct}% - 8px)` }}
        />
      </div>
      <span className="flex-shrink-0 text-[11px] font-medium text-white/50 w-7">100</span>
    </div>
  )
}

const LS_DATA_KEYS = [
  'deal_pipeline_columns', 'deal_pipeline_leads', 'deal_pipeline_title',
  'lead_tasks', 'parcel_notes', 'skip_traced_parcels',
  'email_templates', 'text_templates', 'skip_trace_jobs', 'skip_traced_list',
]

export function SettingsPanel({
  isOpen,
  onClose,
  settings,
  onSettingsChange,
  parcelBoundaryColor,
  onBoundaryColorChange,
  onBoundaryOpacityChange,
  getToken,
  onRestartTour,
  onLogout,
  onOpenParcelDetails,
  teams = [],
  teamMembership = null,
  pendingTeamInvites = [],
  onTeamsChange,
  onOpenTeamDetail,
  settingsTeamSectionOpen = false,
  topLayer = false,
}) {
  const { devPersona, switchDevPersona, DEV_PERSONA_A, DEV_PERSONA_B, currentUser, updateDisplayName, logout } = useAuth()
  const [displayNameDraft, setDisplayNameDraft] = useState('')
  const [savingName, setSavingName] = useState(false)
  const showDevPersonaSwitcher = import.meta.env.DEV && typeof switchDevPersona === 'function'
  const [syncing, setSyncing] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [cameraPermission, setCameraPermission] = useState(null)
  const [cameraBusy, setCameraBusy] = useState(false)
  const skipTracingAvailable = isSkipTracingAvailable()

  useEffect(() => {
    if (isOpen) {
      const s = settings || DEFAULT_SETTINGS
      setDisplayNameDraft((s.profile?.displayName || currentUser?.displayName || '').trim())
    }
  }, [isOpen, settings, currentUser?.displayName])

  useEffect(() => {
    if (!isOpen || !isNativeApp()) {
      setCameraPermission(null)
      return undefined
    }
    let cancelled = false
    ;(async () => {
      const status = await checkNativeCameraPermission()
      if (!cancelled) setCameraPermission(status)
    })()
    return () => {
      cancelled = true
    }
  }, [isOpen])

  const cameraStatusLabel = ({
    granted: 'Allowed',
    denied: 'Off — enable in iOS Settings',
    prompt: 'Not requested yet',
    unavailable: 'Unavailable',
  })[cameraPermission] || 'Checking…'

  const handleRequestCameraAccess = useCallback(() => {
    // Must start the native request in this click turn (iOS user-gesture).
    const pending = beginNativeCameraPermissionRequest()
    setCameraBusy(true)
    ;(async () => {
      try {
        const status = await pending
        setCameraPermission(status)
        if (status === 'granted') {
          showToast('Camera access allowed', 'success')
        } else if (status === 'denied') {
          showToast('Camera is off — open iOS Settings to enable it', 'warning')
          await openNativeAppSettings()
        } else {
          showToast('Camera permission still pending', 'info')
        }
      } finally {
        setCameraBusy(false)
      }
    })()
  }, [])

  const handleOpenIosSettings = useCallback(async () => {
    const ok = await openNativeAppSettings()
    if (!ok) showToast('Could not open iOS Settings', 'error')
  }, [])

  const update = useCallback((partial) => {
    if (onSettingsChange) onSettingsChange(partial)
  }, [onSettingsChange])

  const handleSaveDisplayName = useCallback(async () => {
    const trimmed = displayNameDraft.trim()
    if (!trimmed) {
      showToast('Enter your name', 'error')
      return
    }
    setSavingName(true)
    try {
      if (updateDisplayName) await updateDisplayName(trimmed)
      update({ profile: { displayName: trimmed } })
      showToast('Name saved', 'success')
    } catch (e) {
      showToast(e.message || 'Failed to save name', 'error')
    } finally {
      setSavingName(false)
    }
  }, [displayNameDraft, update, updateDisplayName])

  const s = settings || DEFAULT_SETTINGS
  const n = { ...DEFAULT_SETTINGS.notifications, ...(s.notifications || {}) }

  const handlePushMasterToggle = useCallback(async (on) => {
    const base = { ...DEFAULT_SETTINGS.notifications, ...(settings?.notifications || {}) }
    if (on) {
      if (!canRequestPushPermission()) {
        showToast('Notifications are not supported on this device', 'error')
        return
      }
      const pending = isNativeApp() ? beginNativePushPermissionRequest() : null
      if (pending) {
        const status = await pending
        if (status !== 'granted') {
          showToast('Notification permission denied', 'error')
          return
        }
      } else {
        if (typeof Notification === 'undefined') {
          showToast('Notifications are not supported in this browser', 'error')
          return
        }
        const perm = await Notification.requestPermission()
        if (perm !== 'granted') {
          showToast('Notification permission denied', 'error')
          return
        }
      }
      if (getToken) {
        try {
          const ok = await subscribeToWebPush(getToken, pending)
          if (!ok) {
            showToast(
              isNativeApp()
                ? 'Could not enable push. Check notification permission and try again.'
                : 'Could not enable server push. Sign in and ensure VAPID keys are set.',
              'warning'
            )
            return
          }
        } catch (err) {
          console.warn('Push subscribe failed:', err)
          showToast('Could not enable push notifications. Refresh the page and try again.', 'warning')
          return
        }
      }
      update({ notifications: { ...base, pushEnabled: true } })
    } else {
      if (getToken) await unsubscribeWebPush(getToken)
      update({ notifications: { ...base, pushEnabled: false } })
    }
  }, [getToken, settings?.notifications, update])

  const handleClearData = useCallback(async () => {
    const confirmed = await showConfirm(
      'This will clear all locally cached data (pipeline, notes, templates). Your lists and paths stored on the server are not affected. Continue?',
      'Clear Local Data'
    )
    if (!confirmed) return
    for (const key of LS_DATA_KEYS) {
      try { localStorage.removeItem(key) } catch { /* ignore */ }
    }
    showToast('Local data cleared', 'success')
  }, [])

  const handleResetSiteCache = useCallback(async () => {
    const confirmed = await showConfirm(
      'Open https://knockscout.app/recover.html in Safari to wipe this device\'s offline cache if the Home Screen icon shows Safari\'s offline page. Or use the button below. Your lists and account data on the server are not affected.',
      'Reset Site Cache'
    )
    if (!confirmed) return
    showToast('Resetting site cache…', 'info')
    await resetSiteCache()
  }, [])

  const handleClearLookedUpContacts = useCallback(async () => {
    if (!skipTracingAvailable) return
    const confirmed = await showConfirm(
      'Delete looked-up phone numbers and emails for every parcel on this device and the server? Your lists, notes, and pipeline are unaffected.',
      'Clear looked-up contacts'
    )
    if (!confirmed) return

    for (const key of ['skip_traced_parcels', 'skip_traced_list', 'skip_trace_jobs']) {
      try { localStorage.removeItem(key) } catch { /* ignore */ }
    }

    if (getToken) {
      try {
        await saveUserData(getToken, {
          skipTracedParcels: {},
          skipTracedList: null,
          skipTraceJobs: []
        })
        showToast('Looked-up contacts cleared', 'success')
      } catch (e) {
        showToast(`Local cleared, but server wipe failed: ${e.message || 'unknown error'}`, 'warning')
      }
    } else {
      showToast('Looked-up contacts cleared locally (sign in to wipe server copy too)', 'warning')
    }

    setTimeout(() => window.location.reload(), 500)
  }, [getToken, skipTracingAvailable])

  const handleDeleteAccount = useCallback(async () => {
    if (!currentUser || !getToken) {
      showToast('Sign in to delete your account', 'error')
      return
    }
    const confirmed = await showConfirm(
      'This permanently deletes your KnockScout account, personal CRM data stored for your user, and signs you out. Shared team resources owned by others are not deleted. This cannot be undone.',
      'Delete Account'
    )
    if (!confirmed) return

    const typed = typeof window !== 'undefined'
      ? window.prompt('Type DELETE to permanently delete your account:')
      : null
    if (String(typed || '').trim().toUpperCase() !== 'DELETE') {
      showToast('Account deletion cancelled', 'info')
      return
    }

    setDeletingAccount(true)
    try {
      await deleteAccount(getToken, { confirm: 'DELETE' })
      clearLocalAccountCaches()
      onClose?.()
      try {
        await (onLogout || logout)?.()
      } catch { /* auth user may already be gone */ }
      showToast('Your account has been deleted', 'success')
    } catch (e) {
      showToast(e.message || 'Failed to delete account', 'error')
    } finally {
      setDeletingAccount(false)
    }
  }, [currentUser, getToken, logout, onClose, onLogout])

  const handleSyncNow = useCallback(async () => {
    if (!getToken) {
      showToast('Sign in to sync data', 'error')
      return
    }
    setSyncing(true)
    try {
      const blob = readLocalBlob()
      await saveUserData(getToken, blob)
      showToast('Data synced to server', 'success')
    } catch (e) {
      showToast(e.message || 'Sync failed', 'error')
    } finally {
      setSyncing(false)
    }
  }, [getToken])

  return (
    <Dialog open={isOpen} modal={false} onOpenChange={ignoreRadixMapPanelDismiss}>
      <DialogContent
        className="map-panel list-panel settings-panel fullscreen-panel flex flex-col min-h-0 p-0"
        showCloseButton={false}
        hideOverlay
        suppressBackdrop
        topLayer={topLayer}
      >
        <DialogHeader className={PANEL_LIST_HEADER_CLASS} style={PANEL_LIST_HEADER_STYLE}>
          <DialogDescription className="sr-only">Application settings</DialogDescription>
          <PanelHeader onBack={onClose} title="Settings" />
        </DialogHeader>

        <div className="px-4 py-4 overflow-y-auto scrollbar-hide flex-1 space-y-3" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}>
          {currentUser && (
            <Section panelOpen={isOpen} icon={User} title="Your profile" defaultOpen>
              <div className="settings-profile-account rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5">
                <p className="text-sm font-semibold truncate">
                  {(currentUser.displayName || '').trim() || currentUser.email?.split('@')[0] || 'User'}
                </p>
                {currentUser.email && (
                  <p className="text-xs opacity-60 truncate mt-0.5">{currentUser.email}</p>
                )}
              </div>
              <SettingRow
                label="Your name"
                description="Used when you send quotes and forms to clients (instead of your email)"
                stacked
              >
                <div className="flex gap-2">
                  <Input
                    value={displayNameDraft}
                    onChange={(e) => setDisplayNameDraft(e.target.value)}
                    placeholder="e.g. Alex Johnson"
                    maxLength={80}
                    disabled={savingName}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSaveDisplayName() }}
                  />
                  <Button type="button" size="sm" className="shrink-0" disabled={savingName} onClick={handleSaveDisplayName}>
                    {savingName ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              </SettingRow>
            </Section>
          )}

          {currentUser && getToken && (
            <BillingSettingsSection getToken={getToken} panelOpen={isOpen} />
          )}

          {currentUser && (
            <TeamSettingsSection
              currentUser={currentUser}
              getToken={getToken}
              teams={teams}
              teamMembership={teamMembership}
              pendingInvites={pendingTeamInvites}
              onTeamsChange={onTeamsChange}
              onOpenTeamDetail={onOpenTeamDetail}
              defaultOpen={settingsTeamSectionOpen}
              settingsPanelOpen={isOpen}
            />
          )}

          {currentUser && getToken && !(teams?.length > 0) && !teamMembership && (
            <Section panelOpen={isOpen} icon={Building2} title="Google reviews" defaultOpen>
              <GoogleBusinessProfileSection
                getToken={getToken}
                scope="user"
                canEdit
                className="mb-0 border-0 bg-transparent p-0"
              />
            </Section>
          )}

          <Section panelOpen={isOpen} icon={Palette} title="Appearance">
            <SettingRow label="Theme" description="Dark panels, light panels, or translucent glass over the map" stacked>
              <SegmentedControl
                value={getUiThemeFromSettings(s)}
                onChange={(v) => update({ uiTheme: v })}
                options={UI_THEME_OPTIONS}
              />
            </SettingRow>
          </Section>

          {/* ---- Map ---- */}
          <Section panelOpen={isOpen} icon={Map} title="Map">
            <SettingRow label="Map Style" description="Base map tile layer" stacked>
              <SegmentedControl value={s.mapStyle} onChange={v => update({ mapStyle: v })} options={MAP_STYLES} />
            </SettingRow>
            <SettingRow label="Default Zoom" description="Zoom level on app launch" stacked>
              <ZoomSlider value={s.defaultZoom} onChange={v => update({ defaultZoom: v })} />
            </SettingRow>
            <SettingRow label="Compass On by Default" description="Rotate map to match device heading">
              <Toggle checked={s.compassDefault} onChange={v => update({ compassDefault: v })} />
            </SettingRow>
            <SettingRow label="Auto-Follow" description="Pan map to keep your location centered">
              <Toggle checked={s.autoFollow} onChange={v => update({ autoFollow: v })} />
            </SettingRow>
            <SettingRow label="Parcel Boundary Color" description="Outline color for property parcels" stacked>
              <div className="flex flex-wrap gap-2">
                {BOUNDARY_COLORS.map(c => {
                  const currentColor = s.parcelBoundaryColor || parcelBoundaryColor || '#2563eb'
                  const active = currentColor === c.value
                  const applyColor = () => {
                    update({ parcelBoundaryColor: c.value })
                    onBoundaryColorChange?.(c.value)
                  }
                  return (
                    <div
                      key={c.value}
                      tabIndex={0}
                      title={c.label}
                      onClick={applyColor}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') applyColor() }}
                      className={cn(
                        "color-swatch h-8 w-8 rounded-full cursor-pointer transition-transform duration-150 flex-shrink-0",
                        active ? "scale-110 ring-2 ring-white/40 border-2 border-white" : "border-2 border-white/25 hover:scale-105 hover:border-white/50"
                      )}
                      style={{ '--swatch-bg': c.value }}
                    />
                  )
                })}
              </div>
            </SettingRow>
            <SettingRow label="Boundary Opacity" description="Default opacity for parcel outlines" stacked>
              <OpacitySlider value={s.parcelBoundaryOpacity ?? 80} onChange={v => { update({ parcelBoundaryOpacity: v }); onBoundaryOpacityChange?.(v) }} />
            </SettingRow>
          </Section>

          {showDevPersonaSwitcher && (
            <Section panelOpen={isOpen} icon={Users} title="Local dev user">
              <p className="text-xs opacity-50 -mt-1">
                Switch between two synthetic users to test list and pipe sharing. The page reloads; use two browser profiles with different personas for side-by-side testing.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={devPersona === DEV_PERSONA_A ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1 min-w-[8rem]"
                  onClick={() => switchDevPersona(DEV_PERSONA_A)}
                >
                  User A (dev@localhost)
                </Button>
                <Button
                  type="button"
                  variant={devPersona === DEV_PERSONA_B ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1 min-w-[8rem]"
                  onClick={() => switchDevPersona(DEV_PERSONA_B)}
                >
                  User B (dev2@localhost)
                </Button>
              </div>
              <p className="text-xs opacity-40">Active: {currentUser?.email ?? '—'}</p>
            </Section>
          )}

          {/* ---- Path Recording ---- */}
          <Section panelOpen={isOpen} icon={Route} title="Path Recording">
            <SettingRow label="Path Smoothing" description="How much to smooth recorded paths" stacked>
              <SegmentedControl value={s.pathSmoothing} onChange={v => update({ pathSmoothing: v })} options={SMOOTHING_OPTIONS} />
            </SettingRow>
            <SettingRow label="Distance Units" stacked>
              <SegmentedControl value={s.distanceUnit} onChange={v => update({ distanceUnit: v })} options={UNIT_OPTIONS} />
            </SettingRow>
          </Section>

          {/* ---- Camera (native) ---- */}
          {isNativeApp() && (
            <Section panelOpen={isOpen} icon={Camera} title="Camera" defaultOpen>
              <p className="text-xs opacity-50 -mt-1 mb-2">
                iOS only shows Camera under Settings → KnockScout after the app asks for access once.
              </p>
              <SettingRow
                label="Camera access"
                description={cameraStatusLabel}
                stacked
              >
                <div className="flex flex-col gap-2 w-full">
                  {cameraPermission !== 'granted' && (
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={cameraBusy}
                      onClick={handleRequestCameraAccess}
                    >
                      {cameraPermission === 'denied' ? 'Request again / Open Settings' : 'Allow Camera Access'}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={handleOpenIosSettings}
                  >
                    Open iOS Settings
                  </Button>
                </div>
              </SettingRow>
            </Section>
          )}

          {/* ---- Notifications ---- */}
          <Section panelOpen={isOpen} icon={Bell} title="Notifications" dataTour="settings-notifications-section">
            <p className="text-xs opacity-50 -mt-1 mb-2">
              Collaboration alerts use server push (sign in required). Device alerts fire locally on this browser.
            </p>

            <p className="text-xs font-semibold opacity-70 uppercase tracking-wide mb-1 mt-2">Collaboration (server push)</p>
            <SettingRow
              label="Enable collaboration alerts"
              description="Browser permission + web push for shares, deals, forms, quotes, tasks, and teams"
            >
              <Toggle checked={n.pushEnabled} onChange={handlePushMasterToggle} />
            </SettingRow>
            {n.pushEnabled && (
              <>
                <SettingRow
                  label="Shares"
                  description="Lists, pipelines, and paths shared with you or your team"
                >
                  <Toggle checked={n.itemShared !== false} onChange={(v) => update({ notifications: { ...n, itemShared: v } })} disabled={!getToken} />
                </SettingRow>
                <SettingRow
                  label="Deal stage changes"
                  description="When a deal moves stages in a shared pipeline"
                >
                  <Toggle checked={n.pipelineLeadStage} onChange={(v) => update({ notifications: { ...n, pipelineLeadStage: v } })} disabled={!getToken} />
                </SettingRow>
                <SettingRow
                  label="Forms & quotes"
                  description="Form views/submits and quote views, replies, and payments"
                >
                  <Toggle checked={n.formSubmitted} onChange={(v) => update({ notifications: { ...n, formSubmitted: v } })} disabled={!getToken} />
                </SettingRow>
                <SettingRow
                  label="Added to a team"
                  description="When someone adds you to a team"
                >
                  <Toggle checked={n.teamAdded} onChange={(v) => update({ notifications: { ...n, teamAdded: v } })} disabled={!getToken} />
                </SettingRow>
              </>
            )}

            <p className="text-xs font-semibold opacity-70 uppercase tracking-wide mb-1 mt-4">This device</p>
            <SettingRow
              label="Device alerts"
              description="Local alerts on this device for upcoming tasks"
            >
              <Toggle
                checked={n.deviceAlertsEnabled !== false}
                onChange={async (on) => {
                  if (on && typeof Notification !== 'undefined' && Notification.permission === 'default') {
                    const perm = await Notification.requestPermission()
                    if (perm !== 'granted') {
                      showToast('Notification permission denied', 'error')
                      return
                    }
                  }
                  update({ notifications: { ...n, deviceAlertsEnabled: on } })
                }}
              />
            </SettingRow>
            {n.deviceAlertsEnabled !== false && (
              <>
                <SettingRow
                  label="Task due soon"
                  description="Reminders before a scheduled task (assignments use collaboration alerts)"
                >
                  <Toggle checked={n.taskDeadline} onChange={(v) => update({ notifications: { ...n, taskDeadline: v } })} />
                </SettingRow>
                {n.taskDeadline && (
                  <div className="mt-1">
                    <SegmentedControl
                      value={n.taskDeadlineLeadMinutes}
                      onChange={(v) => update({ notifications: { ...n, taskDeadlineLeadMinutes: Number(v) } })}
                      options={DEADLINE_LEAD_OPTIONS}
                    />
                  </div>
                )}
              </>
            )}
          </Section>

          {/* ---- Data Management ---- */}
          <Section panelOpen={isOpen} icon={Database} title="Data Management">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={syncing}
                className="settings-data-btn flex items-center gap-2 text-sm px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
                {syncing ? 'Syncing...' : 'Sync Now'}
              </button>
              {skipTracingAvailable && (
                <button
                  type="button"
                  onClick={handleClearLookedUpContacts}
                  className="settings-data-btn-danger flex items-center gap-2 text-sm px-3 py-1.5 rounded-lg transition-colors"
                  title="Wipe looked-up phone numbers and emails so parcels can be looked up again"
                >
                  <Phone className="h-3.5 w-3.5" />
                  Clear looked-up contacts
                </button>
              )}
              <button
                type="button"
                onClick={handleClearData}
                className="settings-data-btn-danger flex items-center gap-2 text-sm px-3 py-1.5 rounded-lg transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Local Data
              </button>
              <button
                type="button"
                onClick={handleResetSiteCache}
                className="settings-data-btn-danger flex items-center gap-2 text-sm px-3 py-1.5 rounded-lg transition-colors"
                title="Clear service worker and map caches, then reload — fixes stuck iOS Home Screen / Safari offline"
              >
                <HardDrive className="h-3.5 w-3.5" />
                Reset Site Cache
              </button>
            </div>
            <p className="text-xs opacity-50 mt-2">
              If the Home Screen icon will not open, in Safari go to{' '}
              <span className="opacity-80">knockscout.app/recover.html</span>
              , then delete and re-add the icon. Or use Reset Site Cache when the app loads.
            </p>
          </Section>

          {/* ---- Bottom: tour + sign out + delete account ---- */}
          <div className="mt-4 space-y-2 border-t border-white/15 pt-4">
            {onRestartTour && (
              <button
                type="button"
                onClick={onRestartTour}
                className="settings-data-btn w-full flex items-center justify-center gap-2 text-sm px-3 py-2.5 rounded-lg transition-colors"
              >
                <HelpCircle className="h-4 w-4 opacity-70" />
                Restart Welcome Tour
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={async () => {
                  onClose?.()
                  await onLogout()
                }}
                className="settings-data-btn-danger w-full flex items-center justify-center gap-2 text-sm px-3 py-2.5 rounded-lg transition-colors"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            )}
            {currentUser && (
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deletingAccount}
                className="settings-data-btn-danger w-full flex items-center justify-center gap-2 text-sm px-3 py-2.5 rounded-lg transition-colors disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
                {deletingAccount ? 'Deleting account…' : 'Delete Account'}
              </button>
            )}
          </div>

          <Section panelOpen={isOpen} icon={Map} title="Map data">
            <p className="settings-map-data-copy text-xs">
              Map credits are listed here so the map itself stays clear.
            </p>
            <ul className="space-y-2">
              {MAP_DATA_CREDITS.map((credit) => (
                <li key={credit.name} className="text-sm">
                  <a
                    href={credit.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-300 hover:text-blue-200 underline"
                  >
                    {credit.name}
                  </a>
                  <span className="settings-map-data-copy block text-xs">{credit.detail}</span>
                </li>
              ))}
            </ul>
          </Section>

          <LegalFooterLinks className="mt-6 pt-4 border-t border-white/15 text-white/50 [&_a]:text-blue-300 [&_a:hover]:text-blue-200" />
        </div>
      </DialogContent>
    </Dialog>
  )
}
