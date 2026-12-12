import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store, invites } = vi.hoisted(() => ({
  store: new Map(),
  invites: new Map(),
}))

function clone(value) {
  if (value == null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value))
}

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    set: async (key, value, opts = {}) => {
      if ((opts.nx || opts.NX) && store.has(key)) return null
      store.set(key, clone(value))
      return 'OK'
    },
    get: async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 25))
      return store.has(key) ? clone(store.get(key)) : null
    },
    del: async (key) => (store.delete(key) ? 1 : 0),
    eval: async (_script, keys) => {
      const key = Array.isArray(keys) ? keys[0] : null
      if (key) store.delete(key)
      return 1
    },
  },
}))

vi.mock('../auth.js', () => ({
  authenticate: async (req) => ({ user: req.user, allowDevBypass: false, idToken: null }),
}))

vi.mock('../teamInvites.js', () => ({
  findInviteById: async (id) => invites.get(id) || null,
  getInvitesForEmail: async (email) => (
    [...invites.values()].filter((invite) => invite.email === email && invite.status === 'pending')
  ),
  updateInviteStatus: async (id, status) => {
    const invite = invites.get(id)
    if (!invite) return null
    invite.status = status
    return invite
  },
  getInvitesForTeam: async () => [],
  createInvite: async () => null,
  cancelInvitesForTeamEmail: async () => {},
}))

import { addTeamMemberAtomic, getAllTeams, saveAllTeams } from '../teams.js'
import handler from '../../teams.js'

function teamRecord(seatLimit) {
  return {
    id: 'team_1',
    name: 'Crew',
    ownerId: 'owner',
    ownerEmail: 'owner@example.com',
    members: [{ uid: 'owner', email: 'owner@example.com', role: 'admin' }],
    seatLimit,
    allowExternalSharing: false,
  }
}

function member(uid) {
  return {
    uid,
    email: `${uid}@example.com`,
    role: 'member',
    joinedAt: '2026-12-11T00:00:00.000Z',
    addedBy: 'owner',
  }
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

describe('team seat checks are atomic', () => {
  beforeEach(async () => {
    store.clear()
    invites.clear()
    await saveAllTeams([teamRecord(2)])
  })

  it('keeps every successful add and refuses the seat that would go over the limit', async () => {
    const [first, second] = await Promise.all([
      addTeamMemberAtomic('team_1', member('user-a')),
      addTeamMemberAtomic('team_1', member('user-b')),
    ])
    const stored = (await getAllTeams())[0].members
    const successes = [first, second].filter((result) => result.ok && !result.alreadyMember)
    expect(stored.length).toBeLessThanOrEqual(2)
    expect(successes).toHaveLength(1)
    expect(stored.map((row) => row.uid)).toContain(successes[0] === first ? 'user-a' : 'user-b')
    expect([first, second].some((result) => result.code === 'seat_limit')).toBe(true)
  })

  it('persists both members when two seats are free', async () => {
    await saveAllTeams([teamRecord(3)])
    const [first, second] = await Promise.all([
      addTeamMemberAtomic('team_1', member('user-a')),
      addTeamMemberAtomic('team_1', member('user-b')),
    ])
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    const uids = (await getAllTeams())[0].members.map((row) => row.uid).sort()
    expect(uids).toEqual(['owner', 'user-a', 'user-b'])
  })

  it('accept-invite cannot exceed the seat limit when two invites are accepted together', async () => {
    invites.set('inv-a', {
      id: 'inv-a',
      teamId: 'team_1',
      email: 'user-a@example.com',
      status: 'pending',
      invitedByUid: 'owner',
    })
    invites.set('inv-b', {
      id: 'inv-b',
      teamId: 'team_1',
      email: 'user-b@example.com',
      status: 'pending',
      invitedByUid: 'owner',
    })

    const accept = (uid, inviteId) => {
      const res = mockRes()
      return handler({
        method: 'PATCH',
        headers: {},
        user: { uid, email: `${uid}@example.com` },
        body: { action: 'accept-invite', inviteId },
      }, res).then(() => res)
    }

    const [resA, resB] = await Promise.all([
      accept('user-a', 'inv-a'),
      accept('user-b', 'inv-b'),
    ])
    const statuses = [resA.statusCode, resB.statusCode].sort()
    expect(statuses).toEqual([200, 400])
    const stored = (await getAllTeams())[0].members
    expect(stored).toHaveLength(2)
    const winner = resA.statusCode === 200 ? 'user-a' : 'user-b'
    expect(stored.map((row) => row.uid)).toContain(winner)
    expect(stored.map((row) => row.uid)).not.toContain(winner === 'user-a' ? 'user-b' : 'user-a')
  })
})
