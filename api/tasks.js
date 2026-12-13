/**
 * Server-backed team tasks — CRUD with assignment.
 * Team users store tasks in KV user_tasks; solo users keep local fallback on client.
 */

import { authenticate } from './_lib/auth.js'
import { getAllTasks, saveAllTasks } from './_lib/taskStore.js'
import { getAllTeams, fullTeamsIndex } from './_lib/teams.js'
import { userHasTeamMembership } from './_lib/access.js'
import { logTeamActivity, actorLabel, dealActivityLabel } from './_lib/activityLog.js'
import { taskVisibleToUser, canManageTask, canDeleteTask, sharedViewerMayPatch, activityTeamIds } from './_lib/taskAccess.js'
import { paginateArray } from './_lib/pagination.js'
import { getAllLeads } from './_lib/leadStore.js'
import { getAllPipelines } from './_lib/pipelineStoreFull.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

function leadDisplayName(lead) {
  if (!lead) return null
  const parts = [lead.firstName, lead.lastName].filter(Boolean)
  if (parts.length) return parts.join(' ')
  const addr = (lead.address || lead.leadAddress || lead.properties?.SITUS_ADDR || '').trim()
  return addr || null
}

/** Lead or deal label for assignment notifications (deal wins when linked). */
async function taskAssignmentEntityLabel(task) {
  if (!task) return null
  if (task.dealId) {
    const pipelines = await getAllPipelines()
    for (const pipeline of pipelines) {
      const deal = (pipeline.deals || []).find((d) => d.id === task.dealId)
      if (deal) return dealActivityLabel(deal)
    }
  }
  const leads = await getAllLeads()
  let lead = null
  if (task.leadId) lead = leads.find((l) => l.id === task.leadId)
  if (!lead && task.parcelId) {
    const key = String(task.parcelId)
    lead = leads.find((l) => String(l.parcelId) === key || String(l.id) === key)
  }
  return leadDisplayName(lead)
}

