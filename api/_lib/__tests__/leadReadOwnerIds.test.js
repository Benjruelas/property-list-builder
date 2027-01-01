import { describe, expect, it } from 'vitest'
import { leadReadOwnerIds } from '../leadRepo.js'

const team = {
  id: 'team-1',
  ownerId: 'owner-1',
  members: [
    { uid: 'owner-1', role: 'admin' },
    { uid: 'admin-2', role: 'admin' },
    { uid: 'member-1', role: 'member' },
  ],
}

describe('leadReadOwnerIds', () => {
  it('lets a team admin read teammate shards', () => {
    const ids = leadReadOwnerIds({ uid: 'admin-2' }, { team }, ['shared-owner'])
    expect(ids).toEqual(expect.arrayContaining(['admin-2', 'shared-owner', 'owner-1', 'member-1']))
  })

  it('does not give a member teammate shards', () => {
    expect(leadReadOwnerIds({ uid: 'member-1' }, { team }, [])).toEqual(['member-1'])
  })
})
