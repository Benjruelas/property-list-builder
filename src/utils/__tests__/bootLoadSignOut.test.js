import { afterEach, describe, expect, it } from 'vitest'
import { endAuthSession, resetAuthSessionForTests } from '../authSession.js'
import { fetchTagRegistry } from '../tags.js'
import { fetchLists } from '../lists.js'
import { fetchPaths } from '../paths.js'
import { fetchTemplates } from '../forms.js'
import { fetchPipelines, updatePipeline } from '../pipelines.js'
import { fetchLeads } from '../leads.js'
import { fetchNotifications } from '../notifications.js'
import { fetchFeed } from '../feed.js'
import { fetchTeamContext } from '../teams.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  resetAuthSessionForTests()
})

function accessControlFetch() {
  throw new TypeError('Fetch API cannot load /api/tags due to access control checks.')
}

describe('boot loaders on sign-out', () => {
  it('swallows a WebKit access-control failure for tags and the other boot reads', async () => {
    globalThis.fetch = accessControlFetch
    await expect(fetchTagRegistry(async () => 'token')).resolves.toMatchObject({ leads: [] })
    await expect(fetchLists(async () => 'token')).resolves.toEqual([])
    await expect(fetchPaths(async () => 'token')).resolves.toEqual([])
    await expect(fetchTemplates(async () => 'token')).resolves.toEqual([])
    await expect(fetchPipelines(async () => 'token')).resolves.toEqual([])
    await expect(fetchLeads(async () => 'token')).resolves.toEqual([])
    endAuthSession()
    await expect(updatePipeline(async () => 'token', 'pipe-1', { title: 'Pipes' })).resolves.toBeNull()
    await expect(fetchNotifications(async () => 'token')).resolves.toEqual({ notifications: [], unreadCount: 0 })
    await expect(fetchFeed(async () => 'token')).resolves.toEqual({ items: [], unreadCount: 0, teams: [] })
    await expect(fetchTeamContext(async () => 'token')).resolves.toEqual({
      teams: [],
      membership: null,
      pendingInvites: [],
    })
  })

  it('still reports a real list failure while signed in', async () => {
    globalThis.fetch = async () => {
      throw new Error('database unavailable')
    }
    await expect(fetchLists(async () => 'token')).rejects.toThrow(/database unavailable/)
  })

  it('does not call the network after sign-out', async () => {
    let calls = 0
    globalThis.fetch = async () => {
      calls += 1
      return { ok: true, status: 200, json: async () => ({ lists: [] }), headers: { get: () => null } }
    }
    endAuthSession()
    await fetchLists(async () => 'token')
    await fetchTagRegistry(async () => 'token')
    await fetchPaths(async () => 'token')
    await fetchTemplates(async () => 'token')
    await fetchPipelines(async () => 'token')
    await fetchNotifications(async () => 'token')
    expect(calls).toBe(0)
  })
})