function normalizeAssignedUids(body, existing, membership) {
  const raw = body.assignedUids !== undefined ? body.assignedUids : (existing?.assignedUids || [])
  const arr = Array.isArray(raw) ? [...new Set(raw.filter(Boolean))] : []
  return arr
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user } = await authenticate(req)
  if (!user) return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })

  const { method, body = {} } = req

  try {
    const allTeams = await getAllTeams()
    const teamsIndex = fullTeamsIndex(allTeams)
    const membership = userHasTeamMembership(allTeams, user.uid)
    const all = await getAllTasks()

    if (method === 'GET') {
      const tasks = all.filter((t) => taskVisibleToUser(t, user, membership))
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(tasks, req.query || {})
      if (page.paginated) {
        return sendJson(res, 200, { tasks: page.items, nextCursor: page.nextCursor, teamId: membership?.id || null })
      }
      return sendJson(res, 200, { tasks, teamId: membership?.id || null })
    }

    if (method === 'POST') {
      const title = String(body.title || '').trim()
      if (!title) return sendJson(res, 400, { error: 'title is required' })
      let assignedUids
      try {
        assignedUids = normalizeAssignedUids(body, null, membership)
      } catch (e) {
        return sendJson(res, 400, { error: e.message })
      }
      const now = new Date().toISOString()
      const teamId = membership?.id || body.teamId || null
      const visibility = body.visibility || (teamId ? 'team' : 'private')
      const task = {
        id: body.id && String(body.id).trim() ? String(body.id).trim() : `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        title,
        ownerId: user.uid,
        ownerEmail: user.email,
        teamId,
        visibility,
        sharedMemberUids: [],
        assignedUids,
        scheduledAt: body.scheduledAt || null,
        scheduledEndAt: body.scheduledEndAt || null,
        completed: body.completed === true,
        completedAt: body.completed === true ? now : null,
        leadId: body.leadId || null,
        dealId: body.dealId || null,
        pipelineId: body.pipelineId || null,
        parcelId: body.parcelId || null,
        notes: body.notes ? String(body.notes).trim() || null : null,
        createdAt: now,
        updatedAt: now,
      }
      all.push(task)
      await saveAllTasks(all)

      if (membership) {
        const label = actorLabel(user)
        await logTeamActivity({
          teamIds: [membership.id],
          actor: user,
          type: 'task.created',
          summary: `${label} created task "${title}"`,
          entity: { kind: 'task', taskId: task.id },
          nav: { type: 'task', taskId: task.id },
          audience: 'resource_viewers',
        })

        try {
          const { notifyTaskAssigned } = await import('./_lib/pushUtils.js')
          const entityLabel = await taskAssignmentEntityLabel(task)
          await notifyTaskAssigned(assignedUids.filter((uid) => uid !== user.uid), {
            taskTitle: title,
            taskId: task.id,
            actorEmail: user.email,
            entityLabel,
          }, teamsIndex)
        } catch {
          /* ignore */
        }
      }

      return sendJson(res, 201, { task })
    }

    if (method === 'PATCH') {
      const { taskId } = body
      if (!taskId) return sendJson(res, 400, { error: 'taskId is required' })
      const idx = all.findIndex((t) => t.id === taskId)
      if (idx === -1) return sendJson(res, 404, { error: 'Task not found' })
      const task = all[idx]
      if (!taskVisibleToUser(task, user, membership)) {
        return sendJson(res, 403, { error: 'No access to this task' })
      }
      const isManager = canManageTask(task, user, membership)
      if (!isManager && !sharedViewerMayPatch(body)) {
        return sendJson(res, 403, { error: 'You can only mark this shared task complete or incomplete' })
      }
      if (isManager) {
        if (body.title !== undefined) task.title = String(body.title || '').trim() || task.title
        if (body.scheduledAt !== undefined) task.scheduledAt = body.scheduledAt
        if (body.scheduledEndAt !== undefined) task.scheduledEndAt = body.scheduledEndAt
        if (body.notes !== undefined) task.notes = String(body.notes || '').trim() || null
        if (body.assignedUids !== undefined) {
          const prevAssigned = new Set(task.assignedUids || [])
          try {
            task.assignedUids = normalizeAssignedUids(body, task, membership)
          } catch (e) {
            return sendJson(res, 400, { error: e.message })
          }
          const newlyAssigned = (task.assignedUids || []).filter(
            (uid) => uid !== user.uid && !prevAssigned.has(uid)
          )
          if (newlyAssigned.length) {
            try {
              const { notifyTaskAssigned } = await import('./_lib/pushUtils.js')
              const entityLabel = await taskAssignmentEntityLabel(task)
              await notifyTaskAssigned(newlyAssigned, {
                taskTitle: task.title,
                taskId: task.id,
                actorEmail: user.email,
                entityLabel,
              }, teamsIndex)
            } catch {
              /* ignore */
            }
          }
        }
      }
      if (body.completed !== undefined) {
        task.completed = body.completed === true
        task.completedAt = task.completed ? new Date().toISOString() : null
      }
      task.updatedAt = new Date().toISOString()
      all[idx] = task
      await saveAllTasks(all)

      const completedTeamIds = activityTeamIds(membership)
      if (body.completed === true && completedTeamIds) {
        await logTeamActivity({
          teamIds: completedTeamIds,
          actor: user,
          type: 'task.completed',
          summary: `${actorLabel(user)} completed task "${task.title}"`,
          entity: { kind: 'task', taskId: task.id },
          nav: { type: 'task', taskId: task.id },
          audience: 'resource_viewers',
        })
      }

      return sendJson(res, 200, { task })
    }

    if (method === 'DELETE') {
      const { taskId } = body
      if (!taskId) return sendJson(res, 400, { error: 'taskId is required' })
      const idx = all.findIndex((t) => t.id === taskId)
      if (idx === -1) return sendJson(res, 404, { error: 'Task not found' })
      const task = all[idx]
      if (!taskVisibleToUser(task, user, membership)) {
        return sendJson(res, 403, { error: 'No access to this task' })
      }
      if (!canDeleteTask(task, user, membership)) {
        return sendJson(res, 403, { error: 'You do not have permission to delete this task' })
      }
      all.splice(idx, 1)
      await saveAllTasks(all)
      return sendJson(res, 200, { message: 'Task deleted' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('tasks API error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
