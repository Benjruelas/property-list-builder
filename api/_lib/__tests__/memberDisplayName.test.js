import { describe, expect, it } from 'vitest'
import { pickMemberDisplayName, resolveMemberDisplayName } from '../memberDisplayName.js'

describe('member display names', () => {
  it('prefers the profile name, then Firebase, then the email local part', () => {
    const email = 'zm7g6jts+ks-admin@gmail.com'
    expect(pickMemberDisplayName({
      profileName: 'Casey Owner',
      authName: 'Other Name',
      email,
    })).toBe('Casey Owner')
    expect(pickMemberDisplayName({ authName: 'Sam Rivera', email })).toBe('Sam Rivera')
    expect(pickMemberDisplayName({ email })).toBe('zm7g6jts+ks-admin')
  })

  it('loads the profile before Firebase and caches the result', async () => {
    const reads = { profile: 0, auth: 0 }
    const cache = new Map()
    const member = { uid: 'owner-1', email: 'zm7g6jts+ks-owner@gmail.com' }
    const deps = {
      cache,
      readProfile: async () => {
        reads.profile += 1
        return 'Casey Owner'
      },
      readAuthName: async () => {
        reads.auth += 1
        return 'Should not be used'
      },
    }
    expect(await resolveMemberDisplayName(member, deps)).toBe('Casey Owner')
    expect(await resolveMemberDisplayName(member, deps)).toBe('Casey Owner')
    expect(reads).toEqual({ profile: 1, auth: 0 })
  })

  it('uses Firebase when the profile has no name', async () => {
    const name = await resolveMemberDisplayName(
      { uid: 'sam-1', email: 'zm7g6jts+ks-member@gmail.com' },
      {
        readProfile: async () => '',
        readAuthName: async () => 'Sam Rivera',
      },
    )
    expect(name).toBe('Sam Rivera')
  })
})
