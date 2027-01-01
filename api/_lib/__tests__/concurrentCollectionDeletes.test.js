import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Production-like concurrency: collection locks on, delayed KV reads so
 * overlapping handlers observe the same snapshot unless writes are atomic.
 *
 * TODO(#296): 10 parallel deletes currently leave survivors on main because
 * quote/form/path/task handlers write a stale whole-collection snapshot, and
 * list/form/path/task locks fall back to unlocked writes. Flip the expected-fail
 * cases to normal assertions after qa/main-w044-atomic-writes merges.
 *
 * Lists DELETE already mutates by id under the lists lock, so that case is a
 * live assertion. Paths and tasks still leave survivors and are expected-fail
 * until #296. Quotes and forms are also expected-fail once the plan-gate mock
 * lets those handlers overlap.
 */
const PR_296_MERGED = false

const { store } = vi.hoisted(() => ({
  store: new Map(),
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
      // Snapshot first so overlapping readers share the pre-write collection even if
      // timer callbacks resume one handler at a time.
      const value = store.has(key) ? clone(store.get(key)) : null
      if (/^user_(quotes|lists|form_templates|paths|tasks)$/.test(key) || String(key).startsWith('lock:')) {
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
      return value
    },
    del: async (key) => (store.delete(key) ? 1 : 0),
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

const OWNER = { uid: 'owner-1', email: 'owner@example.com' }

vi.mock('../auth.js', () => ({
  authenticate: async () => ({ user: OWNER, allowDevBypass: false, idToken: 'test' }),
}))

vi.mock('../apiAuth.js', () => ({
  requireAuth: async () => OWNER,
}))

vi.mock('../teams.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getAllTeams: async () => [],
  }
})

vi.mock('../billingStore.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    requirePlanFeature: async () => true,
  }
})

vi.mock('../memberFeatureGate.js', () => ({
  denyMemberFeature: async () => false,
}))

vi.mock('../quoteInvites.js', () => ({
  deleteQuoteInvitesForQuote: async () => {},
}))

vi.mock('../activityLog.js', () => ({
  logTeamActivity: async () => {},
  actorLabel: () => 'Owner',
  teamIdsFromResource: () => [],
}))

vi.mock('../shareNotifications.js', () => ({
  runResourceShareNotifications: async () => {},
}))

import listsHandler from '../../lists.js'
import quotesHandler from '../../quotes.js'
import formsHandler from '../../forms.js'
import pathsHandler from '../../paths.js'
import tasksHandler from '../../tasks.js'
import { saveAllLists, LISTS_KV_KEY } from '../listStore.js'
import { saveAllQuotes, QUOTES_KV_KEY } from '../quoteStore.js'
import { saveAllFormTemplates, FORM_TEMPLATES_KV_KEY } from '../formTemplateStore.js'
import { saveAllPaths, PATHS_KV_KEY } from '../pathStore.js'
import { saveAllTasks, TASKS_KV_KEY } from '../taskStore.js'

function mockRes() {
  const res = {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(key, value) {
      this.headers[key] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
    end() {
      return this
    },
  }
  return res
}

function readArray(key) {
  const raw = store.get(key)
  if (raw == null) return []
  if (typeof raw === 'string') return raw ? JSON.parse(raw) : []
  return Array.isArray(raw) ? raw : []
}

function owned(id, extra = {}) {
  return {
    id,
    ownerId: OWNER.uid,
    ownerEmail: OWNER.email,
    visibility: 'private',
    ...extra,
  }
}

async function invoke(handler, method, body) {
  const res = mockRes()
  await handler({ method, body, headers: {}, query: {} }, res)
  return res
}

async function parallelDeletes(handler, bodyForId, ids) {
  await Promise.all(ids.map((id) => invoke(handler, 'DELETE', bodyForId(id))))
}

const deleteCases = [
  {
    name: 'lists',
    key: LISTS_KV_KEY,
    seed: (ids) => saveAllLists(ids.map((id) => owned(id, { name: id, parcels: [] }))),
    handler: listsHandler,
    bodyForId: (id) => ({ listId: id }),
    expectFailUntil296: false,
  },
  {
    name: 'quotes',
    key: QUOTES_KV_KEY,
    seed: (ids) => saveAllQuotes(ids.map((id) => owned(id, { title: id, lineItems: [], status: 'draft' }))),
    handler: quotesHandler,
    bodyForId: (id) => ({ quoteId: id }),
    expectFailUntil296: true,
  },
  {
    name: 'forms',
    key: FORM_TEMPLATES_KV_KEY,
    seed: (ids) => saveAllFormTemplates(ids.map((id) => owned(id, { name: id, fields: [] }))),
    handler: formsHandler,
    bodyForId: (id) => ({ templateId: id }),
    expectFailUntil296: true,
  },
  {
    name: 'paths',
    key: PATHS_KV_KEY,
    seed: (ids) => saveAllPaths(ids.map((id) => owned(id, { name: id, points: [] }))),
    handler: pathsHandler,
    bodyForId: (id) => ({ pathId: id }),
    expectFailUntil296: true,
  },
  {
    name: 'tasks',
    key: TASKS_KV_KEY,
    seed: (ids) => saveAllTasks(ids.map((id) => owned(id, { title: id }))),
    handler: tasksHandler,
    bodyForId: (id) => ({ taskId: id }),
    expectFailUntil296: true,
  },
]

describe('API concurrency: collection deletes and list creates', () => {
  beforeEach(() => {
    store.clear()
    process.env.FLAG_LISTS_LOCK = '1'
    process.env.FLAG_PATHS_LOCK = '1'
    process.env.FLAG_FORM_TEMPLATES_LOCK = '1'
    process.env.FLAG_TASKS_LOCK = '1'
  })

  for (const testCase of deleteCases) {
    const run = (!PR_296_MERGED && testCase.expectFailUntil296) ? it.fails : it
    run(`10 parallel ${testCase.name} deletes leave 0 survivors`, async () => {
      const ids = Array.from({ length: 10 }, (_, i) => `${testCase.name}-${i + 1}`)
      await testCase.seed(ids)
      expect(readArray(testCase.key)).toHaveLength(10)
      // Store modules cache reads for 3s. Expire that so each handler clones KV.
      await new Promise((resolve) => setTimeout(resolve, 3100))

      await parallelDeletes(testCase.handler, testCase.bodyForId, ids)

      expect(readArray(testCase.key)).toHaveLength(0)
    })
  }

  it('concurrent list creates all persist', async () => {
    await saveAllLists([])
    const names = Array.from({ length: 10 }, (_, i) => `Concurrent list ${i + 1}`)
    const results = await Promise.all(names.map((name) => invoke(listsHandler, 'POST', { name })))

    for (const res of results) {
      expect(res.statusCode).toBeGreaterThanOrEqual(200)
      expect(res.statusCode).toBeLessThan(300)
    }

    const stored = readArray(LISTS_KV_KEY)
    expect(stored).toHaveLength(10)
    expect(stored.map((row) => row.name).sort()).toEqual([...names].sort())
  })
})
