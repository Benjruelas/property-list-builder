import { describe, expect, it } from 'vitest'
import { hiddenMenuFeatureIds } from '../teamFeatures.js'

describe('hidden menu features', () => {
  it('hides quotes, forms, and outreach for a restricted member', () => {
    const hidden = hiddenMenuFeatureIds(
      { teamId: 'team_1', role: 'member' },
      { quotes: false, forms: false, outreach: false, leads: true },
    )
    expect(hidden).toEqual(expect.arrayContaining(['quotes', 'forms', 'outreach']))
    expect(hidden).not.toContain('leads')
  })

  it('hides nothing for an admin or a user with no team', () => {
    expect(hiddenMenuFeatureIds({ role: 'admin' }, { quotes: false })).toEqual([])
    expect(hiddenMenuFeatureIds(null, { quotes: false })).toEqual([])
  })
})
