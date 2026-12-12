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
})
