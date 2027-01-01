import { afterEach, describe, expect, it } from 'vitest'
import {
  collectLeadsNeedingPhotoHydrate,
  fetchLeadById,
  fetchLeads,
  resetLeadsListEtag,
  shouldRefetchLeadsList,
  SIGN_IN_LEADS_FRESH_MS,
} from '../../utils/leads.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  resetLeadsListEtag()
})

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => body,
  }
}

const rows = [
  { id: 'lead-1', firstName: 'A', status: 'new', _listView: true, photoCount: 1 },
  { id: 'lead-2', firstName: 'B', status: 'new', _listView: true, photoCount: 2 },
  { id: 'lead-3', firstName: 'C', status: 'contacted', _listView: true, photoCount: 0 },
  { id: 'lead-4', firstName: 'D', status: 'new', _listView: true, photoCount: 3 },
  { id: 'lead-5', firstName: 'E', status: 'new', _listView: true, photoCount: 1 },
]

describe('home leads load', () => {
  it('uses one list response and detail-fetches only an opened lead', async () => {
    const urls = []
    globalThis.fetch = async (url) => {
      urls.push(String(url))
      return jsonResponse({ leads: rows })
    }

    const list = await fetchLeads(async () => 'token')
    if (shouldRefetchLeadsList()) await fetchLeads(async () => 'token')

    const homeIds = collectLeadsNeedingPhotoHydrate(list, { onlyPriority: true })
    for (const id of homeIds) await fetchLeadById(async () => 'token', id)

    const opened = collectLeadsNeedingPhotoHydrate(list, {
      onlyPriority: true,
      priorityLeadIds: ['lead-4'],
      limit: 1,
    })

    expect(list.map((lead) => lead.id)).toEqual(rows.map((lead) => lead.id))
    expect(homeIds).toEqual([])
    expect(urls.filter((url) => url.includes('view=list'))).toHaveLength(1)
    expect(urls.some((url) => url.includes('leadId='))).toBe(false)
    expect(shouldRefetchLeadsList()).toBe(false)
    expect(shouldRefetchLeadsList(Date.now() + SIGN_IN_LEADS_FRESH_MS)).toBe(true)

    expect(opened).toEqual(['lead-4'])
    for (const id of opened) await fetchLeadById(async () => 'token', id)
    expect(urls.filter((url) => url.includes('leadId='))).toHaveLength(1)
    expect(urls.some((url) => url.includes('leadId=lead-4'))).toBe(true)
    expect(urls.filter((url) => url.includes('view=list'))).toHaveLength(1)
  })

  it('shares one in-flight list read', async () => {
    let calls = 0
    let release
    const gate = new Promise((resolve) => { release = resolve })
    globalThis.fetch = async () => {
      calls += 1
      await gate
      return jsonResponse({ leads: rows })
    }

    const first = fetchLeads(async () => 'token')
    const second = fetchLeads(async () => 'token')
    release()
    const [a, b] = await Promise.all([first, second])
    expect(calls).toBe(1)
    expect(a).toBe(b)
  })
})
