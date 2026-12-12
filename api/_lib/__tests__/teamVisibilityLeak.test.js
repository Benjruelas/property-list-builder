import { describe, expect, it } from 'vitest'
import { canDelete, canEdit, canView } from '../access.js'
import { filterVisibleResources, getResourceAccess } from '../resourceContext.js'
import { canManageTask, taskVisibleToUser } from '../taskAccess.js'
import { collectAffectedUidsForResource } from '../shareIndex.js'
import { leadReadOwnerIds } from '../leadRepo.js'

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
})

describe('admins can view a teammate private list, path, or pipeline', () => {
  const privateList = { id: 'list-private', ownerId: 'member-1', visibility: 'private' }
  const privatePath = { id: 'path-private', ownerId: 'member-1', visibility: 'private', teamId: null }
  const privatePipe = { id: 'pipe-private', ownerId: 'member-1', visibility: 'private', teamId: '' }

  function contextFor(extraMembers = []) {
    const teamWithAdmin = {
      ...team,
      members: [...team.members, ...extraMembers],
    }
    return {
      team: teamWithAdmin,
      teamsIndex: { [teamWithAdmin.id]: teamWithAdmin },
    }
  }

  it('lets the owner and an admin view and edit, and hides them from other members', () => {
    const adminUser = { uid: 'admin-2', email: 'admin@example.com' }
    const peer = { uid: 'member-2', email: 'peer@example.com' }
    const context = contextFor([
      { uid: 'admin-2', role: 'admin' },
      { uid: 'member-2', role: 'member' },
    ])
    for (const record of [privateList, privatePath, privatePipe]) {
      for (const viewer of [admin, adminUser]) {
        const access = getResourceAccess(record, viewer, context)
        expect(canView(access)).toBe(true)
        expect(canEdit(access)).toBe(true)
        expect(canDelete(access)).toBe(false)
      }
      expect(getResourceAccess(record, peer, context)).toBeNull()
      expect(filterVisibleResources([record], admin, context).map((row) => row.id)).toEqual([record.id])
      expect(filterVisibleResources([record], peer, context)).toEqual([])
    }
  })

  it('still hides an unscoped private record owned by someone outside the team', () => {
    const foreign = { id: 'foreign-list', ownerId: 'customer-1', visibility: 'private' }
    const context = contextFor([{ uid: 'admin-2', role: 'admin' }])
    expect(getResourceAccess(foreign, admin, context)).toBeNull()
    expect(canEdit(getResourceAccess(foreign, { uid: 'admin-2' }, context))).toBe(false)
  })
})

describe('admins can view a teammate private lead', () => {
  const privateLead = {
    id: 'lead-private',
    ownerId: 'member-1',
    teamId,
    visibility: 'private',
  }

  it('gives the team owner and an admin view and edit, and hides it from members', () => {
    const adminUser = { uid: 'admin-2', email: 'admin@example.com' }
    const peer = { uid: 'member-2', email: 'peer@example.com' }
    const teamWithAdmin = {
      ...team,
      members: [
        ...team.members,
        { uid: 'admin-2', role: 'admin' },
        { uid: 'member-2', role: 'member' },
      ],
    }
    const context = {
      team: teamWithAdmin,
      teamsIndex: { [teamWithAdmin.id]: teamWithAdmin },
    }
    for (const viewer of [admin, adminUser]) {
      const access = getResourceAccess(privateLead, viewer, context)
      expect(canView(access)).toBe(true)
      expect(canEdit(access)).toBe(true)
    }
    expect(getResourceAccess(privateLead, peer, context)).toBeNull()
    expect(leadReadOwnerIds(admin, context, [])).toEqual(expect.arrayContaining(['owner-1', 'member-1', 'admin-2']))
    expect(leadReadOwnerIds(peer, context, [])).toEqual(['member-2'])
  })

  it('indexes the owner and admins for a private team lead', () => {
    const uids = collectAffectedUidsForResource(privateLead, [team])
    expect(uids).toContain('owner-1')
    expect(uids).toContain('member-1')
    expect(uids).not.toContain('stranger')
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
