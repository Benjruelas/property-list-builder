// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PipelineDropdown } from '../PipelineDropdown.jsx'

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
})
