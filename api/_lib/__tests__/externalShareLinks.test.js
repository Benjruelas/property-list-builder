import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { externalShareLinkBlock } from '../resourceContext.js'

const {
  getAllTeams,
  getLeadWithAccess,
  saveAllResourceShareInvites,
  getAllResourceShareInvites,
  resendSend,
  pipelines,
} = vi.hoisted(() => ({
  getAllTeams: vi.fn(),
  getLeadWithAccess: vi.fn(),
  saveAllResourceShareInvites: vi.fn(),
  getAllResourceShareInvites: vi.fn(),
  resendSend: vi.fn(),
  pipelines: [],
}))

vi.mock('../teams.js', async () => {
  const actual = await vi.importActual('../teams.js')
  return {
    ...actual,
    getAllTeams: (...args) => getAllTeams(...args),
  }
})

vi.mock('../apiAuth.js', () => ({
  requireAuth: async (req, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'unauthorized' })
      return null
    }
    return req.user
  },
}))

vi.mock('../rateLimit.js', () => ({
  rateLimit: async () => ({ allowed: true, retryAfter: 0 }),
}))

vi.mock('../leadAccess.js', () => ({
  getLeadWithAccess: (...args) => getLeadWithAccess(...args),
}))

vi.mock('../resourceShareInvites.js', async () => {
  const actual = await vi.importActual('../resourceShareInvites.js')
  return {
    ...actual,
    getAllResourceShareInvites: (...args) => getAllResourceShareInvites(...args),
    saveAllResourceShareInvites: (...args) => saveAllResourceShareInvites(...args),
    generateResourceShareToken: () => 'tok_test_share_link_01',
  }
})

vi.mock('../pipelineRepo.js', () => ({
  findPipelineById: async (id) => pipelines.find((pipeline) => pipeline.id === id) || null,
}))

vi.mock('../pipelineStoreFull.js', () => ({
  getAllPipelines: async () => pipelines,
}))

vi.mock('../resourceContext.js', async () => {
  const actual = await vi.importActual('../resourceContext.js')
  return {
    ...actual,
    getResourceAccess: () => 'owner',
    canChangeVisibility: () => true,
  }
})

vi.mock('resend', () => ({
  Resend: class {
    constructor() {
      this.emails = { send: (...args) => resendSend(...args) }
    }
  },
}))

import linksHandler from '../../resource-share-links.js'
import sendHandler from '../../resource-share-send.js'

const user = { uid: 'user-1', email: 'user@example.com' }

function team({ allowExternalSharing = false } = {}) {
  return {
    id: 'team_1',
    name: 'Crew',
    ownerId: 'user-1',
    members: [{ uid: 'user-1', email: 'user@example.com', role: 'admin' }],
    allowExternalSharing,
  }
}

function lead() {
  return {
    id: 'lead_1',
    firstName: 'Ada',
    ownerId: 'user-1',
    ownerEmail: 'user@example.com',
    teamId: 'team_1',
  }
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

describe('externalShareLinkBlock', () => {
  it('blocks a team that has not turned external sharing on', () => {
    expect(externalShareLinkBlock([team()], user, lead())).toMatch(/disabled/i)
  })

  it('allows the link when the team opted in, and when there is no team', () => {
    expect(externalShareLinkBlock([team({ allowExternalSharing: true })], user, lead())).toBeNull()
    expect(externalShareLinkBlock([], user, { ...lead(), teamId: null })).toBeNull()
  })

  it('blocks a resource owned by a team that disabled sharing even for a non-member', () => {
    const outsider = { uid: 'user-2', email: 'out@example.com' }
    expect(externalShareLinkBlock([team()], outsider, lead())).toMatch(/disabled/i)
  })
})

describe('public share link routes honor allowExternalSharing', () => {
  const prevResend = process.env.RESEND_API_KEY

  beforeEach(() => {
    pipelines.length = 0
    getAllTeams.mockReset().mockResolvedValue([team()])
    getLeadWithAccess.mockReset().mockResolvedValue({ lead: lead(), access: 'owner' })
    getAllResourceShareInvites.mockReset().mockResolvedValue([])
    saveAllResourceShareInvites.mockReset().mockResolvedValue(undefined)
    resendSend.mockReset().mockResolvedValue({ data: { id: 'email_1' }, error: null })
    process.env.RESEND_API_KEY = 're_test'
  })

  afterEach(() => {
    if (prevResend === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = prevResend
  })

  it('refuses to mint a /s/ link when external sharing is off', async () => {
    const res = mockRes()
    await linksHandler({
      method: 'POST',
      headers: { host: 'app.test' },
      user,
      body: { type: 'lead', leadId: 'lead_1' },
    }, res)
    expect(res.statusCode).toBe(403)
    expect(res.body.error).toMatch(/disabled/i)
    expect(saveAllResourceShareInvites).not.toHaveBeenCalled()
  })

  it('refuses to mint a deal share link when the pipeline team disabled sharing', async () => {
    pipelines.push({
      id: 'pipe_1',
      ownerId: 'user-1',
      ownerEmail: 'user@example.com',
      teamId: 'team_1',
      deals: [{ id: 'deal_1', title: 'Roof' }],
    })
    const res = mockRes()
    await linksHandler({
      method: 'POST',
      headers: { host: 'app.test' },
      user,
      body: { type: 'deal', dealId: 'deal_1', pipelineId: 'pipe_1' },
    }, res)
    expect(res.statusCode).toBe(403)
    expect(saveAllResourceShareInvites).not.toHaveBeenCalled()
  })

  it('mints a link when the team allows external sharing', async () => {
    getAllTeams.mockResolvedValue([team({ allowExternalSharing: true })])
    const res = mockRes()
    await linksHandler({
      method: 'POST',
      headers: { host: 'app.test' },
      user,
      body: { type: 'lead', leadId: 'lead_1' },
    }, res)
    expect(res.statusCode).toBe(200)
    expect(res.body.shareLink).toContain('/s/')
    expect(saveAllResourceShareInvites).toHaveBeenCalledTimes(1)
  })

  it('refuses to email a share link, including generate-only, when sharing is off', async () => {
    const emailed = mockRes()
    await sendHandler({
      method: 'POST',
      headers: { host: 'app.test' },
      user,
      body: { type: 'lead', leadId: 'lead_1', recipientEmail: 'client@example.com' },
    }, emailed)
    expect(emailed.statusCode).toBe(403)
    expect(saveAllResourceShareInvites).not.toHaveBeenCalled()
    expect(resendSend).not.toHaveBeenCalled()

    const generated = mockRes()
    await sendHandler({
      method: 'POST',
      headers: { host: 'app.test' },
      user,
      body: { type: 'lead', leadId: 'lead_1', generateOnly: true },
    }, generated)
    expect(generated.statusCode).toBe(403)
    expect(saveAllResourceShareInvites).not.toHaveBeenCalled()
  })
})
