import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * W045: claim writes sharedMemberUids on one instance, then an immediate PATCH
 * on another instance must not authorize from that instance's 3s read cache.
 */

const { store, sets, authUser } = vi.hoisted(() => ({
  store: new Map(),
  sets: new Map(),
  authUser: { current: null },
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
    get: async (key) => (store.has(key) ? clone(store.get(key)) : null),
    del: async (key) => (store.delete(key) ? 1 : 0),
    sadd: async (key, ...members) => {
      const next = sets.get(key) || new Set()
      for (const member of members.flat()) next.add(member)
      sets.set(key, next)
      return members.length
    },
    smembers: async (key) => [...(sets.get(key) || [])],
    srem: async (key, ...members) => {
      const next = sets.get(key)
      if (!next) return 0
      let removed = 0
      for (const member of members.flat()) {
        if (next.delete(member)) removed += 1
      }
      return removed
    },
    eval: async (_script, keys) => {
      const key = Array.isArray(keys) ? keys[0] : null
      if (key) store.delete(key)
      return 1
    },
  },
}))

vi.mock('../localDevPersistence.js', () => ({
  readLocalDevArray: async (_key, fallback = []) => fallback,
  writeLocalDevArray: async () => {},
  useLocalDevFiles: () => false,
  shouldMirrorToLocalFiles: () => false,
}))

vi.mock('../auth.js', () => ({
  authenticate: async () => ({ user: authUser.current, allowDevBypass: false, idToken: 'test' }),
}))

vi.mock('../teams.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getAllTeams: async () => [],
  }
})

vi.mock('../activityLog.js', () => ({
  logTeamActivity: async () => {},
  actorLabel: (user) => user?.email?.split('@')[0] || 'Someone',
  teamIdsFromResource: () => [],
}))

import leadsHandler from '../../leads.js'
import listsHandler from '../../lists.js'
import { getAllLeads, LEADS_KV_KEY } from '../leadStore.js'
import { getAllLists, LISTS_KV_KEY } from '../listStore.js'

const OWNER = { uid: 'owner-w045', email: 'owner-w045@example.com' }
const CLAIMER = { uid: 'solo2-w045', email: 'solo2-w045@example.com' }

function mockRes() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

async function invoke(handler, { method, body = {}, query = {}, user }) {
  authUser.current = user
  const res = mockRes()
  await handler({ method, body, query, headers: {} }, res)
  return res
}

function unsharedLead() {
  return {
    id: 'lead-w045',
    firstName: 'Claim',
    lastName: 'Target',
    address: '100 Cache St',
    ownerId: OWNER.uid,
    ownerEmail: OWNER.email,
    visibility: 'private',
    sharedMemberUids: [],
    sharedWith: [],
    teamShares: [],
    status: 'new',
    activity: [],
    photos: [],
    files: [],
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  }
}

function claimedLead(lead) {
  return {
    ...lead,
    visibility: 'members',
    sharedMemberUids: [CLAIMER.uid],
    updatedAt: '2027-01-01T00:00:01.000Z',
  }
}

/** Simulate another serverless instance writing the claim without touching this cache. */
function writeClaimFromOtherInstance(lead) {
  const claimed = claimedLead(lead)
  store.set(LEADS_KV_KEY, [claimed])
  store.set(`leads:${OWNER.uid}`, [claimed])
  store.set(`lead-index:${lead.id}`, OWNER.uid)
  store.set(`lead-entity:${lead.id}`, claimed)
  sets.set(`shared-leads:${CLAIMER.uid}`, new Set([OWNER.uid]))
  return claimed
}

describe('W045 claim then immediate edit', () => {
  const originalShardFlag = process.env.FLAG_LEADS_SHARDED

  beforeEach(() => {
    store.clear()
    sets.clear()
    authUser.current = CLAIMER
    process.env.FLAG_LEADS_SHARDED = 'on'
  })

  afterEach(() => {
    if (originalShardFlag === undefined) delete process.env.FLAG_LEADS_SHARDED
    else process.env.FLAG_LEADS_SHARDED = originalShardFlag
  })

  it('lets the claimer PATCH after GET while this instance still holds a pre-claim cache', async () => {
    const lead = unsharedLead()
    store.set(LEADS_KV_KEY, [lead])
    store.set(`leads:${OWNER.uid}`, [lead])
    store.set(`lead-index:${lead.id}`, OWNER.uid)
    store.set(`lead-entity:${lead.id}`, lead)

    const warmed = await getAllLeads()
    expect(warmed[0].sharedMemberUids).toEqual([])

    writeClaimFromOtherInstance(lead)

    const stale = await getAllLeads()
    expect(stale[0].sharedMemberUids).toEqual([])

    const read = await invoke(leadsHandler, {
      method: 'GET',
      query: { leadId: lead.id },
      user: CLAIMER,
    })
    expect(read.statusCode).toBe(200)
    expect(read.body.lead.id).toBe(lead.id)

    const edit = await invoke(leadsHandler, {
      method: 'PATCH',
      body: { leadId: lead.id, notes: 'edited after claim' },
      user: CLAIMER,
    })
    expect(edit.statusCode).toBe(200)
    expect(edit.body.lead.notes).toBe('edited after claim')
    expect(edit.body.lead.sharedMemberUids).toContain(CLAIMER.uid)
  })

  it('lets a newly shared collaborator PATCH a list while this instance cache is stale', async () => {
    const list = {
      id: 'list-w045',
      name: 'Shared list',
      ownerId: OWNER.uid,
      ownerEmail: OWNER.email,
      visibility: 'private',
      sharedMemberUids: [],
      sharedWith: [],
      teamShares: [],
      parcels: [],
    }
    store.set(LISTS_KV_KEY, [list])
    const warmed = await getAllLists()
    expect(warmed[0].sharedMemberUids).toEqual([])

    store.set(LISTS_KV_KEY, [{
      ...list,
      visibility: 'members',
      sharedMemberUids: [CLAIMER.uid],
    }])

    const stale = await getAllLists()
    expect(stale[0].sharedMemberUids).toEqual([])

    const edit = await invoke(listsHandler, {
      method: 'PATCH',
      body: { listId: list.id, parcels: [{ id: 'p1', address: '1 Main' }] },
      user: CLAIMER,
    })
    expect(edit.statusCode).toBe(200)
    expect(edit.body.list.parcels).toHaveLength(1)
  })
})
