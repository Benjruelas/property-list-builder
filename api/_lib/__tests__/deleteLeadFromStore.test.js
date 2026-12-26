import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../flags.js', () => ({
  flags: {
    LEADS_SHARDED: () => 'on',
    LEADS_LOCK: () => false,
    VERSIONED_POLL: () => true,
  },
}))

vi.mock('../kvBootstrap.js', () => ({
  kv: null,
  kvAvailable: false,
}))

vi.mock('../localDevPersistence.js', () => ({
  readLocalDevArray: vi.fn(async (_key, fallback) => fallback || []),
  writeLocalDevArray: vi.fn(async () => {}),
}))

const getOwnerLeads = vi.fn()
const saveOwnerLeads = vi.fn(async () => {})
const getLeadOwnerId = vi.fn()
const removeLeadIndex = vi.fn(async () => {})
const syncSharedIndexForLead = vi.fn(async () => {})
const writeLeadToShards = vi.fn(async () => {})
const appendLeadsToShards = vi.fn(async () => {})

vi.mock('../leadRepo.js', () => ({
  writeLeadToShards: (...args) => writeLeadToShards(...args),
  appendLeadsToShards: (...args) => appendLeadsToShards(...args),
  removeLeadIndex: (...args) => removeLeadIndex(...args),
  syncSharedIndexForLead: (...args) => syncSharedIndexForLead(...args),
  getLeadOwnerId: (...args) => getLeadOwnerId(...args),
  getOwnerLeads: (...args) => getOwnerLeads(...args),
  saveOwnerLeads: (...args) => saveOwnerLeads(...args),
}))

vi.mock('../entityLeadStore.js', () => ({
  writeLeadEntities: vi.fn(async () => {}),
  deleteLeadEntity: vi.fn(async () => {}),
}))

vi.mock('../teams.js', () => ({
  getAllTeams: vi.fn(async () => []),
}))

const bumpLeadsVersionsForResource = vi.fn(async () => {})
vi.mock('../dataVersion.js', () => ({
  bumpLeadsVersionsForResource: (...args) => bumpLeadsVersionsForResource(...args),
}))

describe('deleteLeadFromStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  it('removes the lead from the owner shard and bumps data versions', async () => {
    const lead = {
      id: 'lead_1',
      ownerId: 'owner_uid',
      firstName: 'Ada',
      lastName: 'Lovelace',
    }
    const { readLocalDevArray, writeLocalDevArray } = await import('../localDevPersistence.js')
    readLocalDevArray.mockResolvedValue([lead])
    getOwnerLeads.mockResolvedValue([lead, { id: 'other', ownerId: 'owner_uid' }])
    getLeadOwnerId.mockResolvedValue('owner_uid')

    const { deleteLeadFromStore } = await import('../leadStore.js')
    const removed = await deleteLeadFromStore('lead_1')

    expect(removed).toEqual(lead)
    expect(writeLocalDevArray).toHaveBeenCalledWith(
      'user_leads',
      expect.not.arrayContaining([expect.objectContaining({ id: 'lead_1' })]),
    )
    expect(saveOwnerLeads).toHaveBeenCalledWith(
      'owner_uid',
      [{ id: 'other', ownerId: 'owner_uid' }],
    )
    expect(removeLeadIndex).toHaveBeenCalledWith('lead_1')
    expect(bumpLeadsVersionsForResource).toHaveBeenCalledWith(
      null,
      { prevResource: lead },
    )
  })

  it('cleans a shard-only orphan when monolith already lacks the lead', async () => {
    const lead = { id: 'ghost_1', ownerId: 'owner_uid', firstName: 'Ghost' }
    const { readLocalDevArray } = await import('../localDevPersistence.js')
    readLocalDevArray.mockResolvedValue([])
    getLeadOwnerId.mockResolvedValue('owner_uid')
    getOwnerLeads.mockResolvedValue([lead])

    const { deleteLeadFromStore } = await import('../leadStore.js')
    const removed = await deleteLeadFromStore('ghost_1')

    expect(removed).toEqual(lead)
    expect(saveOwnerLeads).toHaveBeenCalledWith('owner_uid', [])
    expect(syncSharedIndexForLead).toHaveBeenCalledWith(null, lead, [])
    expect(bumpLeadsVersionsForResource).toHaveBeenCalledWith(
      null,
      { prevResource: lead },
    )
    expect(removeLeadIndex).toHaveBeenCalledWith('ghost_1')
  })
})
