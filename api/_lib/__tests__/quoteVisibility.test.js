import { describe, expect, it } from 'vitest'
import { quoteVisibleToUser } from '../quoteVisibility.js'

const member = { uid: 'member-1' }
const owner = { uid: 'owner-1' }
const quote = { id: 'q1', ownerId: 'member-1', leadId: 'lead-1', total: 100 }
const visible = new Set(['lead-1'])

describe('quote visibility', () => {
  it('shows a teammate quote on a lead the viewer can see', () => {
    expect(quoteVisibleToUser(quote, owner, visible)).toBe(true)
    expect(quoteVisibleToUser(quote, member, new Set())).toBe(true)
  })

  it('hides a quote on a lead the viewer cannot see', () => {
    expect(quoteVisibleToUser(quote, owner, new Set())).toBe(false)
    expect(quoteVisibleToUser({ ...quote, leadId: null }, owner, visible)).toBe(false)
    expect(quoteVisibleToUser(quote, { uid: 'stranger' }, new Set(['other']))).toBe(false)
  })
})
