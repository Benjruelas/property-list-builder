import { describe, expect, it } from 'vitest'
import { canDelete, canEdit } from '../access.js'
import { filterVisibleResources, getResourceAccess } from '../resourceContext.js'
import { canManageTask, taskVisibleToUser } from '../taskAccess.js'

const teamId = 'team_1777258658788_fpp9232t9'
const team = {
  id: teamId,
  ownerId: 'owner-1',
  members: [
    { uid: 'owner-1', role: 'admin' },
    { uid: 'member-1', role: 'member' },
  ],
}
const otherTeam = {
  id: 'team_other',
  ownerId: 'other-owner',
  members: [
    { uid: 'other-owner', role: 'admin' },
    { uid: 'other-member', role: 'member' },
  ],
}
const lists = [
  { id: 'l1', name: 'Grand Prairie knocking 6/18', ownerId: 'owner-1', teamId, visibility: 'team' },
  { id: 'l2', name: 'Desoto scouting', ownerId: 'owner-1', teamId, visibility: 'team' },
  { id: 'l3', name: 'Arlington scout list', ownerId: 'owner-1', teamId, visibility: 'team' },
  { id: 'l4', name: 'Mansfield', ownerId: 'owner-1', teamId, visibility: 'team' },
]
const stranger = { uid: 'brand-new', email: 'new@example.com' }
const otherMember = { uid: 'other-member', email: 'other@example.com' }
const sameMember = { uid: 'member-1', email: 'member@example.com' }
const admin = { uid: 'owner-1', email: 'owner@example.com' }

function ctx(userTeam) {
  return {
    team: userTeam,
    teamsIndex: {
      [team.id]: team,
      [otherTeam.id]: otherTeam,
    },
  }
}

