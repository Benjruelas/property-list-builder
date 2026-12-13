import { describe, expect, it } from 'vitest'
import {
  DESKTOP_HOME_MIN_WIDTH,
  HOME_RECORD_ENDPOINTS,
  buildHomeDashboard,
  homeRecordRequestFlags,
  isMapDeepLink,
  resolveDesktopSurface,
  shouldUseDesktopHome,
  visibleCards,
} from '../desktopHome'
import { formatTaskScheduledDate } from '../../utils/leadTasks'

const soloAccess = () => true

describe('desktop home routing', () => {
  it('lands on Home at a wide viewport and leaves phones and the iOS shell on the map', () => {
    expect(shouldUseDesktopHome({ width: DESKTOP_HOME_MIN_WIDTH, native: false })).toBe(true)
    expect(resolveDesktopSurface({ width: 1280, native: false })).toBe('home')
    expect(resolveDesktopSurface({ width: 1023, native: false })).toBe(null)
    expect(resolveDesktopSurface({ width: 390, native: false })).toBe(null)
    expect(resolveDesktopSurface({ width: 1400, native: true })).toBe(null)
  })

  it('keeps a map deep link on the map and a panel link on Home', () => {
    expect(isMapDeepLink('?lat=32.54&lng=-97.32', '')).toBe(true)
    expect(isMapDeepLink('?map=1', '')).toBe(true)
    expect(isMapDeepLink('', '#16/32.54/-97.32')).toBe(true)
    expect(resolveDesktopSurface({
      width: 1280,
      native: false,
      search: '?lat=32.54&lng=-97.32',
    })).toBe('map')
    expect(resolveDesktopSurface({
      width: 1280,
      native: false,
      search: '?notify=lead&leadId=abc',
    })).toBe('home')
    expect(resolveDesktopSurface({
      width: 400,
      native: false,
      search: '?lat=32.54&lng=-97.32',
    })).toBe(null)
  })

  it('does not list parcel or Landstats endpoints', () => {
    const joined = HOME_RECORD_ENDPOINTS.join(' ')
    expect(joined).not.toMatch(/parcel|occupancy|landrecords|\/wms|\/wfs/i)
  })
})

