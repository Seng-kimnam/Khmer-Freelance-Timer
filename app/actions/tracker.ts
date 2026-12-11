'use server'

import { createHash, randomBytes } from 'node:crypto'
import { auth, currentUser } from '@clerk/nextjs/server'
import { and, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import type { ActionState } from '@/lib/action-state'
import {
  appUsers,
  companyInvites,
  companies,
  memberships,
  projectMembers,
  projects,
  tasks,
  timeEntries,
  workReports,
  workSessions,
} from '@/lib/db/schema'

async function requireIdentity() {
  const { userId } = await auth()
  if (!userId) throw new Error('Please sign in to continue.')
  const user = await currentUser()
  const email = user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses[0]?.emailAddress
  if (!user || !email) throw new Error('A verified email address is required.')
  const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || email.split('@')[0]
  await db.insert(appUsers).values({ clerkUserId: userId, displayName, email }).onConflictDoUpdate({
    target: appUsers.clerkUserId,
    set: { displayName, email, updatedAt: new Date() },
  })
  return { userId, email: email.toLowerCase(), displayName }
}

async function requireMembership(managerOnly = false, requestedCompanyId?: string) {
  const identity = await requireIdentity()
  const [membership] = await db
    .select({ id: memberships.id, companyId: memberships.companyId, role: memberships.role })
    .from(memberships)
    .where(and(
      eq(memberships.clerkUserId, identity.userId),
      requestedCompanyId ? eq(memberships.companyId, requestedCompanyId) : undefined,
    ))
    .limit(1)
  if (!membership) throw new Error('Create or join a workspace before continuing.')
  if (managerOnly && membership.role !== 'manager') throw new Error('Only a business owner can do that.')
  return { ...identity, ...membership }
}

async function requireProjectCreator(requestedCompanyId?: string) {
  const membership = await requireMembership(false, requestedCompanyId)
  if (membership.role !== 'manager' && membership.role !== 'freelancer') {
    throw new Error('Only business owners and freelancers can create projects and tasks.')
  }
  return membership
}

function textValue(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function fail(error: unknown): ActionState {
  return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong. Please try again.' }
}

function success(message: string): ActionState {
  revalidatePath('/')
  revalidatePath('/dashboard')
  return { ok: true, message }
}

export async function createCompanyAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const identity = await requireIdentity()
    const name = textValue(formData, 'name')
    const workspaceRole = textValue(formData, 'role')
    if (name.length < 2 || name.length > 80) throw new Error('Workspace name must be between 2 and 80 characters.')
    if (workspaceRole !== 'manager' && workspaceRole !== 'freelancer') throw new Error('Choose whether you are a freelancer or business owner.')
    const [company] = await db.insert(companies).values({ name, createdBy: identity.userId }).returning({ id: companies.id })
    await db.insert(memberships).values({ companyId: company.id, clerkUserId: identity.userId, role: workspaceRole })
    return success(workspaceRole === 'freelancer' ? 'Freelancer workspace created.' : 'Business workspace created. You’re now the owner.')
  } catch (error) {
    return fail(error)
  }
}

export async function createProjectAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(textValue(formData, 'companyId'))
    const name = textValue(formData, 'name')
    const description = textValue(formData, 'description')
    if (name.length < 2 || name.length > 80) throw new Error('Project name must be between 2 and 80 characters.')
    if (description.length > 300) throw new Error('Description must be 300 characters or fewer.')
    const [project] = await db.insert(projects).values({
      companyId: creator.companyId,
      createdBy: creator.userId,
      name,
      description,
    }).returning({ id: projects.id })
    const members = await db.select({ clerkUserId: memberships.clerkUserId }).from(memberships).where(eq(memberships.companyId, creator.companyId))
    if (members.length) {
      await db.insert(projectMembers).values(members.map((member) => ({ projectId: project.id, clerkUserId: member.clerkUserId }))).onConflictDoNothing()
    }
    return success('Project added to your workspace.')
  } catch (error) {
    return fail(error)
  }
}

