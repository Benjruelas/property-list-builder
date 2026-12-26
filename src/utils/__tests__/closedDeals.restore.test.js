import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARCHIVE_RESTORE_FLAG,
  clearClosedDeals,
  planClosedDealsRestore,
  restoreClosedDealsToPipelines,
  saveClosedDeals,
} from '../closedDeals'

function mockLocalStorage() {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

describe('planClosedDealsRestore', () => {
  it('skips deals already on a pipeline and maps archives onto original pipes', () => {
    const pipelines = [
      { id: 'p1', deals: [{ id: 'existing' }] },
      { id: 'p2', deals: [] },
    ]
    const archives = [
      {
        id: 'existing',
        deal: { id: 'existing', status: 'pending', title: 'Skip me' },
        closedFrom: { pipelineId: 'p1' },
        closedAt: 1,
      },
      {
        id: 'd2',
        deal: { id: 'd2', status: 'pending', title: 'Restore me' },
        closedFrom: { pipelineId: 'p2' },
        closedAt: 2,
        stageTime: { open: 100 },
      },
      {
        id: 'd3',
        deal: { id: 'd3', status: 'lost', title: 'Orphan' },
        closedFrom: { pipelineId: 'missing' },
        closedAt: 3,
      },
    ]

    const { byPipelineId, orphans } = planClosedDealsRestore(archives, pipelines)
    expect(byPipelineId.get('p2')).toHaveLength(1)
    expect(byPipelineId.get('p2')[0].id).toBe('d2')
    expect(byPipelineId.get('p2')[0].status).toBe('closed')
    expect(orphans).toHaveLength(1)
    expect(orphans[0].id).toBe('d3')
    expect(orphans[0].status).toBe('lost')
  })
})

describe('restoreClosedDealsToPipelines', () => {
  beforeEach(() => {
    mockLocalStorage()
  })

  it('restores archives then clears the local key', async () => {
    saveClosedDeals([
      {
        id: 'd1',
        deal: { id: 'd1', status: 'pending', title: 'Archived' },
        closedFrom: { pipelineId: 'p1' },
        closedAt: Date.now(),
      },
    ])
    const updatePipeline = vi.fn(async (_getToken, _id, patch) => patch)
    const pipelines = [{ id: 'p1', deals: [] }]

    const result = await restoreClosedDealsToPipelines({
      getToken: async () => 'tok',
      pipelines,
      updatePipeline,
      canWritePipeline: () => true,
    })

    expect(result.restored).toBe(1)
    expect(updatePipeline).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('closed_deals')).toBeNull()
    expect(localStorage.getItem(ARCHIVE_RESTORE_FLAG)).toBe('1')

    const second = await restoreClosedDealsToPipelines({
      getToken: async () => 'tok',
      pipelines,
      updatePipeline,
      canWritePipeline: () => true,
    })
    expect(second.skipped).toBe(true)
    expect(updatePipeline).toHaveBeenCalledTimes(1)
  })

  it('is a no-op when archive is empty', async () => {
    clearClosedDeals()
    const updatePipeline = vi.fn()
    const result = await restoreClosedDealsToPipelines({
      getToken: async () => 'tok',
      pipelines: [{ id: 'p1', deals: [] }],
      updatePipeline,
    })
    expect(result.restored).toBe(0)
    expect(updatePipeline).not.toHaveBeenCalled()
    expect(localStorage.getItem(ARCHIVE_RESTORE_FLAG)).toBe('1')
  })
})
