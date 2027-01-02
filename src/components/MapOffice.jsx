import { createPortal } from 'react-dom'
import {
  Bell,
  Briefcase,
  Building2,
  Calendar,
  Circle,
  ClipboardList,
  FileText,
  List,
  ListTodo,
  Route,
  Send,
  Settings,
  User,
  UserSearch,
  X,
} from 'lucide-react'
import { QuoteIcon } from './icons/QuoteIcon'
import { cn } from '@/lib/utils'
import { prefetchPanel } from '@/utils/panelChunks'

const OFFICE_ACTIONS = [
  { id: 'leads', label: 'Leads', Icon: UserSearch, tour: 'action-bar-leads', prefetch: 'leads' },
  { id: 'tasks', label: 'Tasks', Icon: ListTodo, tour: 'action-bar-tasks', prefetch: 'tasks' },
  { id: 'schedule', label: 'Schedule', Icon: Calendar, tour: 'action-bar-schedule', prefetch: 'schedule' },
  { id: 'activity', label: 'Activity', Icon: Bell, tour: 'menu-notifications', prefetch: null },
  { id: 'deals', label: 'Deals', Icon: Briefcase, tour: 'menu-deals', prefetch: 'deals' },
  { id: 'quotes', label: 'Quotes', Icon: QuoteIcon, tour: 'menu-quotes', prefetch: 'quotes' },
  { id: 'forms', label: 'Forms', Icon: ClipboardList, tour: 'menu-forms', prefetch: 'forms' },
  { id: 'reports', label: 'Reports', Icon: FileText, tour: 'menu-reports', prefetch: 'reports' },
  { id: 'lists', label: 'Lists', Icon: List, tour: 'menu-lists', prefetch: null },
  { id: 'paths', label: 'Paths', Icon: Route, tour: 'menu-paths', prefetch: 'paths' },
  { id: 'outreach', label: 'Outreach', Icon: Send, tour: 'menu-outreach', prefetch: 'outreach' },
  { id: 'settings', label: 'Settings', Icon: Settings, tour: 'menu-settings', prefetch: 'settings' },
]

export function MapOffice({
  open,
  onOpenChange,
  faded = false,
  activeId = null,
  onOpenLeads,
  onOpenTasks,
  onOpenSchedule,
  onOpenActivity,
  onOpenDeals,
  onOpenQuotes,
  onOpenForms,
  onOpenReports,
  onOpenListPanel,
  onOpenPathsPanel,
  onOpenOutreach,
  onOpenSettings,
  onLogin,
  currentUser,
  activityUnreadCount = 0,
  selectedListIds = [],
  isPathTrackingActive = false,
  hiddenFeatureIds = [],
}) {
  const sheetOpen = open

  const closeOffice = () => onOpenChange?.(false)

  const handlers = {
    leads: onOpenLeads,
    tasks: onOpenTasks,
    schedule: onOpenSchedule,
    activity: onOpenActivity,
    deals: onOpenDeals,
    quotes: onOpenQuotes,
    forms: onOpenForms,
    reports: onOpenReports,
    lists: onOpenListPanel,
    paths: onOpenPathsPanel,
    outreach: onOpenOutreach,
    settings: currentUser ? onOpenSettings : onLogin,
  }

  const runOfficeAction = (id) => {
    closeOffice()
    handlers[id]?.()
  }

  const chrome = (
    <div
      className={cn('map-office', sheetOpen && 'is-open')}
      data-office-open={sheetOpen ? '1' : '0'}
    >
      {sheetOpen && (
        <button
          type="button"
          className="map-office-backdrop"
          aria-label="Close Office"
          onClick={closeOffice}
        />
      )}

      {sheetOpen && (
        <div className="map-office-sheet map-panel" role="dialog" aria-label="Office">
          <div className="map-office-sheet__header">
            <h2 className="map-office-sheet__title">Office</h2>
            <button
              type="button"
              className="map-office-sheet__close"
              onClick={closeOffice}
              aria-label="Close Office"
            >
              <X />
            </button>
          </div>

          <div className="map-office-grid" role="navigation" aria-label="Office actions">
            {OFFICE_ACTIONS.filter((item) => item.id === 'settings' || !hiddenFeatureIds.includes(item.id)).map(({ id, label, Icon, tour, prefetch }) => {
              const resolvedLabel = id === 'settings' && !currentUser ? 'Sign In' : label
              const ResolvedIcon = id === 'settings' && !currentUser ? User : Icon
              return (
                <button
                  key={id}
                  type="button"
                  className={cn('map-office-action', activeId === id && 'is-active')}
                  data-tour={tour}
                  aria-label={resolvedLabel}
                  onPointerEnter={() => {
                    if (prefetch) prefetchPanel(prefetch)
                  }}
                  onClick={() => runOfficeAction(id)}
                >
                  <span className="map-office-action__icon">
                    <ResolvedIcon />
                    {id === 'activity' && activityUnreadCount > 0 && (
                      <span className="map-office-badge" aria-hidden>
                        {activityUnreadCount > 99 ? '99+' : activityUnreadCount}
                      </span>
                    )}
                    {id === 'lists' && selectedListIds.length > 0 && (
                      <Circle className="map-office-dot map-office-dot--amber" aria-hidden />
                    )}
                    {id === 'paths' && isPathTrackingActive && (
                      <Circle className="map-office-dot map-office-dot--red" aria-hidden />
                    )}
                  </span>
                  <span className="map-office-action__label">{resolvedLabel}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className={cn('map-office-dock', faded && 'is-concealed')}>
        <button
          type="button"
          className={cn('map-office-btn', sheetOpen && 'is-active')}
          data-tour="action-bar-menu"
          aria-label="Office"
          title="Office"
          aria-expanded={sheetOpen}
          onClick={() => onOpenChange?.(!sheetOpen)}
        >
          <Building2 />
          <span
            className={cn(
              'map-office-btn__pip',
              isPathTrackingActive && 'is-record',
              !(activityUnreadCount > 0 || isPathTrackingActive) && 'is-hidden'
            )}
            aria-hidden
          />
        </button>
      </div>
    </div>
  )

  if (typeof document === 'undefined') return chrome
  return createPortal(chrome, document.getElementById('modal-root') || document.body)
}