export async function updateProjectAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(textValue(formData, 'companyId'))
    const projectId = textValue(formData, 'projectId')
    const name = textValue(formData, 'name')
    const description = textValue(formData, 'description')
    if (!projectId) throw new Error('Choose a project to update.')
    if (name.length < 2 || name.length > 80) throw new Error('Project name must be between 2 and 80 characters.')
    if (description.length > 300) throw new Error('Description must be 300 characters or fewer.')
    const [updated] = await db.update(projects)
      .set({ name, description })
      .where(and(eq(projects.id, projectId), eq(projects.companyId, creator.companyId)))
      .returning({ id: projects.id })
    if (!updated) throw new Error('Project not found in this workspace.')
    return success('Project updated.')
  } catch (error) {
    return fail(error)
  }
}

export async function setProjectArchivedAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(textValue(formData, 'companyId'))
    const projectId = textValue(formData, 'projectId')
    const archived = textValue(formData, 'archived') === 'true'
    if (!projectId) throw new Error('Choose a project.')
    const [project] = await db.select({ id: projects.id, status: projects.status })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.companyId, creator.companyId)))
      .limit(1)
    if (!project) throw new Error('Project not found in this workspace.')
    if (archived) {
      const [activeSession] = await db.select({ id: workSessions.id })
        .from(workSessions)
        .where(and(
          eq(workSessions.companyId, creator.companyId),
          eq(workSessions.projectId, projectId),
          inArray(workSessions.status, ['active', 'paused']),
        ))
        .limit(1)
      if (activeSession) throw new Error('Stop active or paused timers for this project before archiving it.')
    }
    await db.update(projects)
      .set({ status: archived ? 'archived' : 'active' })
      .where(and(eq(projects.id, projectId), eq(projects.companyId, creator.companyId)))
    return success(archived ? 'Project archived. Its tasks and time history are preserved.' : 'Project restored.')
  } catch (error) {
    return fail(error)
  }
}

export async function createTaskAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(textValue(formData, 'companyId'))
    const projectId = textValue(formData, 'projectId')
    const title = textValue(formData, 'title')
    const assigneeId = textValue(formData, 'assigneeId')
    const dueDate = textValue(formData, 'dueDate')
    if (!projectId || title.length < 2 || title.length > 140) throw new Error('Choose a project and enter a task name (2–140 characters).')
    const parsedDueDate = Date.parse(`${dueDate}T00:00:00.000Z`)
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(parsedDueDate) || new Date(parsedDueDate).toISOString().slice(0, 10) !== dueDate)) throw new Error('Choose a valid due date.')
    const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.companyId, creator.companyId), eq(projects.status, 'active'))).limit(1)
    if (!project) throw new Error('That project is not in your workspace.')
    if (creator.role === 'freelancer' && assigneeId && assigneeId !== creator.userId) throw new Error('Freelancers can assign tasks only to themselves.')
    if (creator.role === 'manager' && assigneeId) {
      const [member] = await db.select({ clerkUserId: memberships.clerkUserId }).from(memberships).where(and(eq(memberships.companyId, creator.companyId), eq(memberships.clerkUserId, assigneeId))).limit(1)
      if (!member) throw new Error('Choose a current workspace member.')
    }
    await db.insert(tasks).values({
      companyId: creator.companyId,
      projectId,
      title,
      assigneeId: creator.role === 'freelancer' ? creator.userId : assigneeId || null,
      dueDate: dueDate || null,
    })
    return success('Task created.')
  } catch (error) {
    return fail(error)
  }
}

