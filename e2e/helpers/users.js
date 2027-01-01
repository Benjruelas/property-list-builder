export const OWNER = {
  uid: 'e2e-owner',
  email: 'owner@example.com',
  displayName: 'Team Owner',
}

export const RESTRICTED = {
  uid: 'e2e-restricted',
  email: 'restricted@example.com',
  displayName: 'Restricted Member',
}

export const TEAM_ID = 'team-e2e'

export function teamPayload(user) {
  const restricted = user.uid === RESTRICTED.uid
  return {
    teams: [
      {
        id: TEAM_ID,
        name: 'E2E Roofing',
        ownerId: OWNER.uid,
        ownerEmail: OWNER.email,
        membersCanSeeDealAmounts: !restricted,
        members: [
          { uid: OWNER.uid, email: OWNER.email, role: 'admin' },
          {
            uid: RESTRICTED.uid,
            email: RESTRICTED.email,
            role: 'member',
            features: {
              quotes: false,
              forms: false,
              outreach: false,
              dealAmounts: false,
              leads: true,
              deals: true,
              lists: true,
              tasks: true,
              schedule: true,
              activity: true,
              reports: true,
              photos: true,
              paths: true,
            },
          },
        ],
      },
    ],
    membership: restricted
      ? {
          teamId: TEAM_ID,
          teamName: 'E2E Roofing',
          role: 'member',
          membersCanSeeDealAmounts: false,
          features: {
            quotes: false,
            forms: false,
            outreach: false,
            dealAmounts: false,
            leads: true,
            deals: true,
            lists: true,
            tasks: true,
            schedule: true,
            activity: true,
            reports: true,
            photos: true,
            paths: true,
          },
        }
      : {
          teamId: TEAM_ID,
          teamName: 'E2E Roofing',
          role: 'admin',
          membersCanSeeDealAmounts: true,
          features: {
            quotes: true,
            forms: true,
            outreach: true,
            dealAmounts: true,
          },
        },
    pendingInvites: [],
  }
}
