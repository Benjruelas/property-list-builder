import { describe, expect, it } from 'vitest'
import { memberFeatureDeniedMessage } from '../teamFeatures.js'

const team = {
  id: 'team_1',
  ownerId: 'owner-1',
  members: [
    { uid: 'owner-1', role: 'admin' },
    { uid: 'admin-2', role: 'admin' },
    {
      uid: 'restricted',
      role: 'member',
      features: { quotes: false, forms: false, outreach: false, leads: true },
    },
  ],
}

describe('member feature gate', () => {
  it('blocks a restricted member from quotes, forms, and outreach', () => {
    expect(memberFeatureDeniedMessage(team, 'restricted', 'quotes')).toMatch(/access/i)
    expect(memberFeatureDeniedMessage(team, 'restricted', 'forms')).toMatch(/access/i)
    expect(memberFeatureDeniedMessage(team, 'restricted', 'outreach')).toMatch(/access/i)
    expect(memberFeatureDeniedMessage(team, 'restricted', 'leads')).toBeNull()
  })

  it('lets admins and people with no team through', () => {
    expect(memberFeatureDeniedMessage(team, 'owner-1', 'quotes')).toBeNull()
    expect(memberFeatureDeniedMessage(team, 'admin-2', 'forms')).toBeNull()
    expect(memberFeatureDeniedMessage(null, 'restricted', 'quotes')).toBeNull()
  })
})