export async function updateTaskAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(textValue(formData, 'companyId'))
    const taskId = textValue(formData, 'taskId')
    const projectId = textValue(formData, 'projectId')
    const title = textValue(formData, 'title')
    const assigneeId = textValue(formData, 'assigneeId')
    const dueDate = textValue(formData, 'dueDate')
    if (!taskId || !projectId || title.length < 2 || title.length > 140) {
      throw new Error('Choose a project and enter a task name (2–140 characters).')
    }
    const parsedDueDate = Date.parse(`${dueDate}T00:00:00.000Z`)
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(parsedDueDate) || new Date(parsedDueDate).toISOString().slice(0, 10) !== dueDate)) {
      throw new Error('Choose a valid due date.')
    }
    const [task] = await db.select({ id: tasks.id, projectId: tasks.projectId })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.companyId, creator.companyId)))
      .limit(1)
    if (!task) throw new Error('Task not found in this workspace.')
    if (task.projectId !== projectId) {
      const [session] = await db.select({ id: workSessions.id })
        .from(workSessions)
        .where(and(eq(workSessions.taskId, taskId), eq(workSessions.companyId, creator.companyId)))
        .limit(1)
      const [entry] = await db.select({ id: timeEntries.id })
        .from(timeEntries)
        .where(and(eq(timeEntries.taskId, taskId), eq(timeEntries.companyId, creator.companyId)))
        .limit(1)
      if (session || entry) throw new Error('A task with recorded time cannot be moved to another project.')
    }
    const [project] = await db.select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.companyId, creator.companyId), eq(projects.status, 'active')))
      .limit(1)
    if (!project) throw new Error('Choose an active project in this workspace.')
    if (creator.role === 'freelancer' && assigneeId && assigneeId !== creator.userId) {
      throw new Error('Freelancers can assign tasks only to themselves.')
    }
    if (creator.role === 'manager' && assigneeId) {
      const [member] = await db.select({ clerkUserId: memberships.clerkUserId })
        .from(memberships)
        .where(and(eq(memberships.companyId, creator.companyId), eq(memberships.clerkUserId, assigneeId)))
        .limit(1)
      if (!member) throw new Error('Choose a current workspace member.')
    }
    await db.update(tasks)
      .set({
        title,
        projectId,
        assigneeId: creator.role === 'freelancer' ? creator.userId : assigneeId || null,
        dueDate: dueDate || null,
        updatedAt: new Date(),
      })
      .where(and(eq(tasks.id, taskId), eq(tasks.companyId, creator.companyId)))
    return success('Task updated.')
  } catch (error) {
    return fail(error)
  }
}

export async function deleteTaskAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(textValue(formData, 'companyId'))
    const taskId = textValue(formData, 'taskId')
    if (!taskId) throw new Error('Choose a task to delete.')
    const deleted = await db.transaction(async (tx) => {
      const [task] = await tx.select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.companyId, creator.companyId)))
        .limit(1)
      if (!task) return false
      await tx.update(timeEntries)
        .set({ taskId: null })
        .where(and(eq(timeEntries.taskId, taskId), eq(timeEntries.companyId, creator.companyId)))
      await tx.update(workSessions)
        .set({ taskId: null })
        .where(and(eq(workSessions.taskId, taskId), eq(workSessions.companyId, creator.companyId)))
      await tx.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.companyId, creator.companyId)))
      return true
    })
    if (!deleted) throw new Error('Task not found in this workspace.')
    return success('Task deleted. Recorded time is preserved.')
  } catch (error) {
    return fail(error)
  }
}

export async function updateTaskStatusAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const membership = await requireMembership(false, textValue(formData, 'companyId'))
    const taskId = textValue(formData, 'taskId')
    const status = textValue(formData, 'status')
    if (!taskId || !['todo', 'in_progress', 'completed'].includes(status)) throw new Error('Choose a valid task status.')
    const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.companyId, membership.companyId))).limit(1)
    if (!task) throw new Error('Task not found in this workspace.')
    if (membership.role !== 'manager' && task.assigneeId !== membership.userId) throw new Error('You can only update tasks assigned to you.')
    await db.update(tasks).set({ status, updatedAt: new Date() }).where(and(eq(tasks.id, task.id), eq(tasks.companyId, membership.companyId)))
    return success(status === 'completed' ? 'Task completed.' : status === 'in_progress' ? 'Task marked in progress.' : 'Task marked to do.')
  } catch (error) {
    return fail(error)
  }
}

