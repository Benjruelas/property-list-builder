import { OWNER, teamPayload } from './users.js'

function json(route, status, body) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
}

function parseBody(request) {
  try {
    return request.postDataJSON() || {}
  } catch {
    return {}
  }
}

function pathOf(url) {
  const parsed = new URL(url)
  return parsed.pathname.replace(/\/+$/, '') || '/'
}

export function createMockStore(user, seed = {}) {
  return {
    user,
    leads: seed.leads ? [...seed.leads] : [],
    lists: seed.lists ? [...seed.lists] : [],
    quotes: seed.quotes ? [...seed.quotes] : [],
    pipelines: seed.pipelines ? [...seed.pipelines] : [],
    revokedTokens: [],
  }
}

export async function installAppMocks(page, { user = null, store } = {}) {
  const state = store || createMockStore(user)

  await page.addInitScript(({ sessionUser }) => {
    localStorage.setItem('location_permission_onboarding_complete', '1')
    localStorage.setItem('permissions_granted', '1')
    localStorage.setItem('notification_prompt_done', '1')
    localStorage.setItem('app_settings', JSON.stringify({ tourCompleted: true, uiTheme: 'dark' }))
    if (sessionUser) {
      localStorage.setItem('knockscout_e2e_session', JSON.stringify(sessionUser))
    } else {
      localStorage.removeItem('knockscout_e2e_session')
    }
  }, { sessionUser: user })

  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = request.url()
    const host = new URL(url).hostname

    if (
      host.includes('googleapis.com')
      || host.includes('google.com')
      || host.includes('gstatic.com')
      || host.includes('mapbox.com')
      || host.includes('cartocdn.com')
      || host.includes('landrecords')
      || host.includes('maplibre.org')
      || host.includes('firebaseio.com')
    ) {
      return route.abort()
    }

    if (!url.includes('/api/')) {
      return route.continue()
    }

    const pathname = pathOf(url)
    const method = request.method()
    const body = parseBody(request)
    const actor = state.user || OWNER

    if (pathname.endsWith('/google-tiles-session')) {
      return json(route, 503, { error: 'e2e tiles disabled' })
    }

    if (pathname.endsWith('/user-data')) {
      if (method === 'PATCH') return json(route, 200, { data: body || {}, version: 1 })
      return json(route, 200, {
        data: { appSettings: { tourCompleted: true, uiTheme: 'dark' } },
        version: 1,
      })
    }

    if (pathname.endsWith('/billing')) {
      return json(route, 200, {
        billing: {
          plan: 'business',
          source: 'grandfathered',
          entitlements: { quotes: true, forms: true, reports: true, teams: true },
        },
      })
    }

    if (pathname.endsWith('/teams')) {
      return json(route, 200, teamPayload(actor))
    }

    if (pathname.endsWith('/tags')) {
      return json(route, 200, { registry: { leads: [], deals: [], paths: [], lists: [] } })
    }

    if (pathname.endsWith('/paths')) return json(route, 200, { paths: [] })
    if (pathname.endsWith('/tasks')) return json(route, 200, { tasks: [], teamId: 'team-e2e' })
    if (pathname.endsWith('/activity')) return json(route, 200, { activities: [] })
    if (pathname.endsWith('/forms')) return json(route, 200, { templates: [] })
    if (pathname.endsWith('/photo-reports')) return json(route, 200, { reports: [] })
    if (pathname.endsWith('/outreach-templates')) return json(route, 200, { templates: [] })
    if (pathname.endsWith('/quote-templates')) {
      if (method === 'POST') return json(route, 200, { template: { id: 'tpl-e2e', ...body } })
      return json(route, 200, { templates: [{ id: 'tpl-e2e', name: 'Default' }] })
    }

    if (pathname.endsWith('/pipelines')) {
      return json(route, 200, { pipelines: state.pipelines })
    }

    if (pathname.endsWith('/lists')) {
      if (method === 'GET') return json(route, 200, { lists: state.lists })
      if (method === 'POST') {
        const list = {
          id: `list_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: String(body.name || 'Untitled').trim(),
          parcels: [],
          ownerId: actor.uid,
          ownerEmail: actor.email,
          visibility: 'private',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        state.lists.push(list)
        return json(route, 201, { list })
      }
      if (method === 'DELETE') {
        state.lists = state.lists.filter((row) => row.id !== body.listId)
        return json(route, 200, { message: 'List deleted' })
      }
    }

    if (pathname.endsWith('/leads')) {
      if (method === 'GET') {
        const leadId = new URL(url).searchParams.get('leadId')
        if (leadId) {
          const lead = state.leads.find((row) => row.id === leadId)
          return lead ? json(route, 200, { lead }) : json(route, 404, { error: 'Lead not found' })
        }
        return json(route, 200, { leads: state.leads })
      }
      if (method === 'POST') {
        const lead = {
          id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          firstName: body.firstName || '',
          lastName: body.lastName || '',
          status: 'new',
          ownerId: actor.uid,
          ownerEmail: actor.email,
          visibility: 'private',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...body,
        }
        state.leads.push(lead)
        return json(route, 200, { lead })
      }
      if (method === 'PATCH') {
        const idx = state.leads.findIndex((row) => row.id === body.leadId || row.id === body.id)
        if (idx >= 0) state.leads[idx] = { ...state.leads[idx], ...body, updatedAt: new Date().toISOString() }
        return json(route, 200, { lead: state.leads[idx] || body })
      }
      if (method === 'DELETE') {
        state.leads = state.leads.filter((row) => row.id !== body.leadId)
        return json(route, 200, { message: 'Lead deleted' })
      }
    }

    if (pathname.endsWith('/quotes')) {
      if (method === 'GET') return json(route, 200, { quotes: state.quotes })
      if (method === 'POST') {
        const quote = {
          id: `quote_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: body.title || 'Quote',
          status: 'draft',
          total: 0,
          leadId: body.leadId || null,
          ownerId: actor.uid,
          ownerEmail: actor.email,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...body,
        }
        state.quotes.push(quote)
        return json(route, 200, { quote })
      }
      if (method === 'DELETE') {
        state.quotes = state.quotes.filter((row) => row.id !== body.quoteId)
        return json(route, 200, { message: 'Quote deleted' })
      }
    }

    if (pathname.endsWith('/resource-share-links')) {
      if (body.action === 'revoke') {
        state.revokedTokens.push(body.token)
        return json(route, 200, { revoked: true })
      }
      return json(route, 200, {
        shareLink: 'https://knockscout.app/share/e2e-share-token',
        token: 'e2e-share-token',
      })
    }

    return json(route, 200, {})
  })

  return state
}
