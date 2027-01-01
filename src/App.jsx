import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { getModalPortalContainer } from './utils/modalPortal'
import MapGL, { Marker as MapMarker, Source, Layer } from 'react-map-gl/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { CompassOrientation } from './components/CompassOrientation'
import { PMTilesParcelLayer } from './components/PMTilesParcelLayer'
import { LeadMapLayer } from './components/LeadMapLayer'
import { StateBoundaryLayer } from './components/StateBoundaryLayer'
import { MapControls } from './components/MapControls'
import { MapOffice } from './components/MapOffice'
import { AddressSearch } from './components/AddressSearch'
import { ListPanel } from './components/ListPanel'
import { SkipTracedListPanel } from './components/SkipTracedListPanel'
import { ParcelListPanel } from './components/ParcelListPanel'
import { ParcelDetailsV3 as ParcelDetails } from './components/parcel-details'
import { ParcelPopupV1 } from './components/parcel-popup'
import { PhoneActionPanel } from './components/PhoneActionPanel'
import { EmailActionPanel } from './components/EmailActionPanel'
import { Login } from './components/Login'
import { SignUp } from './components/SignUp'
import { ForgotPassword } from './components/ForgotPassword'
import { ToastContainer, showToast } from './components/ui/toast'
import { ConfirmDialog, showConfirm } from './components/ui/confirm-dialog'
import { useAuth } from './contexts/AuthContext'
import { useNavigation } from './navigation/NavigationContext'
import { UserDataSyncProvider } from './contexts/UserDataSyncContext'
import { OfflineStatusProvider } from './contexts/OfflineStatusContext'
import { OfflineBanner } from './components/OfflineBanner'
import { loadUserData, scheduleUserDataSync } from './utils/userDataSync'
import { subscribeOutboxReplay } from './utils/offlineMutate'
import { fetchLists, updateList, deleteList, validateShareEmail } from './utils/lists'
import { runPipelineBoot, createPipeline, updatePipeline, deletePipeline, validateShareEmail as validatePipelineShareEmail, canAddDealsToPipeline, canAddLeadsToPipeline, localPipelineMigrationKey, pipelinesUserCanWorkIn } from './utils/pipelines'
import { auth } from './config/firebase'
import { skipTraceParcels, pollSkipTraceJobUntilComplete, saveSkipTracedParcel, saveSkipTracedParcels, getSkipTracedParcel, isParcelSkipTraced, deleteSkipTracedParcel, buildSkipTraceRequest } from './utils/skipTrace'
import { isSkipTracingAvailable } from './utils/skipTraceAvailability'
import {
  resolveParcelId,
  mergeParcelProperties,
  tileNeedsAssessorEnrichment,
  formatAssessorCurrency,
} from './utils/parcelPropertyMap'
import { normalizeParcelLookupLrid } from './utils/parcelLookup'
import { resolveParcelCenter } from './utils/parcelGeometry'
import { resolveLeadParcelAtLocation, parcelDataFromLandRecords } from './utils/resolveLeadParcel'
import { addParcelToSkipTracedList, addListToSkipTracedList } from './utils/skipTracedList'
import { computeOwnerOccupied } from './utils/ownerOccupied'
import { fetchParcelOccupancy } from './utils/fetchParcelOccupancy'
import { OCCUPANCY_LIMIT_NOTE, tapOccupancyPlan } from './utils/tapOccupancy'
import PathTracker from './components/PathTracker'
import TeamLivePathsLayer from './components/TeamLivePathsLayer'
import { useTeamLivePaths } from './hooks/useTeamLivePaths'
import { useTeamLivePathPublish } from './hooks/useTeamLivePathPublish'
import { clearLivePath } from './utils/teamLivePaths'
import { getUserLocation, setCurrentUserLocation, subscribeUserLocation, useUserLocation } from './utils/locationStore'
import {
  LOCATION_PERMISSION,
  checkLocationPermission,
  getCurrentPositionWithFallback,
  isLocationPermissionDenied,
  requestLocationAccess,
  shouldProbeLocationOnStartup,
  syncLocationAccessAttained,
  createLocationWatchController,
} from './utils/geolocation'
import {
  createRecordingGpsSession,
  describePathStop,
  resumeRestartsLocationWatch,
  WAITING_FOR_GPS,
} from './utils/pathRecording'
import { panelLazy, prefetchPanel, prefetchAllPanels } from './utils/panelChunks'
import { useStickyPanelMount } from './hooks/useStickyPanelMount'
import { useLazyPanelReady } from './hooks/useLazyPanelReady'
import { clearAccountSessionCaches, syncAccountSessionUid } from './utils/accountSession'
const FormsPanel = lazy(panelLazy.forms)
const DealPipeline = lazy(panelLazy.dealPipeline)
const SchedulePanel = lazy(panelLazy.schedule)
const TasksPanel = lazy(panelLazy.tasks)
const PathsPanel = lazy(panelLazy.paths)
const QuotesPanel = lazy(panelLazy.quotes)
const ReportsPanel = lazy(panelLazy.reports)
const SettingsPanel = lazy(panelLazy.settings)
const TeamDetails = lazy(() => import('./components/TeamDetails').then((m) => ({ default: m.TeamDetails })))
const LeadsPanel = lazy(panelLazy.leads)
const DealsPanel = lazy(panelLazy.deals)
const OutreachPanel = lazy(panelLazy.outreach)
const EmailComposer = lazy(panelLazy.emailComposer)
const HailDataPanel = lazy(panelLazy.hailData)
import { setCachedDealQuotes, getCachedDealQuotes, updateQuote } from './utils/quotes'
import { PublicFormPage } from './components/forms/PublicFormPage'
import { ResetPasswordPage } from './components/ResetPasswordPage'
import { GoogleHandoffPage } from './components/GoogleHandoffPage'
import { TermsOfServicePage } from './components/legal/TermsOfServicePage'
import { PrivacyPolicyPage } from './components/legal/PrivacyPolicyPage'
import { PublicQuotePage } from './components/quotes/PublicQuotePage'
import { PublicReportPage } from './components/reports/PublicReportPage'
import { LeadPickerDialog } from './components/photos/LeadPickerDialog'
import { PhotoCaptureModal } from './photos/PhotoCaptureModal'
import { QuickPhotoModeDialog } from './components/photos/QuickPhotoModeDialog'
import { PhotoUploadProvider } from './photos/PhotoUploadProvider'
import { fetchPaths, createPath, renamePath as renamePathApi, deletePath as deletePathApi, sharePath as sharePathApi, sharePathWithTeams as sharePathWithTeamsApi } from './utils/paths'
import { buildPathColorMap } from './utils/pathColors'
import { shareTemplate as shareTemplateApi, shareTemplateWithTeams as shareTemplateWithTeamsApi } from './utils/forms'
import { fetchTeamContext } from './utils/teams'
import { getAllTeamMembers } from './utils/teamTaskUtils'
import { resolveTeamMemberFeatures, canAccessTeamFeature, canSeeDealAmounts, TEAM_FEATURE_ACCESS_DENIED_MESSAGE, featureIdForFeedNav } from './utils/teamFeatures'
import { useBilling } from './hooks/useBilling'
import { DesktopHome } from './components/home/DesktopHome'
import { DesktopShell } from './components/home/DesktopShell'
import { buildHomeDashboard, homeRecordRequestFlags } from './home/desktopHome'
import { useDesktopShell } from './home/useDesktopShell'
import { useHomeRecords } from './home/useHomeRecords'
import { subscribeToWebPush } from './utils/pushNotifications'
import { setNativePushActionHandler } from './utils/nativePush'
import { isNativeApp, resolveApiUrl } from './utils/apiBase'
import { beginNativeCameraPermissionRequest } from './photos/nativeCameraPermission'
import { reverseGeocodeCity, addressFromProperties, resolveParcelDisplayAddress } from './utils/reverseGeocode'
import { fetchLandRecordsParcel, ADDITIONAL_RECORDS_UNAVAILABLE, DETAILS_UNAVAILABLE_MESSAGE } from './utils/fetchLandRecordsParcel'
import { smoothPath, totalDistanceMiles, totalDistanceKm } from './utils/pathSmoothing'
import { MoveDealDialog } from './components/MoveDealDialog'
import { CreateLeadDialog } from './components/CreateLeadDialog'
import { CreateTaskPanel } from './components/CreateTaskPanel'
import { CreateDealDialog } from './components/CreateDealDialog'
import { DealTemplatePickerDialog } from './components/DealTemplatePickerDialog'
import { DealTemplateEditorDialog } from './components/DealTemplateEditorDialog'
import { DealTemplatesManagerDialog } from './components/DealTemplatesManagerDialog'
import { templateToCreateDealPrefill } from './utils/dealTemplates'
import { AppLoadingScreen } from './components/AppLoadingScreen'
import { getAppLoadingMessage } from './config/appLoadingMessages'
import { isBootAppReady } from './utils/bootAppReady'
import { getPublicRouteFromWindow } from './utils/publicLinks'
import {
  resolvePendingShareClaimToken,
  clearShareClaimToken,
  clearShareQueryFromUrl,
  claimResourceShare,
  persistShareClaimToken,
} from './utils/resourceShare'
import { BasemapErrorBanner } from './components/BasemapErrorBanner'
import { useBasemapStyle } from './hooks/useBasemapStyle'
import { useTasksDockLayout } from './hooks/useTasksDockLayout'
import { usePrimaryPanelSwap } from './hooks/usePrimaryPanelSwap'
import { findDockablePrimaryRoot } from './navigation/taskDock'
import { resolvePanelDockSlot } from './navigation/panelDockSlot'
import { HailStormOverlay, HailStormBasemapDim, HailStormDismissPill, HailStormMapMarkers } from './components/HailStormOverlay'
import { useHailStormTimeline } from './hooks/useHailStormTimeline'
import { hailStormViewBounds, STORM_VIEW_MAX_ZOOM } from './utils/nexradOverlay'
import { PermissionPrompt, hasCompletedPermissionOnboarding, markPermissionOnboardingComplete } from './components/PermissionPrompt'
import { NotificationPrompt, hasCompletedNotificationOnboarding } from './components/NotificationPrompt'
import { useNotificationInbox } from './components/NotificationInbox'
import { useTeamDataSync } from './hooks/useTeamDataSync'
import { countPendingUploadsByLeadId, shouldEnableSharedAssetSync } from './utils/sharedAssetSync'
import { photoUploadManager } from './photos/PhotoUploadManager'
import { getSettings, updateSettings, consumeSettingsMigrationPending } from './utils/settings'
import { resolveLeadStatuses, canEditLeadStatuses } from './utils/leadStatuses'
import { resolveDealStatuses, canEditDealStatuses } from './utils/dealStatuses'
import {
  resolveLeadCustomFields,
  resolveDealCustomFields,
  canEditLeadCustomFields,
  canEditDealCustomFields,
} from './utils/customFields'
import { applyUiTheme, getUiThemeFromSettings } from './utils/uiTheme'
import { getAllTasks, getLeadTasks, deleteAllLeadTasks, restoreLeadTasks, updateTaskById } from './utils/leadTasks'
import { ensureUnifiedTasks } from './utils/taskMigration'
import { getParcelNote, saveParcelNote } from './utils/parcelNotes'
import { restoreClosedDealsToPipelines, runApiPipelinesFreshStartMigration, runLeadsDealsFreshStartMigration } from './utils/closedDeals'
import { invalidateCachedLeadForms } from './utils/leadForms'
import { invalidateCachedLeadReports, upsertCachedLeadReport } from './utils/photoReports'
import {
  fetchLeads,
  fetchLeadById,
  mergeListViewLeads,
  mergeLeadDetail,
  mergeLeadDetailFromPhotoApi,
  mergeLeadDetailRespectingFreshness,
  isPhotosOnlyEntityChange,
  loadLocalLeads,
  saveLocalLeads,
  upsertLeadInLocalStore,
  createLead,
  buildLeadPrefillFromParcel,
  isParcelALead as isParcelInLeadsList,
  findLeadByParcelId,
  displayLeadName,
  getLeadStatus,
  leadNeedsPhotoHydrate,
  collectLeadsNeedingPhotoHydrate,
  loadDeletedLeadIds,
  rememberDeletedLeadId,
  pruneDeletedLeadIds,
  deleteLead,
  resetLeadsListEtag,
} from './utils/leads'
import {
  logLeadOutreach,
  bumpLeadStatusOnContact,
  setLeadStatus,
  logLeadDealCreated,
} from './utils/leadActivity'
import { fetchTagRegistry, upsertTagInRegistry } from './utils/tags'
import { isAuthSessionSignedOut, shouldIgnoreBootLoadError } from './utils/authSession'
import { buildDealFromLead, resolvePipelineId, findDealsForLead, buildDealCountByLeadId, findDealInPipelines, resolveInitialDealStatus, sanitizeDealStatuses } from './utils/deals'
import { buildLeadParcelColors } from './utils/leadMapFeatures'
import { createTasksForDeal } from './utils/dealTasks'
import { uploadDealFile } from './utils/dealFiles'
import { loadColumns, loadDeals, saveDeals, loadTitle, createDefaultPipelineColumns } from './utils/dealPipeline'
import { listToCsv } from './utils/exportList'
import { addSkipTraceJob, updateSkipTraceJob, getPendingSkipTraceJobs, removeSkipTraceJob, cleanupOldJobs } from './utils/skipTraceJobs'
import { useDeviceHeading } from './hooks/useDeviceHeading'
import { applySkipTraceContactsToLead, applySkipTraceResultsToLeads } from './utils/leadSkipTraceSync'
import WelcomeTour from './components/WelcomeTour'
import {
  shouldShowLocationOnboarding,
  shouldShowNotificationOnboarding,
  shouldShowWelcomeTour,
} from './components/welcomeTourUtils'

function nextDefaultPathName(paths) {
  let max = 0
  for (const p of paths || []) {
    const m = /^Path\s+(\d+)$/i.exec(String(p.name || '').trim())
    if (m) max = Math.max(max, parseInt(m[1], 10))
  }
  return `Path ${max + 1}`
}


function LocationMarker() {
  // Subscribes to the location store so GPS ticks re-render only this marker.
  const position = useUserLocation()
  const [interpPos, setInterpPos] = useState(null)
  const animRef = useRef({ from: null, to: null, startTime: 0, duration: 900, rafId: null })

  useEffect(() => {
    if (!position) return
    const a = animRef.current
    if (!a.to) {
      setInterpPos({ lat: position.lat, lng: position.lng })
      a.from = { lat: position.lat, lng: position.lng }
      a.to = { lat: position.lat, lng: position.lng }
      return
    }
    if (a.rafId) cancelAnimationFrame(a.rafId)
    const now = performance.now()
    const elapsed = now - a.startTime
    const t = a.from && a.startTime ? Math.min(1, elapsed / a.duration) : 1
    const curLat = a.from.lat + (a.to.lat - a.from.lat) * t
    const curLng = a.from.lng + (a.to.lng - a.from.lng) * t
    a.from = { lat: curLat, lng: curLng }
    a.to = { lat: position.lat, lng: position.lng }
    a.startTime = now
    const animate = (ts) => {
      const progress = Math.min(1, (ts - a.startTime) / a.duration)
      const ease = 1 - Math.pow(1 - progress, 3)
      const lat = a.from.lat + (a.to.lat - a.from.lat) * ease
      const lng = a.from.lng + (a.to.lng - a.from.lng) * ease
      setInterpPos({ lat, lng })
      if (progress < 1) { a.rafId = requestAnimationFrame(animate) } else { a.rafId = null }
    }
    a.rafId = requestAnimationFrame(animate)
    return () => { if (a.rafId) cancelAnimationFrame(a.rafId) }
  }, [position])

  if (!interpPos) return null
  return (
    <MapMarker longitude={interpPos.lng} latitude={interpPos.lat} anchor="center">
      <div className="user-location-dot" />
    </MapMarker>
  )
}

const BILLING_FEATURE_MAP = {
  quotes: 'quotes',
  forms: 'forms',
  reports: 'reports',
}

