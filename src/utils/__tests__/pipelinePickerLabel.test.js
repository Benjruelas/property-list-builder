import { describe, expect, it } from 'vitest'
import { pipelinePickerLabel } from '../pipelines.js'

const personal = { id: 'pipe-mine', title: 'Deals', ownerId: 'member-1' }
const teamPipe = {
  id: 'pipe_team_qa',
  title: 'Deals',
  isTeamPipe: true,
  teamId: 'team-1',
  ownerId: 'owner-1',
  teamShares: ['team-1'],
}
const teams = [{ id: 'team-1', name: 'QA Team' }]
const context = {
  pipelines: [personal, teamPipe],
  teams,
  currentUser: { uid: 'member-1' },
}

describe('pipelinePickerLabel', () => {
  it('labels a member personal Deals pipe and the team pipe differently', () => {
    expect(pipelinePickerLabel(personal, context)).toBe('Deals (mine)')
    expect(pipelinePickerLabel(teamPipe, context)).toBe('Team Pipe — QA Team')
  })

  it('keeps a unique custom title', () => {
    expect(pipelinePickerLabel(
      { id: 'pipe-roof', title: 'Roofing', ownerId: 'member-1' },
      { ...context, pipelines: [personal, teamPipe, { id: 'pipe-roof', title: 'Roofing', ownerId: 'member-1' }] },
    )).toBe('Roofing')
  })

  it('still names a team pipe when the team record has no name', () => {
    expect(pipelinePickerLabel(teamPipe, { pipelines: [teamPipe], teams: [] })).toBe('Team Pipe')
  })

  it('labels a teammate private Deals pipe with the owner name for an admin', () => {
    const teammate = {
      id: 'pipe-sam',
      title: 'Deals',
      ownerId: 'sam-1',
      visibility: 'private',
    }
    const adminTeams = [{
      id: 'team-1',
      name: 'QA Team',
      ownerId: 'owner-1',
      members: [
        { uid: 'owner-1', displayName: 'Olivia Owner' },
        { uid: 'sam-1', displayName: 'Sam Rivera' },
        { uid: 'member-1', displayName: 'Mina Member' },
      ],
    }]
    const pipelines = [
      { id: 'pipe-admin', title: 'Deals', ownerId: 'owner-1', visibility: 'private' },
      personal,
      teammate,
      teamPipe,
    ]
    const admin = { pipelines, teams: adminTeams, currentUser: { uid: 'owner-1' } }
    expect(pipelinePickerLabel(pipelines[0], admin)).toBe('Deals (mine)')
    expect(pipelinePickerLabel(personal, admin)).toBe('Deals — Mina Member')
    expect(pipelinePickerLabel(teammate, admin)).toBe('Deals — Sam Rivera')
    expect(pipelinePickerLabel(teamPipe, admin)).toBe('Team Pipe — QA Team')
  })

  it('uses a teammate display name instead of a plus-address email prefix', () => {
    const teammate = {
      id: 'pipe-owner',
      title: 'Deals',
      ownerId: 'owner-1',
      visibility: 'private',
    }
    const label = pipelinePickerLabel(teammate, {
      pipelines: [
        { id: 'pipe-admin', title: 'Deals', ownerId: 'admin-1', visibility: 'private' },
        teammate,
      ],
      teams: [{
        id: 'team-1',
        name: 'QA Team',
        members: [{
          uid: 'owner-1',
          email: 'zm7g6jts+ks-owner@gmail.com',
          displayName: 'Casey Owner',
        }],
      }],
      currentUser: { uid: 'admin-1' },
    })
    expect(label).toBe('Deals — Casey Owner')
  })

  it('keeps a pipe that was shared with the admin under its own title', () => {
    const shared = {
      id: 'pipe-shared',
      title: 'Roofing',
      ownerId: 'sam-1',
      visibility: 'members',
      sharedMemberUids: ['owner-1'],
    }
    expect(pipelinePickerLabel(shared, {
      pipelines: [shared],
      teams: [],
      currentUser: { uid: 'owner-1' },
    })).toBe('Roofing')
  })
})
