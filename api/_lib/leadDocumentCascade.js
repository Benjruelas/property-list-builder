import { mutateQuotes } from './quoteStore.js'
import { deleteQuoteInvitesForQuote } from './quoteInvites.js'
import { getAllPhotoReports, saveAllPhotoReports } from './reportStore.js'
import { deleteReportInvitesForReport } from './reportInvites.js'
import { getAllTasks, saveAllTasks } from './taskStore.js'
import { getAllInvites, saveAllInvites, getAllSubmissions, saveAllSubmissions } from './formInvites.js'

export function splitRowsByLead(rows, leadId) {
  const id = String(leadId || '')
  const kept = []
  const removed = []
  for (const row of rows || []) {
    if (id && String(row?.leadId || '') === id) removed.push(row)
    else kept.push(row)
  }
  return { kept, removed }
}

export async function cascadeDeleteLeadDocuments(leadId) {
  if (!leadId) return { quotes: 0, reports: 0, tasks: 0 }
  const quotes = { removed: [] }
  await mutateQuotes((fresh) => {
    const split = splitRowsByLead(fresh, leadId)
    quotes.removed = split.removed
    if (!split.removed.length) return undefined
    return split.kept
  })
  if (quotes.removed.length) {
    for (const quote of quotes.removed) {
      try { await deleteQuoteInvitesForQuote(quote.id) } catch { /* invite cleanup is best-effort */ }
    }
  }
  const reports = splitRowsByLead(await getAllPhotoReports(), leadId)
  if (reports.removed.length) {
    await saveAllPhotoReports(reports.kept)
    for (const report of reports.removed) {
      try { await deleteReportInvitesForReport(report.id) } catch { /* invite cleanup is best-effort */ }
    }
  }
  const tasks = splitRowsByLead(await getAllTasks(), leadId)
  if (tasks.removed.length) await saveAllTasks(tasks.kept)
  const invites = splitRowsByLead(await getAllInvites(), leadId)
  if (invites.removed.length) await saveAllInvites(invites.kept)
  const submissions = splitRowsByLead(await getAllSubmissions(), leadId)
  if (submissions.removed.length) await saveAllSubmissions(submissions.kept)
  return {
    quotes: quotes.removed.length,
    reports: reports.removed.length,
    tasks: tasks.removed.length,
    forms: invites.removed.length + submissions.removed.length,
  }
}
