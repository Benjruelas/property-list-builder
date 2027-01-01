import { beforeEach, describe, expect, it, vi } from 'vitest'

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
      await new Promise((resolve) => setTimeout(resolve, 8))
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

vi.mock('../localDevPersistence.js', () => ({
  readLocalDevArray: async () => [],
  writeLocalDevArray: async () => {},
}))

vi.mock('../leadRepo.js', () => ({
  writeLeadToShards: async () => {},
  appendLeadsToShards: async () => {},
  removeLeadIndex: async () => {},
  syncSharedIndexForLead: async () => {},
  getLeadOwnerId: async () => null,
  getOwnerLeads: async () => [],
  saveOwnerLeads: async () => {},
}))

vi.mock('../entityLeadStore.js', () => ({
  writeLeadEntities: async () => {},
  deleteLeadEntity: async () => {},
}))

vi.mock('../teams.js', () => ({
  getAllTeams: async () => [],
}))

vi.mock('../dataVersion.js', () => ({
  bumpLeadsVersionsForResource: async () => {},
}))

process.env.FLAG_LISTS_LOCK = '1'
process.env.FLAG_FORM_TEMPLATES_LOCK = '1'
process.env.FLAG_PATHS_LOCK = '1'
process.env.FLAG_TASKS_LOCK = '1'
process.env.FLAG_LEADS_LOCK = '1'

import { mutateLists, LISTS_KV_KEY } from '../listStore.js'
import { mutateQuotes, QUOTES_KV_KEY } from '../quoteStore.js'
import { mutateFormTemplates, FORM_TEMPLATES_KV_KEY } from '../formTemplateStore.js'
import { mutatePaths, PATHS_KV_KEY } from '../pathStore.js'
import { mutateTasks, TASKS_KV_KEY } from '../taskStore.js'
import { mutateLeads, LEADS_KV_KEY } from '../leadStore.js'
import { mutatePhotoReports, REPORTS_KV_KEY } from '../reportStore.js'
import { mutateOutreachTemplates, OUTREACH_TEMPLATES_KV_KEY } from '../outreachTemplateStore.js'

function seed(key, rows) {
  store.set(key, clone(rows))
}

function read(key) {
  const value = store.get(key)
  if (typeof value === 'string') return JSON.parse(value)
  return Array.isArray(value) ? value : []
}

async function parallelDeletes(mutate, key, ids) {
  await Promise.all(ids.map((id) => mutate((current) => current.filter((row) => row.id !== id))))
  return read(key)
}

const collections = [
  { name: 'lists', key: LISTS_KV_KEY, mutate: mutateLists },
  { name: 'quotes', key: QUOTES_KV_KEY, mutate: mutateQuotes },
  { name: 'forms', key: FORM_TEMPLATES_KV_KEY, mutate: mutateFormTemplates },
  { name: 'paths', key: PATHS_KV_KEY, mutate: mutatePaths },
  { name: 'tasks', key: TASKS_KV_KEY, mutate: mutateTasks },
  { name: 'leads', key: LEADS_KV_KEY, mutate: (fn) => mutateLeads(fn) },
  { name: 'photo reports', key: REPORTS_KV_KEY, mutate: mutatePhotoReports },
  { name: 'outreach templates', key: OUTREACH_TEMPLATES_KV_KEY, mutate: mutateOutreachTemplates },
]

describe('concurrent collection deletes', () => {
  beforeEach(() => {
    store.clear()
  })

  for (const collection of collections) {
    it(`leaves zero ${collection.name} after 3 rounds of 10 parallel deletes`, async () => {
      for (let round = 0; round < 3; round++) {
        const rows = Array.from({ length: 10 }, (_, i) => ({ id: `${collection.name}-${round}-${i}` }))
        seed(collection.key, rows)
        const remaining = await parallelDeletes(collection.mutate, collection.key, rows.map((row) => row.id))
        expect(remaining).toEqual([])
      }
    })

    it(`keeps unrelated ${collection.name} when creates and deletes overlap`, async () => {
      seed(collection.key, [{ id: 'keep-1' }, { id: 'drop-1' }, { id: 'keep-2' }])
      await Promise.all([
        collection.mutate((current) => current.filter((row) => row.id !== 'drop-1')),
        collection.mutate((current) => [...current, { id: 'new-1' }]),
        collection.mutate((current) => current.filter((row) => row.id !== 'missing')),
      ])
      const ids = read(collection.key).map((row) => row.id).sort()
      expect(ids).toEqual(['keep-1', 'keep-2', 'new-1'])
    })
  }
})
