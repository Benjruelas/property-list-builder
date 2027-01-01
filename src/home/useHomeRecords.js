import { useEffect, useMemo, useState } from 'react'
import { fetchActivity } from '../utils/activity'
import { fetchTemplates } from '../utils/forms'
import { fetchPhotoReports } from '../utils/photoReports'
import { fetchQuotes } from '../utils/quotes'
import { fetchAllServerTasks } from '../utils/taskMigration'

const EMPTY = {
  quotes: [],
  reports: [],
  forms: [],
  tasks: [],
  activities: [],
}

/**
 * One pass over stored app APIs. Never parcel, occupancy, or Landstats.
 * Each flag skips that request when the role cannot see the card.
 */
export function useHomeRecords({
  enabled = false,
  getToken,
  quotes = false,
  reports = false,
  forms = false,
  tasks = false,
  activity = false,
} = {}) {
  const [records, setRecords] = useState(EMPTY)
  const [tasksReady, setTasksReady] = useState(false)

  useEffect(() => {
    if (!enabled || typeof getToken !== 'function') {
      setRecords(EMPTY)
      setTasksReady(false)
      return undefined
    }
    let cancelled = false
    setTasksReady(false)
    ;(async () => {
      const [quoteRows, reportRows, formRows, taskRows, activityBody] = await Promise.all([
        quotes ? fetchQuotes(getToken).catch(() => []) : [],
        reports ? fetchPhotoReports(getToken).catch(() => []) : [],
        forms ? fetchTemplates(getToken).catch(() => []) : [],
        tasks ? fetchAllServerTasks(getToken).catch(() => []) : [],
        activity ? fetchActivity(getToken, { limit: 8 }).catch(() => ({ activities: [] })) : { activities: [] },
      ])
      if (cancelled) return
      setRecords({
        quotes: quoteRows || [],
        reports: reportRows || [],
        forms: formRows || [],
        tasks: taskRows || [],
        activities: activityBody?.activities || [],
      })
      setTasksReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [enabled, getToken, quotes, reports, forms, tasks, activity])

  return useMemo(() => ({ ...records, tasksReady }), [records, tasksReady])
}
