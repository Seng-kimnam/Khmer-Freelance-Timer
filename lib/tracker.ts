import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { currentUser } from '@clerk/nextjs/server'
import { db } from '@/lib/db'
import {
  appUsers,
  companies,
  memberships,
  projectMembers,
  projects,
  tasks,
  timeEntries,
  workReports,
  workSessions,
} from '@/lib/db/schema'

export type MemberRole = 'manager' | 'employee' | 'freelancer'

export async function syncCurrentProfile() {
  const user = await currentUser()
  if (!user) return null

  const email = user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress
  if (!email) return null

  const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || email.split('@')[0]
  const [profile] = await db
    .insert(appUsers)
    .values({ clerkUserId: user.id, displayName, email })
    .onConflictDoUpdate({
      target: appUsers.clerkUserId,
      set: { displayName, email, updatedAt: new Date() },
    })
    .returning()

  return profile
}

export async function getMembership(clerkUserId: string, requestedCompanyId?: string) {
  const [membership] = await db
    .select({
      id: memberships.id,
      companyId: memberships.companyId,
      role: memberships.role,
      companyName: companies.name,
    })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(and(
      eq(memberships.clerkUserId, clerkUserId),
      requestedCompanyId ? eq(memberships.companyId, requestedCompanyId) : undefined,
    ))
    .orderBy(asc(memberships.createdAt))
    .limit(1)
  return membership ?? null
}

export type DashboardData = {
  profile: { id: string; name: string; email: string; hourlyRate: string }
  company: { id: string; name: string; manualTimeEnabled: boolean }
  companies: Array<{ id: string; name: string; role: MemberRole }>
  role: MemberRole
  metrics: { hoursToday: number; hoursWeek: number; allTimeSeconds: number; activeWorkers: number; openTasks: number }
  weeklyHours: Array<{ label: string; hours: number; date: string }>
  projects: Array<{ id: string; name: string; description: string; status: string; taskCount: number; completedCount: number; peopleCount: number }>
  tasks: Array<{ id: string; title: string; projectId: string; projectName: string; status: string; assigneeId: string | null; assigneeName: string | null; dueDate: string | null }>
  team: Array<{ id: string; name: string; email: string; role: string; active: boolean }>
  currentSession: null | { id: string; status: string; startedAt: string; segmentStartedAt: string | null; elapsedSeconds: number; projectId: string; projectName: string; taskId: string | null; taskName: string | null }
  reports: Array<{ id: string; name: string; date: string; summary: string }>
  timeEntries: Array<{ id: string; name: string; projectName: string; startedAt: string; endedAt: string | null; source: string }>
}