describe('team visibility does not leak across teams', () => {
  it('hides team lists from a user on no team', () => {
    const visible = filterVisibleResources(lists, stranger, ctx(null))
    expect(visible).toEqual([])
    for (const list of lists) {
      const access = getResourceAccess(list, stranger, ctx(null))
      expect(access).toBeNull()
      expect(canEdit(access)).toBe(false)
      expect(canDelete(access)).toBe(false)
    }
  })

  it('hides team lists from a member of a different team', () => {
    const visible = filterVisibleResources(lists, otherMember, ctx(otherTeam))
    expect(visible).toEqual([])
    expect(canEdit(getResourceAccess(lists[0], otherMember, ctx(otherTeam)))).toBe(false)
  })

  it('shows team lists to a member and an admin of that team', () => {
    expect(filterVisibleResources(lists, sameMember, ctx(team)).map((list) => list.id)).toEqual([
      'l1', 'l2', 'l3', 'l4',
    ])
    expect(getResourceAccess(lists[0], sameMember, ctx(team))).toBe('collaborator')
    expect(canEdit(getResourceAccess(lists[0], admin, ctx(team)))).toBe(true)
  })

  it('hides another team quote and report from a solo user', () => {
    const quote = { id: 'q1', ownerId: 'owner-1', teamId, visibility: 'team' }
    const report = { id: 'r1', ownerId: 'owner-1', teamId, visibility: 'team' }
    expect(getResourceAccess(quote, stranger, ctx(null))).toBeNull()
    expect(getResourceAccess(report, stranger, ctx(null))).toBeNull()
    expect(getResourceAccess(quote, otherMember, ctx(otherTeam))).toBeNull()
    expect(getResourceAccess(report, otherMember, ctx(otherTeam))).toBeNull()
    expect(getResourceAccess(quote, sameMember, ctx(team))).toBe('collaborator')
    expect(getResourceAccess(report, sameMember, ctx(team))).toBe('collaborator')
  })

  it('hides unscoped records from a team owner and admin, including writes', () => {
    const teamWithAdmin = {
      ...team,
      members: [...team.members, { uid: 'admin-2', role: 'admin' }],
    }
    const adminUser = { uid: 'admin-2', email: 'admin@example.com' }
    const context = {
      team: teamWithAdmin,
      teamsIndex: { [teamWithAdmin.id]: teamWithAdmin, [otherTeam.id]: otherTeam },
    }
    const foreign = [
      { id: 'list', ownerId: 'customer-1', ownerEmail: 'office@allslopesroofingco.com' },
      { id: 'path', ownerId: 'customer-2', ownerEmail: 'a@allslopesroofingandexteriors.com', visibility: 'private' },
      { id: 'form', ownerId: 'customer-3', teamId: null },
      { id: 'pipeline', ownerId: 'customer-4', teamId: '', visibility: 'team' },
      { id: 'lead', ownerId: 'customer-5', teamId: undefined, visibility: 'private' },
      { id: 'quote', ownerId: 'customer-6' },
      { id: 'report', ownerId: 'customer-7', teamId: null, visibility: 'team' },
    ]
    for (const viewer of [admin, adminUser]) {
      expect(filterVisibleResources(foreign, viewer, context)).toEqual([])
      for (const record of foreign) {
        const access = getResourceAccess(record, viewer, context)
        expect(access).toBeNull()
        expect(canEdit(access)).toBe(false)
        expect(canDelete(access)).toBe(false)
      }
    }
    const scoped = { id: 'scoped', ownerId: 'member-1', teamId, visibility: 'team' }
    expect(getResourceAccess(scoped, admin, context)).toBe('admin')
    expect(canEdit(getResourceAccess(scoped, admin, context))).toBe(true)
  })

  it('does not treat a missing team id as a match, for lists or other resources', () => {
    const resources = [
      { id: 'list', ownerId: 'owner-1', visibility: 'team', teamId: undefined },
      { id: 'path', ownerId: 'owner-1', visibility: 'team', teamId: '' },
      { id: 'pipeline', ownerId: 'owner-1', visibility: 'team', teamId: null },
      { id: 'form', ownerId: 'owner-1', visibility: 'team' },
    ]
    const noTeam = { team: null, teamsIndex: { [team.id]: team } }
    const blankTeam = { team: { id: undefined, ownerId: 'brand-new', members: [] }, teamsIndex: {} }
    expect(filterVisibleResources(resources, stranger, noTeam)).toEqual([])
    expect(filterVisibleResources(resources, stranger, blankTeam)).toEqual([])
  })

  it('still hides private and member-only records from outsiders', () => {
    const privateList = { id: 'p', ownerId: 'someone', teamId, visibility: 'private' }
    const membersList = {
      id: 'm',
      ownerId: 'owner-1',
      teamId,
      visibility: 'members',
      sharedMemberUids: ['member-1'],
    }
    expect(getResourceAccess(privateList, stranger, ctx(null))).toBeNull()
    expect(getResourceAccess(privateList, sameMember, ctx(team))).toBeNull()
    expect(getResourceAccess(privateList, admin, ctx(team))).toBe('admin_view')
    expect(filterVisibleResources([membersList], stranger, ctx(null))).toEqual([])
    expect(filterVisibleResources([membersList], sameMember, ctx(team)).map((list) => list.id)).toEqual(['m'])
    expect(filterVisibleResources([membersList], otherMember, ctx(otherTeam))).toEqual([])
  })

  it('lets a team admin view and edit a teammate private list with no teamId', () => {
    const list = { id: 'private-list', ownerId: 'owner-1', visibility: 'private' }
    expect(getResourceAccess(list, admin, ctx(team))).toBe('owner')
    const teammateList = { id: 'private-list-2', ownerId: 'member-1', visibility: 'private' }
    expect(getResourceAccess(teammateList, admin, ctx(team))).toBe('admin_view')
    expect(canEdit(getResourceAccess(teammateList, admin, ctx(team)))).toBe(true)
    expect(getResourceAccess(teammateList, sameMember, ctx(team))).toBe('owner')
    const peer = { uid: 'member-2', email: 'peer@example.com' }
    const teamWithPeer = {
      ...team,
      members: [...team.members, { uid: 'member-2', role: 'member' }],
    }
    const peerCtx = { team: teamWithPeer, teamsIndex: { [teamWithPeer.id]: teamWithPeer, [otherTeam.id]: otherTeam } }
    expect(getResourceAccess(teammateList, peer, peerCtx)).toBeNull()
    expect(getResourceAccess({ id: 'outside', ownerId: 'customer-9', visibility: 'private' }, admin, ctx(team))).toBeNull()
  })

  it('lets a team admin view a teammate private lead with no teamId', () => {
    const lead = { id: 'private-lead', ownerId: 'member-1', visibility: 'private' }
    expect(getResourceAccess(lead, admin, ctx(team))).toBe('admin_view')
    expect(canEdit(getResourceAccess(lead, admin, ctx(team)))).toBe(true)
    const peer = { uid: 'member-2', email: 'peer@example.com' }
    const teamWithPeer = {
      ...team,
      members: [...team.members, { uid: 'member-2', role: 'member' }],
    }
    const peerCtx = { team: teamWithPeer, teamsIndex: { [teamWithPeer.id]: teamWithPeer, [otherTeam.id]: otherTeam } }
    expect(getResourceAccess(lead, peer, peerCtx)).toBeNull()
  })

  it('still lets an emailed collaborator read a shared record', () => {
    const shared = {
      id: 'shared-list',
      ownerId: 'owner-1',
      visibility: 'private',
      sharedWith: ['guest@example.com'],
    }
    expect(getResourceAccess(shared, { uid: 'guest', email: 'guest@example.com' }, ctx(null))).toBe('collaborator')
  })
})

describe('task team visibility uses the same membership rule', () => {
  const task = {
    id: 'task-1',
    ownerId: 'owner-1',
    teamId,
    visibility: 'team',
    assignedUids: [],
    sharedMemberUids: [],
  }

  it('does not show a team task to someone who is not on that team', () => {
    expect(taskVisibleToUser(task, stranger, team)).toBe(false)
    expect(taskVisibleToUser(task, otherMember, otherTeam)).toBe(false)
    expect(canManageTask(task, stranger, team)).toBe(false)
  })

  it('shows a team task to a member of that team', () => {
    expect(taskVisibleToUser(task, sameMember, team)).toBe(true)
    expect(canManageTask(task, sameMember, team)).toBe(true)
  })

  it('does not match empty team ids', () => {
    const blank = { ...task, teamId: undefined }
    expect(taskVisibleToUser(blank, stranger, { id: undefined, ownerId: stranger.uid, members: [] })).toBe(false)
    expect(taskVisibleToUser({ ...task, teamId: '' }, stranger, { id: '' })).toBe(false)
  })
})
