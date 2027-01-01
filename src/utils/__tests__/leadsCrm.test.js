import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import {
  getLeadStatus,
  lastContactedAt,
  formatLastContacted,
  mergeListViewLeads,
  fresherLeadStatusFields,
  findLeadById,
  findLeadByParcelId,
  isParcelALead,
  formatLeadAddress,
  formatAddressProperCase,
  toLeadPatchBody,
  isLeadPhotosOnlyPatch,
  isLeadStatusOnlyPatch,
  mergeLeadPhotos,
  mergeLeadDetail,
  mergeLeadDetailFromPhotoApi,
  mergeLeadDetailRespectingFreshness,
  isPhotosOnlyEntityChange,
  updateLead,
  saveLocalLeads,
} from '../leads'
import { buildActivityEntry, displayActivityActorLabel } from '../leadActivity'

function mockLocalStorage() {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

describe('lead CRM helpers', () => {
  beforeEach(() => {
    mockLocalStorage()
  })
  it('getLeadStatus honors stored status when lead has deals', () => {
    const lead = { id: 'l1', status: 'qualified' }
    expect(getLeadStatus(lead, 1)).toBe('qualified')
  })

  it('getLeadStatus preserves lost even with deals', () => {
    const lead = { id: 'l1', status: 'lost' }
    expect(getLeadStatus(lead, 2)).toBe('lost')
  })

  it('lastContactedAt returns latest outreach activity', () => {
    const lead = {
      activity: [
        { type: 'note', at: '2026-01-01T00:00:00.000Z' },
        { type: 'call', at: '2026-02-01T00:00:00.000Z' },
        { type: 'email', at: '2026-01-15T00:00:00.000Z' },
      ],
    }
    expect(lastContactedAt(lead)).toBe('2026-02-01T00:00:00.000Z')
  })

  it('lastContactedAt prefers server-provided lastContactedAt from list view', () => {
    expect(lastContactedAt({ lastContactedAt: '2026-03-01T00:00:00.000Z', activity: [] }))
      .toBe('2026-03-01T00:00:00.000Z')
  })

  it('mergeListViewLeads preserves photos and activity from existing client state', () => {
    const existing = [{
      id: 'l1',
      firstName: 'A',
      photos: [{ id: 'p1' }],
      activity: [{ type: 'call', at: '2026-01-01T00:00:00.000Z' }],
    }]
    const incoming = [{
      id: 'l1',
      firstName: 'A',
      _listView: true,
      photoCount: 1,
    }]
    const merged = mergeListViewLeads(existing, incoming)
    expect(merged[0].photos).toEqual([{ id: 'p1' }])
    expect(merged[0].activity).toHaveLength(1)
    expect(merged[0]._listView).toBe(true)
  })

  it('mergeListViewLeads drops empty cached photos when server photoCount is higher', () => {
    const existing = [{
      id: 'l1',
      photos: [],
    }]
    const incoming = [{
      id: 'l1',
      _listView: true,
      photoCount: 5,
    }]
    const merged = mergeListViewLeads(existing, incoming)
    expect(merged[0].photos).toBeUndefined()
  })

  it('mergeListViewLeads drops stale cached photos when server photoCount differs', () => {
    const existing = [{
      id: 'l1',
      photos: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
    }]
    const incoming = [{
      id: 'l1',
      _listView: true,
      photoCount: 1,
    }]
    const merged = mergeListViewLeads(existing, incoming)
    expect(merged[0].photos).toBeUndefined()
  })

  it('mergeListViewLeads keeps cached photos when server photoCount is higher during upload race', () => {
    const existing = [{
      id: 'l1',
      photos: [{ id: 'p1' }, { id: 'p2' }],
    }]
    const incoming = [{
      id: 'l1',
      _listView: true,
      photoCount: 3,
    }]
    const merged = mergeListViewLeads(existing, incoming)
    expect(merged[0].photos).toEqual([{ id: 'p1' }, { id: 'p2' }])
  })

  it('mergeListViewLeads skips excluded lead ids (e.g. after delete)', () => {
    const existing = [{
      id: 'l1',
      photos: [{ id: 'p1' }],
      activity: [{ type: 'call', at: '2026-01-01T00:00:00.000Z' }],
    }]
    const incoming = [
      { id: 'l1', firstName: 'A', _listView: true, photoCount: 1 },
      { id: 'l2', firstName: 'B', _listView: true },
    ]
    const merged = mergeListViewLeads(existing, incoming, { excludeIds: new Set(['l1']) })
    expect(merged).toHaveLength(1)
    expect(merged[0].id).toBe('l2')
  })

  it('fresherLeadStatusFields keeps a pending local status over stale incoming', () => {
    const prev = { status: 'contacted', statusUpdatedAt: '2026-04-01T00:00:00.000Z', _pendingStatus: true }
    const incoming = { status: 'new', statusUpdatedAt: '2026-03-01T00:00:00.000Z' }
    expect(fresherLeadStatusFields(prev, incoming)).toEqual({
      status: 'contacted',
      statusUpdatedAt: '2026-04-01T00:00:00.000Z',
      _pendingStatus: true,
    })
  })

  it('mergeListViewLeads does not revert a newer local status', () => {
    const existing = [{
      id: 'l1',
      status: 'qualified',
      statusUpdatedAt: '2026-04-02T00:00:00.000Z',
    }]
    const incoming = [{
      id: 'l1',
      status: 'new',
      _listView: true,
    }]
    const merged = mergeListViewLeads(existing, incoming)
    expect(merged[0].status).toBe('qualified')
  })

  it('mergeListViewLeads uses server photos on full poll payloads', () => {
    const existing = [{
      id: 'l1',
      photos: [{ id: 'pending_1', _uploadStatus: 'uploading' }],
    }]
    const incoming = [{
      id: 'l1',
      photos: [{ id: 'p1', key: 'k1', thumbnailKey: 'k1t' }],
    }]
    const merged = mergeListViewLeads(existing, incoming)
    expect(merged[0].photos).toEqual([{ id: 'p1', key: 'k1', thumbnailKey: 'k1t' }])
  })

  it('buildActivityEntry creates valid entry shape', () => {
    const entry = buildActivityEntry('call', 'Called from app', { phone: '555' })
    expect(entry.type).toBe('call')
    expect(entry.summary).toBe('Called from app')
    expect(entry.meta.phone).toBe('555')
    expect(entry.id).toMatch(/^act_/)
  })

  it('buildActivityEntry stamps contacting user attribution', () => {
    const entry = buildActivityEntry(
      'call',
      'Called from app',
      { phone: '555' },
      { uid: 'user_1', email: 'Alex@Example.com', displayName: 'Alex Rivera' },
    )
    expect(entry.byUid).toBe('user_1')
    expect(entry.byEmail).toBe('alex@example.com')
    expect(entry.byName).toBe('Alex Rivera')
  })

  it('displayActivityActorLabel resolves who contacted the lead', () => {
    expect(displayActivityActorLabel(
      { byUid: 'user_1', byEmail: 'alex@example.com' },
      { currentUserId: 'user_1' },
    )).toBe('You')

    expect(displayActivityActorLabel(
      { byUid: 'user_2', byName: 'Sam Lee', byEmail: 'sam@example.com' },
      { currentUserId: 'user_1' },
    )).toBe('Sam Lee')

    expect(displayActivityActorLabel(
      { byUid: 'user_3', byEmail: 'jordan@example.com' },
      { currentUserId: 'user_1' },
    )).toBe('Jordan')

    expect(displayActivityActorLabel(
      { byUid: 'user_4' },
      {
        currentUserId: 'user_1',
        teams: [{
          id: 't1',
          members: [{ uid: 'user_4', email: 'casey@example.com' }],
        }],
      },
    )).toBe('Casey')

    expect(displayActivityActorLabel({ summary: 'Called from app' }, { currentUserId: 'user_1' })).toBeNull()
  })

  it('formatLastContacted handles recent dates', () => {
    const today = new Date().toISOString()
    expect(formatLastContacted(today)).toBe('Contacted today')
  })

  it('toLeadPatchBody strips sharing fields from full lead sync', () => {
    const payload = toLeadPatchBody({
      id: 'lead_1',
      firstName: 'Jane',
      photos: [{ id: 'p1' }],
      visibility: 'members',
      sharedMemberUids: ['user_2'],
      ownerId: 'user_1',
    })
    expect(payload.firstName).toBe('Jane')
    expect(payload.photos).toHaveLength(1)
    expect(payload.visibility).toBeUndefined()
    expect(payload.sharedMemberUids).toBeUndefined()
    expect(payload.ownerId).toBeUndefined()
  })

  it('isLeadPhotosOnlyPatch detects photo gallery sync payloads', () => {
    expect(isLeadPhotosOnlyPatch({ photos: [], updatedAt: '2026-01-01' })).toBe(true)
    expect(isLeadPhotosOnlyPatch({ photos: [], photoCount: 0, updatedAt: '2026-01-01' })).toBe(true)
    expect(isLeadPhotosOnlyPatch({ photos: [], firstName: 'Jane' })).toBe(false)
  })

  it('isLeadStatusOnlyPatch detects status-only sync payloads', () => {
    expect(isLeadStatusOnlyPatch({ status: 'qualified', statusUpdatedAt: '2026-01-01' })).toBe(true)
    expect(isLeadStatusOnlyPatch({ status: 'qualified', firstName: 'Jane' })).toBe(false)
  })

  it('updateLead preserves contact info on status-only changes', async () => {
    saveLocalLeads([{
      id: 'lead_1',
      firstName: 'Jane',
      lastName: 'Doe',
      address: '123 Main St, Dallas, TX',
      phone: '(555) 111-2222',
      email: 'jane@example.com',
      phones: ['(555) 111-2222'],
      emails: ['jane@example.com'],
      phoneDetails: [{ value: '(555) 111-2222', source: 'user', callerId: '', primary: true }],
      emailDetails: [{ value: 'jane@example.com', source: 'user', callerId: '', primary: true }],
      status: 'new',
    }])

    const saved = await updateLead(async () => null, 'lead_1', {
      status: 'qualified',
      statusUpdatedAt: '2026-01-02T00:00:00.000Z',
    })

    expect(saved.status).toBe('qualified')
    expect(saved.phone).toBe('(555) 111-2222')
    expect(saved.email).toBe('jane@example.com')
    expect(saved.phones).toEqual(['(555) 111-2222'])
    expect(saved.emails).toEqual(['jane@example.com'])
    expect(saved.firstName).toBe('Jane')
    expect(saved.address).toBe('123 Main St, Dallas, TX')
  })

  it('mergeLeadPhotos removes deleted photos from server payloads', () => {
    const prev = [
      { id: 'p1', size: 100 },
      { id: 'p2', size: 200 },
      { id: 'p3', size: 300 },
    ]
    expect(mergeLeadPhotos(prev, [{ id: 'p1', size: 100 }, { id: 'p3', size: 300 }])).toEqual([
      { id: 'p1', size: 100 },
      { id: 'p3', size: 300 },
    ])
    expect(mergeLeadPhotos(prev, [])).toEqual([])
  })

  it('mergeLeadPhotos merges poll additions without dropping existing photos', () => {
    const prev = [{ id: 'p1', size: 100 }]
    expect(mergeLeadPhotos(prev, [{ id: 'p2', size: 50 }])).toEqual([
      { id: 'p1', size: 100 },
      { id: 'p2', size: 50 },
    ])
  })

  it('mergeLeadDetail preserves existing fields on partial tag updates', () => {
    const prev = {
      id: 'l1',
      firstName: 'Jane',
      lastName: 'Doe',
      address: '123 Main St',
      tagIds: ['t1'],
    }
    const merged = mergeLeadDetail(prev, { id: 'l1', tagIds: ['t1', 't2'], tagMeta: [{ id: 't2', name: 'Hot' }] })
    expect(merged.firstName).toBe('Jane')
    expect(merged.lastName).toBe('Doe')
    expect(merged.address).toBe('123 Main St')
    expect(merged.tagIds).toEqual(['t1', 't2'])
  })

  it('mergeLeadPhotos drops deleted photos when server snapshot adds new uploads', () => {
    const prev = [
      { id: 'p1', size: 100 },
      { id: 'p2', size: 200 },
      { id: 'p3', size: 300 },
    ]
    expect(mergeLeadPhotos(prev, [{ id: 'p3', size: 300 }, { id: 'p4', size: 400 }])).toEqual([
      { id: 'p3', size: 300 },
      { id: 'p4', size: 400 },
    ])
  })

  it('mergeLeadDetailFromPhotoApi replaces photos from server snapshot', () => {
    const prev = {
      id: 'l1',
      photos: [{ id: 'p1', key: 'old' }],
      photoCount: 2,
    }
    const incoming = {
      id: 'l1',
      photos: [
        { id: 'p1', key: 'old', annotatedKey: 'ann1' },
        { id: 'p2', key: 'new' },
      ],
    }
    const merged = mergeLeadDetailFromPhotoApi(prev, incoming)
    expect(merged.photos.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(merged.photos[0].annotatedKey).toBe('ann1')
    expect(merged.photoCount).toBe(2)
  })

  it('mergeLeadDetailFromPhotoApi syncs photoCount after delete snapshot', () => {
    const prev = {
      id: 'l1',
      photoCount: 3,
      photos: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
    }
    const incoming = {
      id: 'l1',
      photos: [{ id: 'p1' }, { id: 'p3' }],
    }
    const merged = mergeLeadDetailFromPhotoApi(prev, incoming)
    expect(merged.photos.map((p) => p.id)).toEqual(['p1', 'p3'])
    expect(merged.photoCount).toBe(2)
  })

  it('mergeLeadDetailRespectingFreshness keeps newer local photos during stale hydrate', () => {
    const prev = {
      id: 'l1',
      updatedAt: '2026-01-02T12:00:00.000Z',
      photoCount: 1,
      photos: [{ id: 'p1', thumbnailKey: 'k1' }],
    }
    const incoming = {
      id: 'l1',
      updatedAt: '2026-01-02T11:00:00.000Z',
      photoCount: 2,
      photos: [{ id: 'p1', thumbnailKey: 'k1' }, { id: 'p2', thumbnailKey: 'k2' }],
    }
    const merged = mergeLeadDetailRespectingFreshness(prev, incoming)
    expect(merged.photos.map((p) => p.id)).toEqual(['p1'])
    expect(merged.photoCount).toBe(1)
  })

  it('isPhotosOnlyEntityChange detects photo-only deal/lead updates', () => {
    const prev = { id: 'd1', title: 'Deal', photos: [{ id: 'p1' }] }
    const next = { id: 'd1', title: 'Deal', photos: [], updatedAt: '2026-01-02' }
    expect(isPhotosOnlyEntityChange(prev, next)).toBe(true)
    expect(isPhotosOnlyEntityChange(prev, { ...next, title: 'Changed' })).toBe(false)
  })
})

describe('formatLeadAddress', () => {
  it('title-cases all-caps parcel addresses', () => {
    const lead = {
      address: '123 MAIN ST, DALLAS, TX 75201, United States',
    }
    expect(formatLeadAddress(lead)).toBe('123 Main St, Dallas, TX')
  })

  it('title-cases addresses built from parcel properties', () => {
    const lead = {
      address: '123 MAIN ST, DALLAS, TX',
      properties: {
        STREET: '123 MAIN ST',
        SITUS_CITY: 'DALLAS',
        state2: 'TX',
      },
    }
    expect(formatLeadAddress(lead)).toBe('123 Main St, Dallas, TX')
  })

  it('preserves directionals and ordinals', () => {
    expect(formatAddressProperCase('4521 NW 42ND ST, OKLAHOMA CITY, OK')).toBe(
      '4521 NW 42nd St, Oklahoma City, OK',
    )
  })
})

describe('findLeadById', () => {
  const leads = [{ id: 'lead_1', email: 'a@example.com' }, { id: 2, email: 'b@example.com' }]

  it('matches string and numeric ids', () => {
    expect(findLeadById(leads, 'lead_1')?.email).toBe('a@example.com')
    expect(findLeadById(leads, 2)?.email).toBe('b@example.com')
    expect(findLeadById(leads, '2')?.email).toBe('b@example.com')
  })
})

describe('findLeadByParcelId', () => {
  const leads = [
    {
      id: 'lead_1',
      parcelId: 'LR-100',
      lat: 30.27,
      lng: -97.74,
      properties: { PROP_ID: 'LR-100', LL_UUID: 'uuid-abc' },
    },
    {
      id: 'lead_2',
      parcelId: null,
      lat: 32.78,
      lng: -96.8,
      address: '456 Oak St',
    },
  ]

  it('matches by parcel id string', () => {
    expect(findLeadByParcelId(leads, 'LR-100')?.id).toBe('lead_1')
  })

  it('matches when popup parcel id differs but shares property ids', () => {
    expect(findLeadByParcelId(leads, { id: 'uuid-abc', properties: { LL_UUID: 'uuid-abc' } })?.id).toBe('lead_1')
  })

  it('matches scratch leads by coordinates when parcel id is missing', () => {
    expect(findLeadByParcelId(leads, { lat: 32.78, lng: -96.8 })?.id).toBe('lead_2')
  })

  it('skips coordinate matching when matchCoords is false', () => {
    expect(findLeadByParcelId(leads, { lat: 32.78, lng: -96.8 }, { matchCoords: false })).toBeNull()
    expect(findLeadByParcelId(leads, 'LR-100', { matchCoords: false })?.id).toBe('lead_1')
  })

  it('matches by leadId when navigating from lead detail', () => {
    expect(findLeadByParcelId(leads, { leadId: 'lead_2', id: null })?.id).toBe('lead_2')
  })

  it('isParcelALead reflects findLeadByParcelId', () => {
    expect(isParcelALead(leads, { lat: 32.78, lng: -96.8 })).toBe(true)
    expect(isParcelALead(leads, { lat: 0, lng: 0 })).toBe(false)
  })
})

describe('fetchLeads conditional GET', () => {
  beforeEach(() => {
    mockLocalStorage()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('skips X-Data-Version when allowNotModified is false', async () => {
    const { fetchLeads, resetLeadsListEtag } = await import('../leads')
    resetLeadsListEtag()
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: (h) => (h === 'X-Data-Version' ? '42' : null) },
      json: async () => ({ leads: [{ id: 'l1' }] }),
    })
    await fetchLeads(async () => 'tok')

    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ leads: [{ id: 'l2' }] }),
    })
    await fetchLeads(async () => 'tok', { allowNotModified: false })

    const headers = fetch.mock.calls.at(-1)[1].headers
    expect(headers['X-Data-Version']).toBeUndefined()
    expect(headers['If-None-Match']).toBeUndefined()
    expect(headers.Authorization).toBe('Bearer tok')
  })

  it('sends X-Data-Version when allowNotModified is true and a version is set', async () => {
    const { fetchLeads, resetLeadsListEtag } = await import('../leads')
    resetLeadsListEtag()
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: (h) => (h === 'X-Data-Version' ? '99' : null) },
      json: async () => ({ leads: [{ id: 'l1' }] }),
    })
    await fetchLeads(async () => 'tok')

    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: (h) => (h === 'X-Data-Version' ? '99' : null) },
      json: async () => ({ notModified: true }),
    })
    const result = await fetchLeads(async () => 'tok', { allowNotModified: true })
    expect(result).toEqual({ notModified: true })
    expect(fetch.mock.calls.at(-1)[1].headers['X-Data-Version']).toBe('99')
    expect(fetch.mock.calls.at(-1)[1].headers['If-None-Match']).toBeUndefined()
  })
})
