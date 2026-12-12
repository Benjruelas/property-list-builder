import { useEffect, useRef, useState } from 'react'
import { fetchTeamLivePaths } from '../utils/teamLivePaths'

const DEFAULT_POLL_MS = 4000

/**
 * Poll live path sessions for teams where the current user is an admin.
 */
export function useTeamLivePaths({ enabled, getToken, pollMs = DEFAULT_POLL_MS }) {
  const [sessions, setSessions] = useState([])
  const getTokenRef = useRef(getToken)
  getTokenRef.current = getToken

  useEffect(() => {
    if (!enabled) {
      setSessions([])
      return undefined
    }

    let cancelled = false

    const run = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      const next = await fetchTeamLivePaths(getTokenRef.current)
      if (!cancelled) setSessions(next)
    }

    run()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') run()
    }
    document.addEventListener('visibilitychange', onVisibility)

    const id = setInterval(run, pollMs)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      clearInterval(id)
    }
  }, [enabled, pollMs])

  return sessions
}

export default useTeamLivePaths
