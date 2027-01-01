import { describe, expect, it } from 'vitest'
import { insertCanonicalPipeline } from '../pipelineStore.js'

const personal = {
  id: 'pipe_user_abc',
  canonicalType: 'deals',
  ownerId: 'abc',
  teamId: null,
  title: 'Deals',
}

describe('insertCanonicalPipeline', () => {
  it('reuses the canonical deals pipe instead of appending a second one', () => {
    const first = insertCanonicalPipeline([], personal)
    expect(first.created).toBe(true)
    expect(first.pipelines).toHaveLength(1)

    const retry = insertCanonicalPipeline(first.pipelines, {
      ...personal,
      id: 'pipe_user_abc',
      deals: [{ id: 'd2' }],
    })
    expect(retry.created).toBe(false)
    expect(retry.pipeline).toBe(personal)
    expect(retry.pipelines).toHaveLength(1)
  })
})
