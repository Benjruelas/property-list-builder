import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  authenticate,
  getAllTeams,
  getAllLists,
  saveAllLists,
  mutateLists,
  getAllPaths,
  saveAllPaths,
  mutatePaths,
  getAllFormTemplates,
  saveAllFormTemplates,
  mutateFormTemplates,
} = vi.hoisted(() => ({
  authenticate: vi.fn(),
  getAllTeams: vi.fn(),
  getAllLists: vi.fn(),
  saveAllLists: vi.fn(),
  mutateLists: vi.fn(),
  getAllPaths: vi.fn(),
  saveAllPaths: vi.fn(),
  mutatePaths: vi.fn(),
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

vi.mock('../listStore.js', () => ({
  getAllLists: (...args) => getAllLists(...args),
  saveAllLists: (...args) => saveAllLists(...args),
  mutateLists: (...args) => mutateLists(...args),
}))

vi.mock('../pathStore.js', () => ({
  getAllPaths: (...args) => getAllPaths(...args),
  saveAllPaths: (...args) => saveAllPaths(...args),
  mutatePaths: (...args) => mutatePaths(...args),
}))

vi.mock('../formTemplateStore.js', () => ({
  getAllFormTemplates: (...args) => getAllFormTemplates(...args),
  saveAllFormTemplates: (...args) => saveAllFormTemplates(...args),
  mutateFormTemplates: (...args) => mutateFormTemplates(...args),
}))

vi.mock('../billingStore.js', () => ({
  requirePlanFeature: async () => true,
}))

import listsHandler from '../../lists.js'
import pathsHandler from '../../paths.js'
import formsHandler from '../../forms.js'

const team = {
  id: 'team-1',
  name: 'QA Team',
  ownerId: 'owner-1',
  members: [
    { uid: 'owner-1', role: 'owner', email: 'owner@example.com' },
    { uid: 'admin-1', role: 'admin', email: 'admin@example.com' },
  ],
}

const legacyList = {
  id: 'legacy-list',
  ownerId: 'customer-outside',
  ownerEmail: 'outside@example.com',
  name: 'Legacy list',
  visibility: 'private',
  teamId: null,
  parcels: [],
}

const legacyPath = {
  id: 'legacy-path',
  ownerId: 'customer-outside',
  ownerEmail: 'outside@example.com',
  name: 'Legacy path',
  visibility: 'private',
  teamId: null,
  points: [],
}

const legacyForm = {
  id: 'legacy-form',
  ownerId: 'customer-outside',
  ownerEmail: 'outside@example.com',
  name: 'Legacy form',
  visibility: 'private',
  teamId: null,
  fields: [],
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

function request(method, body) {
  return { method, headers: {}, body }
}

describe('legacy records with no teamId', () => {
  beforeEach(() => {
    authenticate.mockReset().mockResolvedValue({
      user: { uid: 'admin-1', email: 'admin@example.com' },
    })
    getAllTeams.mockReset().mockResolvedValue([team])
    getAllLists.mockReset().mockResolvedValue([legacyList])
    saveAllLists.mockReset()
    mutateLists.mockReset()
    getAllPaths.mockReset().mockResolvedValue([legacyPath])
    saveAllPaths.mockReset()
    mutatePaths.mockReset()
    getAllFormTemplates.mockReset().mockResolvedValue([legacyForm])
    saveAllFormTemplates.mockReset()
    mutateFormTemplates.mockReset()
  })

  it('rejects a team admin PATCH and DELETE of a legacy list they do not own', async () => {
    const patch = mockRes()
    await listsHandler(request('PATCH', { listId: 'legacy-list', name: 'Taken' }), patch)
    expect(patch.statusCode).toBe(403)
    expect(patch.body.error).toBe('You do not have access to this list')

    const remove = mockRes()
    await listsHandler(request('DELETE', { listId: 'legacy-list' }), remove)
    expect(remove.statusCode).toBe(403)
    expect(remove.body.error).toBe('Only the list owner can delete this list')

    const missing = mockRes()
    await listsHandler(request('PATCH', { listId: 'missing-list', name: 'Taken' }), missing)
    expect(missing.statusCode).toBe(404)

    expect(saveAllLists).not.toHaveBeenCalled()
    expect(mutateLists).not.toHaveBeenCalled()
  })

  it('rejects a team admin PATCH and DELETE of a legacy path they do not own', async () => {
    const patch = mockRes()
    await pathsHandler(request('PATCH', { pathId: 'legacy-path', name: 'Taken' }), patch)
    expect(patch.statusCode).toBe(403)
    expect(patch.body.error).toBe('No access to this path')

    const remove = mockRes()
    await pathsHandler(request('DELETE', { pathId: 'legacy-path' }), remove)
    expect(remove.statusCode).toBe(403)
    expect(remove.body.error).toBe('Only the path owner can delete this path')

    const missing = mockRes()
    await pathsHandler(request('DELETE', { pathId: 'missing-path' }), missing)
    expect(missing.statusCode).toBe(404)

    expect(saveAllPaths).not.toHaveBeenCalled()
    expect(mutatePaths).not.toHaveBeenCalled()
  })

  it('rejects a team admin PATCH and DELETE of a legacy form they do not own', async () => {
    const patch = mockRes()
    await formsHandler(request('PATCH', { templateId: 'legacy-form', name: 'Taken' }), patch)
    expect(patch.statusCode).toBe(403)
    expect(patch.body.error).toBe('You do not have access to this template')

    const remove = mockRes()
    await formsHandler(request('DELETE', { templateId: 'legacy-form' }), remove)
    expect(remove.statusCode).toBe(403)
    expect(remove.body.error).toBe('Only the template owner can delete it')

    const missing = mockRes()
    await formsHandler(request('PATCH', { templateId: 'missing-form', name: 'Taken' }), missing)
    expect(missing.statusCode).toBe(404)

    expect(saveAllFormTemplates).not.toHaveBeenCalled()
    expect(mutateFormTemplates).not.toHaveBeenCalled()
  })
})