export async function timerAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const identity = await requireMembership(false, textValue(formData, 'companyId'))
    const intent = textValue(formData, 'intent')
    const sessionId = textValue(formData, 'sessionId')
    if (intent === 'start') {
      const projectId = textValue(formData, 'projectId')
      const taskId = textValue(formData, 'taskId')
      if (!projectId) throw new Error('Choose a project before starting the timer.')
      const [project] = await db.select({ id: projects.id }).from(projects)
        .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
        .where(and(eq(projects.id, projectId), eq(projects.companyId, identity.companyId), eq(projects.status, 'active'), eq(projectMembers.clerkUserId, identity.userId)))
        .limit(1)
      if (!project) throw new Error('Choose a project assigned to you.')
      if (taskId) {
        const [task] = await db.select({ id: tasks.id }).from(tasks).where(and(
          eq(tasks.id, taskId), eq(tasks.projectId, projectId), eq(tasks.companyId, identity.companyId),
          identity.role === 'manager' ? undefined : eq(tasks.assigneeId, identity.userId),
        )).limit(1)
        if (!task) throw new Error('Choose a task assigned to you in that project.')
      }
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identity.companyId} || ':' || ${identity.userId}, 0))`)
        const [session] = await tx.insert(workSessions).values({
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId,
          taskId: taskId || null,
          status: 'active',
        }).returning({ id: workSessions.id })
        await tx.insert(timeEntries).values({
          sessionId: session.id,
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId,
          taskId: taskId || null,
        })
      })
      return success('Timer started. Your time is being recorded.')
    }

    if (!sessionId || !['pause', 'resume', 'stop'].includes(intent)) throw new Error('Choose a valid timer action.')
    const [session] = await db.select().from(workSessions).where(and(
      eq(workSessions.id, sessionId),
      eq(workSessions.companyId, identity.companyId),
      eq(workSessions.clerkUserId, identity.userId),
      inArray(workSessions.status, ['active', 'paused']),
    )).limit(1)
    if (!session) throw new Error('That timer is no longer active.')

    if (intent === 'pause' && session.status !== 'active') throw new Error('Only a running timer can be paused.')
    if (intent === 'resume' && session.status !== 'paused') throw new Error('Only a paused timer can be resumed.')

    await db.transaction(async (tx) => {
      const now = new Date()
      if (intent === 'pause') {
        const [updated] = await tx.update(workSessions).set({ status: 'paused' }).where(and(
          eq(workSessions.id, session.id), eq(workSessions.companyId, identity.companyId),
          eq(workSessions.clerkUserId, identity.userId), eq(workSessions.status, 'active'),
        )).returning({ id: workSessions.id })
        if (!updated) throw new Error('That timer has already changed. Refresh and try again.')
        await tx.update(timeEntries).set({ endedAt: now }).where(and(eq(timeEntries.sessionId, session.id), isNull(timeEntries.endedAt)))
        return
      }
      if (intent === 'resume') {
        const [updated] = await tx.update(workSessions).set({ status: 'active' }).where(and(
          eq(workSessions.id, session.id), eq(workSessions.companyId, identity.companyId),
          eq(workSessions.clerkUserId, identity.userId), eq(workSessions.status, 'paused'),
        )).returning({ id: workSessions.id })
        if (!updated) throw new Error('That timer has already changed. Refresh and try again.')
        await tx.insert(timeEntries).values({
          sessionId: session.id,
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId: session.projectId,
          taskId: session.taskId,
        })
        return
      }
      const [updated] = await tx.update(workSessions).set({ status: 'stopped', endedAt: now }).where(and(
        eq(workSessions.id, session.id), eq(workSessions.companyId, identity.companyId),
        eq(workSessions.clerkUserId, identity.userId), inArray(workSessions.status, ['active', 'paused']),
      )).returning({ id: workSessions.id })
      if (!updated) throw new Error('That timer has already changed. Refresh and try again.')
      await tx.update(timeEntries).set({ endedAt: now }).where(and(eq(timeEntries.sessionId, session.id), isNull(timeEntries.endedAt)))
    })
    return success(intent === 'pause' ? 'Timer paused.' : intent === 'resume' ? 'Timer resumed.' : 'Timer stopped.')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      return { ok: false, message: 'You already have a timer running or paused. Resume or stop it first.' }
    }
    return fail(error)
  }
}

export async function setHourlyRateAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const identity = await requireIdentity()
    const value = textValue(formData, 'hourlyRate')
    const hourlyRate = Number(value)
    if (!/^[0-9]{1,6}([.][0-9]{1,2})?$/.test(value) || !Number.isFinite(hourlyRate) || hourlyRate > 100000) {
      throw new Error('Enter an hourly rate between $0.00 and $100,000.00.')
    }
    await db.update(appUsers).set({ hourlyRate: hourlyRate.toFixed(2), updatedAt: new Date() }).where(eq(appUsers.clerkUserId, identity.userId))
    revalidatePath('/dashboard')
    return success('Hourly rate saved.')
  } catch (error) {
    return fail(error)
  }
}

export async function submitReportAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const identity = await requireMembership(false, textValue(formData, 'companyId'))
    const summary = textValue(formData, 'summary')
    const reportDate = textValue(formData, 'reportDate')
    if (summary.length < 10 || summary.length > 1200) throw new Error('A work report must be between 10 and 1,200 characters.')
    const parsedReportDate = Date.parse(`${reportDate}T00:00:00.000Z`)
    if (reportDate && (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate) || !Number.isFinite(parsedReportDate) || new Date(parsedReportDate).toISOString().slice(0, 10) !== reportDate)) throw new Error('Choose a valid report date.')
    await db.insert(workReports).values({ companyId: identity.companyId, clerkUserId: identity.userId, summary, reportDate: reportDate || undefined })
    return success('Work report submitted.')
  } catch (error) {
    return fail(error)
  }
}

function parseLocalDateTime(value: string, offsetMinutes: number) {
  const match = /^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})$/.exec(value)
  if (!match || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 14 * 60) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute) + offsetMinutes * 60_000)
  const localComponents = new Date(parsed.getTime() - offsetMinutes * 60_000)
  if (localComponents.getUTCFullYear() !== year || localComponents.getUTCMonth() !== month - 1 || localComponents.getUTCDate() !== day || localComponents.getUTCHours() !== hour || localComponents.getUTCMinutes() !== minute) return null
  return parsed
}

export async function setManualTimeAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const manager = await requireMembership(true, textValue(formData, 'companyId'))
    const enabled = textValue(formData, 'enabled') === 'true'
    await db.update(companies).set({ manualTimeEnabled: enabled }).where(eq(companies.id, manager.companyId))
    return success(enabled ? 'Manual time entry is enabled for this workspace.' : 'Manual time entry is disabled.')
  } catch (error) {
    return fail(error)
  }
}

export async function createManualTimeEntryAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const identity = await requireMembership(false, textValue(formData, 'companyId'))
    const projectId = textValue(formData, 'projectId')
    const taskId = textValue(formData, 'taskId')
    const startOffset = Number(textValue(formData, 'startedTimezoneOffset'))
    const endOffset = Number(textValue(formData, 'endedTimezoneOffset'))
    const startAt = parseLocalDateTime(textValue(formData, 'startedAt'), startOffset)
    const endAt = parseLocalDateTime(textValue(formData, 'endedAt'), endOffset)
    if (!startAt || !endAt || endAt <= startAt) throw new Error('Choose a valid start and end time.')
    if (endAt.getTime() - startAt.getTime() > 16 * 60 * 60 * 1000) throw new Error('A manual entry cannot exceed 16 hours.')
    if (endAt.getTime() > Date.now() || startAt.getTime() < Date.now() - 31 * 24 * 60 * 60 * 1000) throw new Error('Manual time must be in the past 31 days and cannot be in the future.')
    if (!projectId) throw new Error('Choose a project for this time entry.')

    const [company] = await db.select({ manualTimeEnabled: companies.manualTimeEnabled }).from(companies).where(eq(companies.id, identity.companyId)).limit(1)
    if (!company?.manualTimeEnabled) throw new Error('Manual time entry is disabled by this workspace manager.')
    const [project] = await db.select({ id: projects.id }).from(projects)
      .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
      .where(and(eq(projects.id, projectId), eq(projects.companyId, identity.companyId), eq(projects.status, 'active'), eq(projectMembers.clerkUserId, identity.userId)))
      .limit(1)
    if (!project) throw new Error('Choose a project assigned to you.')
    if (taskId) {
      const [task] = await db.select({ id: tasks.id }).from(tasks).where(and(
        eq(tasks.id, taskId), eq(tasks.projectId, projectId), eq(tasks.companyId, identity.companyId),
        identity.role === 'manager' ? undefined : eq(tasks.assigneeId, identity.userId),
      )).limit(1)
      if (!task) throw new Error('Choose a task assigned to you in that project.')
    }

    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identity.companyId} || ':' || ${identity.userId}, 0))`)
      const [overlap] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(and(
        eq(timeEntries.companyId, identity.companyId),
        eq(timeEntries.clerkUserId, identity.userId),
        lt(timeEntries.startedAt, endAt),
        or(isNull(timeEntries.endedAt), gt(timeEntries.endedAt, startAt)),
      )).limit(1)
      if (overlap) throw new Error('That time overlaps an existing entry. Choose a clear interval.')

      const [session] = await tx.insert(workSessions).values({
        companyId: identity.companyId,
        clerkUserId: identity.userId,
        projectId,
        taskId: taskId || null,
        status: 'stopped',
        startedAt: startAt,
        endedAt: endAt,
      }).returning({ id: workSessions.id })
      await tx.insert(timeEntries).values({
        sessionId: session.id,
        companyId: identity.companyId,
        clerkUserId: identity.userId,
        projectId,
        taskId: taskId || null,
        startedAt: startAt,
        endedAt: endAt,
        source: 'manual',
      })
    })
    return success('Manual time entry saved.')
  } catch (error) {
    return fail(error)
  }
}

