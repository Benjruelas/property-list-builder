import { describe, it, expect } from 'vitest'
import {
  normalizeLivePoints,
  normalizeLiveSession,
  livePathSessionKey,
  livePathKeyPrefix,
  adminTeamsForUser,
  isTeamMember,
  LIVE_PATH_MAX_POINTS,
} from '../teamLivePaths.js'

describe('teamLivePaths helpers', () => {
  it('builds stable KV keys', () => {
    expect(livePathSessionKey('team_1', 'uid_a')).toBe('live_path:team_1:uid_a')
    expect(livePathKeyPrefix('team_1')).toBe('live_path:team_1:')
  })

  it('normalizes and caps points', () => {
    const points = Array.from({ length: LIVE_PATH_MAX_POINTS + 200 }, (_, i) => ({
      lat: 30 + i * 0.0001,
      lng: -97,
      timestamp: i,
    }))
    const normalized = normalizeLivePoints(points)
    expect(normalized.length).toBeLessThanOrEqual(LIVE_PATH_MAX_POINTS)
    expect(normalized[normalized.length - 1].lat).toBeCloseTo(points[points.length - 1].lat)
  })

  it('rejects invalid sessions', () => {
    expect(normalizeLiveSession(null)).toBeNull()
    expect(normalizeLiveSession({ lat: 1 })).toBeNull()
    expect(normalizeLiveSession({ lat: 30, lng: -97 }, { teamId: 't', uid: 'u' })).toMatchObject({
      teamId: 't',
      uid: 'u',
      lat: 30,
      lng: -97,
    })
  })

  it('filters admin teams and membership', () => {
    const teams = [
      { id: 'a', ownerId: 'boss', members: [{ uid: 'boss', role: 'owner' }, { uid: 'm1', role: 'member' }] },
      { id: 'b', ownerId: 'other', members: [{ uid: 'boss', role: 'admin' }] },
      { id: 'c', ownerId: 'other', members: [{ uid: 'boss', role: 'member' }] },
    ]
    const adminIds = adminTeamsForUser(teams, 'boss').map((t) => t.id)
    expect(adminIds.sort()).toEqual(['a', 'b'])
    expect(isTeamMember(teams[0], 'm1')).toBe(true)
    expect(isTeamMember(teams[0], 'nobody')).toBe(false)
  })
})
