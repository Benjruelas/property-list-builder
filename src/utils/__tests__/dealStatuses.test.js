import { describe, expect, it } from 'vitest'
import {
  canEditDealStatuses,
  canRemoveDealStatus,
  isLostDealStatus,
  isTerminalDealStatus,
  isWonDealStatus,
  normalizeDealStatuses,
  PROTECTED_DEAL_STATUS_IDS,
  resolveDealStatuses,
  slugifyDealStatusId,
} from '../dealStatuses'

describe('normalizeDealStatuses', () => {
  it('keeps required open, closed (Won), and lost statuses and applies custom labels', () => {
    const result = normalizeDealStatuses([{ id: 'open', label: 'New Deal' }])

    expect(result.find((status) => status.id === 'open')?.label).toBe('New Deal')
    expect(result.find((status) => status.id === 'closed')?.label).toBe('Won')
    expect(result.some((status) => status.id === 'lost')).toBe(true)
    expect(result.map((s) => s.id).slice(0, 1)).toEqual(['open'])
    expect(result.map((s) => s.id).slice(-2)).toEqual(['closed', 'lost'])
  })

  it('relabels legacy Closed to Won', () => {
    const result = normalizeDealStatuses([
      { id: 'open', label: 'Open' },
      { id: 'closed', label: 'Closed' },
    ])
    expect(result.find((s) => s.id === 'closed')?.label).toBe('Won')
  })

  it('rejects invalid records', () => {
    const result = normalizeDealStatuses([
      { id: 'not valid', label: 'Invalid' },
      { id: 'qualified', label: '' },
    ])

    expect(result.some((status) => status.id === 'not valid')).toBe(false)
    expect(result.some((status) => status.id === 'qualified')).toBe(false)
  })

  it('always injects lost even when omitted from a custom registry', () => {
    const result = normalizeDealStatuses([
      { id: 'open', label: 'Open' },
      { id: 'closed', label: 'Won' },
    ])

    expect(result.map((status) => status.id)).toEqual(['open', 'closed', 'lost'])
  })

  it('preserves autoTasks on statuses', () => {
    const result = normalizeDealStatuses([
      {
        id: 'open',
        label: 'Open',
        autoTasks: [{ id: 't1', title: 'Kickoff', dueDaysOffset: 0 }],
      },
      { id: 'closed', label: 'Won' },
    ])
    expect(result.find((s) => s.id === 'open')?.autoTasks?.[0]?.title).toBe('Kickoff')
  })

  it('preserves a known palette color and falls back when missing or invalid', () => {
    const pink = 'bg-pink-500/20 text-pink-200 border-pink-400/40'
    const withColor = normalizeDealStatuses([
      { id: 'open', label: 'Open', color: pink },
      { id: 'closed', label: 'Won' },
    ])
    expect(withColor.find((s) => s.id === 'open')?.color).toBe(pink)

    const withoutColor = normalizeDealStatuses([
      { id: 'open', label: 'Started' },
      { id: 'closed', label: 'Won' },
    ])
    expect(withoutColor.find((s) => s.id === 'open')?.color).toBe(
      'bg-slate-500/25 text-slate-200 border-slate-400/40',
    )

    const invalid = normalizeDealStatuses([
      { id: 'open', label: 'Open', color: 'totally-invalid' },
      { id: 'closed', label: 'Won' },
    ])
    expect(invalid.find((s) => s.id === 'open')?.color).toBe(
      'bg-slate-500/25 text-slate-200 border-slate-400/40',
    )
  })
})

describe('terminal deal status helpers', () => {
  it('identifies won, lost, and terminal statuses', () => {
    expect(isWonDealStatus('closed')).toBe(true)
    expect(isWonDealStatus('lost')).toBe(false)
    expect(isLostDealStatus('lost')).toBe(true)
    expect(isTerminalDealStatus('closed')).toBe(true)
    expect(isTerminalDealStatus('lost')).toBe(true)
    expect(isTerminalDealStatus('open')).toBe(false)
  })
})

describe('resolveDealStatuses', () => {
  it('uses team statuses instead of personal statuses for team members', () => {
    const result = resolveDealStatuses({
      settings: { dealStatuses: [{ id: 'open', label: 'Personal' }] },
      teams: [{ id: 'team-1', dealStatuses: [{ id: 'open', label: 'Team Open' }] }],
      teamMembership: { teamId: 'team-1', role: 'member' },
    })

    expect(result.find((status) => status.id === 'open')?.label).toBe('Team Open')
  })

  it('uses personal statuses for solo users', () => {
    const result = resolveDealStatuses({
      settings: { dealStatuses: [{ id: 'open', label: 'Solo Open' }] },
    })

    expect(result.find((status) => status.id === 'open')?.label).toBe('Solo Open')
  })
})

describe('deal status editing helpers', () => {
  it('allows solo users and admins to edit, but not members', () => {
    expect(canEditDealStatuses(null)).toBe(true)
    expect(canEditDealStatuses({ role: 'admin' })).toBe(true)
    expect(canEditDealStatuses({ role: 'member' })).toBe(false)
  })

  it('protects open, closed, and lost from removal', () => {
    const statuses = normalizeDealStatuses([])
    for (const id of PROTECTED_DEAL_STATUS_IDS) {
      expect(canRemoveDealStatus(id, statuses)).toBe(false)
    }
  })

  it('creates unique stable ids', () => {
    expect(slugifyDealStatusId('Needs Review', new Set(['needs_review']))).toBe('needs_review_2')
  })
})