export async function getDashboardData(
  clerkUserId: string,
  profile: NonNullable<Awaited<ReturnType<typeof syncCurrentProfile>>>,
  activeCompanyId?: string,
): Promise<DashboardData | null> {
  const companyRows = await db
    .select({ id: memberships.companyId, name: companies.name, role: memberships.role, manualTimeEnabled: companies.manualTimeEnabled })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(eq(memberships.clerkUserId, clerkUserId))
    .orderBy(asc(memberships.createdAt))
  if (!companyRows.length) return null

  const selectedCompany = companyRows.find((row) => row.id === activeCompanyId) ?? companyRows[0]
  const role = selectedCompany.role as MemberRole
  const companyId = selectedCompany.id
  const company = { id: selectedCompany.id, name: selectedCompany.name, manualTimeEnabled: selectedCompany.manualTimeEnabled }

  const projectRows = await db
    .select({ id: projects.id, name: projects.name, description: projects.description, status: projects.status })
    .from(projects)
    .where(eq(projects.companyId, companyId))
    .orderBy(desc(projects.createdAt))

  const assignedProjectRows = role === 'manager' || projectRows.length === 0
    ? projectRows
    : await db
        .select({ id: projects.id, name: projects.name, description: projects.description, status: projects.status })
        .from(projects)
        .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
        .where(and(eq(projects.companyId, companyId), eq(projectMembers.clerkUserId, clerkUserId)))
        .orderBy(desc(projects.createdAt))

  const projectIds = assignedProjectRows.map((project) => project.id)
  const taskRows = projectIds.length
    ? await db
        .select({
          id: tasks.id,
          title: tasks.title,
          projectId: tasks.projectId,
          status: tasks.status,
          assigneeId: tasks.assigneeId,
          dueDate: tasks.dueDate,
          projectName: projects.name,
          assigneeName: appUsers.displayName,
        })
        .from(tasks)
        .innerJoin(projects, eq(projects.id, tasks.projectId))
        .leftJoin(appUsers, eq(appUsers.clerkUserId, tasks.assigneeId))
        .where(and(eq(tasks.companyId, companyId), inArray(tasks.projectId, projectIds)))
        .orderBy(asc(tasks.dueDate), desc(tasks.createdAt))
    : []

  const visibleTasks = role === 'manager'
    ? taskRows
    : taskRows.filter((task) => task.assigneeId === clerkUserId)

  const memberRows = await db
    .select({ id: memberships.clerkUserId, name: appUsers.displayName, email: appUsers.email, role: memberships.role })
    .from(memberships)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, memberships.clerkUserId))
    .where(eq(memberships.companyId, companyId))
    .orderBy(asc(appUsers.displayName))

  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const weekStart = new Date(today)
  weekStart.setUTCDate(today.getUTCDate() - 6)

  const timeWindow = or(gte(timeEntries.startedAt, weekStart), isNull(timeEntries.endedAt), gte(timeEntries.endedAt, weekStart))
  const timeFilter = role === 'manager'
    ? and(eq(timeEntries.companyId, companyId), timeWindow)
    : and(eq(timeEntries.companyId, companyId), eq(timeEntries.clerkUserId, clerkUserId), timeWindow)
  const entryRows = await db
    .select({
      id: timeEntries.id,
      clerkUserId: timeEntries.clerkUserId,
      startedAt: timeEntries.startedAt,
      endedAt: timeEntries.endedAt,
      source: timeEntries.source,
      name: appUsers.displayName,
      projectName: projects.name,
    })
    .from(timeEntries)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, timeEntries.clerkUserId))
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(timeFilter)
    .orderBy(desc(timeEntries.startedAt))
    .limit(1000)

  const now = Date.now()
  const dayKey = (date: Date) => date.toISOString().slice(0, 10)
  const intervalMs = (entry: (typeof entryRows)[number], from: Date, to: Date) => {
    const start = Math.max(entry.startedAt.getTime(), from.getTime())
    const end = Math.min(entry.endedAt?.getTime() ?? now, to.getTime())
    return Math.max(0, end - start)
  }
  const dayEnd = new Date(today)
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1)
  const hoursToday = entryRows.reduce((total, entry) => total + intervalMs(entry, today, dayEnd), 0) / 3_600_000

  const [allTimeEntryTotals] = await db
    .select({
      seconds: sql<number>`coalesce(sum(extract(epoch from (${timeEntries.endedAt} - ${timeEntries.startedAt}))), 0)`,
    })
    .from(timeEntries)
    .where(and(
      eq(timeEntries.companyId, companyId),
      eq(timeEntries.clerkUserId, clerkUserId),
      isNotNull(timeEntries.endedAt),
    ))

  const weeklyHours = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart)
    date.setUTCDate(weekStart.getUTCDate() + index)
    const end = new Date(date)
    end.setUTCDate(end.getUTCDate() + 1)
    const key = dayKey(date)
    const hours = entryRows.reduce((total, entry) => total + intervalMs(entry, date, end), 0) / 3_600_000
    return { label: date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), hours, date: key }
  })
  const hoursWeek = weeklyHours.reduce((total, day) => total + day.hours, 0)

  const sessions = await db
    .select({
      id: workSessions.id,
      clerkUserId: workSessions.clerkUserId,
      status: workSessions.status,
      startedAt: workSessions.startedAt,
      projectId: projects.id,
      projectName: projects.name,
      taskId: tasks.id,
      taskName: tasks.title,
    })
    .from(workSessions)
    .innerJoin(projects, eq(projects.id, workSessions.projectId))
    .leftJoin(tasks, eq(tasks.id, workSessions.taskId))
    .where(and(
      eq(workSessions.companyId, companyId),
      inArray(workSessions.status, ['active', 'paused']),
      role === 'manager' ? undefined : eq(workSessions.clerkUserId, clerkUserId),
    ))
    .orderBy(desc(workSessions.startedAt))

  const projectSummaries = assignedProjectRows.map((project) => {
    const projectTasks = taskRows.filter((task) => task.projectId === project.id)
    const peopleCount = memberRows.length
    return {
      ...project,
      taskCount: projectTasks.length,
      completedCount: projectTasks.filter((task) => task.status === 'completed').length,
      peopleCount,
    }
  })

  const reportRows = await db
    .select({ id: workReports.id, date: workReports.reportDate, summary: workReports.summary, name: appUsers.displayName })
    .from(workReports)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, workReports.clerkUserId))
    .where(and(eq(workReports.companyId, companyId), role === 'manager' ? undefined : eq(workReports.clerkUserId, clerkUserId)))
    .orderBy(desc(workReports.reportDate), desc(workReports.createdAt))
    .limit(6)

  const activeWorkers = sessions.filter((session) => session.status === 'active').length
  const current = sessions.find((session) => session.clerkUserId === clerkUserId)
  const currentSegments = current
    ? await db.select({ startedAt: timeEntries.startedAt, endedAt: timeEntries.endedAt })
        .from(timeEntries)
        .where(eq(timeEntries.sessionId, current.id))
    : []
  const elapsedSeconds = currentSegments.reduce((total, segment) => {
    if (!segment.endedAt) return total
    return total + Math.max(0, segment.endedAt.getTime() - segment.startedAt.getTime()) / 1000
  }, 0)
  const segmentStartedAt = currentSegments.find((segment) => !segment.endedAt)?.startedAt ?? null

  return {
    profile: { id: profile.clerkUserId, name: profile.displayName, email: profile.email, hourlyRate: profile.hourlyRate },
    company,
    companies: companyRows.map((row) => ({ id: row.id, name: row.name, role: row.role as MemberRole })),
    role,
    metrics: {
      hoursToday,
      hoursWeek,
      allTimeSeconds: Number(allTimeEntryTotals?.seconds ?? 0),
      activeWorkers,
      openTasks: visibleTasks.filter((task) => task.status !== 'completed').length,
    },
    weeklyHours,
    projects: projectSummaries,
    tasks: visibleTasks.map((task) => ({
      ...task,
      dueDate: task.dueDate ?? null,
      assigneeId: task.assigneeId ?? null,
      assigneeName: task.assigneeName ?? null,
    })),
    team: memberRows.map((member) => ({
      ...member,
      active: sessions.some((session) => session.status === 'active' && session.clerkUserId === member.id),
    })),
    currentSession: current ? {
      id: current.id,
      status: current.status,
      startedAt: current.startedAt.toISOString(),
      segmentStartedAt: segmentStartedAt?.toISOString() ?? null,
      elapsedSeconds,
      projectId: current.projectId,
      projectName: current.projectName,
      taskId: current.taskId ?? null,
      taskName: current.taskName ?? null,
    } : null,
    reports: reportRows.map((report) => ({ id: report.id, name: report.name, date: String(report.date), summary: report.summary })),
    timeEntries: entryRows.slice(0, 8).map((entry) => ({
      id: entry.id,
      name: entry.name,
      projectName: entry.projectName,
      startedAt: entry.startedAt.toISOString(),
      endedAt: entry.endedAt?.toISOString() ?? null,
      source: entry.source,
    })),
  }
}
