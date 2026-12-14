import { DesktopNavIcon } from './desktopNavIcons'

const TOUR_ID = {
  leads: 'action-bar-leads',
  tasks: 'action-bar-tasks',
  schedule: 'action-bar-schedule',
  deals: 'action-bar-deals',
  quotes: 'action-bar-quotes',
  forms: 'action-bar-forms',
  reports: 'action-bar-reports',
  lists: 'action-bar-lists',
  paths: 'action-bar-paths',
  outreach: 'action-bar-outreach',
  activity: 'action-bar-activity',
  settings: 'menu-settings',
}

export function DesktopShell({ nav = [], activeId = 'home', onNavigate }) {
  return (
    <nav className="desktop-nav" aria-label="App">
      <div className="desktop-nav-brand" data-tour="action-bar-menu">KnockScout</div>
      <ul className="desktop-nav-list">
        {nav.filter((item) => item.visible).map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={activeId === item.id ? 'desktop-nav-item is-active' : 'desktop-nav-item'}
              data-tour={TOUR_ID[item.id]}
              aria-current={activeId === item.id ? 'page' : undefined}
              onClick={() => onNavigate?.(item.id)}
            >
              <DesktopNavIcon id={item.id} />
              <span>{item.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
