// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildHomeDashboard } from '../../../home/desktopHome'
import { DesktopHome } from '../DesktopHome'
import { DesktopShell } from '../DesktopShell'

afterEach(() => cleanup())

describe('DesktopHome', () => {
  it('renders empty states and hides cards the role cannot see', () => {
    const model = buildHomeDashboard({
      signedIn: true,
      billing: {
        plan: 'starter',
        source: 'expired_trial',
        entitlements: { quotes: false, forms: false, reports: false, teams: false },
      },
      canAccess: (feature) => !['quotes', 'forms', 'reports'].includes(feature),
      lists: [],
      leads: [],
      tasks: [],
    })
    render(<DesktopHome model={model} onAction={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(screen.getByText('No lists yet. Create one to start saving parcels.')).toBeTruthy()
    expect(screen.getByText('No follow-ups scheduled.')).toBeTruthy()
    expect(screen.getByText('Trial ended')).toBeTruthy()
    expect(screen.queryByText('No quotes yet.')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Team activity' })).toBeNull()
  })

  it('shows follow-ups as loading instead of an empty list', () => {
    const model = buildHomeDashboard({
      signedIn: true,
      canAccess: () => true,
      tasks: [],
      tasksLoading: true,
    })
    render(<DesktopHome model={model} onAction={() => {}} />)
    expect(screen.getByRole('status').textContent).toBe('Loading follow-ups…')
    expect(screen.queryByText('No follow-ups scheduled.')).toBeNull()
  })

  function expectNavIcons(nav) {
    const buttons = screen.getAllByRole('button').filter((button) => button.classList.contains('desktop-nav-item'))
    const visible = nav.filter((item) => item.visible)
    expect(buttons.map((button) => button.textContent)).toEqual(visible.map((item) => item.label))
    for (const button of buttons) {
      const icon = button.querySelector('svg')
      expect(icon).toBeTruthy()
      expect(icon.getAttribute('aria-hidden')).toBe('true')
      expect(icon.classList.contains('desktop-nav-icon')).toBe(true)
      expect(icon.getAttribute('stroke')).toBe('currentColor')
      expect(button.firstElementChild).toBe(icon)
    }
  }

  it('shows an icon beside every sidebar label for each role', () => {
    const solo = buildHomeDashboard({
      signedIn: true,
      canAccess: () => true,
      canAccessTeams: false,
    })
    const { unmount } = render(<DesktopShell nav={solo.nav} activeId="home" onNavigate={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Team' })).toBeNull()
    expectNavIcons(solo.nav)
    unmount()

    const member = buildHomeDashboard({
      signedIn: true,
      teamMembership: { role: 'member', teamId: 't1' },
      teams: [{ id: 't1', name: 'North', members: [{ uid: 'a' }] }],
      canAccess: (feature) => feature !== 'quotes' && feature !== 'reports',
    })
    const memberView = render(<DesktopShell nav={member.nav} activeId="leads" onNavigate={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Quotes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reports' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Team' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Leads' }).getAttribute('aria-current')).toBe('page')
    expectNavIcons(member.nav)
    memberView.unmount()

    const admin = buildHomeDashboard({
      signedIn: true,
      teamMembership: { role: 'admin', teamId: 't1' },
      teams: [{ id: 't1', name: 'North', members: [{ uid: 'a' }] }],
      canAccess: () => true,
      canAccessTeams: true,
    })
    const adminView = render(<DesktopShell nav={admin.nav} activeId="settings" onNavigate={() => {}} />)
    expect(screen.getByRole('button', { name: 'Team' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBe('page')
    expectNavIcons(admin.nav)
    adminView.unmount()

    const signedOut = buildHomeDashboard({ signedIn: false })
    render(<DesktopShell nav={signedOut.nav} activeId="home" onNavigate={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
    expectNavIcons(signedOut.nav)
  })

  it('opens the map from the sidebar and from a quick action', () => {
    const onNavigate = vi.fn()
    const model = buildHomeDashboard({ signedIn: false })
    render(
      <>
        <DesktopShell nav={model.nav} activeId="home" onNavigate={onNavigate} />
        <DesktopHome model={model} onAction={onNavigate} />
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Map' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open the map' }))
    expect(onNavigate).toHaveBeenCalledWith('map')
    expect(onNavigate).toHaveBeenCalledWith('map')
  })
})