function App() {
  const skipTracingAvailable = isSkipTracingAvailable()
  const { currentUser, getToken, logout, loading: authLoading } = useAuth()
  const {
    billing,
    loading: billingLoading,
    canAccessQuotes,
    canAccessForms,
    canAccessReports,
    canAccessTeams,
  } = useBilling(getToken, currentUser)

  useLayoutEffect(() => {
    if (currentUser?.uid) syncAccountSessionUid(currentUser.uid)
  }, [currentUser?.uid])

  const nav = useNavigation()
  const pp = nav.panelProps
  const desktopShell = useDesktopShell()
  const desktopShellEnabledRef = useRef(false)
  desktopShellEnabledRef.current = desktopShell.enabled
  useEffect(() => {
    if (!desktopShell.enabled) return
    if ((nav.state.mapOverlayStack || []).length > 0) desktopShell.setPage('map')
  }, [desktopShell.enabled, desktopShell.setPage, nav.state.mapOverlayStack])

  const {
    isActivityPanelOpen,
    isActivityPanelFocused,
    isActivityPanelTopLayer,
    isTasksPanelTopLayer,
    isSettingsPanelTopLayer,
    isLeadsDetailTopLayer,
    isTeamsDetailTopLayer,
    isListPanelOpen,
    isParcelListPanelOpen,
    viewingListId,
    isLeadsPanelOpen,
    leadsDetailLeadId,
    isLeadsDetailStandalone,
    isDealsPanelOpen,
    isDealsDetailStandalone,
    dealsDetailDealId,
    dealsDetailPipelineId,
    dealsDetailReturnToPipes,
    dealsClosedRecordId,
    dealsLeadOverlayId,
    isDealPipelineOpen,
    pipesPipelineId,
    pipesPromotedDealId,
    pipesLeadOverlayId,
    isTasksPanelOpen,
    tasksDockLayout,
    isSchedulePanelOpen,
    scheduleInitialDate,
    scheduleStacked,
    hasScheduleOpener,
    isPathsPanelOpen,
    isFormsPanelOpen,
    isFormsListOpen,
    isFormsDetailStandalone,
    formsView,
    formsTemplateId,
    formsCompletedSubmissionId,
    formsCompletedPdfKey,
    formsCompletedInviteId,
    formsCompletedTemplateName,
    formsFillReturnToLead,
    formsEditReturnToLead,
    formsFillLeadId,
    formsEditReturnToFormPicker,
    isQuotesPanelOpen,
    isQuotesListOpen,
    isQuotesEditorStandalone,
    quotesEditorFrame,
    quotesDetailQuoteId,
    quotesDetailQuote,
    quotesDetailReturnToDeal,
    isReportsPanelOpen,
    isReportsListOpen,
    isReportsDetailStandalone,
    reportsEditorFrame,
    reportsEditorReturnToLead,
    reportsDetailReportId,
    reportsDetailReport,
    reportsDetailReturnToLead,
    teamsDetailTeamId,
    isSettingsPanelOpen,
    isSkipTracedListPanelOpen,
    isOutreachPanelOpen,
    outreachInitialTab,
    isEmailComposerOpen,
    isParcelDetailsOpen,
    parcelDetailsSource,
    isHailDataOpen,
    hailDataParcel,
    phoneActionPanel,
    emailActionPanel,
    isLeadContactActionOpen,
    popupData,
    clickedParcelId,
    clickedParcelData,
    fromActivity,
    showMenu,
    isLoginOpen,
    isSignUpOpen,
    isForgotPasswordOpen,
    createLeadOpen,
    createLeadPrefill,
    createTaskOpen,
    createDealOpen,
    createDealPrefill,
    dealTemplatePickerOpen,
    pendingCreateDealPrefill,
    dealTemplateEditorOpen,
    editingDealTemplateId,
    dealTemplatesManagerOpen,
    moveDealContext,
  } = pp

  const { dockLeaving: tasksDockLeaving } = useTasksDockLayout(
    tasksDockLayout ?? { tasksDocked: false, primaryRoot: null },
    isTasksPanelOpen,
  )
  usePrimaryPanelSwap(
    tasksDockLayout?.tasksDocked
      ? null
      : findDockablePrimaryRoot(nav.state.navStack),
  )

  const dealDetailOverLead = !!(dealsDetailDealId && (leadsDetailLeadId || dealsLeadOverlayId))
  const reportDetailOverLead = !!(
    leadsDetailLeadId &&
    ((reportsDetailReportId && reportsDetailReturnToLead) ||
      (reportsEditorFrame && reportsEditorReturnToLead))
  )
  const formsFillOverLead = !!(
    leadsDetailLeadId &&
    ((formsView !== 'list' && formsFillReturnToLead) || formsEditReturnToLead)
  )
  const panelDockSlot = (root, isOpen) => {
    if (dealDetailOverLead && (root === 'deals' || root === 'leads')) return 'primary'
    if (reportDetailOverLead && (root === 'reports' || root === 'leads')) return 'primary'
    if (formsFillOverLead && (root === 'forms' || root === 'leads')) return 'primary'
    return resolvePanelDockSlot(root, isOpen, tasksDockLayout)
  }
  const leadOverlayPanelDockSlot =
    panelDockSlot('leads', !!(leadsDetailLeadId || dealsLeadOverlayId))
    ?? panelDockSlot('deals', !!(isDealsPanelOpen || isDealsDetailStandalone || dealsLeadOverlayId))

  const dealPipelineMounted = useStickyPanelMount(isDealPipelineOpen, pipesPromotedDealId, pipesLeadOverlayId)
  const schedulePanelMounted = useStickyPanelMount(isSchedulePanelOpen)
  const tasksPanelMounted = useStickyPanelMount(isTasksPanelOpen)
  const leadsPanelMounted = useStickyPanelMount(isLeadsPanelOpen, leadsDetailLeadId)
  const dealsPanelMounted = useStickyPanelMount(
    isDealsPanelOpen,
    dealsDetailDealId,
    dealsClosedRecordId,
    dealsLeadOverlayId,
  )
  const quotesPanelMounted = useStickyPanelMount(
    isQuotesPanelOpen,
    quotesEditorFrame,
    quotesDetailQuoteId,
  )
  const reportsPanelMounted = useStickyPanelMount(
    isReportsPanelOpen,
    isReportsDetailStandalone,
    reportsEditorFrame,
    reportsDetailReportId,
  )
  const teamDetailMounted = useStickyPanelMount(!!teamsDetailTeamId)
  const formsPanelMounted = useStickyPanelMount(isFormsPanelOpen || isFormsDetailStandalone)
  const pathsPanelMounted = useStickyPanelMount(isPathsPanelOpen)
  const outreachPanelMounted = useStickyPanelMount(isOutreachPanelOpen)
  const settingsPanelMounted = useStickyPanelMount(isSettingsPanelOpen)
  const emailComposerMounted = useStickyPanelMount(isEmailComposerOpen)
  const hailDataMounted = useStickyPanelMount(isHailDataOpen)

  const dealPipelineReady = useLazyPanelReady('dealPipeline', dealPipelineMounted)
  const schedulePanelReady = useLazyPanelReady('schedule', schedulePanelMounted)
  const tasksPanelReady = useLazyPanelReady('tasks', tasksPanelMounted)
  const formsPanelReady = useLazyPanelReady('forms', formsPanelMounted)
  const quotesPanelReady = useLazyPanelReady('quotes', quotesPanelMounted)
  const reportsPanelReady = useLazyPanelReady('reports', reportsPanelMounted)
  const pathsPanelReady = useLazyPanelReady('paths', pathsPanelMounted)
  const settingsPanelReady = useLazyPanelReady('settings', settingsPanelMounted)
  const leadsPanelReady = useLazyPanelReady('leads', leadsPanelMounted)
  const dealsPanelReady = useLazyPanelReady('deals', dealsPanelMounted)
  
  // Debug: Log current user state
  useEffect(() => {
  }, [currentUser, authLoading])

  // Handle logout - close all panels and clear state
  const handleLogout = useCallback(async () => {
    try {
      nav.resetToMapFullState()
      setIsMultiSelectActive(false)
      setIsPathTrackingActive(false)
      setTeams([])
      setTeamMembership(null)
      setPendingTeamInvites([])
      setPaths([])
      setVisiblePathIds([])
      setSelectedParcels(new Set())
      setSelectedParcelsData(new Map())
      await logout()
    } catch (error) {
      console.error('Logout error:', error)
    }
  }, [logout, nav])
  const [permissionsReady, setPermissionsReady] = useState(() => hasCompletedPermissionOnboarding())
  const [locationGranted, setLocationGranted] = useState(false)
  const [notificationsReady, setNotificationsReady] = useState(() => hasCompletedNotificationOnboarding())
  const [locationPermission, setLocationPermission] = useState(null)
  const locationPermissionRef = useRef(locationPermission)
  locationPermissionRef.current = locationPermission

  const [selectedEmailTemplate, setSelectedEmailTemplate] = useState(null)
  const [emailComposerParcelData, setEmailComposerParcelData] = useState(null)
  const [emailComposerRecipient, setEmailComposerRecipient] = useState({ email: '', phone: '', name: '' })
  const [emailComposerLeadId, setEmailComposerLeadId] = useState(null)
  const [emailComposerInitialTab, setEmailComposerInitialTab] = useState('email')
  const [isMultiSelectActive, setIsMultiSelectActive] = useState(false)
  // On fresh visits (prompt shown), compass starts from settings default.
  // On return visits where iOS needs a gesture, start OFF until orientation is confirmed.
  const [isCompassActive, setIsCompassActive] = useState(() => {
    const wantCompass = getSettings().compassDefault
    if (!wantCompass) return false
    // If we're returning (prompt already dismissed) and iOS needs permission, start off
    if (hasCompletedPermissionOnboarding() &&
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      return false
    }
    return true
  })
  const [isFollowing, setIsFollowing] = useState(() => getSettings().autoFollow)
  const {
    getHeading,
    subscribeHeading,
    requestOrientation,
    confirmOrientationGranted,
    needsGesture,
  } = useDeviceHeading(Boolean(currentUser) && permissionsReady)

  // When orientation becomes available (needsGesture flips to false),
  // auto-enable compass if user's setting wants it.
  useEffect(() => {
    if (!needsGesture && getSettings().compassDefault && !isCompassActive) {
      setIsCompassActive(true)
    }
  }, [needsGesture])
  const [selectedListIds, setSelectedListIds] = useState([]) // Max 20 lists highlighted with different colors
  const [selectedParcels, setSelectedParcels] = useState(new Set())
  const [selectedParcelsData, setSelectedParcelsData] = useState(new Map()) // Store full parcel data
  const [lists, setLists] = useState([])
  const [showListSelector, setShowListSelector] = useState(false) // Show list selector in popup
  /** Parcel captured when opening Lists to add — survives closing popup/details overlays */
  const [parcelPendingForList, setParcelPendingForList] = useState(null)
  const [skipTracingInProgress, setSkipTracingInProgress] = useState(new Set()) // Track parcels being skip traced
  const [dealPipelineDeals, setDealPipelineDeals] = useState([])
  const [leads, setLeads] = useState([])
  const [leadsLoading, setLeadsLoading] = useState(false)
  /** False until the first signed-in leads refresh settles (avoids splash→empty race). */
  const [leadsBootSettled, setLeadsBootSettled] = useState(false)
  const leadsRef = useRef(leads)
  const leadPickerCreateCallbackRef = useRef(null)
  const [tagRegistry, setTagRegistry] = useState({ leads: [], deals: [], paths: [], lists: [] })
  const [editLead, setEditLead] = useState(null)
  const [pipelines, setPipelines] = useState([])
  const [pipelinesLoading, setPipelinesLoading] = useState(false)
  const pipelinesRef = useRef(pipelines)
  const [activePipelineId, setActivePipelineId] = useState(null)
  const [dealsInitialViewMode, setDealsInitialViewMode] = useState(null)
  const [createDealSaving, setCreateDealSaving] = useState(false)
  const [dealTemplatesRefreshKey, setDealTemplatesRefreshKey] = useState(0)
  const [quotesRefreshEpoch, setQuotesRefreshEpoch] = useState(0)
  const [leadFormsRefreshEpoch, setLeadFormsRefreshEpoch] = useState(0)
  const [leadReportsRefreshEpoch, setLeadReportsRefreshEpoch] = useState(0)
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false)
  const [photoPickerParcelId, setPhotoPickerParcelId] = useState(null)
  const [photoPickerAddress, setPhotoPickerAddress] = useState('')
  const [photoModeLead, setPhotoModeLead] = useState(null)
  const photoModeLeadRef = useRef(photoModeLead)
  const leadsDetailLeadIdRef = useRef(leadsDetailLeadId)
  const hydratingLeadIdsRef = useRef(new Set())
  const deletedLeadIdsRef = useRef(loadDeletedLeadIds())
  const refreshLeadsGenerationRef = useRef(0)
  const refreshPipelinesGenerationRef = useRef(0)
  const refreshTagsGenerationRef = useRef(0)
  const [photoModeParcelId, setPhotoModeParcelId] = useState(null)
  const [photoModeAddress, setPhotoModeAddress] = useState('')
  const [photoModeAutoCamera, setPhotoModeAutoCamera] = useState(false)
  const photoModePermissionRef = useRef(null)
  const [quickPhotoModeOpen, setQuickPhotoModeOpen] = useState(false)
  /** When set, user is choosing a target pipeline to move a deal into. */
  const [dealPipelineAddTaskKey, setDealPipelineAddTaskKey] = useState(0)
  const [dealPipelineAddTaskParcelId, setDealPipelineAddTaskParcelId] = useState(null)
  const [isPathTrackingActive, setIsPathTrackingActive] = useState(false)
  const [pathGpsWaiting, setPathGpsWaiting] = useState(false)
  const [mapOfficeOpen, setMapOfficeOpen] = useState(false)
  useEffect(() => {
    if (showMenu) setMapOfficeOpen(true)
  }, [showMenu])
  useEffect(() => {
    if (
      isLeadsPanelOpen
      || isTasksPanelOpen
      || isSchedulePanelOpen
      || isDealsPanelOpen
      || isQuotesPanelOpen
      || isFormsPanelOpen
      || isReportsPanelOpen
      || isListPanelOpen
      || isActivityPanelOpen
      || isPathsPanelOpen
      || isOutreachPanelOpen
      || isSettingsPanelOpen
      || isDealPipelineOpen
    ) {
      setMapOfficeOpen(false)
    }
  }, [
    isLeadsPanelOpen,
    isTasksPanelOpen,
    isSchedulePanelOpen,
    isDealsPanelOpen,
    isQuotesPanelOpen,
    isFormsPanelOpen,
    isReportsPanelOpen,
    isListPanelOpen,
    isActivityPanelOpen,
    isPathsPanelOpen,
    isOutreachPanelOpen,
    isSettingsPanelOpen,
    isDealPipelineOpen,
  ])
  const [paths, setPaths] = useState([])
  const pathColorMap = useMemo(() => buildPathColorMap(paths), [paths])
  const [visiblePathIds, setVisiblePathIds] = useState([])
  const [teams, setTeams] = useState([])
  const [teamMembership, setTeamMembership] = useState(null)
  const [teamContextReady, setTeamContextReady] = useState(false)
  const [pendingTeamInvites, setPendingTeamInvites] = useState([])
  const activeTeamForDetail = useMemo(
    () => (teamsDetailTeamId ? teams.find((t) => t.id === teamsDetailTeamId) : null),
    [teams, teamsDetailTeamId],
  )
  const teamMembers = useMemo(() => getAllTeamMembers(teams), [teams])
  const [selectedHailEvent, setSelectedHailEvent] = useState(null)
  /** Parcel context for storm map view after hail/parcel panels are dismissed */
  const [hailStormParcel, setHailStormParcel] = useState(null)
  const [hailOpening, setHailOpening] = useState(false)
  // const [isRoofInspectorOpen, setIsRoofInspectorOpen] = useState(false) // roof inspector — restore later
  // const [roofInspectorParcel, setRoofInspectorParcel] = useState(null)
  const [settings, setSettings] = useState(() => getSettings())
  /** Parcel boundary highlight when navigating from CRM (lead map) without opening popup */
  const [mapHighlightedParcelId, setMapHighlightedParcelId] = useState(null)

  useEffect(() => {
    applyUiTheme(getUiThemeFromSettings(settings))
  }, [settings.uiTheme])
  const pathTrackerRef = useRef(null)
  const locationWatchRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const mapRef = useRef(null)
  const mapResizeRafRef = useRef(0)
  const mapResizeTimerRef = useRef(0)
  const parcelLayerRef = useRef(null)
  const currentPopupRef = useRef(null)
  const isParcelDetailsOpenRef = useRef(false)
  isParcelDetailsOpenRef.current = isParcelDetailsOpen
  const suppressParcelDetailsDataClearRef = useRef(false)
  /** Restore parcel details under hail after exiting storm map view */
  const returnToParcelDetailsAfterHailEventRef = useRef(false)
  const parcelFetchAbortRef = useRef(null)
  const detailsFetchAbortRef = useRef(null)
  const detailsLookupGenRef = useRef(0)
  const [occupancyByLrid, setOccupancyByLrid] = useState(() => new Map())
  const occupancyByLridRef = useRef(occupancyByLrid)
  occupancyByLridRef.current = occupancyByLrid
  const noteOccupancy = useCallback((lrid, value) => {
    if (!lrid || (value !== 'Yes' && value !== 'No')) return
    const code = value === 'Yes' ? 1 : 0
    setOccupancyByLrid((prev) => {
      if (prev.get(lrid) === code) return prev
      const next = new Map(prev)
      next.set(lrid, code)
      return next
    })
  }, [])
  const parcelRecenterTimerRef = useRef(null)
  const programmaticMoveRef = useRef(false)

  const centerMapOnParcel = useCallback(({
    lat,
    lng,
    zoom,
    duration = 500,
    mode = 'ease',
    onComplete,
  } = {}) => {
    const map = mapInstanceRef.current
    if (!map || lat == null || lng == null) return
    programmaticMoveRef.current = true
    const opts = { center: [lng, lat], duration, essential: true }
    if (zoom != null) opts.zoom = zoom
    if (mode === 'fly') map.flyTo(opts)
    else map.easeTo(opts)
    const clearProgrammatic = () => { programmaticMoveRef.current = false }
    let completed = false
    const finish = () => {
      if (completed) return
      completed = true
      clearProgrammatic()
      onComplete?.()
    }
    map.once('moveend', finish)
    // Some easeTo no-ops never fire moveend; still present the popup / enrichment.
    setTimeout(finish, Math.max(duration + 150, 200))
  }, [])

  const cancelParcelPopupWork = useCallback(() => {
    currentPopupRef.current = null
    parcelFetchAbortRef.current?.abort()
    parcelFetchAbortRef.current = null
    if (parcelRecenterTimerRef.current) {
      clearTimeout(parcelRecenterTimerRef.current)
      parcelRecenterTimerRef.current = null
    }
  }, [])

  // clearMapOverlays() at the start of a new parcel click briefly sets
  // clickedParcelId to null. That click already set currentPopupRef — skip cancel
  // so we don't abort the brand-new WFS enrichment (popup stuck on address + value).
  const prevClickedParcelIdRef = useRef(clickedParcelId)
  useEffect(() => {
    if (prevClickedParcelIdRef.current != null && clickedParcelId == null && !isParcelDetailsOpen) {
      if (currentPopupRef.current == null) {
        cancelParcelPopupWork()
      }
    }
    prevClickedParcelIdRef.current = clickedParcelId
  }, [clickedParcelId, isParcelDetailsOpen, cancelParcelPopupWork])
  /** Viewport to restore after closing Hail Data / storm map (saved before storm zoom). */
  const hailViewportRestoreRef = useRef(null)
  const initialSetDoneRef = useRef(false)
  const prevFollowingRef = useRef(false)
  const lastAutoZoomRef = useRef(null)
  const [mapReady, setMapReady] = useState(false)
  const [bootSplashVisible, setBootSplashVisible] = useState(true)
  const refreshBasemapTiles = useCallback((tileUrl) => {
    const map = mapInstanceRef.current
    if (!map || !tileUrl) return
    const apply = () => {
      try {
        if (!map.isStyleLoaded()) return
        const src = map.getSource('basemap')
        if (src && typeof src.setTiles === 'function') {
          src.setTiles([tileUrl])
        }
      } catch { /* basemap source not ready */ }
    }
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  }, [])
  const welcomeTourActive = shouldShowWelcomeTour({
    currentUser,
    permissionsReady,
    notificationsReady,
    tourCompleted: settings.tourCompleted,
    bootSplashVisible,
  })
  const showMap = !desktopShell.enabled || desktopShell.page === 'map' || welcomeTourActive
  const showMapRef = useRef(showMap)
  if (showMapRef.current !== showMap) {
    showMapRef.current = showMap
    if (!showMap) {
      // Drop the previous map before the next page's effects run. A leftover
      // mapReady flag made parcel layers call getLayer on a removed map.
      mapInstanceRef.current = null
      mapRef.current = null
      if (mapResizeRafRef.current) {
        cancelAnimationFrame(mapResizeRafRef.current)
        mapResizeRafRef.current = 0
      }
      if (mapResizeTimerRef.current) {
        clearTimeout(mapResizeTimerRef.current)
        mapResizeTimerRef.current = 0
      }
      if (mapReady) setMapReady(false)
    }
  }
  const { mapStyle: basemapStyle, basemapStatus, retryBasemap } = useBasemapStyle(settings.mapStyle, {
    onTileUrlRefresh: refreshBasemapTiles,
    enabled: showMap,
  })
  // Keep the logo splash up until the shell is painted — avoid black map → tiles → leads.
  // Desktop Home does not mount the map, so the splash must not wait on basemap tiles.
  const bootAppReady = isBootAppReady({
    authLoading,
    basemapStatus,
    mapReady,
    currentUser,
    leadsBootSettled,
    leadsLoading,
    mapRequired: showMap,
  })
  const showAppLoading = !bootAppReady
  const appLoadingMessage = useMemo(
    () => getAppLoadingMessage({
      authLoading,
      basemapLoading: basemapStatus === 'loading',
      mapWaiting: basemapStatus === 'ready' && !mapReady,
      leadsLoading: Boolean(currentUser) && (leadsLoading || !leadsBootSettled),
    }),
    [authLoading, basemapStatus, mapReady, currentUser, leadsLoading, leadsBootSettled]
  )
  const showHome = desktopShell.enabled && desktopShell.page === 'home' && !welcomeTourActive
  const hideMapOffice =
    desktopShell.enabled
    || bootSplashVisible
    || shouldShowLocationOnboarding({ currentUser, permissionsReady, bootSplashVisible, desktopHome: showHome, locationGranted })
    || shouldShowNotificationOnboarding({
      currentUser,
      permissionsReady,
      notificationsReady,
      bootSplashVisible,
    })
  const mapInitialViewState = useMemo(() => ({
    longitude: -96.7970,
    latitude: 32.7767,
    zoom: settings.defaultZoom || 15,
    bearing: 0,
    pitch: 0,
  }), [])
  const viewStateRef = useRef(mapInitialViewState)

  useEffect(() => {
    if (basemapStatus !== 'ready') {
      setMapReady(false)
      mapInstanceRef.current = null
      mapRef.current = null
      // Allow a remounted map to jumpTo the user again on first fix / onLoad.
      initialSetDoneRef.current = false
    }
  }, [basemapStatus])

  const captureMapViewportForHailRestore = useCallback(() => {
    if (hailViewportRestoreRef.current) return
    const map = mapInstanceRef.current
    if (!map) return
    const center = map.getCenter()
    hailViewportRestoreRef.current = {
      center: [center.lng, center.lat],
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
    }
  }, [])

  const restoreMapViewportAfterHail = useCallback(() => {
    const snap = hailViewportRestoreRef.current
    hailViewportRestoreRef.current = null
    const map = mapInstanceRef.current
    if (!snap || !map) return
    programmaticMoveRef.current = true
    map.easeTo({
      center: snap.center,
      zoom: snap.zoom,
      bearing: snap.bearing,
      pitch: snap.pitch,
      duration: 650,
    })
    setTimeout(() => { programmaticMoveRef.current = false }, 750)
  }, [])

  const handleCloseHailData = useCallback(() => {
    restoreMapViewportAfterHail()
    setSelectedHailEvent(null)
    setHailStormParcel(null)
    nav.popMapOverlay()
    if (returnToParcelDetailsAfterHailEventRef.current && isParcelDetailsOpenRef.current) {
      returnToParcelDetailsAfterHailEventRef.current = false
    }
  }, [nav, restoreMapViewportAfterHail])

  const hailParcelCoords = useMemo(() => {
    const parcel = hailStormParcel ?? hailDataParcel
    if (!parcel) return null
    return resolveParcelCenter(parcel)
  }, [hailStormParcel, hailDataParcel])

  const handleSelectHailEvent = useCallback((evt) => {
    captureMapViewportForHailRestore()
    const parcel = clickedParcelData ?? hailDataParcel
    if (parcel) setHailStormParcel(parcel)
    returnToParcelDetailsAfterHailEventRef.current = isParcelDetailsOpenRef.current
    setSelectedHailEvent(evt)
    setHailOpening(false)
    setShowListSelector(false)
    nav.resetToMapFullState()
  }, [nav, clickedParcelData, hailDataParcel, captureMapViewportForHailRestore])

  const handleDismissHailEvent = useCallback(() => {
    setSelectedHailEvent(null)
    const parcel = hailStormParcel ?? clickedParcelData ?? hailDataParcel
    if (!parcel) return
    if (returnToParcelDetailsAfterHailEventRef.current) {
      nav.openParcelDetails({
        type: 'parcelDetails',
        parcelId: parcel.id,
        source: 'map',
        parcelData: parcel,
      })
    }
    nav.openHailOverlay({ type: 'hail', parcelId: parcel.id, parcelData: parcel })
  }, [nav, hailStormParcel, clickedParcelData, hailDataParcel])

  const hailStormTimeline = useHailStormTimeline(selectedHailEvent)

  useEffect(() => {
    if (isHailDataOpen) {
      setHailOpening(false)
      captureMapViewportForHailRestore()
    }
  }, [isHailDataOpen, captureMapViewportForHailRestore])

  useEffect(() => {
    if (!selectedHailEvent || !mapRef.current) return
    programmaticMoveRef.current = true
    const map = mapRef.current

    const bounds = hailStormViewBounds(hailParcelCoords, selectedHailEvent)
    if (bounds) {
      map.fitBounds(bounds, { padding: 64, maxZoom: STORM_VIEW_MAX_ZOOM, duration: 700 })
    } else if (selectedHailEvent.lng != null && selectedHailEvent.lat != null) {
      map.easeTo({
        center: [selectedHailEvent.lng, selectedHailEvent.lat],
        zoom: STORM_VIEW_MAX_ZOOM,
        duration: 700,
      })
    }

    setTimeout(() => { programmaticMoveRef.current = false }, 800)
  }, [selectedHailEvent, hailParcelCoords])

  const hasPopup = clickedParcelId != null

  // iOS Safari resize fix
  useEffect(() => {
    const handler = () => { mapInstanceRef.current?.resize() }
    window.visualViewport?.addEventListener('resize', handler)
    window.visualViewport?.addEventListener('scroll', handler)
    return () => {
      window.visualViewport?.removeEventListener('resize', handler)
      window.visualViewport?.removeEventListener('scroll', handler)
    }
  }, [])

  // Initial center on first GPS fix (imperative — GPS ticks don't re-render App)
  useEffect(() => {
    const applyInitialCenter = () => {
      const loc = getUserLocation()
      if (loc && !initialSetDoneRef.current && mapInstanceRef.current) {
        initialSetDoneRef.current = true
        const map = mapInstanceRef.current
        map.jumpTo({ center: [loc.lng, loc.lat], zoom: 17, pitch: 0 })
        map.fire('moveend')
      }
    }
    applyInitialCenter()
    return subscribeUserLocation(applyInitialCenter)
  }, [])

  // Follow-mode panning (imperative subscription to the location store)
  useEffect(() => {
    const justResumed = !prevFollowingRef.current && isFollowing
    prevFollowingRef.current = isFollowing
    if (!isFollowing) return undefined

    const panTo = (loc, duration) => {
      const map = mapInstanceRef.current
      if (!map || !loc || !initialSetDoneRef.current) return
      const c = map.getCenter()
      const dx = Math.abs(c.lng - loc.lng)
      const dy = Math.abs(c.lat - loc.lat)
      if (dx < 0.00002 && dy < 0.00002) return
      programmaticMoveRef.current = true
      map.easeTo({ center: [loc.lng, loc.lat], duration, easing: (t) => 1 - Math.pow(1 - t, 3) })
      setTimeout(() => { programmaticMoveRef.current = false }, duration + 100)
    }

    let raf = null
    if (justResumed) {
      raf = requestAnimationFrame(() => panTo(getUserLocation(), 500))
    }
    const unsubscribe = subscribeUserLocation((loc) => panTo(loc, 900))
    return () => {
      if (raf) cancelAnimationFrame(raf)
      unsubscribe()
    }
  }, [isFollowing])

  // Recenter map function
  const recenterMapRef = useRef(null)
  const setRecenterMap = useCallback((func) => { recenterMapRef.current = func }, [])
  useEffect(() => {
    recenterMapRef.current = () => {
      const map = mapInstanceRef.current
      const loc = getUserLocation()
      if (map && loc) {
        programmaticMoveRef.current = true
        map.easeTo({ center: [loc.lng, loc.lat], duration: 500 })
        setTimeout(() => { programmaticMoveRef.current = false }, 600)
      }
    }
  }, [])

  const handleSettingsChange = useCallback((partial) => {
    const next = updateSettings(partial, getToken)
    setSettings(next)
    if (partial.uiTheme != null) {
      applyUiTheme(getUiThemeFromSettings(next))
    }
  }, [getToken])

  // Task deadline local notifications (while app runs)
  useEffect(() => {
    if (!currentUser || !permissionsReady) return undefined
    let cancelled = false

    const notifyForTasks = (tasks) => {
      const g = getSettings()
      const n = g.notifications || {}
      if (n.deviceAlertsEnabled === false || !n.taskDeadline || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return
      }
      const leadMs = (n.taskDeadlineLeadMinutes || 60) * 60 * 1000
      const now = Date.now()
      for (const t of tasks || []) {
        if (t.completed || !t.scheduledAt) continue
        const at =
          typeof t.scheduledAt === 'number' ? t.scheduledAt : new Date(t.scheduledAt).getTime()
        if (Number.isNaN(at)) continue
        if (now < at - leadMs || now >= at) continue
        const dayKey = new Date(at).toISOString().slice(0, 10)
        const lsKey = `taskDeadline:${t.id}:${dayKey}`
        try {
          if (localStorage.getItem(lsKey)) continue
          localStorage.setItem(lsKey, '1')
        } catch {
          continue
        }
        const taskName = (t.title || 'Untitled task').toString().slice(0, 80)
        const when = new Date(at).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
        showLocalNotification('Task due soon', {
          body: when ? `${taskName} · ${when}` : taskName,
          tag: `task-${t.id}-${dayKey}`,
        })
      }
    }

    const tick = async () => {
      if (cancelled) return
      if (currentUser && getToken) {
        try {
          const { fetchAllServerTasks } = await import('./utils/taskMigration')
          const tasks = await fetchAllServerTasks(getToken)
          notifyForTasks(tasks)
        } catch {
          /* ignore */
        }
        return
      }
      notifyForTasks(getAllTasks())
    }

    const id = setInterval(() => {
      tick()
    }, 60000)
    tick()
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [permissionsReady, currentUser, getToken])

  // A fresh install can already have location granted. Don't show the card again
  // after sign-in, and write the flag so a WebView reload does not bring it back.
  useEffect(() => {
    if (!currentUser || permissionsReady) return undefined
    let cancelled = false
    checkLocationPermission().then((state) => {
      if (cancelled || state !== LOCATION_PERMISSION.GRANTED) return
      markPermissionOnboardingComplete()
      setLocationGranted(true)
      setPermissionsReady(true)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [currentUser, permissionsReady])

  // Returning visits inspect permission without invoking browser/OS UI.
  // When the check reports "prompt" but access was previously attained (common
  // on Safari without the Permissions API), silently probe for a fix so the
  // map can auto-center without a Recenter tap.
  useEffect(() => {
    if (!currentUser || !permissionsReady) return
    let cancelled = false

    const applyCheckedState = async (state) => {
      if (cancelled) return
      if (state === LOCATION_PERMISSION.GRANTED) {
        syncLocationAccessAttained(LOCATION_PERMISSION.GRANTED)
        setLocationPermission(LOCATION_PERMISSION.GRANTED)
        return
      }
      if (state === LOCATION_PERMISSION.DENIED) {
        syncLocationAccessAttained(LOCATION_PERMISSION.DENIED)
        setLocationPermission(LOCATION_PERMISSION.DENIED)
        return
      }
      // Already tracking — uncertain re-checks (Safari) must not downgrade.
      if (locationPermissionRef.current === LOCATION_PERMISSION.GRANTED &&
          state === LOCATION_PERMISSION.PROMPT) {
        return
      }
      if (shouldProbeLocationOnStartup(state)) {
        try {
          const position = await getCurrentPositionWithFallback()
          if (cancelled) return
          setCurrentUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: position.coords.accuracy,
          })
          syncLocationAccessAttained(LOCATION_PERMISSION.GRANTED)
          setLocationPermission(LOCATION_PERMISSION.GRANTED)
          return
        } catch (error) {
          if (cancelled) return
          if (isLocationPermissionDenied(error)) {
            syncLocationAccessAttained(LOCATION_PERMISSION.DENIED)
            setLocationPermission(LOCATION_PERMISSION.DENIED)
            return
          }
          // Recoverable failure — leave as prompt; Recenter remains recovery.
          setLocationPermission(LOCATION_PERMISSION.PROMPT)
          return
        }
      }
      setLocationPermission(state)
    }

    const refreshPermission = () => {
      checkLocationPermission().then((state) => {
        void applyCheckedState(state)
      })
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshPermission()
    }

    // PermissionPrompt already supplies the state on a fresh visit.
    if (locationPermission === null) refreshPermission()
    window.addEventListener('focus', refreshPermission)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      cancelled = true
      window.removeEventListener('focus', refreshPermission)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
    // locationPermission is intentionally sampled only when onboarding becomes
    // ready; later updates come from focus/visibility events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissionsReady, currentUser])

  // Track user's current location only after a non-prompting check or explicit
  // gesture confirms access. Fixes stay in the external store so GPS updates
  // do not re-render the full App tree.
  useEffect(() => {
    if (!currentUser || !permissionsReady || locationPermission === null) return
    if (locationPermission !== LOCATION_PERMISSION.GRANTED) {
      // The map already has a Dallas default viewport. Keep the GPS store empty
      // so fallback coordinates are never mistaken for a real user fix.
      setCurrentUserLocation(null)
      return
    }

    let cancelled = false
    let lastUpdateTime = 0
    const UPDATE_THROTTLE_MS = 1000

    const applyPosition = (position) => {
      const at = Date.now()
      setCurrentUserLocation({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
        at,
      })
      lastUpdateTime = at
    }

    const seedInitialFix = async () => {
      if (getUserLocation()) return
      try {
        const position = await getCurrentPositionWithFallback()
        if (!cancelled) applyPosition(position)
      } catch (error) {
        if (cancelled) return
        if (isLocationPermissionDenied(error)) {
          setLocationPermission(LOCATION_PERMISSION.DENIED)
          return
        }
        console.warn('Initial location unavailable; using default map center.', error?.code ?? error)
        setCurrentUserLocation(null)
      }
    }

    const controller = createLocationWatchController({
      isNative: isNativeApp(),
      hasFix: () => Boolean(getUserLocation()),
      seed: seedInitialFix,
      onError: (error) => {
        if (isLocationPermissionDenied(error)) {
          setLocationPermission(LOCATION_PERMISSION.DENIED)
          return
        }
        // POSITION_UNAVAILABLE is common on desktops without a current fix.
        if (error?.code !== 2) console.warn('Error watching location:', error)
      },
      onPosition: (position) => {
        if (cancelled) return
        const now = Date.now()
        if (now - lastUpdateTime < UPDATE_THROTTLE_MS) return

        const location = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          at: now,
        }

        const prevLocation = getUserLocation()
        if (!prevLocation) {
          lastUpdateTime = now
          setCurrentUserLocation(location)
          return
        }

        const latDiff = Math.abs(location.lat - prevLocation.lat)
        const lngDiff = Math.abs(location.lng - prevLocation.lng)
        const distanceMeters = Math.sqrt(
          Math.pow(latDiff * 111000, 2) +
          Math.pow(lngDiff * 111000 * Math.cos(location.lat * Math.PI / 180), 2)
        )

        if (distanceMeters >= 2) {
          lastUpdateTime = now
          setCurrentUserLocation(location)
        }
      },
    })
    locationWatchRef.current = controller
    void controller.restart().catch((error) => {
      if (cancelled) return
      if (isLocationPermissionDenied(error)) {
        setLocationPermission(LOCATION_PERMISSION.DENIED)
      } else {
        console.warn('Unable to watch location:', error)
      }
    })

    return () => {
      cancelled = true
      controller.stop()
      if (locationWatchRef.current === controller) locationWatchRef.current = null
    }
  }, [permissionsReady, locationPermission, currentUser])

  // A watch started before the first fix can stay silent for the life of the
  // process. Resume and a new recording both tear it down and start another.
  useEffect(() => {
    if (!currentUser || locationPermission !== LOCATION_PERMISSION.GRANTED) return undefined
    let cancelled = false
    let removeCapacitor = () => {}

    const restartIfResumed = (state) => {
      if (!resumeRestartsLocationWatch(state)) return
      void locationWatchRef.current?.restart()
    }
    const onVisibility = () => {
      restartIfResumed({ visibilityState: document.visibilityState })
    }
    document.addEventListener('visibilitychange', onVisibility)

    if (isNativeApp()) {
      import('@capacitor/app').then(({ App: CapApp }) => {
        if (cancelled) return
        CapApp.addListener('appStateChange', ({ isActive }) => {
          restartIfResumed({ isActive })
        }).then((handle) => {
          if (cancelled) handle.remove()
          else removeCapacitor = () => { handle.remove() }
        }).catch(() => {})
      }).catch(() => {})
    }

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      removeCapacitor()
    }
  }, [currentUser, locationPermission])

  useEffect(() => {
    if (!isPathTrackingActive) {
      setPathGpsWaiting(false)
      return undefined
    }
    const session = createRecordingGpsSession({
      restartWatch: () => locationWatchRef.current?.restart(),
      subscribeLocation: subscribeUserLocation,
      onWaiting: (waiting, meta) => {
        setPathGpsWaiting(waiting)
        if (meta?.recreated) showToast(WAITING_FOR_GPS, 'info')
      },
    })
    return () => session.stop()
  }, [isPathTrackingActive])

  // Load user data (deal pipeline, leads, tasks, notes, skip traced, etc.) when signed in
  useEffect(() => {
    if (!currentUser?.uid || !getToken) return
    Promise.all([
      loadUserData(getToken),
      fetchLists(getToken).catch(() => []),
    ]).then(([, serverLists]) => {
      setDealPipelineDeals(loadDeals())
      const fresh = getSettings()
      setSettings(fresh)
      if (consumeSettingsMigrationPending()) {
        updateSettings({}, getToken)
      }
      if (serverLists.length > 0) setLists(serverLists)
      // Existing users who predate the tour: auto-skip so they aren't shown it
      if (serverLists.length > 0 && !fresh.tourCompleted) {
        const next = updateSettings({ tourCompleted: true }, getToken)
        setSettings(next)
      }
      // Token refresh only — never request the OS sheet here. The Enable card
      // (or Settings) owns the first permission prompt after sign-in.
      if (notificationsReady && fresh.notifications?.pushEnabled) {
        const webGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted'
        if (isNativeApp() || webGranted) {
          subscribeToWebPush(getToken).catch(() => {})
        }
      }
    })
  }, [currentUser?.uid, getToken, notificationsReady])

  // Load user lists when signed in
  const refreshLists = useCallback(async () => {
    if (!currentUser) return
    try {
      const next = await fetchLists(getToken)
      setLists(next)
    } catch (error) {
      if (shouldIgnoreBootLoadError(error)) return
      console.error('Error loading lists:', error)
    }
  }, [currentUser, getToken])

  useEffect(() => {
    if (currentUser) refreshLists()
    else setLists([])
  }, [currentUser, refreshLists])

  useEffect(() => {
    if (!currentUser || !Array.isArray(lists) || lists.length === 0) return
    const email = (currentUser.email || '').toLowerCase()
    const hasShared = lists.some((l) => {
      const ownedByMe = l.ownerId === currentUser.uid
      const sharedToMe = Array.isArray(l.sharedWith) && l.sharedWith.map((e) => (e || '').toLowerCase()).includes(email)
      const ownerSharedToOthers = ownedByMe && ((Array.isArray(l.sharedWith) && l.sharedWith.length > 0) || (Array.isArray(l.teamShares) && l.teamShares.length > 0))
      return sharedToMe || ownerSharedToOthers
    })
    if (!hasShared) return
    const noticeKey = `teams_list_rights_notice_v1_${currentUser.uid}`
    try {
      if (localStorage.getItem(noticeKey)) return
      localStorage.setItem(noticeKey, '1')
    } catch {
      // ignore storage errors
    }
  }, [currentUser, lists])

  // Load user paths when signed in
  const refreshPaths = useCallback(async () => {
    if (!currentUser) return
    try {
      const next = await fetchPaths(getToken)
      setPaths(next)
    } catch (error) {
      if (shouldIgnoreBootLoadError(error)) return
      console.error('Error loading paths:', error)
    }
  }, [currentUser, getToken])

  useEffect(() => {
    if (currentUser) refreshPaths()
    else { setPaths([]); setVisiblePathIds([]) }
  }, [currentUser, refreshPaths])

  const refreshTeams = useCallback(async () => {
    if (!currentUser) return
    try {
      const ctx = await fetchTeamContext(getToken)
      setTeams(ctx.teams)
      setTeamMembership(ctx.membership)
      setPendingTeamInvites(ctx.pendingInvites || [])
    } catch (error) {
      if (shouldIgnoreBootLoadError(error)) return
      console.error('Error loading teams:', error)
    } finally {
      setTeamContextReady(true)
    }
  }, [currentUser, getToken])

  useEffect(() => {
    if (currentUser) refreshTeams()
    else {
      setTeams([])
      setTeamMembership(null)
      setPendingTeamInvites([])
      setTeamContextReady(false)
    }
  }, [currentUser, refreshTeams])

  const teamMemberFeatures = useMemo(
    () => resolveTeamMemberFeatures(teamMembership, teams, currentUser),
    [teamMembership, teams, currentUser]
  )

  const leadStatuses = useMemo(
    () => resolveLeadStatuses({ settings, teams, teamMembership }),
    [settings, teams, teamMembership]
  )
  const dealCountByLead = useMemo(
    () => buildDealCountByLeadId(pipelines),
    [pipelines],
  )
  const leadParcelColors = useMemo(
    () => buildLeadParcelColors(leads, { dealCountByLead, leadStatuses }),
    [leads, dealCountByLead, leadStatuses],
  )
  const dealStatuses = useMemo(
    () => resolveDealStatuses({ settings, teams, teamMembership }),
    [settings, teams, teamMembership]
  )
  const leadCustomFields = useMemo(
    () => resolveLeadCustomFields({ settings, teams, teamMembership }),
    [settings, teams, teamMembership]
  )
  const dealCustomFields = useMemo(
    () => resolveDealCustomFields({ settings, teams, teamMembership }),
    [settings, teams, teamMembership]
  )

  const canAccessFeature = useCallback(
    (featureId) => {
      const billingKey = BILLING_FEATURE_MAP[featureId]
      if (billingKey === 'quotes' && !canAccessQuotes) return false
      if (billingKey === 'forms' && !canAccessForms) return false
      if (billingKey === 'reports' && !canAccessReports) return false
      return canAccessTeamFeature(teamMembership, teamMemberFeatures, featureId)
    },
    [teamMembership, teamMemberFeatures, canAccessQuotes, canAccessForms, canAccessReports]
  )

  const homeFlags = homeRecordRequestFlags({
    teamContextReady,
    canAccess: canAccessFeature,
    teamId: teamMembership?.teamId,
  })

  const homeRecords = useHomeRecords({
    enabled: desktopShell.enabled && !!currentUser?.uid && teamContextReady,
    getToken,
    quotes: homeFlags.quotes,
    reports: homeFlags.reports,
    forms: homeFlags.forms,
    tasks: homeFlags.tasks,
    activity: homeFlags.activity,
  })

  const homeModel = useMemo(() => buildHomeDashboard({
    signedIn: !!currentUser?.uid,
    billing,
    teamMembership,
    teams,
    pendingInvites: pendingTeamInvites,
    canAccessTeams,
    canAccess: canAccessFeature,
    lists,
    leads,
    leadStatuses,
    pipelines,
    quotes: homeRecords.quotes,
    reports: homeRecords.reports,
    forms: homeRecords.forms,
    tasks: homeRecords.tasks,
    tasksLoading: !!currentUser?.uid && canAccessFeature('tasks') && homeRecords.tasksReady !== true,
    activities: homeRecords.activities,
    billingLoading,
  }), [
    currentUser?.uid,
    billing,
    teamMembership,
    teams,
    pendingTeamInvites,
    canAccessTeams,
    canAccessFeature,
    lists,
    leads,
    leadStatuses,
    pipelines,
    homeRecords,
    billingLoading,
  ])

  const isTeamAdminViewer = teamMembership?.role === 'admin'
  const canPublishLivePath =
    !!teamMembership?.teamId && canAccessTeamFeature(teamMembership, teamMemberFeatures, 'paths')

  useTeamLivePathPublish({
    enabled: canPublishLivePath,
    isTracking: isPathTrackingActive,
    teamId: teamMembership?.teamId || null,
    getToken,
    pathTrackerRef,
    displayName: currentUser?.displayName || currentUser?.email || '',
  })

  const teamLiveSessions = useTeamLivePaths({
    enabled: isTeamAdminViewer && !!teamMembership?.teamId,
    getToken,
  })

  const fitMapToTeamLivePaths = useCallback(() => {
    const map = mapInstanceRef.current?.getMap?.() || mapInstanceRef.current
    if (!map || !teamLiveSessions.length) return
    let minLng = Infinity
    let minLat = Infinity
    let maxLng = -Infinity
    let maxLat = -Infinity
    for (const s of teamLiveSessions) {
      const pts = Array.isArray(s.points) && s.points.length ? s.points : [{ lat: s.lat, lng: s.lng }]
      for (const p of pts) {
        if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng)) continue
        minLng = Math.min(minLng, p.lng)
        maxLng = Math.max(maxLng, p.lng)
        minLat = Math.min(minLat, p.lat)
        maxLat = Math.max(maxLat, p.lat)
      }
    }
    if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return
    try {
      map.fitBounds(
        [[minLng, minLat], [maxLng, maxLat]],
        { padding: 72, maxZoom: 16, duration: 600 },
      )
    } catch {
      /* ignore */
    }
  }, [teamLiveSessions])

  const setTourSettingsOpen = useCallback((open) => {
    if (open) nav.openSettings()
    else nav.pop()
  }, [nav])

  const [tourExpandSettingsSection, setTourExpandSettingsSection] = useState(null)

  const handleTourStepChange = useCallback((stepId, expandSection) => {
    setTourExpandSettingsSection(expandSection ?? null)
    if (!stepId) {
      setMapOfficeOpen(false)
      return
    }
    const officeSteps = new Set([
      'leads',
      'tasks',
      'schedule',
      'activity',
      'deals',
      'quotes',
      'forms',
      'reports',
      'lists',
      'paths',
      'outreach',
      'settings-menu',
    ])
    setMapOfficeOpen(officeSteps.has(stepId))
  }, [])

  const showDealAmounts = useMemo(
    () => canSeeDealAmounts(teamMembership, teamMemberFeatures, teams),
    [teamMembership, teamMemberFeatures, teams]
  )

  const guardFeature = useCallback((featureId, action) => {
    if (!featureId) {
      if (typeof action === 'function') action()
      return true
    }
    const billingKey = BILLING_FEATURE_MAP[featureId]
    if (billingKey) {
      const planOk = billingKey === 'quotes'
        ? canAccessQuotes
        : billingKey === 'forms'
          ? canAccessForms
          : canAccessReports
      if (!planOk) {
        showToast('Upgrade your plan on knockscout.com (Settings → Plan & billing)', 'info')
        return false
      }
    }
    if (!canAccessTeamFeature(teamMembership, teamMemberFeatures, featureId)) {
      showToast(TEAM_FEATURE_ACCESS_DENIED_MESSAGE, 'warning')
      return false
    }
    if (typeof action === 'function') action()
    return true
  }, [teamMembership, teamMemberFeatures, canAccessQuotes, canAccessForms, canAccessReports])

  const requireAuth = useCallback(() => {
    if (authLoading) return false
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      return false
    }
    return true
  }, [authLoading, currentUser, nav])

  const clearListAddMode = useCallback(() => {
    setShowListSelector(false)
    setParcelPendingForList(null)
    suppressParcelDetailsDataClearRef.current = false
  }, [])

  const beginAddParcelToList = useCallback((parcel) => {
    if (!parcel?.id) {
      showToast('No parcel selected', 'error')
      return
    }
    if (!requireAuth()) return
    suppressParcelDetailsDataClearRef.current = true
    setParcelPendingForList(parcel)
    setShowListSelector(true)
    guardFeature('lists', () => nav.openLists())
  }, [requireAuth, guardFeature, nav, showToast])

  const handleTogglePathTracking = useCallback(async () => {
    if (isPathTrackingActive) {
      const tracker = pathTrackerRef.current
      const liveTeamId = teamMembership?.teamId
      if (liveTeamId) clearLivePath(getToken, liveTeamId)
      const rawPoints = tracker?.getRawPoints?.() || []
      const stop = describePathStop(rawPoints.length)
      if (stop.action === 'confirm-discard') {
        showToast(stop.message, 'warning')
        const discard = await showConfirm({
          title: 'Discard recording?',
          message: stop.message,
          confirmText: 'Discard',
          variant: 'danger',
        })
        if (!discard) return
        tracker?.reset?.()
        setIsPathTrackingActive(false)
        return
      }
      if (stop.action === 'too-short') {
        showToast(stop.message, 'warning')
        tracker.reset()
        setIsPathTrackingActive(false)
        return
      }
      try {
        const distance = totalDistanceMiles(rawPoints)
        const name = nextDefaultPathName(paths)
        const sample = rawPoints[Math.floor(rawPoints.length / 2)]
        const lat = Number(sample?.lat ?? sample?.[0])
        const lng = Number(sample?.lng ?? sample?.[1])
        const city =
          !Number.isNaN(lat) && !Number.isNaN(lng)
            ? await reverseGeocodeCity(lat, lng)
            : ''
        const saved = await createPath(getToken, name, rawPoints, distance, city)
        const displayDist = settings.distanceUnit === 'km'
          ? `${Math.round(distance * 1.60934 * 100) / 100} km`
          : `${distance} mi`
        if (saved?._offlineQueued) {
          setPaths((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)])
          showToast(`Path saved offline (${displayDist}) — will sync when online`, 'info')
        } else {
          showToast(`Path saved (${displayDist})`, 'success')
          await refreshPaths()
        }
      } catch (e) {
        console.error('Error saving path:', e)
        showToast(e.message || 'Failed to save path', 'error')
      }
      tracker.reset()
      setIsPathTrackingActive(false)
    } else {
      if (!guardFeature('paths')) return
      setIsPathTrackingActive(true)
      showToast('Recording path...', 'info')
    }
  }, [isPathTrackingActive, getToken, refreshPaths, settings.distanceUnit, paths, guardFeature, teamMembership?.teamId])

  const handleDeletePath = useCallback(async (path) => {
    const confirmed = await showConfirm({
      title: 'Delete path',
      message: `Delete "${path.name}"? This cannot be undone.`,
      confirmText: 'Delete',
      variant: 'danger'
    })
    if (!confirmed) return
    try {
      await deletePathApi(getToken, path.id)
      setVisiblePathIds(prev => prev.filter(id => id !== path.id))
      await refreshPaths()
      showToast('Path deleted', 'success')
    } catch (e) {
      showToast(e.message || 'Failed to delete path', 'error')
    }
  }, [getToken, refreshPaths])

  const handleRenamePath = useCallback(async (pathId, name) => {
    await renamePathApi(getToken, pathId, name)
    await refreshPaths()
  }, [getToken, refreshPaths])

  const handleTogglePathVisibility = useCallback((pathId) => {
    setVisiblePathIds(prev =>
      prev.includes(pathId) ? prev.filter(id => id !== pathId) : [...prev, pathId]
    )
  }, [])

  const handleSharePath = useCallback(async (pathId, sharedWith) => {
    try {
      await sharePathApi(getToken, pathId, sharedWith)
      await refreshPaths()
      showToast('Path sharing updated', 'success')
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
    }
  }, [getToken, refreshPaths])

  const handleShareForm = useCallback(async (templateId, sharedWith) => {
    try {
      const updated = await shareTemplateApi(getToken, templateId, sharedWith)
      showToast('Form sharing updated', 'success')
      return updated
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
      throw error
    }
  }, [getToken])

  const handleShareFormWithTeams = useCallback(async (templateId, sharePatch) => {
    try {
      const teamId = teams[0]?.id
      const updated = await shareTemplateWithTeamsApi(getToken, templateId, sharePatch, teamId)
      return updated
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
      throw error
    }
  }, [getToken, teams])

  const handleSharePathWithTeams = useCallback(async (pathId, sharePatch) => {
    try {
      const teamId = teams[0]?.id
      await sharePathWithTeamsApi(getToken, pathId, sharePatch, teamId)
      await refreshPaths()
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
    }
  }, [getToken, refreshPaths, teams])

  const handleCenterOnPath = useCallback((pathId) => {
    const path = paths.find(p => p.id === pathId)
    if (!path || !path.points || path.points.length === 0) return
    if (!visiblePathIds.includes(pathId)) {
      setVisiblePathIds(prev => [...prev, pathId])
    }
    if (mapRef.current) {
      const lats = path.points.map(p => p.lat || p[0])
      const lngs = path.points.map(p => p.lng || p[1])
      const bounds = [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)]
      ]
      mapRef.current.fitBounds(bounds, { padding: 40, animate: true, duration: 500 })
    }
  }, [paths, visiblePathIds])

  useEffect(() => {
    leadsRef.current = leads
  }, [leads])

  useEffect(() => {
    photoModeLeadRef.current = photoModeLead
  }, [photoModeLead])

  useEffect(() => {
    leadsDetailLeadIdRef.current = leadsDetailLeadId
  }, [leadsDetailLeadId])

  useEffect(() => {
    pipelinesRef.current = pipelines
  }, [pipelines])

  useEffect(() => {
    if (pipelinesLoading && pipelines.length > 0) {
      setPipelinesLoading(false)
    }
  }, [pipelinesLoading, pipelines.length])

  const refreshTags = useCallback(async () => {
    if (shouldIgnoreBootLoadError()) return
    if (!currentUser) {
      setTagRegistry({ leads: [], deals: [], paths: [], lists: [] })
      return
    }
    const requestId = ++refreshTagsGenerationRef.current
    try {
      const registry = await fetchTagRegistry(getToken)
      if (requestId !== refreshTagsGenerationRef.current || shouldIgnoreBootLoadError()) return
      setTagRegistry(registry)
    } catch (error) {
      if (shouldIgnoreBootLoadError(error)) return
      console.error('Error loading tags:', error)
    }
  }, [currentUser, getToken])

  const hydrateSharedLeadPhotosRef = useRef(null)

  const refreshLeads = useCallback(async ({ existingLeads } = {}) => {
    if (!currentUser || isAuthSessionSignedOut()) return
    const requestId = ++refreshLeadsGenerationRef.current
    const baseline = Array.isArray(existingLeads) && existingLeads.length > 0
      ? existingLeads
      : (leadsRef.current.length > 0 ? leadsRef.current : loadLocalLeads())
    const showSpinner = baseline.length === 0
    if (showSpinner) setLeadsLoading(true)
    let mergedLeads = null
    try {
      // Never conditional-GET when the client has nothing to show — a sticky ETag
      // 304 would leave the leads panel / map empty.
      const hasClientLeads = baseline.length > 0 || leadsRef.current.length > 0
      let next = await fetchLeads(getToken, { allowNotModified: hasClientLeads })
      if (isAuthSessionSignedOut() || requestId !== refreshLeadsGenerationRef.current) return
      // A cancelled read is null, not an empty server list. Don't merge it away.
      if (next == null) return
      if (next?.notModified) {
        if (leadsRef.current.length === 0 && baseline.length === 0) {
          resetLeadsListEtag()
          next = await fetchLeads(getToken, { allowNotModified: false })
          if (isAuthSessionSignedOut() || requestId !== refreshLeadsGenerationRef.current) return
          if (next?.notModified) {
            await hydrateLeadsAfterListRef.current?.()
            return
          }
        } else {
          await hydrateLeadsAfterListRef.current?.()
          return
        }
      }
      const excludeIds = deletedLeadIdsRef.current
      const serverIds = new Set((next || []).map((l) => String(l.id)))
      // Ghosts still returned by a stale shard — keep tombstones and retry DELETE.
      const stillGhosted = [...excludeIds].filter((id) => serverIds.has(id))
      deletedLeadIdsRef.current = pruneDeletedLeadIds(excludeIds, serverIds)
      if (stillGhosted.length) {
        void Promise.allSettled(
          stillGhosted.map((leadId) => deleteLead(getToken, leadId).catch(() => {})),
        )
      }
      setLeads((prev) => {
        mergedLeads = mergeListViewLeads(
          prev.length > 0 ? prev : baseline,
          next,
          { excludeIds: deletedLeadIdsRef.current },
        )
        saveLocalLeads(mergedLeads)
        return mergedLeads
      })
      if (isAuthSessionSignedOut() || requestId !== refreshLeadsGenerationRef.current) return
      await refreshTags()
      if (isAuthSessionSignedOut() || requestId !== refreshLeadsGenerationRef.current) return
      await hydrateLeadsAfterListRef.current?.({ leadsSnapshot: mergedLeads })
    } catch (error) {
      if (!shouldIgnoreBootLoadError(error)) {
        console.error('Error loading leads:', error)
      }
    } finally {
      if (showSpinner) setLeadsLoading(false)
    }
  }, [currentUser, getToken, refreshTags])

  const hydrateSharedLeadPhotos = useCallback(async ({ leadsSnapshot, priorityLeadIds, limit } = {}) => {
    if (!currentUser || isAuthSessionSignedOut()) return

    const snapshot = leadsSnapshot || leadsRef.current
    const priority = (priorityLeadIds || [
      leadsDetailLeadIdRef.current,
      photoModeLeadRef.current?.id,
    ]).filter(Boolean)
    const pendingUploadsByLeadId = countPendingUploadsByLeadId(photoUploadManager.getSnapshot())
    const leadIds = collectLeadsNeedingPhotoHydrate(snapshot, {
      priorityLeadIds: priority,
      pendingUploadsByLeadId,
      limit: typeof limit === 'number' ? limit : 5,
    }).filter((leadId) => !deletedLeadIdsRef.current.has(leadId))
    if (!leadIds.length) return

    await Promise.allSettled(leadIds.map(async (leadId) => {
      if (shouldIgnoreBootLoadError()) return
      if (hydratingLeadIdsRef.current.has(leadId)) return
      if (deletedLeadIdsRef.current.has(leadId)) return
      hydratingLeadIdsRef.current.add(leadId)
      try {
        const full = await fetchLeadById(getToken, leadId)
        if (shouldIgnoreBootLoadError() || !full?.id || deletedLeadIdsRef.current.has(leadId)) return
        setLeads((prev) => upsertLeadInLocalStore(prev, full, mergeLeadDetailRespectingFreshness))
        setPhotoModeLead((prev) => (
          prev?.id === full.id ? mergeLeadDetailRespectingFreshness(prev, full) : prev
        ))
      } catch (error) {
        if (shouldIgnoreBootLoadError(error)) return
        console.warn('Lead photo hydrate failed:', leadId, error?.message)
      } finally {
        hydratingLeadIdsRef.current.delete(leadId)
      }
    }))
  }, [currentUser, getToken])

  hydrateSharedLeadPhotosRef.current = hydrateSharedLeadPhotos
  const hydrateLeadsAfterListRef = useRef(null)
  hydrateLeadsAfterListRef.current = async ({ leadsSnapshot } = {}) => {
    // Phone and iOS keep the existing photo hydrate. Desktop Home renders the
    // list payload and fetches a full lead only when that lead is open.
    if (!desktopShellEnabledRef.current) {
      await hydrateSharedLeadPhotosRef.current?.({ leadsSnapshot })
      return
    }
    const openLeadId = leadsDetailLeadIdRef.current || photoModeLeadRef.current?.id
    if (!openLeadId) return
    await hydrateSharedLeadPhotosRef.current?.({
      leadsSnapshot,
      priorityLeadIds: [openLeadId],
      limit: 1,
    })
  }

  const upsertRegistryTag = useCallback((type, tag) => {
    if (!tag?.id) {
      refreshTags()
      return
    }
    setTagRegistry((prev) => upsertTagInRegistry(prev, type, tag))
  }, [refreshTags])

  const patchList = useCallback((listId, patch) => {
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, ...patch } : l)))
  }, [])

  const patchPath = useCallback((pathId, patch) => {
    setPaths((prev) => prev.map((p) => (p.id === pathId ? { ...p, ...patch } : p)))
  }, [])

  const localPipelineMigrationRef = useRef(null)
  const teamsRef = useRef(teams)
  useEffect(() => {
    teamsRef.current = teams
  }, [teams])

  const pickActivePipelineId = useCallback((next, prev) => {
    const teamsNow = teamsRef.current
    const editable = pipelinesUserCanWorkIn(currentUser, next, teamsNow)
    const prevPipe = prev ? next.find((p) => p.id === prev) : null
    if (prevPipe && canAddDealsToPipeline(currentUser, prevPipe, teamsNow)) return prev
    const first = editable.find((p) => p.ownerId === currentUser.uid) || editable[0]
    return first?.id ?? null
  }, [currentUser])

  const refreshPipelines = useCallback(async () => {
    if (!currentUser || isAuthSessionSignedOut()) return
    const requestId = ++refreshPipelinesGenerationRef.current
    const showSpinner = pipelinesRef.current.length === 0
    if (showSpinner) setPipelinesLoading(true)
    const migrationKey = localPipelineMigrationKey(currentUser.uid)
    try {
      const stillCurrent = () => !isAuthSessionSignedOut() && requestId === refreshPipelinesGenerationRef.current
      const outcome = await runPipelineBoot(getToken, {
        onEnsure: async () => {
          if (!stillCurrent()) return null
          if (localPipelineMigrationRef.current) {
            try {
              const created = await localPipelineMigrationRef.current
              return created?.id ? created : null
            } catch (e) {
              console.warn('Pipeline migration failed:', e?.message || e)
              return null
            }
          }

          let migrationDone = false
          try { migrationDone = localStorage.getItem(migrationKey) === '1' } catch { /* ignore */ }

          const cols = loadColumns()
          const deals = loadDeals()
          const title = loadTitle()
          const hasLocalData = deals.length > 0 || cols.some((c) => (c?.name || '').trim())

          if (!migrationDone && hasLocalData) {
            try { localStorage.setItem(migrationKey, '1') } catch { /* ignore */ }
            const migrationPromise = createPipeline(getToken, { title, columns: cols, deals })
            localPipelineMigrationRef.current = migrationPromise
            try {
              const created = await migrationPromise
              if (!created?.id) {
                try { localStorage.removeItem(migrationKey) } catch { /* ignore */ }
                console.warn('Pipeline migration failed: no pipeline was created')
                return null
              }
              return created
            } catch (e) {
              try { localStorage.removeItem(migrationKey) } catch { /* ignore */ }
              console.warn('Pipeline migration failed:', e?.message || e)
              return null
            } finally {
              localPipelineMigrationRef.current = null
            }
          }

          try { localStorage.setItem(migrationKey, '1') } catch { /* ignore */ }
          const ensureKey = `knockscout_default_pipe_ensured:${currentUser.uid}`
          let alreadyEnsured = false
          try { alreadyEnsured = localStorage.getItem(ensureKey) === '1' } catch { /* ignore */ }
          if (alreadyEnsured) return null
          try {
            const created = await createPipeline(getToken, {
              title: 'Pipes',
              columns: createDefaultPipelineColumns(),
              deals: [],
            })
            if (!created?.id) {
              console.warn('Default pipeline create failed: no pipeline was created')
              return null
            }
            try { localStorage.setItem(ensureKey, '1') } catch { /* ignore */ }
            return created
          } catch (e) {
            console.warn('Default pipeline create failed:', e?.message || e)
            return null
          }
        },
      })
      if (!stillCurrent()) return
      if (outcome.action === 'loaded') {
        setPipelines(outcome.pipelines)
        setActivePipelineId((prev) => pickActivePipelineId(outcome.pipelines, prev))
        return
      }
      if (outcome.action === 'unchanged' || outcome.action === 'abort') return
      if (outcome.action === 'error') {
        if (!shouldIgnoreBootLoadError(outcome.error)) console.error('Error loading pipelines:', outcome.error)
        return
      }
      if (outcome.pipeline?.id) {
        setPipelines([outcome.pipeline])
        setActivePipelineId(outcome.pipeline.id)
        setDealPipelineDeals(outcome.pipeline.deals || [])
        return
      }
      setPipelines([])
      setActivePipelineId(null)
    } catch (error) {
      if (shouldIgnoreBootLoadError(error)) return
      console.error('Error loading pipelines:', error)
    } finally {
      if (showSpinner) setPipelinesLoading(false)
      if (!isAuthSessionSignedOut()) refreshTags()
    }
  }, [currentUser, getToken, pickActivePipelineId, refreshTags])

  const teamsReadyForPipelinesRef = useRef(false)
  useEffect(() => {
    if (!currentUser || teams.length === 0) {
      teamsReadyForPipelinesRef.current = false
      return
    }
    if (teamsReadyForPipelinesRef.current || pipelines.length === 0) return
    teamsReadyForPipelinesRef.current = true
    setActivePipelineId((prev) => pickActivePipelineId(pipelines, prev))
  }, [currentUser, teams.length, pipelines.length, pipelines, pickActivePipelineId])

  useEffect(() => {
    if (!leadsDetailLeadId) return
    const stillExists = leads.some(
      (l) => l.id === leadsDetailLeadId || l.parcelId === leadsDetailLeadId,
    )
    if (!stillExists) nav.popLeadsDetail()
  }, [leads, leadsDetailLeadId, nav])

  useEffect(() => {
    if (!leadsDetailLeadId || !currentUser) return
    const lead = leads.find(
      (l) => l.id === leadsDetailLeadId || l.parcelId === leadsDetailLeadId,
    )
    if (!lead?.id || !leadNeedsPhotoHydrate(lead)) return
    hydrateSharedLeadPhotos({ priorityLeadIds: [lead.id], limit: 1 })
  }, [leadsDetailLeadId, currentUser, leads, hydrateSharedLeadPhotos])

  useEffect(() => {
    if (currentUser) {
      setLeadsBootSettled(false)
      const cached = loadLocalLeads()
      deletedLeadIdsRef.current = loadDeletedLeadIds()
      if (cached.length > 0) {
        const exclude = deletedLeadIdsRef.current
        setLeads(exclude.size
          ? cached.filter((l) => !exclude.has(l.id))
          : cached)
      } else {
        setLeadsLoading(true)
      }
      prefetchAllPanels()
      runLeadsDealsFreshStartMigration()
      void Promise.resolve(refreshPipelines()).catch((error) => {
        if (!shouldIgnoreBootLoadError(error)) console.warn('Pipeline refresh failed', error)
      })
      void Promise.resolve(refreshLeads({ existingLeads: cached }))
        .catch(() => {})
        .finally(() => setLeadsBootSettled(true))
      refreshTags()
    } else {
      deletedLeadIdsRef.current.clear()
      clearAccountSessionCaches()
      setPipelines([])
      setActivePipelineId(null)
      setLeads([])
      setLeadsLoading(false)
      setLeadsBootSettled(true)
      setPipelinesLoading(false)
      setTagRegistry({ leads: [], deals: [], paths: [], lists: [] })
    }
  }, [currentUser, refreshPipelines, refreshLeads, refreshTags])

  useEffect(() => {
    if (!currentUser || pipelines.length === 0) return
    if (localStorage.getItem('leads_deals_v2_migrated') === '1') return
    ;(async () => {
      try {
        const result = await runApiPipelinesFreshStartMigration(getToken, pipelines, updatePipeline)
        if (result.migrated) {
          await refreshPipelines()
        }
      } catch (error) {
        if (!shouldIgnoreBootLoadError(error)) console.warn('Pipeline migration failed', error)
      }
    })()
  }, [currentUser, pipelines.length, getToken, refreshPipelines])

  // One-time: restore device-local closed_deals archive onto synced pipelines as Won.
  useEffect(() => {
    if (!currentUser || pipelines.length === 0) return
    let cancelled = false
    ;(async () => {
      try {
        const result = await restoreClosedDealsToPipelines({
          getToken,
          pipelines,
          updatePipeline,
          canWritePipeline: (p) => canAddDealsToPipeline(currentUser, p, teams),
        })
        if (!cancelled && result.restored > 0) {
          await refreshPipelines()
          showToast(`Restored ${result.restored} closed deal${result.restored === 1 ? '' : 's'} to pipes`, 'success')
        }
      } catch (e) {
        console.warn('Closed deals restore failed:', e?.message || e)
      }
    })()
    return () => { cancelled = true }
  }, [currentUser, pipelines.length, getToken, refreshPipelines, teams])

  // Unified task store migration (local + embedded → /api/tasks)
  useEffect(() => {
    if (!getToken) return
    void ensureUnifiedTasks(getToken).catch((e) => {
      console.warn('task migration failed:', e?.message || e)
    })
    if (desktopShell.enabled && !homeFlags.outreach) return undefined
    let cancelled = false
    void import('./utils/outreachTemplates').then(({ fetchOutreachTemplates }) => {
      if (cancelled) return
      fetchOutreachTemplates(getToken, 'email').catch(() => {})
      fetchOutreachTemplates(getToken, 'text').catch(() => {})
    })
    return () => { cancelled = true }
  }, [getToken, desktopShell.enabled, homeFlags.outreach])

  useEffect(() => {
    if (isDealPipelineOpen && pipelines.length === 0) setDealPipelineDeals(loadDeals())
  }, [isDealPipelineOpen, pipelines.length])

  useEffect(() => {
    if ((isSchedulePanelOpen || isTasksPanelOpen) && pipelines.length === 0) setDealPipelineDeals(loadDeals())
  }, [isSchedulePanelOpen, isTasksPanelOpen, pipelines.length])

  const activePipelineDeals = useMemo(() => {
    if (pipelines.length > 0) {
      return pipelines.find((p) => p.id === activePipelineId)?.deals ?? []
    }
    return dealPipelineDeals
  }, [pipelines, activePipelineId, dealPipelineDeals])

  const applyLocalLeadList = useCallback((updater) => {
    refreshLeadsGenerationRef.current += 1
    setLeads(updater)
  }, [])

  const isParcelALeadCheck = useCallback((parcelId) => isParcelInLeadsList(leads, parcelId), [leads])

  const handleResolveParcelForLead = useCallback(async (lat, lng) => {
    const queryHit = () =>
      parcelLayerRef.current?.queryParcelFeatureAtLocation?.(lat, lng, { pixelRadius: 28 }) || null

    let tileHit = queryHit()
    // Parcels may still be streaming in when Photo Mode opens; wait once for
    // the map to go idle so the visible parcel under the blue dot can supply lrid.
    if (!tileHit?.lrid) {
      const map = mapInstanceRef.current
      if (map) {
        tileHit = await new Promise((resolve) => {
          let settled = false
          const finish = (hit) => {
            if (settled) return
            settled = true
            try { map.off('idle', onIdle) } catch { /* ignore */ }
            resolve(hit)
          }
          const onIdle = () => finish(queryHit())
          map.once('idle', onIdle)
          const immediate = queryHit()
          if (immediate?.lrid) {
            finish(immediate)
            return
          }
          setTimeout(() => finish(queryHit()), 1200)
        })
      }
    }

    return resolveLeadParcelAtLocation(lat, lng, {
      lrid: tileHit?.lrid || '',
      tileParcel: tileHit || null,
    })
  }, [])

  const handleConvertToLead = useCallback((parcelData) => {
    if (!currentUser?.uid) {
      nav.openLogin()
      showToast('Please sign in to create leads', 'info')
      return
    }
    guardFeature('leads', () => {
      if (!parcelData?.id) {
        showToast('Invalid parcel data', 'error')
        return
      }
      if (isParcelALeadCheck(parcelData)) {
        showToast('Parcel is already a lead', 'warning')
        return
      }
      const skip = getSkipTracedParcel(parcelData.id)
      nav.pushModal({ type: 'createLead', prefill: buildLeadPrefillFromParcel(parcelData, skip) })
    })
  }, [currentUser, isParcelALeadCheck, nav, guardFeature])

  const handleViewLeadFromParcel = useCallback((parcelData) => {
    if (!currentUser?.uid) {
      nav.openLogin()
      showToast('Please sign in to view leads', 'info')
      return
    }
    guardFeature('leads', () => {
      const lead = findLeadByParcelId(leads, parcelData)
      if (!lead?.id) {
        showToast('Lead not found', 'error')
        return
      }
      nav.clearMapOverlays()
      nav.openLeadDetailFromTasks(lead.id)
    })
  }, [currentUser, leads, nav, guardFeature])

  const handleLeadCreated = useCallback(async (lead) => {
    const pickerCb = leadPickerCreateCallbackRef.current
    leadPickerCreateCallbackRef.current = null
    setLeads((prev) => [...prev.filter((l) => l.id !== lead.id), lead])
    pickerCb?.(lead)
    await refreshLeads()
    setLeads((prev) => (prev.some((l) => l.id === lead.id) ? prev : [...prev, lead]))
  }, [refreshLeads])

  const openCreateLeadForPicker = useCallback((onCreated) => {
    leadPickerCreateCallbackRef.current = typeof onCreated === 'function' ? onCreated : null
    guardFeature('leads', () => nav.pushModal({ type: 'createLead', prefill: null }))
  }, [guardFeature, nav])

  const handleLeadUpdated = useCallback((lead) => {
    setLeads((prev) => prev.map((l) => (l.id === lead.id ? lead : l)))
    setEditLead(null)
  }, [])

  const handleEditLead = useCallback((lead) => {
    if (lead?.id) setEditLead(lead)
  }, [])

  const handleLeadDeleted = useCallback((deletedLeadId) => {
    if (!deletedLeadId) return
    deletedLeadIdsRef.current = rememberDeletedLeadId(deletedLeadId)
    refreshLeadsGenerationRef.current += 1
    setLeads((prev) => {
      const next = prev.filter((l) => l.id !== deletedLeadId)
      saveLocalLeads(next)
      return next
    })
    setEditLead((prev) => (prev?.id === deletedLeadId ? null : prev))
    setPhotoModeLead((prev) => (prev?.id === deletedLeadId ? null : prev))
    if (leadsDetailLeadIdRef.current === deletedLeadId) {
      nav.popLeadsDetail()
    }
    if (dealsLeadOverlayId === deletedLeadId) {
      nav.popIfTop('deals.lead')
    }
    if (pipesLeadOverlayId === deletedLeadId) {
      nav.popIfTop('pipes.lead')
    }
    void refreshLeads()
  }, [nav, dealsLeadOverlayId, pipesLeadOverlayId, refreshLeads])

  const markLeadConvertedAfterDeal = useCallback(async (lead, deal) => {
    if (!lead?.id || !deal) return
    try {
      let saved = await setLeadStatus(getToken, lead.id, 'converted', {
        fromStatus: lead.status || 'new',
        leadStatuses,
      })
      saved = await logLeadDealCreated(getToken, lead.id, deal.title || deal.leadAddress, deal.id)
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? saved : l)))
    } catch (e) {
      console.warn('Could not update lead CRM status after deal', e)
    }
  }, [getToken, leadStatuses])

  const handleLogLeadOutreach = useCallback(async (leadId, type, contact) => {
    if (!leadId) return
    const lead = leads.find((l) => l.id === leadId)
    if (!lead) return
    try {
      let saved = await logLeadOutreach(getToken, leadId, type, contact, currentUser)
      const dealCount = findDealsForLead(pipelines, leadId).length
      saved = await bumpLeadStatusOnContact(
        getToken,
        saved,
        getLeadStatus(saved, dealCount, leadStatuses),
        leadStatuses,
        currentUser,
      )
      setLeads((prev) => prev.map((l) => (l.id === leadId ? saved : l)))
    } catch (e) {
      console.warn('Lead outreach log failed', e)
    }
  }, [leads, pipelines, getToken, leadStatuses, currentUser])

  const ensureWritablePipeline = useCallback(async (preferredPipelineId = null) => {
    const eligible = pipelines.filter((p) => canAddDealsToPipeline(currentUser, p, teams))
    if (preferredPipelineId) {
      const preferred = eligible.find((p) => p.id === preferredPipelineId)
      if (preferred) return preferred
    }
    if (eligible.length > 0) return eligible[0]
    if (!currentUser?.uid) return null
    // Signed-in with no writable pipe: create a default API pipe instead of localStorage.
    try {
      const created = await createPipeline(getToken, {
        title: 'Pipes',
        columns: createDefaultPipelineColumns(),
        deals: [],
      })
      if (!created?.id) return null
      setPipelines((prev) => [...prev, created])
      setActivePipelineId(created.id)
      await refreshPipelines()
      return created
    } catch (e) {
      showToast(e.message || 'Could not create pipeline', 'error')
      return null
    }
  }, [pipelines, currentUser, teams, getToken, refreshPipelines])

  const handleCreateDeal = useCallback(async (lead, pipelineId, { title, notes, payments, costs, tasks, pendingFiles, customFields, openDetail = true } = {}) => {
    if (!lead?.id) return null
    let pipe = null
    let pid = pipelineId || activePipelineId
    if (pid) {
      pipe = pipelines.find((p) => p.id === pid)
      if (pipe && !canAddDealsToPipeline(currentUser, pipe, teams)) {
        showToast('You cannot add deals to this pipeline', 'error')
        return null
      }
    }
    if (!pipe) {
      pipe = await ensureWritablePipeline(pid)
      pid = pipe?.id || null
    }
    if (!pipe || !pid) {
      showToast('Create or open a pipeline first', 'warning')
      return null
    }

    const status = resolveInitialDealStatus(pipe.columns, dealStatuses)
    const deal = buildDealFromLead(lead, pipe.columns, pid, {
      title,
      notes,
      payments,
      costs,
      status,
      dealStatuses,
      customFields,
    })
    let nextDeals = [...sanitizeDealStatuses(pipe.deals, pipe.columns, dealStatuses), deal]
    try {
      await updatePipeline(getToken, pid, { deals: nextDeals })
      setPipelines((prev) => prev.map((p) => (p.id === pid ? { ...p, deals: nextDeals } : p)))
      await refreshPipelines()

      let tasksFailed = 0
      if (Array.isArray(tasks) && tasks.length > 0) {
        const { created, failed } = await createTasksForDeal({
          deal,
          lead,
          pipeline: pipe,
          tasks,
          getToken,
          apiMode: true,
        })
        if (created > 0) await refreshPipelines()
        tasksFailed = failed
      }

      let filesFailed = 0
      const filesToUpload = Array.isArray(pendingFiles) ? pendingFiles.filter(Boolean) : []
      if (filesToUpload.length > 0) {
        const uploaded = []
        for (const file of filesToUpload) {
          try {
            const record = await uploadDealFile(getToken, {
              pipelineId: pid,
              dealId: deal.id,
              file,
              existingFiles: uploaded,
            })
            uploaded.push(record)
          } catch {
            filesFailed += 1
          }
        }
        if (uploaded.length > 0) {
          const dealWithFiles = { ...deal, files: uploaded, updatedAt: Date.now() }
          nextDeals = nextDeals.map((d) => (d.id === deal.id ? dealWithFiles : d))
          await updatePipeline(getToken, pid, { deals: nextDeals })
          setPipelines((prev) => prev.map((p) => (p.id === pid ? { ...p, deals: nextDeals } : p)))
          await refreshPipelines()
        }
      }

      setActivePipelineId(pid)
      if (tasksFailed > 0 && filesFailed > 0) {
        showToast('Deal created but some tasks and files could not be added', 'warning')
      } else if (tasksFailed > 0) {
        showToast('Deal created but some tasks could not be added', 'warning')
      } else if (filesFailed > 0) {
        showToast('Deal created but some files could not be uploaded', 'warning')
      } else {
        showToast('Deal added to pipe', 'success')
      }
      await markLeadConvertedAfterDeal(lead, deal)
      if (openDetail) {
        // From a lead detail, open deal over the lead (back returns to the lead).
        // Otherwise open as a normal deals detail frame.
        if (leadsDetailLeadIdRef.current === lead.id) {
          nav.openDealFromLead(deal.id, pid)
        } else {
          nav.pushDealsDetail(deal.id, pid)
        }
      }
      return { deal, pipelineId: pid }
    } catch (e) {
      showToast(e.message || 'Could not create deal', 'error')
      return null
    }
  }, [activePipelineId, currentUser, dealStatuses, getToken, pipelines, refreshPipelines, teams, nav, markLeadConvertedAfterDeal, ensureWritablePipeline])

  const dealTemplateNestedOverlay =
    isDealPipelineOpen || isLeadsPanelOpen || isDealsPanelOpen

  const bumpDealTemplatesRefresh = useCallback(() => {
    setDealTemplatesRefreshKey((k) => k + 1)
  }, [])

  const openCreateDealDialog = useCallback((prefill = {}) => {
    if (!currentUser?.uid) {
      nav.openLogin()
      return
    }
    guardFeature('deals', () => {
      const eligible = pipelines.filter((p) => canAddDealsToPipeline(currentUser, p, teams))
      // One-tap: lead already chosen and exactly one writable pipe.
      // Accept { leadId }, a lead object ({ id, address, … }), or pipelineId-only.
      const looksLikeLead = !!(
        prefill?.id
        && !prefill?.dealId
        && (prefill.leadId == null)
        && (prefill.address !== undefined || prefill.parcelId !== undefined || prefill.status !== undefined || prefill.firstName !== undefined)
      )
      const leadId = prefill?.leadId || (looksLikeLead ? prefill.id : null)
      const resolvedLead = leadId
        ? (leads.find((l) => l.id === leadId) || (looksLikeLead ? prefill : null))
        : null
      const preferredPipe = prefill?.pipelineId
      const writable = preferredPipe
        ? eligible.filter((p) => p.id === preferredPipe)
        : eligible

      if (resolvedLead?.id && writable.length === 1) {
        void (async () => {
          setCreateDealSaving(true)
          try {
            await handleCreateDeal(resolvedLead, writable[0].id, {
              title: prefill?.title,
              notes: prefill?.notes,
              payments: prefill?.payments,
              costs: prefill?.costs,
              tasks: prefill?.tasks,
              customFields: prefill?.customFields,
            })
          } finally {
            setCreateDealSaving(false)
          }
        })()
        return
      }

      if (pipelines.length > 0 && eligible.length === 0) {
        showToast('Create or open a pipeline first', 'warning')
        return
      }
      const dialogPrefill = resolvedLead?.id
        ? { ...prefill, leadId: resolvedLead.id }
        : prefill
      nav.pushModal({ type: 'createDeal', prefill: dialogPrefill })
    })
  }, [currentUser, pipelines, teams, nav, guardFeature, leads, handleCreateDeal])

  const handleActionBarMenuChange = useCallback((valueOrFn) => {
    const next = typeof valueOrFn === 'function' ? valueOrFn(showMenu) : valueOrFn
    nav.setShowMenu(next)
  }, [nav, showMenu])

  const handleDealTemplatePicked = useCallback((template) => {
    const pending = pendingCreateDealPrefill || {}
    const merged = template
      ? templateToCreateDealPrefill(template, pending)
      : pending
    nav.replaceModals([{ type: 'createDeal', prefill: merged }])
  }, [pendingCreateDealPrefill, nav])

  const openCreateDealTemplateEditor = useCallback((templateId = null) => {
    nav.pushModal({ type: 'dealTemplateEditor', templateId })
  }, [nav])

  const openManageDealTemplates = useCallback(() => {
    nav.pushModal({ type: 'dealTemplatesManager' })
  }, [nav])

  const handleCreateDealSubmit = useCallback(async ({ title, notes, leadId, pipelineId, payments, costs, tasks, pendingFiles, customFields }) => {
    const lead = leads.find((l) => l.id === leadId)
    if (!lead) {
      showToast('Lead not found', 'error')
      return
    }
    setCreateDealSaving(true)
    try {
      await handleCreateDeal(lead, pipelineId, { title, notes, payments, costs, tasks, pendingFiles, customFields })
      nav.popModal()
    } finally {
      setCreateDealSaving(false)
    }
  }, [leads, handleCreateDeal, nav])

  /** Create a slim deal for a quote's lead and PATCH the quote with dealId/pipelineId. */
  const handleEnsureDealForQuote = useCallback(async (quote) => {
    if (!quote?.id || !quote?.leadId) return null
    if (quote.dealId && quote.pipelineId) return quote
    const lead = leads.find((l) => l.id === quote.leadId)
    if (!lead) {
      showToast('Lead not found for this quote', 'error')
      return null
    }
    const created = await handleCreateDeal(lead, quote.pipelineId || null, { openDetail: false })
    if (!created?.deal?.id || !created?.pipelineId) return null
    const updated = await updateQuote(getToken, quote.id, {
      dealId: created.deal.id,
      pipelineId: created.pipelineId,
    })
    return updated
  }, [leads, handleCreateDeal, getToken])

  const handleRemoveDeal = useCallback(async (deal, pipelineOrId) => {
    if (!deal) return false
    const confirmed = await showConfirm({
      title: 'Delete deal?',
      message: 'Tasks and files on this deal will be lost.\nThis cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!confirmed) return false
    const pipelineId = resolvePipelineId(pipelineOrId)
    try {
      const apiPipeline = pipelineId ? pipelines.find((p) => p.id === pipelineId) : null
      if (!apiPipeline) {
        showToast('Pipeline not found', 'error')
        return false
      }
      const remaining = (apiPipeline.deals || []).filter((d) => d.id !== deal.id)
      await updatePipeline(getToken, apiPipeline.id, { deals: remaining })
      setPipelines((prev) => prev.map((p) => (p.id === apiPipeline.id ? { ...p, deals: remaining } : p)))
      await refreshPipelines()
      showToast('Deal removed', 'success')
      return true
    } catch (e) {
      showToast(e.message || 'Could not remove deal', 'error')
      return false
    }
  }, [getToken, pipelines, refreshPipelines])

  const handleRequestMoveDeal = useCallback((deal, sourcePipelineOrId) => {
    const sourcePipelineId = resolvePipelineId(sourcePipelineOrId)
    if (!deal || !sourcePipelineId) return
    const eligible = pipelines.filter((p) =>
      p.id !== sourcePipelineId && canAddDealsToPipeline(currentUser, p, teams)
    )
    if (eligible.length === 0) {
      showToast('No other pipelines you can move this deal to', 'warning')
      return
    }
    nav.pushModal({ type: 'moveDeal', context: { deal, sourcePipelineId, eligiblePipelines: eligible } })
  }, [pipelines, currentUser, teams])

  const handleMoveDeal = useCallback(async (deal, sourcePipelineId, targetPipelineId) => {
    if (!deal || !sourcePipelineId || !targetPipelineId || sourcePipelineId === targetPipelineId) return false
    const source = pipelines.find((p) => p.id === sourcePipelineId)
    const target = pipelines.find((p) => p.id === targetPipelineId)
    if (!source || !target) {
      showToast('Pipeline not found', 'error')
      return false
    }
    const targetColumns = target.columns || []
    const targetStatus = targetColumns.some((c) => c.id === deal.status)
      ? deal.status
      : resolveInitialDealStatus(targetColumns, dealStatuses)
    const now = Date.now()
    const movedDeal = {
      ...deal,
      status: targetStatus,
      statusEnteredAt: now,
      cumulativeTimeByStatus: { ...(deal.cumulativeTimeByStatus || {}) },
      updatedAt: now,
    }
    try {
      await updatePipeline(getToken, targetPipelineId, { deals: [...(target.deals || []), movedDeal] })
      const remaining = (source.deals || []).filter((d) => d.id !== deal.id)
      await updatePipeline(getToken, sourcePipelineId, { deals: remaining })
      await refreshPipelines()
      showToast(`Deal moved to ${target.title || 'pipeline'}`, 'success')
      return true
    } catch (e) {
      showToast(e.message || 'Could not move deal', 'error')
      return false
    }
  }, [dealStatuses, getToken, pipelines, refreshPipelines])

  const handleDealUpdate = useCallback(async (updatedDeal, pipelineOrId) => {
    const pid = resolvePipelineId(pipelineOrId) || activePipelineId
    if (!pid || pipelines.length === 0) {
      showToast('No pipeline available to update this deal', 'error')
      return
    }
    const pipe = pipelines.find((p) => p.id === pid)
    if (!pipe) return
    const prevDeal = (pipe.deals || []).find((d) => d.id === updatedDeal.id)
    const deals = (pipe.deals || []).map((d) => (d.id === updatedDeal.id ? updatedDeal : d))
    setPipelines((prev) => prev.map((p) => (p.id === pid ? { ...p, deals } : p)))
    if (prevDeal && isPhotosOnlyEntityChange(prevDeal, updatedDeal)) return
    try {
      await updatePipeline(getToken, pid, { deals })
    } catch (e) {
      showToast(e.message || 'Failed to update deal', 'error')
    }
  }, [activePipelineId, getToken, pipelines])

  // Background polling for skip trace jobs (web only — disabled on App Store / native)
  useEffect(() => {
    if (!skipTracingAvailable) return undefined
    // Clean up old jobs on mount
    cleanupOldJobs()
    scheduleUserDataSync(getToken)

    const processSkipTraceJob = async (job) => {
      try {
        
        // Update job status to processing
        updateSkipTraceJob(job.jobId, { status: 'processing' })
        scheduleUserDataSync(getToken)

        // Poll for results (sync API returns results immediately)
        const parcels = []
        for (const p of job.parcelsToTrace || []) {
          if (p.request) {
            parcels.push(p.request)
            continue
          }
          const parcelData = {
            id: p.parcelId,
            properties: { SITUS_ADDR: p.address, PROP_ID: p.parcelId }
          }
          const { payload } = buildSkipTraceRequest(parcelData, {
            previousFullAddress: getSkipTracedParcel(p.parcelId)?.address || ''
          })
          if (payload) parcels.push(payload)
        }
        if (!parcels.length) throw new Error('No valid contact lookup requests in job')

        const result = await skipTraceParcels(parcels, getToken)
        const results = result.results || []
        
        // Process results
        if (results.length === 0) {
          console.warn(`Job ${job.jobId} completed but returned no results`)
          updateSkipTraceJob(job.jobId, {
            status: 'completed',
            results: [],
            completedAt: new Date().toISOString()
          })
          scheduleUserDataSync(getToken)
          
          // Remove from in progress
          setSkipTracingInProgress(prev => {
            const next = new Set(prev)
            job.parcelsToTrace.forEach(p => next.delete(p.parcelId))
            return next
          })
          
          showToast(`No contact info found for "${job.listName}".`, 'warning')
          return
        }

        // Address matching utilities for batch job result ingestion
        const parseAddress = (addressStr) => {
          if (!addressStr || !addressStr.trim()) return null
          const parts = addressStr.split(',').map(p => p.trim()).filter(p => p.length > 0)
          let street = addressStr
          let city = ''
          let state = 'TX'
          let zip = ''
          
          if (parts.length >= 3) {
            street = parts[0]
            city = parts[1]
            const lastPart = parts[parts.length - 1]
            const stateZipMatch = lastPart.match(/^([A-Z]{2})(\s+(\d{5}(?:-\d{4})?))?$/i)
            if (stateZipMatch) {
              state = stateZipMatch[1].toUpperCase()
              zip = stateZipMatch[3] || ''
            } else if (/^[A-Z]{2}$/i.test(lastPart)) {
              state = lastPart.toUpperCase()
            }
          } else if (parts.length === 2) {
            street = parts[0]
            const secondPart = parts[1]
            if (/^[A-Z]{2}$/i.test(secondPart)) {
              state = secondPart.toUpperCase()
              city = 'Fort Worth'
            } else {
              city = secondPart
              state = 'TX'
            }
          } else {
            street = parts[0]
            city = 'Fort Worth'
            state = 'TX'
          }
          
          if (!city) city = 'Fort Worth'
          if (!state) state = 'TX'
          
          return { street, city, state, zip }
        }
        
        const normalizeAddress = (addressStr) => {
          if (!addressStr) return ''
          return addressStr.toLowerCase().trim().replace(/\s+/g, ' ')
        }
        
        const buildAddressKey = (street, city, state) => {
          return normalizeAddress([street, city, state].filter(Boolean).join(', '))
        }
        
        // Match results to parcels
        const addressToParcelMap = new Map()
        job.parcelsToTrace.forEach(parcel => {
          const parsed = parseAddress(parcel.address)
          if (parsed) {
            const normalized = buildAddressKey(parsed.street, parsed.city, parsed.state)
            if (normalized) {
              if (!addressToParcelMap.has(normalized)) {
                addressToParcelMap.set(normalized, [])
              }
              addressToParcelMap.get(normalized).push(parcel)
            }
          }
        })
        
        const resultsWithParcelIds = []
        const matchedParcelIds = new Set()
        
        results.forEach((contactInfo) => {
          const matchKey = contactInfo.inputAddress || buildAddressKey(
            contactInfo.inputAddressRaw || '',
            contactInfo.inputCity || '',
            contactInfo.inputState || ''
          )
          
          if (matchKey && addressToParcelMap.has(matchKey)) {
            const matchingParcels = addressToParcelMap.get(matchKey)
            const matchedParcel = matchingParcels.find(p => !matchedParcelIds.has(p.parcelId))
            
            if (matchedParcel) {
              matchedParcelIds.add(matchedParcel.parcelId)
              resultsWithParcelIds.push({
                parcelId: matchedParcel.parcelId,
                phone: contactInfo.phone || null,
                email: contactInfo.email || null,
                phoneNumbers: contactInfo.phoneNumbers || (contactInfo.phone ? [contactInfo.phone] : []),
                emails: contactInfo.emails || (contactInfo.email ? [contactInfo.email] : []),
                address: contactInfo.address || null,
                skipTracedAt: new Date().toISOString()
              })
            }
          }
        })
        
        // Save results
        saveSkipTracedParcels(resultsWithParcelIds)
        scheduleUserDataSync(getToken)

        if (currentUser?.uid && canAccessFeature('leads')) {
          try {
            const enriched = resultsWithParcelIds.map((r) => getSkipTracedParcel(r.parcelId) || r)
            const { leads: nextLeads } = await applySkipTraceResultsToLeads({
              results: enriched,
              leads,
              getToken,
              resolveParcelData: (parcelId) => {
                for (const listItem of lists) {
                  for (const parcel of listItem.parcels || []) {
                    const pid = parcel?.id || parcel?.properties?.PROP_ID || parcel
                    if (String(pid) === String(parcelId)) {
                      return typeof parcel === 'object'
                        ? { ...parcel, id: parcelId, properties: parcel.properties || parcel }
                        : { id: parcelId, properties: { PROP_ID: parcelId } }
                    }
                  }
                }
                return null
              },
            })
            if (nextLeads?.length) setLeads(nextLeads)
            refreshLeads()
          } catch (error) {
            console.warn('Bulk skip trace lead sync failed', error)
          }
        }

        // Get list to add to skip traced list
        let list = null
        list = lists.find(l => l.id === job.listId)

        if (list) {
          const matchedParcelIdsSet = new Set(resultsWithParcelIds.map(r => r.parcelId))
          const skipTracedParcels = list.parcels.filter(p => {
            const pid = p.id || p.properties?.PROP_ID || p
            return matchedParcelIdsSet.has(pid)
          })
          
          if (skipTracedParcels.length > 0) {
            addListToSkipTracedList(job.listId, job.listName, skipTracedParcels)
            scheduleUserDataSync(getToken)
          }
        }

        // Update job status
        updateSkipTraceJob(job.jobId, {
          status: 'completed',
          results: resultsWithParcelIds,
          completedAt: new Date().toISOString()
        })
        scheduleUserDataSync(getToken)

        // Remove from in progress
        setSkipTracingInProgress(prev => {
          const next = new Set(prev)
          job.parcelsToTrace.forEach(p => next.delete(p.parcelId))
          return next
        })

        // Show success notification
        const matchedCount = resultsWithParcelIds.length
        const totalRequested = job.parcelsToTrace.length
        showToast(`Contacts found for "${job.listName}": ${matchedCount} of ${totalRequested} parcel${totalRequested > 1 ? 's' : ''}.`, 'success', 8000)

      } catch (error) {
        console.error(`Error processing skip trace job ${job.jobId}:`, error)
        updateSkipTraceJob(job.jobId, {
          status: 'failed',
          error: error.message,
          completedAt: new Date().toISOString()
        })
        scheduleUserDataSync(getToken)
        
        // Remove from in progress
        setSkipTracingInProgress(prev => {
          const next = new Set(prev)
          job.parcelsToTrace.forEach(p => next.delete(p.parcelId))
          return next
        })
        
        showToast(`Contact lookup failed for "${job.listName}": ${error.message}`, 'error', 8000)
      }
    }

    // Poll for pending jobs every 10 seconds
    const pollInterval = setInterval(() => {
      const pendingJobs = getPendingSkipTraceJobs()
      
      if (pendingJobs.length > 0) {
        
        // Process jobs one at a time (don't process if one is already running)
        pendingJobs.forEach(job => {
          // Only process if status is pending (not already processing)
          if (job.status === 'pending') {
            processSkipTraceJob(job)
          }
        })
      }
    }, 10000) // Check every 10 seconds

    return () => {
      clearInterval(pollInterval)
    }
  }, [lists, getToken, currentUser, canAccessFeature, leads, refreshLeads, skipTracingAvailable])


  const handleSharePipeline = useCallback(async (pipelineId, sharedWith) => {
    try {
      await updatePipeline(getToken, pipelineId, { sharedWith })
      await refreshPipelines()
      showToast('Pipeline sharing updated', 'success')
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
    }
  }, [getToken, refreshPipelines])

  const handleSharePipelineWithTeams = useCallback(async (pipelineId, sharePatch) => {
    try {
      const teamId = teams[0]?.id
      await updatePipeline(getToken, pipelineId, {
        visibility: sharePatch.visibility,
        sharedMemberUids: sharePatch.sharedMemberUids || [],
        teamId: sharePatch.visibility === 'team' ? teamId : null,
        teamShares: sharePatch.visibility === 'team' && teamId ? [teamId] : [],
      })
      await refreshPipelines()
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
    }
  }, [getToken, refreshPipelines, teams])

  const handleDeletePipeline = useCallback(async (pipelineId) => {
    const pipe = pipelines.find((p) => p.id === pipelineId)
    if (!pipe) return
    if (pipe.isTeamPipe) {
      showToast('Team Pipe cannot be deleted', 'error')
      return
    }
    if (pipe.ownerId !== currentUser?.uid) {
      showToast('Only the owner can delete this pipeline', 'error')
      return
    }
    try {
      if (pipelines.length === 1) {
        await updatePipeline(getToken, pipelineId, {
          deals: [],
          columns: loadColumns(),
        })
        await refreshPipelines()
        showToast('Pipeline reset to default', 'success')
      } else {
        await deletePipeline(getToken, pipelineId)
        await refreshPipelines()
        const nextActive = pipelines.find((p) => p.id !== pipelineId)
        if (nextActive && activePipelineId === pipelineId) {
          setActivePipelineId(nextActive.id)
          if (isDealPipelineOpen) nav.openPipes(nextActive.id)
        }
        showToast('Pipeline deleted', 'success')
      }
    } catch (e) {
      showToast(e?.message || 'Failed to delete pipeline', 'error')
    }
  }, [getToken, refreshPipelines, pipelines, currentUser?.uid, activePipelineId, isDealPipelineOpen, nav])

  const handleShareList = useCallback(async (listId, sharedWith) => {
    try {
      await updateList(getToken, listId, { sharedWith })
      await refreshLists()
      showToast('List sharing updated', 'success')
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
    }
  }, [getToken, refreshLists])

  const handleShareListWithTeams = useCallback(async (listId, sharePatch) => {
    try {
      const teamId = teams[0]?.id
      await updateList(getToken, listId, {
        visibility: sharePatch.visibility,
        sharedMemberUids: sharePatch.sharedMemberUids || [],
        teamId: sharePatch.visibility === 'team' ? teamId : null,
        teamShares: sharePatch.visibility === 'team' && teamId ? [teamId] : [],
      })
      await refreshLists()
    } catch (error) {
      showToast(error.message || 'Failed to update sharing', 'error')
    }
  }, [getToken, refreshLists, teams])

  const handleRenameList = useCallback(async (listId, newName) => {
    try {
      await updateList(getToken, listId, { name: newName })
      await refreshLists()
      showToast('List renamed', 'success')
    } catch (error) {
      showToast(error.message || 'Failed to rename list', 'error')
    }
  }, [getToken, refreshLists])

  // Delete a list (owner only)
  const handleDeleteList = useCallback(async (list) => {
    const listId = list?.id || list
    const listName = typeof list === 'object' ? list?.name : 'this list'
    const parcelCount = typeof list === 'object' ? (list?.parcels?.length ?? 0) : 0
    const parcelText = parcelCount === 1 ? '1 parcel' : `${parcelCount} parcels`
    clearListAddMode()
    const wasListOpen = isListPanelOpen
    if (wasListOpen) nav.pop()
    const confirmed = await showConfirm(
      `Are you sure you want to delete "${listName}" (${parcelText})? This cannot be undone.`,
      'Delete List'
    )
    if (wasListOpen) nav.openLists()
    if (!confirmed) return
    try {
      await deleteList(getToken, listId)
      await refreshLists()
      setSelectedListIds(prev => prev.filter(id => id !== listId))
      showToast('List deleted', 'success')
    } catch (error) {
      showToast(error.message || 'Failed to delete list', 'error')
    }
  }, [getToken, refreshLists])

  const buildPopupOverlay = useCallback((data) => {
    if (!data) return null
    const parcelId = data.id || data.parcelId || data.properties?.PROP_ID
    const properties = data.properties || {}
    const isLoading = data.address === 'Loading…'
    const display = isLoading
      ? { title: 'Loading…', subtitle: '', fullAddress: '', hasStreetAddress: false }
      : (data.addressDisplay || resolveParcelDisplayAddress(properties))
    const address = isLoading ? 'Loading…' : (data.address || display.title || 'No address')
    const lat = data.lat ?? data.latlng?.lat ?? properties.LATITUDE ?? properties.latitude
    const lng = data.lng ?? data.latlng?.lng ?? properties.LONGITUDE ?? properties.longitude
    if (lat == null || lng == null || !parcelId) return null
    const currentYear = new Date().getFullYear()
    const yearBuilt = properties.YEAR_BUILT ? parseInt(properties.YEAR_BUILT) : null
    const age = yearBuilt ? currentYear - yearBuilt : null
    const hasSkipTraced = isParcelSkipTraced(parcelId)
    const isSkipTracingInProgress = skipTracingInProgress.has(parcelId)
    const listsWithParcel = (lists || []).filter(l => (l.parcels || []).some(p => (p.id || p) === parcelId))
    const parcelData = { id: parcelId, properties, address: display.fullAddress || address, lat, lng }
    if (data.leadId) parcelData.leadId = data.leadId
    return {
      type: 'popup',
      parcelId,
      lat,
      lng,
      parcelData,
      popupData: {
        parcelId, lat, lng, address,
        addressSubtitle: display.subtitle || '',
        assessorDataLimited: !isLoading && !display.hasStreetAddress,
        detailsNotice: data.detailsUnavailable ? DETAILS_UNAVAILABLE_MESSAGE : '',
        ownerName: properties.OWNER_NAME || '',
        marketValue: formatAssessorCurrency(properties.MKT_VAL),
        age,
        ownerOccupied: data.ownerOccupied != null ? data.ownerOccupied : computeOwnerOccupied(properties),
        occupancyLabel: data.occupancyLabel || '',
        occupancyNote: data.occupancyNote || '',
        listNames: listsWithParcel.map(l => l.name),
        hasSkipTraced, isSkipTracing: isSkipTracingInProgress,
      },
    }
  }, [lists, skipTracingInProgress])

  const openParcelPopup = useCallback((data) => {
    const overlay = buildPopupOverlay(data)
    if (overlay) nav.showParcelPopup(overlay)
  }, [buildPopupOverlay, nav])

  /** Show popup or refresh details — stay in details when user is already there. */
  const presentParcelOnMap = useCallback((data) => {
    if (!data?.id) return
    if (isParcelDetailsOpenRef.current) {
      nav.openParcelDetails({
        type: 'parcelDetails',
        parcelId: data.id,
        source: 'map',
        parcelData: data,
      })
    } else {
      openParcelPopup(data)
    }
  }, [nav, openParcelPopup])

  // Handle parcel click
  const handleParcelClick = useCallback((event) => {
    // Wait for auth to finish loading before checking
    if (authLoading) {
      return
    }
    
    // Require authentication for parcel interactions
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      showToast('Please sign in to interact with parcels', 'info')
      return
    }

    const { latlng, properties: tileProperties = {}, parcelId: eventParcelId, geometry } = event
    const tileParcelId = eventParcelId || tileProperties.PROP_ID || `${latlng.lat.toFixed(6)}-${latlng.lng.toFixed(6)}`
    const requestId = tileParcelId
    currentPopupRef.current = requestId
    // Click is always on the fill; vertex-average centroids can sit in the street
    // (Burleson) and make WMS GetFeatureInfo return nothing.
    const clickPoint = { lat: latlng.lat, lng: latlng.lng }
    const parcelCenter = resolveParcelCenter({ latlng, properties: tileProperties, geometry })
      ?? clickPoint

    const tileDisplay = resolveParcelDisplayAddress(tileProperties)
    const hasStreet = tileDisplay.hasStreetAddress
    const needsEnrichment = tileNeedsAssessorEnrichment(tileProperties)
    const lookupLrid = normalizeParcelLookupLrid(
      event.lrid || tileProperties.lrid || tileProperties.PROP_ID || '',
    )
    const buildTileParcelData = () => ({
      id: tileParcelId,
      properties: tileProperties,
      address: hasStreet ? tileDisplay.title : (needsEnrichment ? 'Loading…' : tileDisplay.title),
      addressDisplay: hasStreet ? tileDisplay : undefined,
      lat: parcelCenter.lat,
      lng: parcelCenter.lng,
    })

    const applyLandRecordsParcel = (result) => {
      if (!result) return
      const { properties: apiProperties, parcelId: apiParcelId } = result
      const resolvedId = apiParcelId || tileParcelId
      const properties = mergeParcelProperties(tileProperties, apiProperties)
      const display = resolveParcelDisplayAddress(properties)
      return {
        id: resolvedId,
        properties,
        address: display.title,
        addressDisplay: display,
        lat: parcelCenter.lat,
        lng: parcelCenter.lng,
      }
    }

    const loadLandRecordsParcel = (onParcelReady) => {
      parcelFetchAbortRef.current?.abort()
      const controller = new AbortController()
      parcelFetchAbortRef.current = controller
      fetchLandRecordsParcel({
        lat: clickPoint.lat,
        lng: clickPoint.lng,
        lrid: lookupLrid,
        signal: controller.signal,
      }).then((result) => {
        if (controller.signal.aborted || currentPopupRef.current !== requestId) return
        const parcelData = applyLandRecordsParcel(result)
        if (result?.detailsUnavailable) {
          const fallback = {
            ...buildTileParcelData(),
            address: tileDisplay.title || 'Parcel',
            addressDisplay: tileDisplay.hasStreetAddress ? tileDisplay : {
              ...tileDisplay,
              title: tileDisplay.title || 'Parcel',
            },
            detailsUnavailable: true,
          }
          if (isMultiSelectActive) {
            setSelectedParcelsData((prevData) => {
              if (!prevData.has(tileParcelId)) return prevData
              const newMap = new Map(prevData)
              newMap.set(tileParcelId, {
                id: fallback.id,
                properties: fallback.properties,
                latlng: parcelCenter,
                address: fallback.address,
                detailsUnavailable: true,
              })
              return newMap
            })
          } else {
            onParcelReady?.(fallback)
          }
          return
        }
        if (!parcelData) {
          // WFS/WMS often 404s while tiles still paint — keep tile attrs, drop "Loading…".
          if (!hasStreet) {
            const fallback = {
              ...buildTileParcelData(),
              address: tileDisplay.title || 'Parcel',
              addressDisplay: tileDisplay.hasStreetAddress ? tileDisplay : {
                ...tileDisplay,
                title: tileDisplay.title || 'Parcel',
              },
            }
            if (isMultiSelectActive) {
              setSelectedParcelsData((prevData) => {
                if (!prevData.has(tileParcelId)) return prevData
                const newMap = new Map(prevData)
                newMap.set(tileParcelId, {
                  id: fallback.id,
                  properties: fallback.properties,
                  latlng: parcelCenter,
                  address: fallback.address,
                })
                return newMap
              })
            } else {
              onParcelReady?.(fallback)
            }
          }
          return
        }
        if (isMultiSelectActive) {
          setSelectedParcelsData((prevData) => {
            if (!prevData.has(tileParcelId) && !prevData.has(parcelData.id)) return prevData
            const newMap = new Map(prevData)
            const key = prevData.has(tileParcelId) ? tileParcelId : parcelData.id
            newMap.set(key, {
              id: parcelData.id,
              properties: parcelData.properties,
              latlng: parcelCenter,
              address: parcelData.address,
            })
            return newMap
          })
        } else {
          onParcelReady?.(parcelData)
        }
      }).catch((err) => {
        if (err?.name === 'AbortError') return
        if (!hasStreet) {
          onParcelReady?.({
            ...buildTileParcelData(),
            address: tileDisplay.title || 'Parcel',
            addressDisplay: tileDisplay,
          })
        }
      })
    }

    if (isMultiSelectActive) {
      // Multi-select mode: toggle selection
      setSelectedParcels(prev => {
        const newSet = new Set(prev)
        if (newSet.has(tileParcelId)) {
          newSet.delete(tileParcelId)
          setSelectedParcelsData(prevData => {
            const newMap = new Map(prevData)
            newMap.delete(tileParcelId)
            return newMap
          })
        } else {
          newSet.add(tileParcelId)
          setSelectedParcelsData(prevData => {
            const newMap = new Map(prevData)
            const initial = buildTileParcelData()
            newMap.set(tileParcelId, {
              id: tileParcelId,
              properties: initial.properties,
              latlng: parcelCenter,
              address: initial.address,
            })
            return newMap
          })
          // Tile may have situs but no owner — still hit /api/parcel to fill assessor fields.
          if (needsEnrichment) loadLandRecordsParcel()
        }
        return newSet
      })
    } else {
      nav.clearMapOverlays()
      const featureStateId = lookupLrid || event.lrid || tileProperties.lrid || tileParcelId
      parcelLayerRef.current?.applyClickedHighlight?.(featureStateId, tileParcelId)

      const initialParcel = buildTileParcelData()
      const withOccupancy = (parcel, extra = {}) => ({
        ...parcel,
        ownerOccupied: extra.ownerOccupied ?? parcel.ownerOccupied,
        occupancyLabel: extra.occupancyLabel || '',
        occupancyNote: extra.occupancyNote || '',
      })
      const plan = tapOccupancyPlan({
        properties: tileProperties,
        lrid: lookupLrid,
        known: occupancyByLridRef.current,
      })
      if (plan.ownerOccupied && lookupLrid) noteOccupancy(lookupLrid, plan.ownerOccupied)
      presentParcelOnMap(plan.action === 'lookup' ? initialParcel : withOccupancy(initialParcel, plan))

      const loadTapOccupancy = (applyOccupancy) => {
        const controller = new AbortController()
        parcelFetchAbortRef.current?.abort()
        parcelFetchAbortRef.current = controller
        getToken().then((token) => {
          if (controller.signal.aborted || currentPopupRef.current !== requestId) return null
          return fetchParcelOccupancy({
            lat: clickPoint.lat,
            lng: clickPoint.lng,
            lrid: lookupLrid,
            owner: tileProperties.OWNER_NAME || tileProperties.ownername || '',
            token,
            signal: controller.signal,
          })
        }).then((result) => {
          if (controller.signal.aborted || currentPopupRef.current !== requestId || !result) return
          if (result.limitReached || (!result.ownerOccupied && result.note)) {
            presentParcelOnMap(applyOccupancy(buildTileParcelData(), {
              occupancyNote: result.note || OCCUPANCY_LIMIT_NOTE,
            }))
            return
          }
          if (result.ownerOccupied && lookupLrid) noteOccupancy(lookupLrid, result.ownerOccupied)
          if (result.ownerOccupied) {
            presentParcelOnMap(applyOccupancy(buildTileParcelData(), {
              ownerOccupied: result.ownerOccupied,
            }))
          }
        }).catch((err) => {
          if (err?.name === 'AbortError') return
        })
      }

      if (needsEnrichment) {
        // The existing details lookup is the one provider call. Occupancy
        // comes from that record. Do not also call the occupancy endpoint.
        loadLandRecordsParcel((parcelData) => {
          if (currentPopupRef.current !== requestId || !parcelData) return
          const occ = computeOwnerOccupied(parcelData.properties)
          if (occ && lookupLrid) noteOccupancy(lookupLrid, occ)
          const keep = plan.action === 'lookup' ? {} : plan
          presentParcelOnMap(withOccupancy(parcelData, {
            ownerOccupied: occ || keep.ownerOccupied,
            occupancyLabel: occ ? '' : keep.occupancyLabel,
          }))
        })
      } else if (plan.action === 'lookup' && lookupLrid) {
        loadTapOccupancy(withOccupancy)
      }

      if (parcelRecenterTimerRef.current) clearTimeout(parcelRecenterTimerRef.current)
      centerMapOnParcel({
        lat: parcelCenter.lat,
        lng: parcelCenter.lng,
        duration: 500,
        mode: 'ease',
        onComplete: () => {
          parcelLayerRef.current?.reapplyClickedHighlight?.()
        },
      })
    }
    
  }, [isMultiSelectActive, lists, currentUser, authLoading, mapInstanceRef, skipTracingInProgress, showToast, presentParcelOnMap, nav, centerMapOnParcel, getToken, noteOccupancy])

  // Add single parcel to list (called from popup button)
  const handleAddSingleParcelToList = useCallback(async (listId) => {
    const parcelSource = parcelPendingForList || clickedParcelData
    if (!parcelSource) {
      showToast('No parcel selected', 'error')
      return
    }
    const list = lists.find(l => l.id === listId)
    if (!list) {
      showToast('List not found', 'error')
      return
    }
    const parcelToAdd = {
      id: parcelSource.id,
      properties: parcelSource.properties,
      address: parcelSource.address,
      lat: parcelSource.lat,
      lng: parcelSource.lng,
      addedAt: new Date().toISOString()
    }
    const existingIds = new Set((list.parcels || []).map(p => p.id || p))
    if (existingIds.has(parcelToAdd.id)) {
      showToast('Parcel already in this list', 'warning')
      return
    }
    try {
      await updateList(getToken, listId, { parcels: [...(list.parcels || []), parcelToAdd] })
      await refreshLists()
      showToast(`Added parcel to ${list.name}`, 'success')
      nav.clearMapOverlays()
      clearListAddMode()
      nav.pop()
    } catch (error) {
      showToast(error.message || 'Failed to add parcel', 'error')
    }
  }, [parcelPendingForList, clickedParcelData, lists, getToken, refreshLists, nav, clearListAddMode])

  // Recenter when available; otherwise this explicit gesture is the only
  // recovery path allowed to invoke location permission UI.
  const handleRecenter = useCallback(async () => {
    let effectivePermission = locationPermission
    if (effectivePermission === LOCATION_PERMISSION.DENIED ||
        effectivePermission === LOCATION_PERMISSION.UNSUPPORTED ||
        effectivePermission === null) {
      effectivePermission = await checkLocationPermission()
      syncLocationAccessAttained(effectivePermission)
      setLocationPermission(effectivePermission)
    }

    if (effectivePermission === LOCATION_PERMISSION.UNSUPPORTED) {
      showToast('Location is not supported on this device or browser.', 'warning')
      return
    }
    if (effectivePermission === LOCATION_PERMISSION.DENIED) {
      showToast('Location is blocked. Enable it in this app’s or browser’s settings, then try again.', 'warning')
      return
    }
    if (effectivePermission !== LOCATION_PERMISSION.GRANTED) {
      const result = await requestLocationAccess()
      setLocationPermission(result.state)
      if (result.position) {
        setCurrentUserLocation({
          lat: result.position.coords.latitude,
          lng: result.position.coords.longitude,
          accuracy: result.position.coords.accuracy,
        })
      }
      if (result.state !== LOCATION_PERMISSION.GRANTED) {
        if (result.state === LOCATION_PERMISSION.DENIED) {
          showToast('Location was not enabled. You can allow it later in app or browser settings.', 'warning')
        } else if (result.state === LOCATION_PERMISSION.UNSUPPORTED) {
          showToast('Location is not supported on this device or browser.', 'warning')
        } else {
          showToast('Could not get your location. The map is still available.', 'warning')
        }
        return
      }
    } else if (locationPermission !== LOCATION_PERMISSION.GRANTED || !getUserLocation()) {
      // Access changed in Settings, or granted state has no fix yet — seed the
      // store before recentering.
      try {
        const position = await getCurrentPositionWithFallback()
        setCurrentUserLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        })
        syncLocationAccessAttained(LOCATION_PERMISSION.GRANTED)
      } catch {
        showToast('Could not get your current location yet. Try again in a moment.', 'warning')
        return
      }
    }

    setIsFollowing(true)
    if (recenterMapRef.current) {
      recenterMapRef.current()
    }
  }, [locationPermission])

  const handleToggleCompass = useCallback(async () => {
    if (needsGesture) {
      const granted = await requestOrientation()
      setIsCompassActive(granted)
      if (granted) setIsFollowing(true)
      return
    }
    setIsCompassActive(prev => {
      const next = !prev
      if (next) setIsFollowing(true)
      return next
    })
  }, [needsGesture, requestOrientation])


  // Toggle multi-select mode
  const handleToggleMultiSelect = useCallback(() => {
    // Wait for auth to finish loading before checking
    if (authLoading) {
      return
    }
    
    // Require authentication for multi-select
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      showToast('Please sign in to use multi-select', 'info')
      return
    }
    setIsMultiSelectActive(prev => !prev)
    setSelectedParcels(new Set())
    setSelectedParcelsData(new Map())
    nav.clearMapOverlays()
  }, [currentUser, authLoading, nav])

  // Add selected parcels to list
  const handleAddParcelsToList = useCallback(async (listId) => {
    const parcelIds = Array.from(selectedParcels)
    if (parcelIds.length === 0) {
      alert('No parcels selected')
      return
    }
    const list = lists.find(l => l.id === listId)
    if (!list) {
      showToast('List not found', 'error')
      return
    }
    const parcelsWithData = parcelIds.map(parcelId => {
      const parcelData = selectedParcelsData.get(parcelId)
      if (parcelData) {
        return {
          id: parcelId,
          properties: parcelData.properties,
          address: parcelData.address,
          lat: parcelData.latlng.lat,
          lng: parcelData.latlng.lng,
          addedAt: new Date().toISOString()
        }
      }
      return { id: parcelId, addedAt: new Date().toISOString() }
    })
    const existingIds = new Set((list.parcels || []).map(p => p.id || p))
    const uniqueNew = parcelsWithData.filter(p => !existingIds.has(p.id))
    if (uniqueNew.length === 0) {
      showToast('Selected parcels are already in this list', 'warning')
      return
    }
    try {
      await updateList(getToken, listId, { parcels: [...(list.parcels || []), ...uniqueNew] })
      await refreshLists()
      setSelectedParcels(new Set())
      setSelectedParcelsData(new Map())
      setIsMultiSelectActive(false)
      if (!selectedListIds.includes(listId)) {
        setSelectedListIds(prev => {
          const next = prev.filter(id => id !== listId).concat(listId)
          return next.slice(-5) // keep max 5
        })
      }
      showToast(`Added ${uniqueNew.length} parcels to ${list.name}`, 'success')
    } catch (error) {
      showToast(error.message || 'Failed to add parcels', 'error')
    }
  }, [selectedParcels, selectedParcelsData, lists, selectedListIds, getToken, refreshLists])

  // Remove parcel from list
  const handleRemoveParcelFromList = useCallback(async (listId, parcelId) => {
    const confirmed = await showConfirm(
      'Are you sure you want to remove this parcel from the list?',
      'Remove Parcel'
    )
    if (!confirmed) return
    const list = lists.find(l => l.id === listId)
    if (!list) {
      showToast('List not found', 'error')
      return
    }
    try {
      await updateList(getToken, listId, { removeParcels: [parcelId] })
      await refreshLists()
      if (!selectedListIds.includes(listId)) {
        setSelectedListIds(prev => {
          const next = prev.filter(id => id !== listId).concat(listId)
          return next.slice(-5) // keep max 5
        })
      }
      showToast('Parcel removed from list', 'success')
    } catch (error) {
      showToast(error.message || 'Failed to remove parcel', 'error')
    }
  }, [lists, selectedListIds, getToken, refreshLists])

  const feedCtx = useMemo(() => ({ leads, pipelines, lists }), [leads, pipelines, lists])

  useEffect(() => {
    if (pipesPipelineId) setActivePipelineId(pipesPipelineId)
  }, [pipesPipelineId])

  const closeAllPanelsForMap = useCallback(() => {
    clearListAddMode()
    nav.resetToMapFullState()
  }, [nav, clearListAddMode])

  const scheduleParcelHighlight = useCallback((lat, lng, preferredId = null) => {
    const attempt = () => {
      const hit = parcelLayerRef.current?.queryParcelFeatureAtLocation?.(lat, lng)
      const paintId = preferredId || hit?.id
      const featureId = hit?.lrid || hit?.id || paintId
      if (paintId) {
        setMapHighlightedParcelId(paintId)
        if (featureId) {
          parcelLayerRef.current?.applyClickedHighlight?.(featureId, paintId)
        }
        return true
      }
      return false
    }

    if (attempt()) return

    const map = mapInstanceRef.current
    if (!map) return

    let tries = 0
    const maxTries = 10
    const retry = () => {
      tries += 1
      if (attempt() || tries >= maxTries) return
      setTimeout(retry, 350)
    }
    map.once('idle', retry)
    setTimeout(retry, 800)
  }, [])

  const handleGoToParcelOnMap = useCallback((raw) => {
    if (!raw) return
    const parcelCenter = resolveParcelCenter(raw)
    if (!parcelCenter) {
      showToast('No map location for this lead', 'error')
      return
    }
    const { lat, lng } = parcelCenter

    const parcelId = raw.parcelId || raw.id || resolveParcelId(raw) || ''

    cancelParcelPopupWork()
    closeAllPanelsForMap()
    nav.clearMapOverlays()
    setMapHighlightedParcelId(null)

    if (parcelId) {
      setMapHighlightedParcelId(parcelId)
    }

    const flyZoom = 18
    centerMapOnParcel({
      lat,
      lng,
      zoom: flyZoom,
      duration: 700,
      mode: 'fly',
      onComplete: () => scheduleParcelHighlight(lat, lng, parcelId || null),
    })
    if (!mapInstanceRef.current) {
      scheduleParcelHighlight(lat, lng, parcelId || null)
    }

    if (!tileNeedsAssessorEnrichment(raw.properties || {})) return

    parcelFetchAbortRef.current?.abort()
    const controller = new AbortController()
    parcelFetchAbortRef.current = controller

    fetchLandRecordsParcel({
      lat,
      lng,
      lrid: parcelId,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return
        const parcelData = parcelDataFromLandRecords(result, lat, lng)
        if (parcelData?.id) {
          setMapHighlightedParcelId(parcelData.id)
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return
      })
  }, [cancelParcelPopupWork, closeAllPanelsForMap, nav, scheduleParcelHighlight, showToast, centerMapOnParcel])

  const handleOpenParcelDetails = useCallback((parcelData = null) => {
    if (authLoading) return
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      showToast('Please sign in to view parcel details', 'info')
      return
    }
    const source = parcelData ? 'list' : 'map'
    const target = parcelData || clickedParcelData
    const resolvedId = resolveParcelId(target)
    if (!resolvedId) return
    const normalizedParcel = {
      ...target,
      id: resolvedId,
      properties: {
        ...(target.properties || {}),
        PROP_ID: target.properties?.PROP_ID || resolvedId,
      },
    }
    suppressPopupCloseRef.current = true
    nav.openParcelDetails({
      type: 'parcelDetails',
      parcelId: resolvedId,
      source,
      parcelData: normalizedParcel,
    })
    const lng = Number(target.lng ?? target.latlng?.lng ?? target.properties?.LONGITUDE ?? target.properties?.longitude)
    const lat = Number(target.lat ?? target.latlng?.lat ?? target.properties?.LATITUDE ?? target.properties?.latitude)
    if (mapInstanceRef.current && Number.isFinite(lat) && Number.isFinite(lng)) {
      mapInstanceRef.current.easeTo({ center: [lng, lat], duration: 500 })
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      nav.patchTopOverlay({
        parcelData: { ...normalizedParcel, additionalRecordsUnavailable: true },
      })
      return
    }
    const props = normalizedParcel.properties
    const generation = ++detailsLookupGenRef.current
    detailsFetchAbortRef.current?.abort()
    const controller = new AbortController()
    detailsFetchAbortRef.current = controller
    fetchLandRecordsParcel({
      lat,
      lng,
      lrid: normalizeParcelLookupLrid(props.lrid || props.PROP_ID || resolvedId),
      address: props.SITUS_ADDR || props.ADDRESS || props.SITE_ADDR || target.address || '',
      owner: props.OWNER_NAME || props.ownername || '',
      value: props.MKT_VAL ?? props.TOTAL_VALUE ?? '',
      signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted || detailsLookupGenRef.current !== generation) return
      if (!isParcelDetailsOpenRef.current) return
      if (result?.detailsUnavailable) {
        nav.patchTopOverlay({
          parcelData: {
            ...normalizedParcel,
            detailsUnavailable: true,
            additionalRecordsNote: result.message || DETAILS_UNAVAILABLE_MESSAGE,
          },
        })
        return
      }
      const apiProps = result?.properties
      if (!apiProps) {
        nav.patchTopOverlay({
          parcelData: {
            ...normalizedParcel,
            additionalRecordsUnavailable: true,
            additionalRecordsNote: result?.message || ADDITIONAL_RECORDS_UNAVAILABLE,
          },
        })
        return
      }
      const merged = mergeParcelProperties(props, apiProps)
      if (props.OWNER_NAME) merged.OWNER_NAME = props.OWNER_NAME
      if (props.MKT_VAL != null && props.MKT_VAL !== '') merged.MKT_VAL = props.MKT_VAL
      if (props.lrid) merged.lrid = props.lrid
      if (result.providerStale) {
        merged.MAIL_ADDR = props.MAIL_ADDR || ''
        merged.MAIL_CITY = props.MAIL_CITY || ''
        merged.MAIL_STATE = props.MAIL_STATE || ''
        merged.MAIL_ZIP = props.MAIL_ZIP || ''
      }
      const lookupKeys = ['YEAR_BUILT', 'BLDG_SQFT', 'HOMESTEAD_EXEMPTION', 'SALE_DATE', 'SALE_PRICE', 'USE_DESC', 'LEGAL_DESC', 'MAIL_ADDR', 'SITUS_ZIP']
      const gained = lookupKeys.some((key) => {
        const next = String(merged[key] ?? '').trim()
        const prev = String(props[key] ?? '').trim()
        return Boolean(next) && next !== prev
      })
      nav.patchTopOverlay({
        parcelData: {
          ...normalizedParcel,
          properties: merged,
          providerStale: result.providerStale === true,
          additionalRecordsUnavailable: !gained,
          additionalRecordsNote: gained ? '' : ADDITIONAL_RECORDS_UNAVAILABLE,
        },
      })
    }).catch((err) => {
      if (err?.name === 'AbortError') return
      if (detailsLookupGenRef.current !== generation || !isParcelDetailsOpenRef.current) return
      nav.patchTopOverlay({
        parcelData: {
          ...normalizedParcel,
          additionalRecordsUnavailable: true,
          additionalRecordsNote: ADDITIONAL_RECORDS_UNAVAILABLE,
        },
      })
    })
  }, [currentUser, authLoading, clickedParcelData, nav])

  const handleDealPipelineAddTaskHandled = useCallback(() => {
    setDealPipelineAddTaskParcelId(null)
  }, [])

  const handleOpenTaskInDealPipeline = useCallback(({ pipelineId, dealId, mode }) => {
    if (!guardFeature('tasks')) return
    const pid = pipelineId || activePipelineId
    if (mode === 'api' && pipelineId) setActivePipelineId(pipelineId)
    if (!dealId) {
      setDealsInitialViewMode('board')
      nav.openDeals()
      return
    }
    setDealsInitialViewMode('board')
    nav.pushDealsDetail(dealId, pid)
  }, [nav, activePipelineId, guardFeature])

  const openDealsPanel = useCallback((opts = {}) => {
    if (!requireAuth()) return
    guardFeature('deals', () => {
      setDealsInitialViewMode(opts.viewMode === 'board' ? 'board' : 'list')
      nav.openDeals()
    })
  }, [requireAuth, guardFeature, nav])

  const handlePhoneClick = useCallback((phone, parcelData, leadId = null) => {
    nav.showPhoneOverlay({
      type: 'phone',
      phone,
      parcelData: parcelData || null,
      leadId: leadId || null,
      initialStep: leadId ? 3 : 1,
    })
  }, [nav])

  const handleTextClick = useCallback((phone, parcelData, leadId = null) => {
    nav.showPhoneOverlay({ type: 'phone', phone, parcelData: parcelData || null, leadId: leadId || null, initialStep: 2 })
  }, [nav])

  const suppressPopupCloseRef = useRef(false)
  const wasParcelDetailsOpenRef = useRef(false)
  useEffect(() => {
    if (isParcelDetailsOpen && !wasParcelDetailsOpenRef.current) {
      suppressParcelDetailsDataClearRef.current = false
    }
    wasParcelDetailsOpenRef.current = isParcelDetailsOpen
  }, [isParcelDetailsOpen])

  const handleCloseParcelPopup = useCallback(() => {
    if (suppressPopupCloseRef.current) {
      suppressPopupCloseRef.current = false
      return
    }
    if (!isParcelDetailsOpenRef.current) {
      cancelParcelPopupWork()
      setMapHighlightedParcelId(null)
      parcelLayerRef.current?.clearClickedHighlight?.()
      nav.clearMapOverlays()
    } else {
      nav.patchTopOverlay({ popupData: null })
    }
  }, [nav, cancelParcelPopupWork])

  const handleParcelDetailsClose = useCallback((options = {}) => {
    setHailOpening(false)
    if (selectedHailEvent) {
      nav.popMapOverlay()
      return
    }
    returnToParcelDetailsAfterHailEventRef.current = false
    if (!isParcelDetailsOpenRef.current) return
    if (suppressParcelDetailsDataClearRef.current) {
      clearListAddMode()
      suppressParcelDetailsDataClearRef.current = false
    }
    if (isHailDataOpen) nav.popMapOverlay()
    nav.popMapOverlay()
    const openedFromMap = parcelDetailsSource === 'map'
    if (options.reopenPopup && openedFromMap && clickedParcelData) {
      openParcelPopup(clickedParcelData)
    } else {
      nav.clearMapOverlays()
    }
  }, [clickedParcelData, openParcelPopup, nav, parcelDetailsSource, isHailDataOpen, selectedHailEvent, clearListAddMode])

  const handleEmailClick = useCallback((email, parcelData, leadId = null) => {
    if (authLoading) return
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      showToast('Please sign in to send emails', 'info')
      return
    }
    guardFeature('outreach', () => {
      prefetchPanel('emailComposer')
      setEmailComposerParcelData(parcelData)
      setEmailComposerRecipient({
        email,
        phone: '',
        name: [parcelData?.lead?.firstName, parcelData?.lead?.lastName].filter(Boolean).join(' ')
          || parcelData?.properties?.OWNER_NAME
          || '',
      })
      setEmailComposerLeadId(leadId || null)
      setEmailComposerInitialTab('email')
      nav.showEmailOverlay({ type: 'email', email, parcelData: parcelData || null, leadId: leadId || null })
    })
  }, [currentUser, authLoading, nav, guardFeature])

  const handleOpenEmailComposer = useCallback((template) => {
    setSelectedEmailTemplate(template ?? null)
    setEmailComposerInitialTab('email')
    nav.popMapOverlay()
    nav.push({ type: 'emailComposer' })
  }, [nav])

  const handleOpenTextComposer = useCallback(({ template = null, phone, parcelData, leadId = null } = {}) => {
    if (authLoading) return
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      showToast('Please sign in to send messages', 'info')
      return
    }
    guardFeature('outreach', () => {
      prefetchPanel('emailComposer')
      setSelectedEmailTemplate(template ?? null)
      setEmailComposerParcelData(parcelData || null)
      setEmailComposerRecipient({
        email: '',
        phone: phone || '',
        name: parcelData?.properties?.OWNER_NAME
          || [parcelData?.lead?.firstName, parcelData?.lead?.lastName].filter(Boolean).join(' ')
          || '',
      })
      setEmailComposerLeadId(leadId || null)
      setEmailComposerInitialTab('text')
      nav.popMapOverlay()
      nav.push({ type: 'emailComposer' })
    })
  }, [currentUser, authLoading, nav, guardFeature])

  const handleOpenOutreach = useCallback(() => {
    if (authLoading) return
    if (!currentUser || !currentUser.uid) {
      nav.openLogin()
      return
    }
    guardFeature('outreach', () => {
      prefetchPanel('outreach')
      setEmailComposerParcelData(null)
      setEmailComposerRecipient({ email: '', phone: '', name: '' })
      nav.openOutreach('email')
    })
  }, [currentUser, authLoading, nav, guardFeature])

  const openDealPipeline = useCallback(() => {
    // Pipes board folded into Deals — open Deals in board mode.
    openDealsPanel({ viewMode: 'board' })
  }, [openDealsPanel])

  const openTasks = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('tasks', () => nav.openTasks())
  }, [requireAuth, guardFeature, nav])

  const openSchedule = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('schedule', () => nav.openSchedule())
  }, [requireAuth, guardFeature, nav])

  const openScheduleAtDate = useCallback((ts) => {
    guardFeature('schedule', () => nav.openScheduleAtDate(ts))
  }, [guardFeature, nav])

  const closeSchedulePanel = useCallback(() => {
    nav.pop()
  }, [nav])

  const openListPanel = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('lists', () => {
      if (isMultiSelectActive && selectedParcels.size > 0) setShowListSelector(true)
      nav.openLists()
    })
  }, [requireAuth, guardFeature, isMultiSelectActive, selectedParcels, nav])

  const openPathsPanel = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('paths', () => nav.openPaths())
  }, [requireAuth, guardFeature, nav])

  const openFormsPanel = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('forms', () => nav.openForms())
  }, [requireAuth, guardFeature, nav])

  const openQuotesPanel = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('quotes', () => nav.openQuotes())
  }, [requireAuth, guardFeature, nav])

  const openPhotoModeForLead = useCallback((lead, { parcelId = null, addressLabel = '', autoCamera = false, permissionPromise = null } = {}) => {
    if (!lead?.id) return
    photoModePermissionRef.current = autoCamera
      ? (permissionPromise || beginNativeCameraPermissionRequest())
      : null
    setPhotoModeLead(lead)
    setPhotoModeParcelId(parcelId || lead.parcelId || null)
    setPhotoModeAddress(addressLabel || '')
    setPhotoModeAutoCamera(autoCamera)
  }, [])

  const closePhotoMode = useCallback(() => {
    photoModePermissionRef.current = null
    setPhotoModeLead(null)
    setPhotoModeParcelId(null)
    setPhotoModeAddress('')
    setPhotoModeAutoCamera(false)
  }, [])

  const handlePhotoEntityUpdated = useCallback((entityRef, entity) => {
    if (!entity?.id) return
    if (entityRef.entityType === 'deal') {
      setPipelines((prev) => prev.map((p) => {
        if (p.id !== entityRef.pipelineId) return p
        return {
          ...p,
          deals: (p.deals || []).map((d) => {
            if (d.id !== entity.id) return d
            return mergeLeadDetail(d, entity)
          }),
        }
      }))
      return
    }
    setLeads((prev) => upsertLeadInLocalStore(prev, entity, mergeLeadDetailFromPhotoApi))
    setPhotoModeLead((prev) => (
      prev?.id === entity.id ? mergeLeadDetailFromPhotoApi(prev, entity) : prev
    ))
  }, [])

  const openPhotoModeForDraftParcel = useCallback((parcelData, { autoCamera = false, permissionPromise = null } = {}) => {
    if (!parcelData) return
    photoModePermissionRef.current = autoCamera
      ? (permissionPromise || beginNativeCameraPermissionRequest())
      : null
    const pid = resolveParcelId(parcelData) || parcelData.id || null
    // Quick Photo Mode can land on a point with no assessor parcel record — still
    // allow starting a lead as long as we have a usable address (manual entry or
    // reverse-geocoded fallback set on parcelData.address).
    const skip = pid ? getSkipTracedParcel(pid) : null
    const prefill = buildLeadPrefillFromParcel(parcelData, skip)
    if (!pid && !prefill.address) return
    setPhotoModeLead({ ...prefill, photos: [] })
    setPhotoModeParcelId(pid)
    setPhotoModeAddress(parcelData.address || popupData?.address || prefill.address || '')
    setPhotoModeAutoCamera(autoCamera)
  }, [popupData])

  const beginPhotoCapture = useCallback((opts = {}) => {
    if (!requireAuth()) return
    guardFeature('photos', () => {
      handleCloseParcelPopup()
      const { parcelData, lead, autoCamera = false, forceNewLead = false } = opts
      const permissionPromise = autoCamera ? beginNativeCameraPermissionRequest() : null
      // forceNewLead only disables GPS-proximity matching so a nearby wrong lead
      // is not reused. Parcel-ID matches must still win — duplicate leads per
      // parcel are not allowed, and photo mode should attach to the existing one.
      const leadLookupOptions = forceNewLead ? { matchCoords: false } : undefined
      if (lead?.id && !forceNewLead) {
        openPhotoModeForLead(lead, {
          parcelId: parcelData ? (resolveParcelId(parcelData) || parcelData.id) : lead.parcelId,
          addressLabel: parcelData?.address || popupData?.address || '',
          autoCamera,
          permissionPromise,
        })
        return
      }
      if (parcelData) {
        const existing = findLeadByParcelId(leads, parcelData, leadLookupOptions)
        if (existing) {
          openPhotoModeForLead(existing, {
            parcelId: resolveParcelId(parcelData) || parcelData.id,
            addressLabel: parcelData.address || popupData?.address || '',
            autoCamera,
            permissionPromise,
          })
          return
        }
        guardFeature('leads', () => openPhotoModeForDraftParcel(parcelData, { autoCamera, permissionPromise }))
        return
      }
      const parcelId = opts.parcelId || null
      if (parcelId) {
        const existing = findLeadByParcelId(leads, parcelId, leadLookupOptions)
        if (existing) {
          openPhotoModeForLead(existing, {
            parcelId,
            addressLabel: popupData?.address || '',
            autoCamera,
            permissionPromise,
          })
          return
        }
      }
      setPhotoPickerParcelId(parcelId)
      setPhotoPickerAddress(popupData?.address || '')
      setPhotoPickerOpen(true)
    })
  }, [requireAuth, guardFeature, leads, openPhotoModeForLead, openPhotoModeForDraftParcel, popupData, handleCloseParcelPopup])

  const handleParcelPhotos = useCallback(() => {
    if (!clickedParcelData) return
    beginPhotoCapture({ parcelData: clickedParcelData })
  }, [clickedParcelData, beginPhotoCapture])

  const beginQuickPhotoCapture = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('photos', () => setQuickPhotoModeOpen(true))
  }, [requireAuth, guardFeature])

  const handleQuickPhotoModeConfirm = useCallback(({ parcelData, lead, forceNewLead = false } = {}) => {
    setQuickPhotoModeOpen(false)
    if (lead?.id) {
      beginPhotoCapture({ lead, autoCamera: true })
      return
    }
    if (parcelData) {
      beginPhotoCapture({ parcelData, autoCamera: true, forceNewLead })
    }
  }, [beginPhotoCapture])

  const openReportsPanel = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('reports', () => nav.openReports())
  }, [requireAuth, guardFeature, nav])

  const handleCloseReportsEditor = useCallback(() => {
    const hadTransientReportsList = reportsEditorReturnToLead && isReportsListOpen
    nav.pop()
    if (hadTransientReportsList) {
      nav.pop()
    }
  }, [nav, reportsEditorReturnToLead, isReportsListOpen])

  const handleCloseReportsDetail = useCallback(() => {
    const hadTransientReportsList = reportsDetailReturnToLead && isReportsListOpen
    nav.pop()
    if (hadTransientReportsList) {
      nav.pop()
    }
  }, [nav, reportsDetailReturnToLead, isReportsListOpen])

  const handleCreatePhotoReport = useCallback((leadId) => {
    if (!leadId) return
    guardFeature('reports', () => {
      nav.openReportEditorFromLead({ mode: 'report', leadId, awaitingTemplate: true })
    })
  }, [guardFeature, nav])

  const handleOpenPhotoReport = useCallback((reportIdOrReport, maybeReport) => {
    const report =
      reportIdOrReport && typeof reportIdOrReport === 'object'
        ? reportIdOrReport
        : maybeReport && typeof maybeReport === 'object'
          ? maybeReport
          : null
    const reportId = report?.id || (typeof reportIdOrReport === 'string' ? reportIdOrReport : null)
    if (!reportId) return
    guardFeature('reports', () => {
      nav.openReportFromLead(reportId, report)
    })
  }, [guardFeature, nav])

  const handleOpenFormFillFromLead = useCallback((templateId, leadId) => {
    if (!templateId || !leadId) return
    guardFeature('forms', () => {
      nav.openFormFillFromLead(templateId, leadId)
    })
  }, [guardFeature, nav])

  const handleOpenFormEditFromLead = useCallback((templateId, leadId, opts) => {
    if (!templateId || !leadId) return
    guardFeature('forms', () => {
      nav.openFormEditFromLead(templateId, leadId, opts)
    })
  }, [guardFeature, nav])

  const handleOpenLeadForm = useCallback((item, lead) => {
    const templateId = item?.templateId
    const leadId = lead?.id
    if (!templateId || !leadId) return
    guardFeature('forms', () => {
      nav.openFormFillFromLead(templateId, leadId)
    })
  }, [guardFeature, nav])

  const handleCloseFormsSubView = useCallback(() => {
    nav.popFormsSubView()
  }, [nav])

  const handleCloseFormsSubViewFromLead = useCallback(() => {
    const editFrame = nav.state.navStack.find((f) => f.type === 'forms.edit')
    if (editFrame?.returnToFormPicker && editFrame?.templateId && editFrame?.leadId) {
      nav.pop()
      nav.openFormFillFromLead(editFrame.templateId, editFrame.leadId)
      return
    }
    nav.popFormsSubView()
  }, [nav])

  const handleLeadFormSent = useCallback((leadId) => {
    if (leadId) invalidateCachedLeadForms(leadId)
    setLeadFormsRefreshEpoch((n) => n + 1)
  }, [])

  const handleLeadReportSaved = useCallback((leadId, report) => {
    if (!leadId) return
    if (report && upsertCachedLeadReport(leadId, report)) {
      setLeadReportsRefreshEpoch((n) => n + 1)
      return
    }
    invalidateCachedLeadReports(leadId)
    setLeadReportsRefreshEpoch((n) => n + 1)
  }, [])

  const handleCloseQuoteEditor = useCallback((saved) => {
    const prefill = quotesEditorFrame?.prefill
    nav.pop()
    // Create-from-deal opens editor only (no detail frame) — close quotes panel too
    if (prefill?.dealId && saved?.dealId) {
      nav.pop()
    }
    if (saved?.dealId) {
      const dealId = saved.dealId
      const prev = getCachedDealQuotes(dealId) || []
      setCachedDealQuotes(
        dealId,
        [...prev.filter((q) => q.id !== saved.id), saved]
      )
      setQuotesRefreshEpoch((n) => n + 1)
    }
  }, [quotesEditorFrame, nav])

  const handleCloseQuoteDetail = useCallback(() => {
    nav.pop()
    if (quotesDetailReturnToDeal) {
      nav.pop()
      setQuotesRefreshEpoch((n) => n + 1)
    }
  }, [nav, quotesDetailReturnToDeal])

  const handleOpenQuoteFromDeal = useCallback((quote) => {
    if (!quote?.id) return
    guardFeature('quotes', () => nav.openQuoteDetailFromDeal(quote.id, quote))
  }, [nav, guardFeature])

  const handleCreateQuoteForDeal = useCallback(({ deal, pipeline, lead }) => {
    guardFeature('quotes', () => {
      const prefill = {
        title: `Quote — ${deal.title || (lead ? displayLeadName(lead) : deal.leadName) || 'Deal'}`,
        leadId: deal.leadId,
        dealId: deal.id,
        pipelineId: pipeline?.id || deal.pipelineId,
        lineItems: (deal.payments || []).length
          ? deal.payments.map((p, idx) => {
              const costRow = (deal.costs || [])[idx]
              const unitCost = costRow?.amount ?? 0
              const sell = p.amount ?? 0
              const markupPercent = unitCost > 0
                ? Math.round(((sell - unitCost) / unitCost) * 10000) / 100
                : 0
              return {
                name: p.name || 'Payment',
                quantity: 1,
                unitCost,
                markupPercent,
                unitPrice: sell,
                amount: sell,
                dealPaymentLineItemId: p.id,
                dealCostLineItemId: costRow?.id || null,
              }
            })
          : undefined,
      }
      nav.openQuoteEditorFromDeal(prefill)
    })
  }, [nav, guardFeature])

  const handleNotificationNavigate = useCallback((data) => {
    const featureId = featureIdForFeedNav(data)
    if (featureId && !canAccessFeature(featureId)) {
      showToast(TEAM_FEATURE_ACCESS_DENIED_MESSAGE, 'warning')
      return
    }
    const result = nav.navigateFromFeed(data, feedCtx)
    if (result?.toast) showToast(result.toast, 'warning')
    if (result?.pipelineId) setActivePipelineId(result.pipelineId)
    if (result?.listId) {
      setSelectedListIds((prev) => (prev.includes(result.listId) ? prev : [...prev, result.listId].slice(0, 20)))
    }
  }, [nav, feedCtx, canAccessFeature])

  useEffect(() => {
    if (!isNativeApp()) return undefined
    setNativePushActionHandler(handleNotificationNavigate)
    const onCustom = (ev) => {
      if (ev?.detail) handleNotificationNavigate(ev.detail)
    }
    window.addEventListener('knockscout:notification-click', onCustom)
    return () => {
      setNativePushActionHandler(null)
      window.removeEventListener('knockscout:notification-click', onCustom)
    }
  }, [handleNotificationNavigate])

  const handleActivityNavigate = useCallback((data) => {
    const featureId = featureIdForFeedNav(data)
    if (featureId && !canAccessFeature(featureId)) {
      showToast(TEAM_FEATURE_ACCESS_DENIED_MESSAGE, 'warning')
      return
    }
    const result = nav.navigateFromActivity(data, feedCtx)
    if (result?.toast) showToast(result.toast, 'warning')
    if (result?.pipelineId) setActivePipelineId(result.pipelineId)
    if (result?.pathId) handleCenterOnPath(result.pathId)
  }, [nav, feedCtx, canAccessFeature, handleCenterOnPath])

  const handlePanelBack = useCallback(() => {
    const stack = nav.state.navStack
    if (fromActivity) {
      const tasksTrailing = stack.length > 1 && stack[stack.length - 1]?.type === 'tasks'
      const coreLength = tasksTrailing ? stack.length - 1 : stack.length
      if (coreLength === 2 && stack[0]?.type === 'activity') {
        nav.returnToActivity()
        return
      }
      // Ignore spurious panel dismiss after activity-origin detail already returned to feed
      if (coreLength === 1 && stack[0]?.type === 'activity') return
    }
    nav.pop()
  }, [fromActivity, nav])

  const handleTasksPanelClose = useCallback(() => {
    nav.closeTasksPanel()
  }, [nav])

  const handleListPanelBack = useCallback(() => {
    const parcel = parcelPendingForList
    const detailsStillOpen = isParcelDetailsOpen
    clearListAddMode()
    handlePanelBack()
    if (parcel && !detailsStillOpen) {
      nav.openParcelDetails({
        type: 'parcelDetails',
        parcelId: parcel.id,
        source: parcelDetailsSource || 'map',
        parcelData: parcel,
      })
    }
  }, [parcelPendingForList, isParcelDetailsOpen, parcelDetailsSource, clearListAddMode, handlePanelBack, nav])

  const sharedAssetSyncEnabled = useMemo(() => {
    if (!currentUser?.uid) return false
    if (leadsDetailLeadId || photoModeLead?.id) return true
    return shouldEnableSharedAssetSync({
      teams,
      leads,
      pipelines,
      currentUserId: currentUser.uid,
    })
  }, [currentUser?.uid, teams, leads, pipelines, leadsDetailLeadId, photoModeLead?.id])

  useTeamDataSync({
    enabled: sharedAssetSyncEnabled,
    refreshPipelines,
    refreshLeads,
    hydrateSharedAssets: hydrateSharedLeadPhotos,
  })

  const notificationInbox = useNotificationInbox({
    isOpen: isActivityPanelOpen,
    isFeedActive: isActivityPanelFocused,
    topLayer: isActivityPanelTopLayer,
    panelDockSlot: panelDockSlot('activity', isActivityPanelFocused),
    onOpenChange: (open) => {
      if (open) guardFeature('activity', () => nav.setActivityOpen(true))
      else nav.closeActivity()
    },
    getToken,
    currentUser,
    teams,
    teamMembership,
    onNavigate: handleActivityNavigate,
  })

  useEffect(() => {
    if (!permissionsReady || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const notify = params.get('notify')
    if (!notify) return
    handleNotificationNavigate({
      type: notify,
      listId: params.get('listId') || undefined,
      pipelineId: params.get('pipelineId') || undefined,
      pathId: params.get('pathId') || undefined,
      teamId: params.get('teamId') || undefined,
      templateId: params.get('templateId') || undefined,
      leadId: params.get('leadId') || undefined,
      taskId: params.get('taskId') || undefined,
      submissionId: params.get('submissionId') || undefined,
      inviteId: params.get('inviteId') || undefined,
      pdfKey: params.get('pdfKey') || undefined,
    })
    params.delete('notify')
    ;['listId', 'pipelineId', 'pathId', 'teamId', 'templateId', 'leadId', 'taskId', 'submissionId', 'inviteId', 'pdfKey'].forEach((k) => params.delete(k))
    const qs = params.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`)
  }, [permissionsReady, handleNotificationNavigate])

  // External Lead/Deal share claim: /?share={token} → auth → claim → open item
  const shareClaimInFlightRef = useRef(false)
  const shareClaimLoginPromptedRef = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const token = resolvePendingShareClaimToken()
    if (!token) {
      shareClaimLoginPromptedRef.current = false
      return
    }
    if (authLoading) return
    if (!currentUser?.uid) {
      persistShareClaimToken(token)
      if (!shareClaimLoginPromptedRef.current) {
        shareClaimLoginPromptedRef.current = true
        nav.openLogin()
      }
      return
    }
    if (shareClaimInFlightRef.current) return
    shareClaimInFlightRef.current = true
    shareClaimLoginPromptedRef.current = false
    let cancelled = false
    ;(async () => {
      try {
        const result = await claimResourceShare(getToken, token)
        if (cancelled) return
        clearShareClaimToken()
        clearShareQueryFromUrl()
        if (result.resourceType === 'lead' && result.leadId) {
          await refreshLeads()
          if (cancelled) return
          nav.openLeadDetails(result.leadId)
          showToast(
            result.alreadyOwned || result.alreadyShared
              ? 'Opening shared lead'
              : 'Lead shared to your account',
            'success',
          )
        } else if (result.resourceType === 'deal' && result.dealId && result.pipelineId) {
          await refreshPipelines()
          if (cancelled) return
          setActivePipelineId(result.pipelineId)
          nav.openDealInPipes(result.pipelineId, result.dealId)
          showToast(
            result.alreadyOwned || result.reused
              ? 'Opening deal'
              : 'Deal copied to your account',
            'success',
          )
        } else {
          showToast('Share link could not be opened', 'error')
        }
      } catch (e) {
        if (cancelled) return
        clearShareClaimToken()
        clearShareQueryFromUrl()
        showToast(e.message || 'Failed to open share link', 'error')
      } finally {
        shareClaimInFlightRef.current = false
      }
    })()
    return () => { cancelled = true }
  }, [authLoading, currentUser?.uid, getToken, nav, refreshLeads, refreshPipelines])

  const openLeadsPanel = useCallback(() => {
    if (!requireAuth()) return
    guardFeature('leads', () => nav.openLeads())
  }, [requireAuth, guardFeature, nav])

  const openLeadDetails = useCallback((lead) => {
    if (!lead?.id) return
    guardFeature('leads', () => nav.openLeadDetails(lead.id))
    if (leadNeedsPhotoHydrate(lead)) {
      hydrateSharedLeadPhotos({ priorityLeadIds: [lead.id], limit: 1 })
    }
  }, [nav, guardFeature, hydrateSharedLeadPhotos])

  const openLeadDetailsFromMap = useCallback((leadId) => {
    const lead = leads.find((l) => l.id === leadId)
    if (!lead) return
    openLeadDetails(lead)
  }, [leads, openLeadDetails])

  const openSettingsPanel = useCallback(() => nav.openSettings(), [nav])
  const openLogin = useCallback(() => nav.openLogin(), [nav])

  // Handle export list as CSV and email to user
  const handleExportList = useCallback(async (listId) => {
    const list = lists.find(l => l.id === listId)
    if (!list) {
      showToast('List not found', 'error')
      return
    }

    if (!list.parcels || list.parcels.length === 0) {
      showToast('List is empty', 'warning')
      return
    }

    if (!currentUser?.email) {
      showToast('Please sign in to export lists', 'error')
      return
    }

    try {
      const csvContent = listToCsv(list)
      const token = getToken ? await getToken() : null
      const res = await fetch(resolveApiUrl('/api/export-list'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          listName: list.name,
          csvContent,
        })
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.message || data.error || `Export failed (${res.status})`)
      }

      showToast(data.message || 'Export sent to your account email', 'success')
    } catch (err) {
      console.error('Export list error:', err)
      showToast(err.message || 'Failed to export list', 'error')
    }
  }, [lists, currentUser, getToken])

  const resolveParcelDataForSkipTrace = useCallback((parcelId) => {
    for (const list of lists) {
      for (const parcel of list.parcels || []) {
        const pid = parcel?.id || parcel?.properties?.PROP_ID || parcel
        if (String(pid) === String(parcelId)) {
          return typeof parcel === 'object'
            ? { ...parcel, id: parcelId, properties: parcel.properties || parcel }
            : { id: parcelId, properties: { PROP_ID: parcelId } }
        }
      }
    }
    return null
  }, [lists])

  const syncSkipTraceToLeads = useCallback(async ({ parcelId, parcelData = null, skipTraceData }) => {
    if (!currentUser?.uid || !canAccessFeature('leads')) return null
    try {
      const outcome = await applySkipTraceContactsToLead({
        parcelId,
        parcelData,
        skipTraceData,
        leads,
        getToken,
      })
      if (outcome.lead) {
        setLeads((prev) => [...prev.filter((l) => l.id !== outcome.lead.id), outcome.lead])
        refreshLeads()
      }
      return outcome
    } catch (error) {
      console.warn('Skip trace lead sync failed', error)
      return null
    }
  }, [currentUser?.uid, canAccessFeature, leads, getToken, refreshLeads])

  // Handle skip tracing a single parcel (from popup or list)
  const handleSkipTraceParcel = useCallback(async (parcelData) => {
    if (!skipTracingAvailable) {
      return
    }
    if (!parcelData) {
      showToast('No parcel selected', 'error')
      return
    }

    // Wait for auth to finish loading before checking
    if (authLoading) {
      return
    }

    const parcelId = resolveParcelId(parcelData) || parcelData.id
    const previousFullAddress = getSkipTracedParcel(parcelData)?.address || ''

    const { payload: requestParcel, error: addressError } = buildSkipTraceRequest(parcelData, {
      previousFullAddress
    })
    if (addressError) {
      showToast(addressError, 'error', 5000)
      return
    }

    // Check if already in progress
    if (skipTracingInProgress.has(parcelId)) {
      showToast('Contact lookup already in progress for this parcel', 'info')
      return
    }

    // Re-running on an already-traced parcel is allowed; we merge new results
    // into the existing record so user-added contacts and user-set flags
    // (primary, verified, callerId edits) are preserved.
    const isRefresh = isParcelSkipTraced(parcelId)

    try {
      // Mark as in progress
      setSkipTracingInProgress(prev => new Set(prev).add(parcelId))

      showToast(isRefresh ? 'Refreshing contact info…' : 'Looking up contacts…', 'info', 2000)

      const result = await skipTraceParcels([requestParcel], getToken)
      
      if (!result.jobId) {
        throw new Error('No job ID returned')
      }

      // For synchronous jobs (jobId === 'sync'), results are returned immediately
      let results = []
      if (result.jobId === 'sync' && result.async === false && result.results) {
        // Results are already in the response, no need to poll
        results = result.results || []
      } else {
        // Asynchronous job - poll for results
        showToast('Looking up contacts…', 'info', 5000)
        
        // Poll for results (with timeout)
        // Use longer timeout on mobile to account for slower networks and background throttling
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
        const maxRetries = isMobile ? 60 : 30 // Double retries on mobile
        const interval = isMobile ? 6000 : 5000 // Slightly longer interval on mobile
        
        results = await pollSkipTraceJobUntilComplete(result.jobId, maxRetries, interval)
      }
      
      if (results.length === 0) {
        console.warn('Contact lookup returned no results for this parcel.')
        showToast('No contact information was found for this parcel.', 'warning')
        return
      }

      const contactInfo = results[0]

      // Surface per-parcel errors from the provider (e.g. 403 Forbidden, network
      // errors) instead of silently saving an empty record and showing "Success!".
      if (contactInfo.error) {
        console.error('Contact lookup provider error:', contactInfo.error)
        showToast(`Contact lookup failed: ${contactInfo.error}`, 'error', 8000)
        return
      }

      // If the provider responded OK but found no contacts, say so explicitly.
      const hasAnyContact = (contactInfo.phoneNumbers?.length || 0) > 0 ||
                            (contactInfo.emails?.length || 0) > 0 ||
                            (contactInfo.phoneDetails?.length || 0) > 0 ||
                            (contactInfo.emailDetails?.length || 0) > 0 ||
                            contactInfo.phone ||
                            contactInfo.email
      if (!hasAnyContact) {
        const warnings = Array.isArray(contactInfo.warnings) ? contactInfo.warnings : []
        const hasInvalidAddress = warnings.some((w) => /invalid address/i.test(w))
        const hasMissingInput = warnings.some((w) => /missing input/i.test(w))
        let message
        if (hasInvalidAddress) {
          message = 'Trestle could not validate this mailing address. Double-check the street number, street name, city, state, and zip for this parcel.'
        } else if (hasMissingInput) {
          message = 'Contact lookup needs a full mailing address (street, city, state, zip).'
        } else {
          const warn = warnings.length ? ` (${warnings.join(', ')})` : ''
          message = `No contact info found for this parcel${warn}.`
        }
        console.warn(
          `[skipTrace] no contacts returned. warnings=[${warnings.join(' | ')}] | request sent: street="${requestParcel.street}" city="${requestParcel.city}" state="${requestParcel.state}" zip="${requestParcel.zip}" | address="${requestParcel.address}" | trestle.address="${contactInfo.address || ''}"`
        )
        console.warn('[skipTrace] parcel props keys:', Object.keys(parcelData?.properties || {}))
        console.warn('[skipTrace] full contactInfo:', JSON.stringify(contactInfo, null, 2))
        showToast(message, 'warning', 7000)
        return
      }
      
      
      // Ensure phoneNumbers is an array
      const phoneNumbers = Array.isArray(contactInfo.phoneNumbers) 
        ? contactInfo.phoneNumbers 
        : (contactInfo.phone ? [contactInfo.phone] : [])
      
      // Ensure emails is an array
      const emails = Array.isArray(contactInfo.emails)
        ? contactInfo.emails
        : (contactInfo.email ? [contactInfo.email] : [])
      
      // Save to global list — preserve phoneDetails/emailDetails (with per-contact
      // callerId from Trestle) when the API returns them.
      const dataToSave = {
        phone: contactInfo.phone || phoneNumbers[0] || null,
        email: contactInfo.email || emails[0] || null,
        phoneNumbers: phoneNumbers,
        emails: emails,
        phoneDetails: contactInfo.phoneDetails,
        emailDetails: contactInfo.emailDetails,
        address: contactInfo.address || null,
        skipTracedAt: new Date().toISOString()
      }
      
      
      saveSkipTracedParcel(parcelId, dataToSave, { merge: isRefresh })
      scheduleUserDataSync(getToken)

      // Verify it was saved
      const saved = getSkipTracedParcel(parcelId)

      // Add to skip traced list
      addParcelToSkipTracedList(parcelData)
      scheduleUserDataSync(getToken)

      const leadOutcome = await syncSkipTraceToLeads({
        parcelId,
        parcelData,
        skipTraceData: saved,
      })

      let successMessage = isRefresh ? 'Contact info refreshed' : 'Contacts found'
      if (leadOutcome?.action === 'created') {
        successMessage = 'Contacts found — lead created'
      } else if (leadOutcome?.action === 'updated') {
        successMessage = 'Contacts added to lead'
      }
      showToast(successMessage, 'success')
      
      // Update clicked parcel data if it's the current parcel (for both map popup and list)
      if (clickedParcelData && clickedParcelData.id === parcelId) {
        nav.patchTopOverlay({
          parcelData: {
            ...clickedParcelData,
            skipTraced: getSkipTracedParcel(parcelId),
          },
        })
      }
      
      if (clickedParcelId === parcelId && clickedParcelData && !isParcelDetailsOpen) {
        openParcelPopup({ ...clickedParcelData, id: parcelId })
      }
    } catch (error) {
      console.error('Contact lookup error:', error)
      showToast(`Contact lookup failed: ${error.message}`, 'error')
    } finally {
      setSkipTracingInProgress(prev => {
        const next = new Set(prev)
        next.delete(parcelId)
        return next
      })
    }
  }, [clickedParcelData, clickedParcelId, skipTracingInProgress, lists, isParcelALeadCheck, openParcelPopup, isParcelDetailsOpen, nav, authLoading, currentUser, getToken, syncSkipTraceToLeads, skipTracingAvailable])

  // After offline outbox flushes, refresh server-backed collections so temp IDs
  // are replaced with real ones.
  useEffect(() => {
    return subscribeOutboxReplay((event) => {
      if (event?.type !== 'sync-complete' && event?.type !== 'flushed') return
      if (!currentUser) return
      refreshPaths().catch(() => {})
      refreshLists().catch(() => {})
      refreshLeads().catch(() => {})
    })
  }, [currentUser, refreshPaths, refreshLists, refreshLeads])

  const desktopActiveId = isListPanelOpen ? 'lists'
    : isLeadsPanelOpen ? 'leads'
    : (isDealsPanelOpen || isDealPipelineOpen) ? 'deals'
    : isTasksPanelOpen ? 'tasks'
    : isSchedulePanelOpen ? 'schedule'
    : isQuotesPanelOpen ? 'quotes'
    : isFormsPanelOpen ? 'forms'
    : isReportsPanelOpen ? 'reports'
    : isPathsPanelOpen ? 'paths'
    : isOutreachPanelOpen ? 'outreach'
    : isActivityPanelOpen ? 'activity'
    : isSettingsPanelOpen ? 'settings'
    : desktopShell.page

  const handleDesktopNavigate = useCallback((id) => {
    if (id === 'home') {
      desktopShell.setPage('home')
      nav.resetToMapFullState()
      return
    }
    if (id === 'map') {
      desktopShell.setPage('map')
      nav.resetToMap()
      return
    }
    if (id === 'login') {
      nav.openLogin()
      return
    }
    if (id === 'team') {
      nav.openTeams()
      return
    }
    const openers = {
      lists: openListPanel,
      leads: openLeadsPanel,
      deals: openDealsPanel,
      tasks: openTasks,
      schedule: openSchedule,
      quotes: openQuotesPanel,
      forms: openFormsPanel,
      reports: openReportsPanel,
      paths: openPathsPanel,
      outreach: handleOpenOutreach,
      activity: () => guardFeature('activity', () => nav.toggleActivityFromActionBar()),
      settings: openSettingsPanel,
    }
    openers[id]?.()
  }, [
    desktopShell,
    nav,
    openListPanel,
    openLeadsPanel,
    openDealsPanel,
    openTasks,
    openSchedule,
    openQuotesPanel,
    openFormsPanel,
    openReportsPanel,
    openPathsPanel,
    handleOpenOutreach,
    guardFeature,
    openSettingsPanel,
  ])

  return (
    <OfflineStatusProvider getToken={getToken}>
    <UserDataSyncProvider getToken={getToken}>
    <PhotoUploadProvider getToken={getToken} onEntityUpdated={handlePhotoEntityUpdated}>
    <AppLoadingScreen
      active={showAppLoading}
      hold={!bootAppReady}
      message={appLoadingMessage}
      onVisibleChange={setBootSplashVisible}
    />
    <OfflineBanner />
    <div style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', minHeight: 'var(--vw-height, 100vh)' }}>
      {desktopShell.enabled ? (
        <DesktopShell
          nav={homeModel.nav}
          activeId={desktopActiveId}
          onNavigate={handleDesktopNavigate}
        />
      ) : null}
      {showHome ? (
        <DesktopHome model={homeModel} onAction={handleDesktopNavigate} />
      ) : null}
      {shouldShowLocationOnboarding({
        currentUser,
        permissionsReady,
        bootSplashVisible,
        desktopHome: showHome,
        locationGranted,
      }) && (
        <PermissionPrompt onComplete={({ orientationGranted, locationState, position }) => {
          if (position) {
            setCurrentUserLocation({
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              accuracy: position.coords.accuracy,
            })
          }
          syncLocationAccessAttained(locationState)
          setLocationPermission(locationState)
          if (orientationGranted) confirmOrientationGranted()
          setPermissionsReady(true)
          if (orientationGranted && getSettings().compassDefault) {
            setIsCompassActive(true)
          } else if (!orientationGranted) {
            setIsCompassActive(false)
          }
        }} />
      )}
      {shouldShowNotificationOnboarding({
        currentUser,
        permissionsReady,
        notificationsReady,
        bootSplashVisible,
      }) && (
        <NotificationPrompt
          getToken={getToken}
          onComplete={() => setNotificationsReady(true)}
        />
      )}
      {shouldShowWelcomeTour({
        currentUser,
        permissionsReady,
        notificationsReady,
        tourCompleted: settings.tourCompleted,
        bootSplashVisible,
      }) && (
        <WelcomeTour
          onComplete={() => handleSettingsChange({ tourCompleted: true })}
          onStepChange={handleTourStepChange}
          setShowMenu={nav.setShowMenu}
          setSettingsOpen={setTourSettingsOpen}
          canAccessFeature={canAccessFeature}
          showMenu={showMenu}
        />
      )}
      {showMap && basemapStatus === 'error' && (
        <BasemapErrorBanner onRetry={retryBasemap} />
      )}
      {/* Map layer - explicitly at z-index 0 so dialogs/panels appear above */}
      <div
        className="desktop-map-stage"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: desktopShell.enabled ? 'var(--desktop-nav-width)' : 0,
          zIndex: 0,
          visibility: showMap ? 'visible' : 'hidden',
        }}
      >
        {showMap && basemapStatus === 'ready' && basemapStyle ? (
        <MapGL
          initialViewState={mapInitialViewState}
          maxTileCacheSize={80}
          onMove={(evt) => {
            viewStateRef.current = evt.viewState
          }}
          onDragStart={() => {
            if (!programmaticMoveRef.current) setIsFollowing(false)
          }}
          onZoomStart={() => {
            if (!programmaticMoveRef.current) setIsFollowing(false)
          }}
          onError={(e) => {
            // Sparse LandRecords zooms return 410 on purpose so MapLibre keeps parent
            // tiles; transient origin 403/5xx become 410/503 (no-store). Providing
            // onError prevents react-map-gl from console.error'ing each miss.
            const err = e?.error
            if (!err) return
            const status = err.status
            const url = String(err.url || err.message || '')
            if ((status === 410 || status === 503) && url.includes('/api/tiles')) return
            console.error(err)
          }}
          onLoad={(evt) => {
            const map = evt.target
            mapInstanceRef.current = map
            mapRef.current = map
            setMapReady(true)
            // iOS black-translucent: canvas can mount against a short box; remeasure
            // after layout so tiles fill under the floating action bar.
            mapResizeRafRef.current = requestAnimationFrame(() => {
              mapResizeRafRef.current = 0
              if (mapInstanceRef.current !== map) return
              try { map.resize() } catch { /* map removed during Home/Map switch */ }
              mapResizeTimerRef.current = window.setTimeout(() => {
                mapResizeTimerRef.current = 0
                if (mapInstanceRef.current !== map) return
                try { map.resize() } catch { /* map removed during Home/Map switch */ }
              }, 150)
            })
            const loc = getUserLocation()
            if (loc && !initialSetDoneRef.current) {
              initialSetDoneRef.current = true
              const initZoom = 17
              map.jumpTo({
                center: [loc.lng, loc.lat],
                zoom: initZoom,
                pitch: 0,
              })
              map.fire('moveend')
            }
          }}
          style={{ width: '100%', height: '100%', minHeight: 'var(--vw-height, 100vh)' }}
          mapStyle={basemapStyle}
          minZoom={1}
          maxZoom={20.5}
          maxPitch={0}
          attributionControl={false}
          dragRotate={true}
          touchZoomRotate={true}
          pitchWithRotate={false}
          touchPitch={false}
        >
          <CompassOrientation
            isActive={isCompassActive}
            mapRef={mapInstanceRef}
            getHeading={getHeading}
            subscribeHeading={subscribeHeading}
          />
          <StateBoundaryLayer />
          <PMTilesParcelLayer 
            mapRef={mapInstanceRef}
            mapReady={mapReady}
            onParcelClick={handleParcelClick}
            clickedParcelId={
              selectedHailEvent
                ? (hailStormParcel?.id ?? hailDataParcel?.id ?? clickedParcelId)
                : (clickedParcelId ?? mapHighlightedParcelId)
            }
            selectedParcels={selectedParcels}
            isMultiSelectActive={isMultiSelectActive}
            selectedListIds={selectedListIds}
            lists={lists}
            leadParcelColors={leadParcelColors}
            leads={leads}
            leadStatuses={leadStatuses}
            dealCountByLead={dealCountByLead}
            occupancyByLrid={occupancyByLrid}
            boundaryColor={settings.parcelBoundaryColor}
            boundaryOpacity={settings.parcelBoundaryOpacity}
            onLayerReady={(layerFunctions) => {
              parcelLayerRef.current = layerFunctions
            }}
          />
          <LeadMapLayer
            mapRef={mapInstanceRef}
            mapReady={mapReady}
            leads={leads}
            leadStatuses={leadStatuses}
            dealCountByLead={dealCountByLead}
            onLeadClick={openLeadDetailsFromMap}
            visible={!selectedHailEvent}
          />
          <PathTracker
            ref={pathTrackerRef}
            mapRef={mapInstanceRef}
            isTracking={isPathTrackingActive}
            savedPathsToShow={paths.filter(p => visiblePathIds.includes(p.id))}
            pathColorMap={pathColorMap}
            smoothingLevel={settings.pathSmoothing}
          />
          {isTeamAdminViewer ? <TeamLivePathsLayer sessions={teamLiveSessions} /> : null}
          <LocationMarker />
          <HailStormBasemapDim active={!!selectedHailEvent} />
          {selectedHailEvent ? (
            <HailStormOverlay tileUrl={hailStormTimeline.tileUrl} />
          ) : null}
          {selectedHailEvent && hailParcelCoords ? (
            <HailStormMapMarkers
              parcel={hailParcelCoords}
              event={selectedHailEvent}
              address={
                hailStormParcel?.address
                ?? hailStormParcel?.properties?.SITUS_ADDR
                ?? hailDataParcel?.address
                ?? hailDataParcel?.properties?.SITUS_ADDR
              }
            />
          ) : null}
        </MapGL>
        ) : null}
        <HailStormDismissPill
          event={selectedHailEvent}
          timeline={hailStormTimeline}
          onDismiss={handleDismissHailEvent}
        />
      </div>

      {showMap ? (
      <ParcelPopupV1
        popupData={popupData}
        clickedParcelData={clickedParcelData}
        mapRef={mapInstanceRef}
        onClose={handleCloseParcelPopup}
        onOpenDetails={() => handleOpenParcelDetails()}
        onAddToList={() => beginAddParcelToList(clickedParcelData)}
        onConvertToLead={() => { if (clickedParcelData) handleConvertToLead(clickedParcelData) }}
        onOpenPhotos={handleParcelPhotos}
        isLead={popupData ? isParcelALeadCheck(clickedParcelData || popupData) : false}
      />
      ) : null}

      {showMap && isTeamAdminViewer && teamLiveSessions.length > 0 ? (
        <button
          type="button"
          className="team-live-paths-chip"
          onClick={fitMapToTeamLivePaths}
          title="Show all teammates currently recording a path"
        >
          {teamLiveSessions.length} live
        </button>
      ) : null}

      {showMap ? (
      <MapControls
        searchSlot={(
          <AddressSearch
            inActionBar
            faded={mapOfficeOpen}
            onLocationFound={(location) => {
              showToast(`Navigated to: ${location.address}`, 'success')
              setTimeout(() => {
                if (parcelLayerRef.current && parcelLayerRef.current.findParcelAtLocation) {
                  parcelLayerRef.current.findParcelAtLocation(location.lat, location.lng)
                } else {
                  setTimeout(() => {
                    parcelLayerRef.current?.findParcelAtLocation?.(location.lat, location.lng)
                  }, 2000)
                }
              }, 1500)
            }}
            mapInstanceRef={mapInstanceRef}
            onCloseParcelPopup={handleCloseParcelPopup}
            currentUser={currentUser}
            leads={leads}
            pipelines={pipelines}
            getToken={getToken}
            onOpenLead={(lead) => {
              if (!lead?.id) return
              openLeadDetails(lead)
            }}
            onOpenDeal={(deal) => {
              if (!deal?.id) return
              const pipelineId = deal.__pipelineId || deal.pipelineId || null
              guardFeature('deals', () => nav.openDealDetailFromTasks(deal.id, pipelineId))
            }}
            onOpenTask={(task) => {
              if (!task) return
              if (task.dealId) {
                const { pipeline } = findDealInPipelines(pipelines, task.dealId)
                handleOpenTaskInDealPipeline({
                  pipelineId: pipeline?.id || task.pipelineId || null,
                  dealId: task.dealId,
                  mode: 'api',
                })
                return
              }
              if (task.leadId) {
                const lead = leads.find((l) => l.id === task.leadId)
                if (lead) openLeadDetails(lead)
              }
            }}
            onOpenQuote={(quote) => {
              if (!quote?.id) return
              handleOpenQuoteFromDeal(quote)
            }}
            onOpenReport={(report) => {
              if (!report?.id) return
              handleOpenPhotoReport(report)
            }}
          />
        )}
        onRecenter={handleRecenter}
        locationPermission={locationPermission}
        onToggleCompass={handleToggleCompass}
        isCompassActive={isCompassActive}
        onCloseParcelPopup={handleCloseParcelPopup}
        onQuickPhotoMode={beginQuickPhotoCapture}
        faded={mapOfficeOpen}
        onToggleMultiSelect={handleToggleMultiSelect}
        isMultiSelectActive={isMultiSelectActive}
        multiSelectParcelCount={selectedParcels.size}
        onCancelMultiSelect={() => {
          setIsMultiSelectActive(false)
          setSelectedParcels(new Set())
          setSelectedParcelsData(new Map())
          nav.clearMapOverlays()
        }}
        onOpenListPanel={openListPanel}
        onTogglePathTracking={() => {
          if (authLoading) return
          if (!currentUser || !currentUser.uid) {
            nav.openLogin()
            return
          }
          handleTogglePathTracking()
        }}
        isPathTrackingActive={isPathTrackingActive}
        pathGpsWaiting={pathGpsWaiting}
        currentUser={currentUser}
      />
      ) : null}

      {!hideMapOffice && (
        <MapOffice
          open={mapOfficeOpen}
          onOpenChange={setMapOfficeOpen}
          activeId={
            isDealPipelineOpen ? 'pipes'
            : isTasksPanelOpen ? 'tasks'
            : isSchedulePanelOpen ? 'schedule'
            : isLeadsPanelOpen || (leadsDetailLeadId && (reportsDetailReturnToLead || reportsEditorReturnToLead)) ? 'leads'
            : isDealsPanelOpen ? 'deals'
            : isQuotesPanelOpen ? 'quotes'
            : isFormsPanelOpen ? 'forms'
            : isReportsPanelOpen ? 'reports'
            : isListPanelOpen ? 'lists'
            : isActivityPanelOpen ? 'activity'
            : isPathsPanelOpen ? 'paths'
            : isOutreachPanelOpen ? 'outreach'
            : isSettingsPanelOpen ? 'settings'
            : null
          }
          onOpenLeads={openLeadsPanel}
          onOpenTasks={openTasks}
          onOpenSchedule={openSchedule}
          onOpenActivity={() => guardFeature('activity', () => nav.toggleActivityFromActionBar())}
          onOpenDeals={openDealsPanel}
          onOpenQuotes={openQuotesPanel}
          onOpenForms={openFormsPanel}
          onOpenReports={openReportsPanel}
          onOpenListPanel={openListPanel}
          onOpenPathsPanel={openPathsPanel}
          onOpenOutreach={handleOpenOutreach}
          onOpenSettings={openSettingsPanel}
          onLogin={openLogin}
          currentUser={currentUser}
          activityUnreadCount={notificationInbox.unreadCount}
          selectedListIds={selectedListIds}
          isPathTrackingActive={isPathTrackingActive}
        />
      )}

      <ListPanel
        currentUser={currentUser}
        isOpen={isListPanelOpen && !isParcelListPanelOpen}
        panelDockSlot={panelDockSlot('lists', isListPanelOpen && !isParcelListPanelOpen)}
        onClose={handleListPanelBack}
        onBack={handleListPanelBack}
        selectedListIds={selectedListIds}
        onToggleListHighlight={(listId) => {
          setSelectedListIds(prev => {
            if (prev.includes(listId)) return prev.filter(id => id !== listId)
            if (prev.length >= 20) return prev
            return [...prev, listId]
          })
        }}
        onAddParcelsToList={showListSelector && parcelPendingForList
          ? handleAddSingleParcelToList
          : handleAddParcelsToList}
        selectedParcelsCount={showListSelector && parcelPendingForList ? 1 : selectedParcels.size}
        lists={lists}
        onListsChange={refreshLists}
        onListPatch={patchList}
        onDeleteList={handleDeleteList}
        onRenameList={handleRenameList}
        onShareList={handleShareList}
        onShareListWithTeams={handleShareListWithTeams}
        teams={teams}
        teamMembership={teamMembership}
        onValidateShareEmail={(email) => validateShareEmail(getToken, email)}
        onViewListContents={(listId) => nav.viewListContents(listId)}
        onExportList={handleExportList}
        isAddingSingleParcel={showListSelector && !!parcelPendingForList}
        parcelBoundaryColor={settings.parcelBoundaryColor}
        getToken={getToken}
        tagRegistry={tagRegistry}
        onRefreshTags={(tag) => upsertRegistryTag('lists', tag)}
        onOpenSkipTraced={skipTracingAvailable ? () => nav.openSkipTraced() : undefined}
      />

      <ParcelListPanel
        isOpen={isParcelListPanelOpen}
        panelDockSlot={panelDockSlot('lists', isParcelListPanelOpen)}
        onClose={handlePanelBack}
        selectedListId={viewingListId}
        lists={lists}
        onCenterParcel={handleGoToParcelOnMap}
        onBack={handlePanelBack}
        onRemoveParcel={handleRemoveParcelFromList}
        onOpenParcelDetails={handleOpenParcelDetails}
        onPhoneClick={handlePhoneClick}
        onSkipTraceParcel={skipTracingAvailable ? handleSkipTraceParcel : undefined}
        onConvertToLead={handleConvertToLead}
        isParcelALead={isParcelALeadCheck}
        onExportList={handleExportList}
        skipTracingInProgress={skipTracingInProgress}
      />

      {createPortal(
        <ParcelDetails
          isOpen={isParcelDetailsOpen}
          obscuredByPanel={(isListPanelOpen || showListSelector) && !!parcelPendingForList}
          suspendClose={isHailDataOpen || hailOpening || (!!parcelPendingForList && showListSelector)}
          onClose={handleParcelDetailsClose}
          parcelData={clickedParcelData}
          onEmailClick={handleEmailClick}
          onPhoneClick={handlePhoneClick}
          lists={lists}
          enableAutoClose={false}
          popupData={clickedParcelData ? {
            ...(popupData || {}),
            parcelId: clickedParcelData.id,
            isSkipTracing: skipTracingInProgress.has(resolveParcelId(clickedParcelData) || clickedParcelData.id),
            hasSkipTraced: isParcelSkipTraced(clickedParcelData),
          } : popupData}
          isLead={clickedParcelData ? isParcelALeadCheck(clickedParcelData) : false}
          onSkipTrace={skipTracingAvailable
            ? () => { if (clickedParcelData) handleSkipTraceParcel(clickedParcelData) }
            : undefined}
          onAddToList={() => beginAddParcelToList(clickedParcelData)}
          onConvertToLead={() => { if (clickedParcelData) handleConvertToLead(clickedParcelData) }}
          onViewLead={() => { if (clickedParcelData) handleViewLeadFromParcel(clickedParcelData) }}
          onOpenPhotos={handleParcelPhotos}
          onHailData={() => {
            if (!clickedParcelData) return
            setSelectedHailEvent(null)
            setHailOpening(true)
            suppressParcelDetailsDataClearRef.current = true
            nav.openHailOverlay({ type: 'hail', parcelId: clickedParcelData.id, parcelData: clickedParcelData })
          }}
          /* roof inspector — restore later
          onRoofInspector={() => {
            if (!clickedParcelData) return
            setRoofInspectorParcel(clickedParcelData)
            suppressParcelDetailsDataClearRef.current = true
            returnToParcelDetailsAfterRoofRef.current = true
            setIsParcelDetailsOpen(false)
            setIsRoofInspectorOpen(true)
          }}
          */
        />,
        getModalPortalContainer() || document.body
      )}

      {skipTracingAvailable && (
        <SkipTracedListPanel
          isOpen={isSkipTracedListPanelOpen}
          onClose={() => nav.pop()}
          onOpenParcelDetails={handleOpenParcelDetails}
        />
      )}

      {dealPipelineMounted && dealPipelineReady && (
      <Suspense fallback={null}>
      <DealPipeline
        isOpen={isDealPipelineOpen}
        panelDockSlot={panelDockSlot('pipes', isDealPipelineOpen && !pipesPromotedDealId)}
        promotedDealPanelDockSlot={panelDockSlot('deals', !!pipesPromotedDealId)}
        onClose={handlePanelBack}
        onBack={handlePanelBack}
        pipelines={pipelines}
        activePipelineId={activePipelineId}
        promotedDealId={pipesPromotedDealId}
        promotedDealPipelineId={pipesPromotedDealId ? dealsDetailPipelineId : null}
        pipesLeadOverlayId={pipesLeadOverlayId}
        onOpenDeal={(dealId) => nav.pushPipesDeal(dealId)}
        onOpenLeadOverlay={(leadId) => nav.pushPipesLead(leadId)}
        onCloseDeal={() => nav.popDealsDetail()}
        onCloseLeadOverlay={() => nav.popIfTop('pipes.lead')}
        addTaskRequestKey={dealPipelineAddTaskKey}
        addTaskRequestParcelId={dealPipelineAddTaskParcelId}
        onAddTaskRequestHandled={handleDealPipelineAddTaskHandled}
        onPipelinesChange={refreshPipelines}
        onActivePipelineChange={setActivePipelineId}
        onSharePipeline={handleSharePipeline}
        onSharePipelineWithTeams={handleSharePipelineWithTeams}
        onDeletePipeline={handleDeletePipeline}
        teams={teams}
        teamMembership={teamMembership}
        onValidateShareEmail={(email) => validatePipelineShareEmail(getToken, email)}
        currentUser={currentUser}
        getToken={getToken}
        leads={leads}
        deals={activePipelineDeals}
        onDealsChange={pipelines.length > 0 ? async (newDeals) => {
          if (!activePipelineId) throw new Error('No active pipeline')
          const pipe = pipelines.find((p) => p.id === activePipelineId)
          if (!pipe || !canAddDealsToPipeline(currentUser, pipe, teams)) {
            showToast('You cannot update deals on this pipeline', 'error')
            throw new Error('You cannot update deals on this pipeline')
          }
          try {
            await updatePipeline(getToken, activePipelineId, { deals: newDeals })
            refreshPipelinesGenerationRef.current += 1
            setPipelines((prev) => prev.map((p) => (p.id === activePipelineId
              ? { ...p, deals: newDeals }
              : p)))
          } catch (e) {
            showToast(e.message || 'Failed to update', 'error')
            throw e
          }
        } : setDealPipelineDeals}
        onOpenCreateDeal={(prefill) => openCreateDealDialog({ pipelineId: activePipelineId, ...prefill })}
        onColumnsChange={pipelines.length > 0 && activePipelineId ? async (cols) => {
          try {
            await updatePipeline(getToken, activePipelineId, { columns: cols })
            await refreshPipelines()
          } catch (e) { showToast(e.message || 'Failed to update', 'error') }
        } : undefined}
        onTitleChange={pipelines.length > 0 && activePipelineId ? async (title) => {
          try {
            await updatePipeline(getToken, activePipelineId, { title })
            await refreshPipelines()
          } catch (e) { showToast(e.message || 'Failed to update', 'error') }
        } : undefined}
        onOpenParcelDetails={handleOpenParcelDetails}
        onEmailClick={handleEmailClick}
        onPhoneClick={handlePhoneClick}
        onTextClick={handleTextClick}
        onSkipTraceParcel={skipTracingAvailable ? handleSkipTraceParcel : undefined}
        skipTracingInProgress={skipTracingInProgress}
        onOpenScheduleAtDate={(ts) => openScheduleAtDate(ts)}
        onGoToParcelOnMap={handleGoToParcelOnMap}
        onRequestRemoveDeal={handleRemoveDeal}
        onRequestMoveDeal={handleRequestMoveDeal}
        onLeadsChange={applyLocalLeadList}
        onRefreshLeads={refreshLeads}
        onCreateQuoteForDeal={handleCreateQuoteForDeal}
        onOpenQuoteFromDeal={handleOpenQuoteFromDeal}
        quotesRefreshKey={quotesRefreshEpoch}
        canSeeDealAmounts={showDealAmounts}
        canAccessPhotos={canAccessFeature('photos')}
        onEditLead={handleEditLead}
        onLeadDeleted={handleLeadDeleted}
        editLeadId={editLead?.id ?? null}
        onCreateLead={openCreateLeadForPicker}
        leadContactActionOpen={isLeadContactActionOpen}
        tagRegistry={tagRegistry}
        onRefreshTags={(tag) => upsertRegistryTag('deals', tag)}
        leadStatuses={leadStatuses}
        dealStatuses={dealStatuses}
        leadCustomFields={leadCustomFields}
        dealCustomFields={dealCustomFields}
      />
      </Suspense>
      )}

      {schedulePanelMounted && schedulePanelReady && (
      <Suspense fallback={null}>
      <SchedulePanel
        isOpen={isSchedulePanelOpen}
        panelDockSlot={panelDockSlot('schedule', isSchedulePanelOpen)}
        stacked={scheduleStacked}
        onClose={closeSchedulePanel}
        onBack={handlePanelBack}
        hasScheduleOpener={hasScheduleOpener}
        initialDate={scheduleInitialDate}
        onInitialDateConsumed={() => nav.consumeScheduleInitialDate()}
        obscuredByLeadDetail={isSchedulePanelOpen && isLeadsDetailStandalone && !!leadsDetailLeadId}
        onOpenScheduleLead={(leadId) => {
          guardFeature('leads', () => nav.openLeadDetailFromSchedule(leadId))
        }}
        onOpenDeal={(dealId, pipelineId) => {
          guardFeature('deals', () => nav.openDealDetailFromSchedule(dealId, pipelineId))
        }}
        leads={leads}
        pipelines={pipelines}
        activePipelineId={activePipelineId}
        deals={activePipelineDeals}
        onLeadsChange={() => refreshLeads()}
        onDealsChange={() => refreshPipelines()}
        onOpenParcelDetails={handleOpenParcelDetails}
        onEmailClick={handleEmailClick}
        onPhoneClick={handlePhoneClick}
        onTextClick={handleTextClick}
        onSkipTraceParcel={skipTracingAvailable ? handleSkipTraceParcel : undefined}
        skipTracingInProgress={skipTracingInProgress}
        onGoToParcelOnMap={handleGoToParcelOnMap}
        getToken={getToken}
        currentUser={currentUser}
        onPipelinesChange={refreshPipelines}
        teams={teams}
        teamMembership={teamMembership}
        onEditLead={handleEditLead}
        onCreateLead={openCreateLeadForPicker}
      />
      </Suspense>
      )}

      {tasksPanelMounted && tasksPanelReady && (
      <Suspense fallback={null}>
      <TasksPanel
        isOpen={isTasksPanelOpen}
        topLayer={isTasksPanelTopLayer}
        panelDockSlot={panelDockSlot('tasks', isTasksPanelOpen)}
        instantDismiss={false}
        onClose={handleTasksPanelClose}
        onBack={handleTasksPanelClose}
        pipelines={pipelines}
        activePipelineId={activePipelineId}
        leads={leads}
        deals={activePipelineDeals}
        onLeadsChange={() => refreshLeads()}
        onDealsChange={() => refreshPipelines()}
        onOpenTaskInDealPipeline={handleOpenTaskInDealPipeline}
        onOpenDeal={(dealId, pipelineId) => {
          guardFeature('deals', () => nav.openDealDetailFromTasks(dealId, pipelineId))
        }}
        getToken={getToken}
        currentUser={currentUser}
        onPipelinesChange={refreshPipelines}
        teams={teams}
        onOpenScheduleAtDate={(ts) => openScheduleAtDate(ts)}
        onOpenLead={(lead) => {
          if (!lead?.id) return
          guardFeature('leads', () => nav.openLeadDetailFromTasks(lead.id))
        }}
        onCreateLead={openCreateLeadForPicker}
      />
      </Suspense>
      )}

      <PhoneActionPanel
        isOpen={!!phoneActionPanel}
        onClose={() => nav.popMapOverlay()}
        phone={phoneActionPanel?.phone}
        parcelData={phoneActionPanel?.parcelData}
        leadId={phoneActionPanel?.leadId}
        initialStep={phoneActionPanel?.initialStep ?? 1}
        getToken={getToken}
        onOutreach={(type) => handleLogLeadOutreach(phoneActionPanel?.leadId, type, phoneActionPanel?.phone)}
        onComposeText={handleOpenTextComposer}
      />

      <EmailActionPanel
        isOpen={!!emailActionPanel}
        onClose={() => nav.popMapOverlay()}
        email={emailActionPanel?.email}
        getToken={getToken}
        onSelectTemplate={handleOpenEmailComposer}
        onNoTemplate={() => handleOpenEmailComposer(null)}
      />

      {outreachPanelMounted && (
      <Suspense fallback={null}>
      <OutreachPanel
        isOpen={isOutreachPanelOpen}
        panelDockSlot={panelDockSlot('outreach', isOutreachPanelOpen)}
        onClose={() => {
          nav.pop()
          setSelectedEmailTemplate(null)
        }}
        initialTab={outreachInitialTab}
        getToken={getToken}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        leadCustomFields={leadCustomFields}
      />
      </Suspense>
      )}

      {emailComposerMounted && (
      <Suspense fallback={null}>
      <EmailComposer
        open={isEmailComposerOpen}
        onClose={() => {
          nav.pop()
          setSelectedEmailTemplate(null)
          setEmailComposerParcelData(null)
          setEmailComposerRecipient({ email: '', phone: '', name: '' })
          setEmailComposerLeadId(null)
          setEmailComposerInitialTab('email')
        }}
        template={selectedEmailTemplate}
        parcelData={emailComposerParcelData}
        recipientEmail={emailComposerRecipient.email}
        recipientPhone={emailComposerRecipient.phone}
        recipientName={emailComposerRecipient.name}
        leadId={emailComposerLeadId}
        leads={leads}
        initialTab={emailComposerInitialTab}
        onOutreach={(type, contact) => handleLogLeadOutreach(
          emailComposerLeadId,
          type || emailComposerInitialTab || 'email',
          contact
            || (type === 'text' ? emailComposerRecipient.phone : emailComposerRecipient.email),
        )}
        getToken={getToken}
        currentUser={currentUser}
        teamMembers={teamMembers}
        teams={teams}
        teamMembership={teamMembership}
        leadCustomFields={leadCustomFields}
        emailTestMode={settings.emailTestMode}
        testEmail={settings.defaultEmail}
      />
      </Suspense>
      )}

      {formsPanelMounted && formsPanelReady && (
        <Suspense fallback={null}>
          <FormsPanel
            isOpen={isFormsPanelOpen || isFormsDetailStandalone}
            isFormsListOpen={isFormsListOpen}
            isFormsDetailStandalone={isFormsDetailStandalone}
            formsFillOverLead={formsFillOverLead}
            panelDockSlot={panelDockSlot('forms', isFormsPanelOpen || isFormsDetailStandalone)}
            onClose={handlePanelBack}
            onBack={handlePanelBack}
            formsView={formsView}
            formsTemplateId={formsTemplateId}
            formsCompletedSubmissionId={formsCompletedSubmissionId}
            formsCompletedPdfKey={formsCompletedPdfKey}
            formsCompletedInviteId={formsCompletedInviteId}
            formsCompletedTemplateName={formsCompletedTemplateName}
            formsFillLeadId={formsFillLeadId}
            formsFillReturnToLead={formsFillReturnToLead}
            formsEditReturnToFormPicker={formsEditReturnToFormPicker}
            lead={formsFillLeadId ? leads.find((l) => l.id === formsFillLeadId) : null}
            leads={leads}
            onOpenEdit={(templateId) => nav.pushFormsEdit(templateId)}
            onOpenFill={(templateId) => nav.pushFormsFill(templateId)}
            onCloseSubView={handleCloseFormsSubView}
            onCloseSubViewFromLead={handleCloseFormsSubViewFromLead}
            onFormSent={() => handleLeadFormSent(formsFillLeadId)}
            teams={teams}
            teamMembership={teamMembership}
            onShareForm={handleShareForm}
            onShareFormWithTeams={handleShareFormWithTeams}
            onValidateShareEmail={(email) => validateShareEmail(getToken, email)}
          />
        </Suspense>
      )}

      {quotesPanelMounted && quotesPanelReady && (
        <Suspense fallback={null}>
          <QuotesPanel
            isOpen={isQuotesListOpen || !!quotesDetailQuoteId}
            isQuotesListOpen={isQuotesListOpen}
            isQuotesEditorStandalone={isQuotesEditorStandalone}
            panelDockSlot={panelDockSlot('quotes', isQuotesListOpen || !!quotesDetailQuoteId)}
            onClose={handlePanelBack}
            onBack={handlePanelBack}
            pipelines={pipelines}
            leads={leads}
            editorFrame={quotesEditorFrame}
            detailQuoteId={quotesDetailQuoteId}
            detailQuote={quotesDetailQuote}
            quotesDetailReturnToDeal={quotesDetailReturnToDeal}
            onOpenEditor={(frame) => nav.pushQuotesEditor(frame)}
            onOpenDetail={(quoteId) => nav.pushQuotesDetail(quoteId)}
            onCloseEditor={handleCloseQuoteEditor}
            onCloseDetail={handleCloseQuoteDetail}
            canSeeDealAmounts={showDealAmounts}
            teams={teams}
            teamMembership={teamMembership}
            onEnsureDealForQuote={handleEnsureDealForQuote}
          />
        </Suspense>
      )}

      {reportsPanelMounted && reportsPanelReady && (
        <Suspense fallback={null}>
          <ReportsPanel
            isOpen={isReportsListOpen || isReportsDetailStandalone || !!reportsEditorFrame}
            isReportsListOpen={isReportsListOpen}
            isReportsDetailStandalone={isReportsDetailStandalone}
            reportDetailOverLead={reportDetailOverLead}
            panelDockSlot={panelDockSlot('reports', isReportsListOpen || isReportsDetailStandalone || !!reportsEditorFrame)}
            onClose={handlePanelBack}
            onBack={handlePanelBack}
            leads={leads}
            editorFrame={reportsEditorFrame}
            detailReportId={reportsDetailReportId}
            detailReport={reportsDetailReport}
            onOpenEditor={(frame) => nav.pushReportsEditor(frame)}
            onPatchEditor={(patch) => nav.patchReportsEditor(patch)}
            onOpenDetail={(reportId, report) => nav.pushReportsDetail(reportId, report)}
            onCloseEditor={handleCloseReportsEditor}
            onCloseDetail={handleCloseReportsDetail}
            teams={teams}
            teamMembership={teamMembership}
            onLeadUpdate={(full) => {
              setLeads((prev) => upsertLeadInLocalStore(prev, full, mergeLeadDetail))
            }}
            onLeadReportSaved={handleLeadReportSaved}
          />
        </Suspense>
      )}

      <LeadPickerDialog
        open={photoPickerOpen}
        onClose={() => {
          setPhotoPickerOpen(false)
          setPhotoPickerParcelId(null)
          setPhotoPickerAddress('')
        }}
        leads={leads}
        parcelId={photoPickerParcelId}
        onSelectLead={(lead) => {
          setPhotoPickerOpen(false)
          setPhotoPickerParcelId(null)
          setPhotoPickerAddress('')
          openPhotoModeForLead(lead, {
            parcelId: photoPickerParcelId || lead.parcelId,
            addressLabel: photoPickerAddress,
          })
        }}
        onCreateLead={() => {
          setPhotoPickerOpen(false)
          const parcel = photoPickerParcelId && clickedParcelData?.id === photoPickerParcelId
            ? clickedParcelData
            : null
          if (parcel) {
            guardFeature('leads', () => openPhotoModeForDraftParcel(parcel))
            setPhotoPickerParcelId(null)
            setPhotoPickerAddress('')
            return
          }
          setPhotoPickerParcelId(null)
          setPhotoPickerAddress('')
          guardFeature('leads', () => nav.pushModal({ type: 'createLead', prefill: null }))
        }}
      />

      {photoModeLead && (
        <PhotoCaptureModal
          open
          entityType="lead"
          entity={photoModeLead}
          parcelId={photoModeParcelId}
          addressLabel={photoModeAddress}
          autoOpenCamera={photoModeAutoCamera}
          cameraPermissionPromise={photoModeAutoCamera ? photoModePermissionRef.current : null}
          getToken={getToken}
          currentUser={currentUser}
          onClose={closePhotoMode}
          onEntityUpdate={(updatedLead) => {
            setLeads((prev) => upsertLeadInLocalStore(prev, updatedLead))
            setPhotoModeLead((prev) => (
              prev?.id === updatedLead.id ? mergeLeadDetail(prev, updatedLead) : prev
            ))
          }}
          onLeadCreated={(lead, options = {}) => {
            setLeads((prev) => upsertLeadInLocalStore(prev, lead))
            setPhotoModeLead((prev) => (
              prev && !prev?.id ? { ...lead, photos: lead.photos || prev.photos || [] } : lead
            ))
            if (!options?.keepOpen) closePhotoMode()
          }}
          teams={teams}
          teamMembership={teamMembership}
          existingLeads={leads}
        />
      )}

      <QuickPhotoModeDialog
        open={quickPhotoModeOpen}
        onClose={() => setQuickPhotoModeOpen(false)}
        leads={leads}
        onConfirm={handleQuickPhotoModeConfirm}
        onResolveParcel={handleResolveParcelForLead}
      />

      {pathsPanelMounted && pathsPanelReady && (
      <Suspense fallback={null}>
      <PathsPanel
        isOpen={isPathsPanelOpen}
        panelDockSlot={panelDockSlot('paths', isPathsPanelOpen)}
        onClose={handlePanelBack}
        onBack={handlePanelBack}
        currentUser={currentUser}
        paths={paths}
        onPathsChange={refreshPaths}
        onPathPatch={patchPath}
        onDeletePath={handleDeletePath}
        onRenamePath={handleRenamePath}
        onSharePath={handleSharePath}
        onSharePathWithTeams={handleSharePathWithTeams}
        teams={teams}
        teamMembership={teamMembership}
        onValidateShareEmail={(email) => validateShareEmail(getToken, email)}
        onCenterOnPath={handleCenterOnPath}
        visiblePathIds={visiblePathIds}
        onTogglePathVisibility={handleTogglePathVisibility}
        distanceUnit={settings.distanceUnit}
        getToken={getToken}
        tagRegistry={tagRegistry}
        onRefreshTags={(tag) => upsertRegistryTag('paths', tag)}
        pathColorMap={pathColorMap}
      />
      </Suspense>
      )}

      {teamDetailMounted && activeTeamForDetail && (
      <Suspense fallback={null}>
      <TeamDetails
        team={activeTeamForDetail}
        currentUser={currentUser}
        getToken={getToken}
        onClose={() => nav.popIfTop('teams.detail')}
        onTeamsChange={refreshTeams}
        pendingInvites={pendingTeamInvites}
        teamMembership={teamMembership}
        leadStatuses={resolveLeadStatuses({ settings, teams, teamMembership })}
        canEditLeadStatuses={canEditLeadStatuses(teamMembership)}
        onSaveUserLeadStatuses={(normalized) => handleSettingsChange({ leadStatuses: normalized })}
        dealStatuses={resolveDealStatuses({ settings, teams, teamMembership })}
        canEditDealStatuses={canEditDealStatuses(teamMembership)}
        onSaveUserDealStatuses={(normalized) => handleSettingsChange({ dealStatuses: normalized })}
        leadCustomFields={resolveLeadCustomFields({ settings, teams, teamMembership })}
        canEditLeadCustomFields={canEditLeadCustomFields(teamMembership)}
        onSaveUserLeadCustomFields={(normalized) => handleSettingsChange({ leadCustomFields: normalized })}
        dealCustomFields={resolveDealCustomFields({ settings, teams, teamMembership })}
        canEditDealCustomFields={canEditDealCustomFields(teamMembership)}
        onSaveUserDealCustomFields={(normalized) => handleSettingsChange({ dealCustomFields: normalized })}
      />
      </Suspense>
      )}

      {settingsPanelMounted && settingsPanelReady && (
      <Suspense fallback={null}>
      <SettingsPanel
        isOpen={isSettingsPanelOpen}
        topLayer={isSettingsPanelTopLayer}
        onClose={() => nav.pop()}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        getToken={getToken}
        teams={teams}
        teamMembership={teamMembership}
        pendingTeamInvites={pendingTeamInvites}
        onTeamsChange={refreshTeams}
        onOpenTeamDetail={(teamId) => nav.pushTeamsDetail(teamId)}
        settingsTeamSectionOpen={!!teamsDetailTeamId || tourExpandSettingsSection === 'team'}
        onRestartTour={() => {
          nav.pop()
          nav.setShowMenu(false)
          setTourExpandSettingsSection(null)
          handleSettingsChange({ tourCompleted: false })
        }}
        onLogout={currentUser ? handleLogout : undefined}
      />
      </Suspense>
      )}

      {notificationInbox.panel}

      {leadsPanelMounted && leadsPanelReady && (
      <Suspense fallback={null}>
      <LeadsPanel
        isOpen={isLeadsPanelOpen}
        panelDockSlot={panelDockSlot('leads', isLeadsPanelOpen || isLeadsDetailStandalone)}
        loading={leadsLoading}
        onClose={handlePanelBack}
        onBack={handlePanelBack}
        leads={leads}
        pipelines={pipelines}
        onLeadsChange={setLeads}
        onRefreshLeads={refreshLeads}
        getToken={getToken}
        onResolveParcel={handleResolveParcelForLead}
        onOpenParcelDetails={handleOpenParcelDetails}
        onEmailClick={handleEmailClick}
        onPhoneClick={handlePhoneClick}
        onTextClick={handleTextClick}
        onGoToParcelOnMap={handleGoToParcelOnMap}
        createDealPipelines={pipelines.filter((p) => canAddDealsToPipeline(currentUser, p, teams))}
        createDealSaving={createDealSaving}
        onCreateDeal={(prefill) => openCreateDealDialog(prefill && typeof prefill === 'object' ? prefill : {})}
        onCreateDealSubmit={handleCreateDealSubmit}
        pipelinesCount={pipelines.length}
        onOpenDeal={(deal, pipelineId) => {
          guardFeature('deals', () => {
            nav.openDealFromLead(deal.id, pipelineId || deal.__pipelineId)
          })
        }}
        onOpenScheduleAtDate={(ts) => openScheduleAtDate(ts)}
        onPipelinesChange={refreshPipelines}
        teams={teams}
        teamMembership={teamMembership}
        detailLeadId={leadsDetailLeadId}
        dealsDetailDealId={dealsDetailDealId}
        dealsLeadOverlayId={dealsLeadOverlayId}
        reportsDetailOverLead={reportDetailOverLead}
        formsFillOverLead={formsFillOverLead}
        onOpenFormFillFromLead={handleOpenFormFillFromLead}
        onOpenFormEditFromLead={handleOpenFormEditFromLead}
        onOpenLeadForm={handleOpenLeadForm}
        onLeadFormSent={handleLeadFormSent}
        leadFormsRefreshEpoch={leadFormsRefreshEpoch}
        leadReportsRefreshEpoch={leadReportsRefreshEpoch}
        onOpenLeadDetail={(leadId) => guardFeature('leads', () => nav.pushLeadsDetail(leadId))}
        onCloseLeadDetail={() => nav.popLeadsDetail()}
        currentUserId={currentUser?.uid}
        currentUser={currentUser}
        canSeeDealAmounts={showDealAmounts}
        canAccessPhotos={canAccessFeature('photos')}
        canAccessReports={canAccessFeature('reports')}
        canAccessForms={canAccessFeature('forms')}
        onQuickCamera={(lead) => {
          if (!lead?.id) return
          beginPhotoCapture({ lead, autoCamera: true })
        }}
        onEditLead={handleEditLead}
        onLeadDeleted={handleLeadDeleted}
        onCreatePhotoReport={handleCreatePhotoReport}
        onOpenPhotoReport={handleOpenPhotoReport}
        tagRegistry={tagRegistry}
        onRefreshTags={(tag) => upsertRegistryTag('leads', tag)}
        leadStatuses={leadStatuses}
        dealStatuses={dealStatuses}
        leadCustomFields={leadCustomFields}
        dealCustomFields={dealCustomFields}
        leadsDetailTopLayer={isLeadsDetailTopLayer}
        isLeadsDetailStandalone={isLeadsDetailStandalone}
        editLeadId={editLead?.id ?? null}
        leadContactActionOpen={isLeadContactActionOpen}
      />
      </Suspense>
      )}

      {dealsPanelMounted && dealsPanelReady && (
      <Suspense fallback={null}>
      <DealsPanel
        isOpen={isDealsPanelOpen}
        panelDockSlot={panelDockSlot('deals', isDealsPanelOpen || isDealsDetailStandalone)}
        loading={pipelinesLoading}
        onClose={handlePanelBack}
        onBack={handlePanelBack}
        pipelines={pipelines}
        leads={leads}
        onDealUpdate={handleDealUpdate}
        onRequestMoveDeal={handleRequestMoveDeal}
        onRequestRemoveDeal={handleRemoveDeal}
        onCreateDeal={(prefill) => openCreateDealDialog(prefill && typeof prefill === 'object' ? prefill : {})}
        onCreateDealTemplate={() => openCreateDealTemplateEditor(null)}
        onManageDealTemplates={openManageDealTemplates}
        getToken={getToken}
        teams={teams}
        teamMembership={teamMembership}
        onPipelinesChange={refreshPipelines}
        onOpenScheduleAtDate={(ts) => openScheduleAtDate(ts)}
        onLeadsChange={setLeads}
        onRefreshLeads={refreshLeads}
        onOpenParcelDetails={handleOpenParcelDetails}
        onEmailClick={handleEmailClick}
        onPhoneClick={handlePhoneClick}
        onTextClick={handleTextClick}
        onGoToParcelOnMap={handleGoToParcelOnMap}
        currentUserId={currentUser?.uid}
        onCreateQuoteForDeal={handleCreateQuoteForDeal}
        onOpenQuoteFromDeal={handleOpenQuoteFromDeal}
        quotesRefreshKey={quotesRefreshEpoch}
        dealsDetailDealId={dealsDetailDealId}
        dealsDetailPipelineId={dealsDetailPipelineId}
        dealsDetailReturnToPipes={dealsDetailReturnToPipes}
        dealsLeadOverlayId={dealsLeadOverlayId}
        leadsDetailLeadId={leadsDetailLeadId}
        onOpenDealDetail={(dealId, pipelineId) => nav.pushDealsDetail(dealId, pipelineId)}
        onOpenDealFromLead={(dealId, pipelineId) => nav.openDealFromLead(dealId, pipelineId)}
        onOpenLeadOverlay={(leadId) => nav.pushDealsLead(leadId)}
        onCloseDealDetail={() => nav.popDealsDetail()}
        onCloseLeadOverlay={() => nav.popIfTop('deals.lead')}
        createDealPipelines={pipelines.filter((p) => canAddDealsToPipeline(currentUser, p, teams))}
        createDealSaving={createDealSaving}
        onCreateDealSubmit={handleCreateDealSubmit}
        pipelinesCount={pipelines.length}
        canSeeDealAmounts={showDealAmounts}
        canAccessPhotos={canAccessFeature('photos')}
        currentUser={currentUser}
        onEditLead={handleEditLead}
        onLeadDeleted={handleLeadDeleted}
        tagRegistry={tagRegistry}
        onRefreshTags={(tag) => upsertRegistryTag('deals', tag)}
        leadOverlayPanelDockSlot={leadOverlayPanelDockSlot}
        leadStatuses={leadStatuses}
        leadCustomFields={leadCustomFields}
        dealCustomFields={dealCustomFields}
        dealStatuses={dealStatuses}
        isDealsDetailStandalone={isDealsDetailStandalone}
        editLeadId={editLead?.id ?? null}
        leadContactActionOpen={isLeadContactActionOpen}
        activePipelineId={activePipelineId}
        onActivePipelineChange={setActivePipelineId}
        initialViewMode={dealsInitialViewMode}
      />
      </Suspense>
      )}

      <CreateLeadDialog
        open={createLeadOpen || !!editLead}
        onOpenChange={(v) => {
          if (!v) {
            setEditLead(null)
            leadPickerCreateCallbackRef.current = null
            if (createLeadOpen) nav.popModal()
          }
        }}
        prefill={createLeadPrefill}
        editLead={editLead}
        getToken={getToken}
        onResolveParcel={handleResolveParcelForLead}
        onCreated={handleLeadCreated}
        onUpdated={handleLeadUpdated}
        existingLeads={leads}
        teams={teams}
        teamMembership={teamMembership}
        currentUser={currentUser}
        leadCustomFields={leadCustomFields}
        nestedOverlay
        topLayer={createLeadOpen || !!editLead}
        confirmLayer={!!editLead}
      />

      <CreateTaskPanel
        open={createTaskOpen}
        onOpenChange={(open) => {
          if (!open && createTaskOpen) nav.popModal()
        }}
        pipelines={pipelines}
        leads={leads}
        deals={activePipelineDeals}
        getToken={getToken}
        currentUser={currentUser}
        teams={teams}
        onPipelinesChange={refreshPipelines}
        onCreated={scheduleUserDataSync}
        onCreateLead={openCreateLeadForPicker}
      />

      <DealTemplatePickerDialog
        open={dealTemplatePickerOpen}
        onOpenChange={(v) => { if (!v) nav.popModal() }}
        onSelect={handleDealTemplatePicked}
        getToken={getToken}
        nestedOverlay={dealTemplateNestedOverlay}
      />

      <DealTemplateEditorDialog
        open={dealTemplateEditorOpen}
        onOpenChange={(v) => { if (!v) nav.popModal() }}
        templateId={editingDealTemplateId}
        pipelines={pipelines.filter((p) => canAddDealsToPipeline(currentUser, p, teams))}
        teams={teams}
        onSaved={bumpDealTemplatesRefresh}
        getToken={getToken}
        nestedOverlay={dealTemplateNestedOverlay || dealTemplatesManagerOpen}
        canSeeDealAmounts={showDealAmounts}
      />

      <DealTemplatesManagerDialog
        open={dealTemplatesManagerOpen}
        onOpenChange={(v) => { if (!v) nav.popModal() }}
        onCreateTemplate={() => openCreateDealTemplateEditor(null)}
        onEditTemplate={(id) => {
          nav.popModal()
          openCreateDealTemplateEditor(id)
        }}
        refreshKey={dealTemplatesRefreshKey}
        getToken={getToken}
        nestedOverlay={isDealsPanelOpen}
      />

      <CreateDealDialog
        open={createDealOpen}
        onOpenChange={(v) => { if (!v) nav.popModal() }}
        prefill={createDealPrefill}
        leads={leads}
        pipelines={pipelines.filter((p) => canAddDealsToPipeline(currentUser, p, teams))}
        teams={teams}
        currentUser={currentUser}
        saving={createDealSaving}
        onSubmit={handleCreateDealSubmit}
        nestedOverlay
      />

      {hailDataMounted && (
      <Suspense fallback={null}>
      <HailDataPanel
        isOpen={isHailDataOpen}
        onClose={handleCloseHailData}
        parcelData={hailDataParcel}
        onSelectEvent={handleSelectHailEvent}
      />
      </Suspense>
      )}

      {/* Authentication Dialogs */}
      <Login
        isOpen={isLoginOpen}
        onClose={() => nav.closeAuthModals()}
        onSwitchToSignUp={() => nav.openSignUp()}
        onSwitchToForgotPassword={() => nav.openForgotPassword()}
      />
      <SignUp
        isOpen={isSignUpOpen}
        onClose={() => nav.closeAuthModals()}
        onSwitchToLogin={() => nav.openLogin()}
      />
      <ForgotPassword
        isOpen={isForgotPasswordOpen}
        onClose={() => nav.closeAuthModals()}
        onSwitchToLogin={() => nav.openLogin()}
      />

      <MoveDealDialog
        open={!!moveDealContext}
        onOpenChange={(o) => { if (!o) nav.popModal() }}
        pipelines={moveDealContext?.eligiblePipelines ?? []}
        currentUser={currentUser}
        teams={teams}
        title="Move to which pipeline?"
        description="Choose a pipeline to move this deal into."
        onSelect={(targetPipelineId) => {
          const ctx = moveDealContext
          nav.popModal()
          if (ctx?.deal && ctx?.sourcePipelineId) {
            handleMoveDeal(ctx.deal, ctx.sourcePipelineId, targetPipelineId)
          }
        }}
      />

      <ToastContainer />
      <ConfirmDialog />
    </div>
    </PhotoUploadProvider>
    </UserDataSyncProvider>
    </OfflineStatusProvider>
  )
}

export default App

export function AppWithPublicFormRoute() {
  const publicRoute = typeof window !== 'undefined' ? getPublicRouteFromWindow() : null
  const formToken = publicRoute?.type === 'form' ? publicRoute.token : null
  const quoteToken = publicRoute?.type === 'quote' ? publicRoute.token : null
  const reportToken = publicRoute?.type === 'report' ? publicRoute.token : null
  const isTerms = publicRoute?.type === 'terms'
  const isPrivacy = publicRoute?.type === 'privacy'
  const isResetPassword = publicRoute?.type === 'reset-password'
  const isGoogleHandoff = publicRoute?.type === 'google-handoff'
  // /s/{token} is normally served by the share-landing API. If the SPA loads it
  // (e.g. local vite), bounce into the authenticated claim flow.
  if (publicRoute?.type === 'share-redirect' && publicRoute.token && typeof window !== 'undefined') {
    const next = `/?share=${encodeURIComponent(publicRoute.token)}`
    window.location.replace(next)
    return null
  }
  if (isGoogleHandoff) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <GoogleHandoffPage />
        <ToastContainer />
      </div>
    )
  }
  if (isTerms) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <TermsOfServicePage />
        <ToastContainer />
      </div>
    )
  }
  if (isPrivacy) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <PrivacyPolicyPage />
        <ToastContainer />
      </div>
    )
  }
  if (isResetPassword) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <ResetPasswordPage />
        <ToastContainer />
      </div>
    )
  }
  if (formToken) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <PublicFormPage token={formToken} />
        <ToastContainer />
      </div>
    )
  }
  if (quoteToken) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <PublicQuotePage token={quoteToken} />
        <ToastContainer />
      </div>
    )
  }
  if (reportToken) {
    return (
      <div className="h-[100dvh] overflow-hidden">
        <PublicReportPage token={reportToken} />
        <ToastContainer />
      </div>
    )
  }
  return <App />
}