export async function createInviteAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const manager = await requireMembership(true, textValue(formData, 'companyId'))
    const email = textValue(formData, 'email').toLowerCase()
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.')
    if (email === manager.email) throw new Error('That email already belongs to you.')
    const token = randomBytes(32).toString('base64url')
    const tokenHash = createHash('sha256').update(token).digest('hex')
    await db.insert(companyInvites).values({
      companyId: manager.companyId,
      email,
      tokenHash,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdBy: manager.userId,
    })
    revalidatePath('/dashboard')
    return { ok: true, message: 'Invite link created. Share it with the invited teammate.', inviteToken: token }
  } catch (error) {
    return fail(error)
  }
}

export async function acceptInviteAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const identity = await requireIdentity()
    const token = textValue(formData, 'token')
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) throw new Error('This invitation link is invalid.')
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const [invite] = await db.select().from(companyInvites).where(and(
      eq(companyInvites.tokenHash, tokenHash),
      eq(companyInvites.email, identity.email),
      isNull(companyInvites.claimedAt),
    )).limit(1)
    if (!invite || invite.expiresAt.getTime() <= Date.now()) throw new Error('This invitation is expired, already used, or belongs to a different email.')
    await db.transaction(async (tx) => {
      const [claimed] = await tx.update(companyInvites)
        .set({ claimedAt: new Date() })
        .where(and(eq(companyInvites.id, invite.id), isNull(companyInvites.claimedAt)))
        .returning({ id: companyInvites.id })
      if (!claimed) throw new Error('This invitation has already been used.')

      await tx.insert(memberships).values({ companyId: invite.companyId, clerkUserId: identity.userId, role: 'employee' }).onConflictDoNothing()
      const companyProjects = await tx.select({ projectId: projects.id }).from(projects).where(eq(projects.companyId, invite.companyId))
      if (companyProjects.length) {
        await tx.insert(projectMembers)
          .values(companyProjects.map((project) => ({ projectId: project.projectId, clerkUserId: identity.userId })))
          .onConflictDoNothing()
      }
    })
    revalidatePath('/')
    revalidatePath('/dashboard')
    return { ok: true, message: 'Invitation accepted. Your team workspace is ready.' }
  } catch (error) {
    return fail(error)
  }
}
