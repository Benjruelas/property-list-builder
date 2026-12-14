import {
  Bell,
  Briefcase,
  Calendar,
  ClipboardList,
  FileText,
  Home,
  List,
  ListTodo,
  Map,
  Route,
  Send,
  Settings,
  User,
  UserSearch,
  Users2,
} from 'lucide-react'
import { QuoteIcon } from '../icons/QuoteIcon'

/**
 * Same icons as the mobile action bar and overflow menu.
 * Home, Map, and Team are not on that bar; Home and Map use the lucide
 * icons already used elsewhere, and Team uses the team-settings icon.
 */
export const DESKTOP_NAV_ICONS = {
  home: Home,
  map: Map,
  lists: List,
  leads: UserSearch,
  deals: Briefcase,
  tasks: ListTodo,
  schedule: Calendar,
  quotes: QuoteIcon,
  forms: ClipboardList,
  reports: FileText,
  paths: Route,
  outreach: Send,
  activity: Bell,
  team: Users2,
  settings: Settings,
  login: User,
}

export function DesktopNavIcon({ id }) {
  const Icon = DESKTOP_NAV_ICONS[id]
  if (!Icon) return null
  return (
    <Icon
      className="desktop-nav-icon"
      size={18}
      strokeWidth={2}
      color="currentColor"
      aria-hidden="true"
    />
  )
}
