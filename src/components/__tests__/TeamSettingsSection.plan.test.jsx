// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useBilling', () => ({
  useBilling: () => ({
    canAccessTeams: false,
    billing: { plan: 'growth', entitlements: { teams: false } },
    loading: false,
    entitlements: { teams: false },
  }),
}))

import { TeamSettingsSection } from '../TeamSettingsSection.jsx'

describe('TeamSettingsSection plan message', () => {
  it('tells a Growth user that teams need the Team plan', () => {
    render(
      <TeamSettingsSection
        currentUser={{ uid: 'solo', email: 'solo@example.com' }}
        getToken={async () => 'token'}
        teams={[]}
        defaultOpen
      />,
    )
    expect(screen.getByText('Teams need the Team plan.')).toBeTruthy()
  })
})
