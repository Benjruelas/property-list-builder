import { beforeEach, describe, expect, it, vi } from 'vitest'

const { authenticate, getAllTeams, getAllFormTemplates, saveAllFormTemplates, mutateFormTemplates } = vi.hoisted(() => ({
  authenticate: vi.fn(),
  getAllTeams: vi.fn(),
  getAllFormTemplates: vi.fn(),
  saveAllFormTemplates: vi.fn(),
  mutateFormTemplates: vi.fn(),
}))

vi.mock('../auth.js', () => ({
  authenticate: (...args) => authenticate(...args),
}))

vi.mock('../teams.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getAllTeams: (...args) => getAllTeams(...args),
  }
})

vi.mock('../formTemplateStore.js', () => ({
  getAllFormTemplates: (...args) => getAllFormTemplates(...args),
  saveAllFormTemplates: (...args) => saveAllFormTemplates(...args),
  mutateFormTemplates: (...args) => mutateFormTemplates(...args),
}))

vi.mock('../billingStore.js', () => ({
  requirePlanFeature: async () => true,
}))

import handler from '../../forms.js'

const team = {
  id: 'team-1',
  name: 'QA Team',
  ownerId: 'owner-1',
  members: [
    { uid: 'owner-1', role: 'owner', email: 'owner@example.com' },
    { uid: 'member-1', role: 'member', email: 'member@example.com' },
  ],
}

function mockRes() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

describe('POST /api/forms visibility', () => {
  beforeEach(() => {
    authenticate.mockReset().mockResolvedValue({
      user: { uid: 'member-1', email: 'member@example.com' },
    })
    getAllTeams.mockReset().mockResolvedValue([team])
    getAllFormTemplates.mockReset().mockResolvedValue([])
    saveAllFormTemplates.mockReset().mockResolvedValue(undefined)
    mutateFormTemplates.mockReset().mockImplementation(async (fn) => {
      const next = await fn([])
      saveAllFormTemplates(next)
      return next
    })
  })

  it('saves a team-visible form with the team id', async () => {
    const res = mockRes()
    await handler({
      method: 'POST',
      headers: {},
      body: {
        name: 'Roof intake',
        visibility: 'team',
        teamId: 'team-1',
        teamShares: ['team-1'],
      },
    }, res)
    expect(res.statusCode).toBe(201)
    expect(res.body.template.visibility).toBe('team')
    expect(res.body.template.teamId).toBe('team-1')
    expect(res.body.template.teamShares).toEqual(['team-1'])
    expect(saveAllFormTemplates).toHaveBeenCalled()
  })

  it('keeps a private create private', async () => {
    const res = mockRes()
    await handler({
      method: 'POST',
      headers: {},
      body: { name: 'Private intake', visibility: 'private' },
    }, res)
    expect(res.statusCode).toBe(201)
    expect(res.body.template.visibility).toBe('private')
    expect(res.body.template.teamId).toBeFalsy()
  })
})