describe('home cards by role', () => {
  const lists = [{ id: 'l1', name: 'Burleson', parcels: [{ id: 'p1' }], updatedAt: '2026-12-01T00:00:00Z' }]
  const leads = [{ id: 'lead-1', firstName: 'Sherilyn', lastName: 'Ruelas', status: 'new', updatedAt: '2026-12-02T00:00:00Z' }]

  it('shows a solo user their lists and an empty quotes card, not team activity', () => {
    const model = buildHomeDashboard({
      signedIn: true,
      billing: { plan: 'growth', source: 'trial', trialEndsAt: new Date(Date.now() + 86400000).toISOString(), entitlements: { quotes: true, forms: true, reports: true, teams: false } },
      canAccess: soloAccess,
      lists,
      leads,
      quotes: [],
      reports: [],
      tasks: [],
    })
    expect(model.role).toBe('solo')
    const ids = visibleCards(model).map((card) => card.id)
    expect(ids).toContain('lists')
    expect(ids).toContain('leads')
    expect(ids).toContain('quotes')
    expect(ids).not.toContain('activity')
    expect(ids).not.toContain('team')
    expect(visibleCards(model).find((card) => card.id === 'lists').summary).toBe('1 list · 1 parcel')
    expect(visibleCards(model).find((card) => card.id === 'quotes').empty).toBe(true)
    expect(visibleCards(model).find((card) => card.id === 'quotes').emptyText).toBe('No quotes yet.')
    expect(visibleCards(model).find((card) => card.id === 'leads').items[0].primary).toBe('Sherilyn Ruelas')
    expect(model.quickActions.find((action) => action.id === 'quotes').visible).toBe(true)
  })

  it('hides quotes and reports from a member who cannot use them', () => {
    const model = buildHomeDashboard({
      signedIn: true,
      billing: { plan: 'team', source: 'stripe', status: 'active', entitlements: { quotes: true, forms: true, reports: true, teams: true } },
      teamMembership: { role: 'member', teamId: 't1' },
      teams: [{ id: 't1', name: 'North', members: [{ uid: 'a' }, { uid: 'b' }] }],
      canAccess: (feature) => feature !== 'quotes' && feature !== 'reports',
      lists: [],
      activities: [],
    })
    expect(model.role).toBe('member')
    const ids = visibleCards(model).map((card) => card.id)
    expect(ids).not.toContain('quotes')
    expect(ids).not.toContain('reports')
    expect(ids).toContain('team')
    expect(ids).toContain('activity')
    expect(model.nav.find((item) => item.id === 'quotes').visible).toBe(false)
    const activity = visibleCards(model).find((card) => card.id === 'activity')
    expect(activity.empty).toBe(true)
    expect(activity.emptyText).toBe('No recent team activity.')
    const listsCard = visibleCards(model).find((card) => card.id === 'lists')
    expect(listsCard.empty).toBe(true)
    expect(listsCard.emptyText).toMatch(/No lists yet/)
    expect(visibleCards(model).find((card) => card.id === 'team').items[0].secondary).toBe('Member')
  })

  it('shows the expired-trial lock and drops the paid cards', () => {
    const model = buildHomeDashboard({
      signedIn: true,
      billing: {
        plan: 'starter',
        source: 'expired_trial',
        trialEndsAt: '2026-01-01T00:00:00Z',
        entitlements: { quotes: false, forms: false, reports: false, teams: false },
      },
      canAccess: (feature) => !['quotes', 'forms', 'reports'].includes(feature),
      lists: [],
      leads: [],
      tasks: [],
    })
    expect(model.trialLocked).toBe(true)
    const plan = visibleCards(model).find((card) => card.id === 'plan')
    expect(plan.locked).toBe(true)
    expect(plan.summary).toBe('Trial ended')
    expect(plan.items[0].primary).toMatch(/locked/)
    expect(visibleCards(model).map((card) => card.id)).not.toEqual(expect.arrayContaining(['quotes', 'forms', 'reports']))
    expect(model.quickActions.find((action) => action.id === 'quotes').visible).toBe(false)
    expect(model.quickActions.find((action) => action.id === 'map').visible).toBe(true)
  })

  it('shows team invites to an admin and an empty team state when the plan allows teams', () => {
    const admin = buildHomeDashboard({
      signedIn: true,
      billing: { plan: 'team', source: 'stripe', status: 'active', entitlements: { quotes: true, teams: true } },
      teamMembership: { role: 'admin', teamId: 't1' },
      teams: [{ id: 't1', name: 'North', members: [{ uid: 'a' }] }],
      pendingInvites: [{ id: 'inv' }],
      canAccessTeams: true,
      canAccess: soloAccess,
      activities: [{ id: 'a1', summary: 'Ada added a lead', createdAt: '2026-12-13T00:00:00Z' }],
    })
    const team = visibleCards(admin).find((card) => card.id === 'team')
    expect(team.items.map((item) => item.primary)).toContain('Pending invites')
    expect(visibleCards(admin).find((card) => card.id === 'activity').empty).toBe(false)

    const waiting = buildHomeDashboard({
      signedIn: true,
      billing: { plan: 'team', source: 'stripe', status: 'active', entitlements: { teams: true } },
      canAccessTeams: true,
      canAccess: soloAccess,
    })
    expect(waiting.role).toBe('solo')
    expect(visibleCards(waiting).find((card) => card.id === 'team').emptyText).toBe('You are not on a team yet.')
  })

  it('says the plan is unavailable when billing has finished without a record', () => {
    const loading = buildHomeDashboard({ signedIn: true, billing: null, billingLoading: true, canAccess: soloAccess })
    const failed = buildHomeDashboard({ signedIn: true, billing: null, billingLoading: false, canAccess: soloAccess })
    expect(visibleCards(loading).find((card) => card.id === 'plan').emptyText).toBe('Plan details are still loading.')
    expect(visibleCards(failed).find((card) => card.id === 'plan').emptyText).toBe('Plan details are unavailable.')
  })

  it('counts stored list membership, including a count when the parcels array is absent', () => {
    const model = buildHomeDashboard({
      signedIn: true,
      canAccess: soloAccess,
      lists: [
        { id: 'a', name: 'A', parcels: [{ id: '1' }, { id: '2' }], updatedAt: '2026-12-03T00:00:00Z' },
        { id: 'b', name: 'B', parcelCount: 4, updatedAt: '2026-12-02T00:00:00Z' },
        { id: 'c', name: 'C', parcelIds: ['x', 'y', 'z'], updatedAt: '2026-12-01T00:00:00Z' },
      ],
    })
    const card = visibleCards(model).find((item) => item.id === 'lists')
    expect(card.summary).toBe('3 lists · 9 parcels')
    expect(card.items.map((item) => item.secondary)).toEqual(['2 parcels', '4 parcels', '3 parcels'])
  })

  it('shows the active lead total plus the status breakdown', () => {
    const leads = [
      { id: 'n1', status: 'new' },
      { id: 'n2', status: 'new' },
      { id: 'c1', status: 'contacted' },
      { id: 'lost', status: 'lost' },
      { id: 'legacy', status: 'not-a-status' },
    ]
    const model = buildHomeDashboard({
      signedIn: true,
      canAccess: soloAccess,
      leads,
      pipelines: [{ id: 'p', deals: [{ id: 'd', leadId: 'legacy' }] }],
    })
    expect(visibleCards(model).find((card) => card.id === 'leads').summary)
      .toBe('3 active · 2 New · 1 Contacted · 1 Lost · 1 Converted')
  })

  it('shows follow-ups as loading until the task request finishes', () => {
    const waiting = buildHomeDashboard({
      signedIn: true,
      canAccess: soloAccess,
      tasks: [],
      tasksLoading: true,
    })
    const card = visibleCards(waiting).find((item) => item.id === 'tasks')
    expect(card.loading).toBe(true)
    expect(card.empty).toBe(false)
    expect(card.loadingText).toBe('Loading follow-ups…')
    expect(card.items).toEqual([])

    const loaded = buildHomeDashboard({
      signedIn: true,
      canAccess: soloAccess,
      tasks: [],
      tasksLoading: false,
    })
    const empty = visibleCards(loaded).find((item) => item.id === 'tasks')
    expect(empty.loading).toBe(false)
    expect(empty.empty).toBe(true)
    expect(empty.emptyText).toBe('No follow-ups scheduled.')
  })

  it('formats follow-up times in the same local clock as the Tasks page', () => {
    const iso = '2026-12-14T05:54:00.000Z'
    const ms = Date.parse(iso)
    const fromIso = buildHomeDashboard({
      signedIn: true,
      canAccess: soloAccess,
      tasks: [{ id: 't1', title: 'Call 05:54', scheduledAt: iso, completed: false }],
    })
    const fromMs = buildHomeDashboard({
      signedIn: true,
      canAccess: soloAccess,
      tasks: [{ id: 't2', title: 'Call 05:54', scheduledAt: ms, completed: false }],
    })
    const isoLabel = visibleCards(fromIso).find((card) => card.id === 'tasks').items[0].secondary
    const msLabel = visibleCards(fromMs).find((card) => card.id === 'tasks').items[0].secondary
    expect(isoLabel).toBe(formatTaskScheduledDate(ms))
    expect(msLabel).toBe(isoLabel)
    expect(isoLabel).not.toBe('No date')
  })

  it('does not request role-gated records before team access is known', () => {
    const denied = () => false
    expect(homeRecordRequestFlags({ teamContextReady: false, canAccess: soloAccess })).toEqual({
      quotes: false,
      reports: false,
      forms: false,
      tasks: false,
      activity: false,
      outreach: false,
    })
    expect(homeRecordRequestFlags({
      teamContextReady: true,
      canAccess: denied,
      teamId: 't1',
    }).outreach).toBe(false)
    expect(homeRecordRequestFlags({
      teamContextReady: true,
      canAccess: soloAccess,
      teamId: 't1',
    })).toMatchObject({ quotes: true, outreach: true, activity: true })
  })

  it('gives a signed-out desktop a Home with no records', () => {
    const model = buildHomeDashboard({ signedIn: false })
    expect(model.cards).toEqual([])
    expect(model.nav.map((item) => item.id)).toEqual(['home', 'map', 'login'])
    expect(model.quickActions.map((action) => action.id)).toEqual(['login', 'map'])
  })
})
