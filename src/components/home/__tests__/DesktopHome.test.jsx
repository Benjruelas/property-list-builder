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
