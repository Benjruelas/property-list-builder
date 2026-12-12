// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PipelineDropdown } from '../PipelineDropdown.jsx'

afterEach(() => cleanup())

const personal = { id: 'pipe-mine', title: 'Deals', ownerId: 'member-1' }
const teamPipe = {
  id: 'pipe_team_qa',
  title: 'Deals',
  isTeamPipe: true,
  teamId: 'team-1',
  ownerId: 'owner-1',
}

describe('PipelineDropdown labels', () => {
  it('shows a personal Deals pipe and the team pipe as different options', async () => {
    render(
      <PipelineDropdown
        showLabel={false}
        value=""
        onChange={() => {}}
        pipelines={[personal, teamPipe]}
        teams={[{ id: 'team-1', name: 'QA Team' }]}
        currentUser={{ uid: 'member-1' }}
      />,
    )
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: 'Deals (mine)' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Team Pipe — QA Team' })).toBeTruthy()
  })

  it('shows a teammate private Deals pipe under that teammate’s name', () => {
    render(
      <PipelineDropdown
        showLabel={false}
        value=""
        onChange={() => {}}
        pipelines={[
          { id: 'pipe-admin', title: 'Deals', ownerId: 'owner-1', visibility: 'private' },
          { id: 'pipe-sam', title: 'Deals', ownerId: 'sam-1', visibility: 'private' },
          teamPipe,
        ]}
        teams={[{
          id: 'team-1',
          name: 'QA Team',
          ownerId: 'owner-1',
          members: [
            { uid: 'owner-1', displayName: 'Olivia Owner' },
            { uid: 'sam-1', displayName: 'Sam Rivera' },
          ],
        }]}
        currentUser={{ uid: 'owner-1' }}
      />,
    )
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: 'Deals (mine)' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Deals — Sam Rivera' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Deals' })).toBeNull()
  })
})
