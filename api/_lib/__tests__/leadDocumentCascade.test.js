import { describe, expect, it } from 'vitest'
import { splitRowsByLead } from '../leadDocumentCascade.js'

describe('lead delete cascade', () => {
  it('removes quotes and reports linked to the deleted lead and keeps the rest', () => {
    const rows = [
      { id: 'q1', leadId: 'lead-1' },
      { id: 'q2', leadId: 'lead-2' },
      { id: 'r1', leadId: 'lead-1' },
      { id: 'form-invite', leadId: 'lead-1' },
    ]
    const { kept, removed } = splitRowsByLead(rows, 'lead-1')
    expect(removed.map((row) => row.id)).toEqual(['q1', 'r1', 'form-invite'])
    expect(kept.map((row) => row.id)).toEqual(['q2'])
  })
})
