import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { teamsPlanUpgradeMessage } from '../billing.js'

const growthBilling = { plan: 'growth', entitlements: { teams: false } }
const teamBilling = { plan: 'team', entitlements: { teams: true } }

describe('teamsPlanUpgradeMessage', () => {
  it('tells a Growth user that teams need the Team plan', () => {
    expect(teamsPlanUpgradeMessage({
      billing: growthBilling,
      canAccessTeams: false,
      hasTeamMembership: false,
    })).toBe('Teams need the Team plan.')
  })

  it('stays quiet while billing is still loading and for plans that include teams', () => {
    expect(teamsPlanUpgradeMessage({
      billing: null,
      canAccessTeams: false,
      hasTeamMembership: false,
    })).toBe('')
    expect(teamsPlanUpgradeMessage({
      billing: teamBilling,
      canAccessTeams: true,
      hasTeamMembership: false,
    })).toBe('')
    expect(teamsPlanUpgradeMessage({
      billing: growthBilling,
      canAccessTeams: false,
      hasTeamMembership: true,
    })).toBe('')
  })

  it('renders that sentence in Settings → Team', () => {
    const source = readFileSync('src/components/TeamSettingsSection.jsx', 'utf8')
    expect(source).toContain('teamsPlanUpgradeMessage')
    expect(source).toContain('{teamPlanMessage}')
  })
})
