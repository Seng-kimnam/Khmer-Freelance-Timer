import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm'
import { currentUser } from '@clerk/nextjs/server'
import { db } from '@/lib/db'
import {
  appUsers,
  companies,
  importedTimesheets,
  memberships,
  periodReports,
  projectMembers,
  projects,
  submittedTimesheets,
  timeActivityAlerts,
  timeEntries,
  workReports,
  workSessions,
  type PeriodReportEntrySnapshot,
} from '@/lib/db/schema'
import type { MonthlyTimesheetData } from '@/lib/monthly-timesheet'

export type MemberRole = 'client' | 'freelancer'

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
  weeklyLimitMinutes: number | null
  metrics: { hoursToday: number; hoursWeek: number; hoursMonth: number; allTimeSeconds: number; activeWorkers: number }
  weeklyHours: Array<{ label: string; hours: number; date: string }>
  projects: Array<{ id: string; name: string; description: string; status: string; peopleCount: number; assignedFreelancerIds: string[] }>
  team: Array<{ id: string; name: string; email: string; role: string; hourlyRate: string; active: boolean; weeklyLimitMinutes: number | null; hoursThisWeek: number; hoursThisMonth: number; expectedBillThisMonth: number; assignedProjects: Array<{ id: string; name: string }> }>
  currentSession: null | { id: string; status: string; startedAt: string; segmentStartedAt: string | null; autoStopAt: string | null; weeklyLimitWeekStart: string | null; elapsedSeconds: number; projectId: string; projectName: string }
  otherWorkspaceSession: null | { companyId: string; companyName: string; status: 'active' | 'paused' }
  reports: Array<{ id: string; name: string; date: string; summary: string }>
  timeEntries: Array<{ id: string; name: string; clerkUserId: string; projectId: string; projectName: string; startedAt: string; endedAt: string | null; autoStopAt: string | null; source: string; removable: boolean }>
  monthlyReportEntries: Array<{ id: string; projectId: string; projectName: string; startedAt: string; endedAt: string | null; autoStopAt: string | null; source: string }>
  importedTimesheets: Array<{ id: string; freelancerId: string; freelancerName: string; periodStart: string; periodEnd: string; checksumVerified: boolean; importedAt: string; reportData: MonthlyTimesheetData }>
  submittedTimesheets: Array<{ id: string; freelancerId: string; freelancerName: string; periodStart: string; periodEnd: string; fileChecksum: string; checksumVerified: boolean; submittedAt: string }>
  activityAlerts: Array<{ id: string; actorName: string; projectName: string; event: 'started' | 'stopped'; eventAt: string }>
  periodReports: Array<{ id: string; clerkUserId: string; name: string; periodType: 'weekly' | 'monthly'; periodStart: string; periodEnd: string; summary: string; totalSeconds: number; entriesSnapshot: PeriodReportEntrySnapshot[]; status: 'submitted' | 'approved' | 'disputed'; reviewNote: string | null }>
}

export async function getDashboardData(
  clerkUserId: string,
  profile: NonNullable<Awaited<ReturnType<typeof syncCurrentProfile>>>,
  activeCompanyId?: string,
): Promise<DashboardData | null> {
  const companyRows = await db
    .select({ id: memberships.companyId, name: companies.name, role: memberships.role, manualTimeEnabled: companies.manualTimeEnabled, weeklyLimitMinutes: memberships.weeklyLimitMinutes })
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

  const assignedProjectRows = role === 'client'
    ? projectRows
    : await db
        .select({ id: projects.id, name: projects.name, description: projects.description, status: projects.status })
        .from(projects)
        .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
        .where(and(eq(projects.companyId, companyId), eq(projectMembers.clerkUserId, clerkUserId)))
        .orderBy(desc(projects.createdAt))

  const memberRows = await db
    .select({ id: memberships.clerkUserId, name: appUsers.displayName, email: appUsers.email, role: memberships.role, hourlyRate: appUsers.hourlyRate, weeklyLimitMinutes: memberships.weeklyLimitMinutes })
    .from(memberships)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, memberships.clerkUserId))
    .where(eq(memberships.companyId, companyId))
    .orderBy(asc(appUsers.displayName))

  const projectAssignmentRows = role === 'client' && projectRows.length
    ? await db
        .select({
          projectId: projectMembers.projectId,
          freelancerId: projectMembers.clerkUserId,
          projectName: projects.name,
        })
        .from(projectMembers)
        .innerJoin(projects, eq(projects.id, projectMembers.projectId))
        .innerJoin(memberships, and(
          eq(memberships.companyId, projects.companyId),
          eq(memberships.clerkUserId, projectMembers.clerkUserId),
          eq(memberships.role, 'freelancer'),
        ))
        .where(eq(projects.companyId, companyId))
    : []
  const assignedFreelancerIdsByProject = new Map<string, string[]>()
  const assignedProjectsByFreelancer = new Map<string, Array<{ id: string; name: string }>>()
  for (const assignment of projectAssignmentRows) {
    const projectFreelancers = assignedFreelancerIdsByProject.get(assignment.projectId) ?? []
    projectFreelancers.push(assignment.freelancerId)
    assignedFreelancerIdsByProject.set(assignment.projectId, projectFreelancers)
    const freelancerProjects = assignedProjectsByFreelancer.get(assignment.freelancerId) ?? []
    freelancerProjects.push({ id: assignment.projectId, name: assignment.projectName })
    assignedProjectsByFreelancer.set(assignment.freelancerId, freelancerProjects)
  }
  const visibleProjectIds = assignedProjectRows.map((project) => project.id)

  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const weekStart = new Date(today)
  weekStart.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7))
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
  const monthEnd = new Date(today)
  monthEnd.setUTCDate(today.getUTCDate() + 1)

  const timeWindow = or(gte(timeEntries.startedAt, weekStart), isNull(timeEntries.endedAt), gte(timeEntries.endedAt, weekStart))
  const timeFilter = role === 'client'
    ? and(eq(timeEntries.companyId, companyId), timeWindow)
    : and(
        eq(timeEntries.companyId, companyId),
        eq(timeEntries.clerkUserId, clerkUserId),
        timeWindow,
        visibleProjectIds.length
          ? inArray(timeEntries.projectId, visibleProjectIds)
          : sql`false`,
      )
  const entryRows = await db
    .select({
      id: timeEntries.id,
      clerkUserId: timeEntries.clerkUserId,
      startedAt: timeEntries.startedAt,
      endedAt: timeEntries.endedAt,
      autoStopAt: timeEntries.autoStopAt,
      source: timeEntries.source,
      name: appUsers.displayName,
      sessionStatus: workSessions.status,
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(timeEntries)
    .innerJoin(workSessions, eq(workSessions.id, timeEntries.sessionId))
    .innerJoin(appUsers, eq(appUsers.clerkUserId, timeEntries.clerkUserId))
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(timeFilter)
    .orderBy(desc(timeEntries.startedAt))
    .limit(1000)

  const now = Date.now()
  const dayKey = (date: Date) => date.toISOString().slice(0, 10)
  const intervalMs = (entry: (typeof entryRows)[number], from: Date, to: Date) => {
    const start = Math.max(entry.startedAt.getTime(), from.getTime())
    const end = Math.min(
      entry.endedAt?.getTime() ?? now,
      entry.autoStopAt?.getTime() ?? now,
      to.getTime(),
    )
    return Math.max(0, end - start)
  }
  const dayEnd = new Date(today)
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1)
  const hoursToday = entryRows.reduce((total, entry) => total + intervalMs(entry, today, dayEnd), 0) / 3_600_000

  const monthTimeWindow = or(
    gte(timeEntries.startedAt, monthStart),
    isNull(timeEntries.endedAt),
    gte(timeEntries.endedAt, monthStart),
  )
  const freelancerMonthlyTotals = role === 'client'
    ? await db
        .select({
          freelancerId: timeEntries.clerkUserId,
          seconds: sql<number>`coalesce(sum(greatest(0, extract(epoch from (
            least(
              coalesce(${timeEntries.endedAt}, now()),
              coalesce(${timeEntries.autoStopAt}, now()),
              ${monthEnd},
              now()
            ) -
            greatest(${timeEntries.startedAt}, ${monthStart})
          )))), 0)`,
        })
        .from(timeEntries)
        .innerJoin(memberships, and(
          eq(memberships.companyId, timeEntries.companyId),
          eq(memberships.clerkUserId, timeEntries.clerkUserId),
          eq(memberships.role, 'freelancer'),
        ))
        .where(and(
          eq(timeEntries.companyId, companyId),
          monthTimeWindow,
        ))
        .groupBy(timeEntries.clerkUserId)
    : []
  const freelancerHoursThisMonth = new Map(
    freelancerMonthlyTotals.map((row) => [row.freelancerId, Number(row.seconds ?? 0) / 3600]),
  )
  const [monthlyTotals] = await db
    .select({
      seconds: sql<number>`coalesce(sum(greatest(0, extract(epoch from (
        least(
          coalesce(${timeEntries.endedAt}, now()),
          coalesce(${timeEntries.autoStopAt}, now()),
          ${monthEnd},
          now()
        ) -
        greatest(${timeEntries.startedAt}, ${monthStart})
      )))), 0)`,
    })
    .from(timeEntries)
    .where(and(
      eq(timeEntries.companyId, companyId),
      role === 'client' ? undefined : eq(timeEntries.clerkUserId, clerkUserId),
      monthTimeWindow,
      role === 'client'
        ? undefined
        : visibleProjectIds.length
          ? inArray(timeEntries.projectId, visibleProjectIds)
          : sql`false`,
    ))
  const hoursMonth = Number(monthlyTotals?.seconds ?? 0) / 3600

  const [allTimeEntryTotals] = await db
    .select({
      seconds: sql<number>`coalesce(sum(greatest(0, extract(epoch from (
        least(${timeEntries.endedAt}, coalesce(${timeEntries.autoStopAt}, ${timeEntries.endedAt})) -
        ${timeEntries.startedAt}
      )))), 0)`,
    })
    .from(timeEntries)
    .where(and(
      eq(timeEntries.companyId, companyId),
      eq(timeEntries.clerkUserId, clerkUserId),
      isNotNull(timeEntries.endedAt),
      role === 'client'
        ? undefined
        : visibleProjectIds.length
          ? inArray(timeEntries.projectId, visibleProjectIds)
          : sql`false`,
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
      autoStopAt: workSessions.autoStopAt,
      weeklyLimitWeekStart: workSessions.weeklyLimitWeekStart,
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(workSessions)
    .innerJoin(projects, eq(projects.id, workSessions.projectId))
    .where(and(
      eq(workSessions.companyId, companyId),
      inArray(workSessions.status, ['active', 'paused']),
      role === 'client' ? undefined : eq(workSessions.clerkUserId, clerkUserId),
      role === 'client'
        ? undefined
        : visibleProjectIds.length
          ? inArray(workSessions.projectId, visibleProjectIds)
          : sql`false`,
    ))
    .orderBy(desc(workSessions.startedAt))

  const [otherWorkspaceSession] = await db
    .select({
      companyId: workSessions.companyId,
      companyName: companies.name,
      status: workSessions.status,
    })
    .from(workSessions)
    .innerJoin(companies, eq(companies.id, workSessions.companyId))
    .where(and(
      eq(workSessions.clerkUserId, clerkUserId),
      ne(workSessions.companyId, companyId),
      inArray(workSessions.status, ['active', 'paused']),
    ))
    .limit(1)

  const projectSummaries = assignedProjectRows.map((project) => ({
    ...project,
    peopleCount: memberRows.length,
    assignedFreelancerIds:
      role === 'client'
        ? assignedFreelancerIdsByProject.get(project.id) ?? []
        : [],
  }))

  const reportRows = await db
    .select({ id: workReports.id, date: workReports.reportDate, summary: workReports.summary, name: appUsers.displayName })
    .from(workReports)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, workReports.clerkUserId))
    .where(and(eq(workReports.companyId, companyId), role === 'client' ? undefined : eq(workReports.clerkUserId, clerkUserId)))
    .orderBy(desc(workReports.reportDate), desc(workReports.createdAt))
    .limit(6)

  const alertRows = role === 'client'
    ? await db
        .select({
          id: timeActivityAlerts.id,
          actorName: appUsers.displayName,
          projectName: projects.name,
          event: timeActivityAlerts.event,
          eventAt: timeActivityAlerts.eventAt,
        })
        .from(timeActivityAlerts)
        .innerJoin(appUsers, eq(appUsers.clerkUserId, timeActivityAlerts.actorUserId))
        .innerJoin(projects, eq(projects.id, timeActivityAlerts.projectId))
        .where(and(
          eq(timeActivityAlerts.companyId, companyId),
          eq(timeActivityAlerts.recipientUserId, clerkUserId),
          isNull(timeActivityAlerts.readAt),
        ))
        .orderBy(desc(timeActivityAlerts.eventAt))
        .limit(20)
    : []

  const periodReportRows = await db
    .select({
      id: periodReports.id,
      clerkUserId: periodReports.clerkUserId,
      name: appUsers.displayName,
      periodType: periodReports.periodType,
      periodStart: periodReports.periodStart,
      periodEnd: periodReports.periodEnd,
      summary: periodReports.summary,
      totalSeconds: periodReports.totalSeconds,
      entriesSnapshot: periodReports.entriesSnapshot,
      status: periodReports.status,
      reviewNote: periodReports.reviewNote,
    })
    .from(periodReports)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, periodReports.clerkUserId))
    .where(and(
      eq(periodReports.companyId, companyId),
      role === 'client' ? undefined : eq(periodReports.clerkUserId, clerkUserId),
    ))
    .orderBy(desc(periodReports.periodStart), desc(periodReports.createdAt))
    .limit(30)
  const importedTimesheetRows = role === 'client'
    ? await db
        .select({
          id: importedTimesheets.id,
          freelancerId: importedTimesheets.freelancerId,
          freelancerName: appUsers.displayName,
          periodStart: importedTimesheets.periodStart,
          periodEnd: importedTimesheets.periodEnd,
          checksumVerified: importedTimesheets.checksumVerified,
          importedAt: importedTimesheets.importedAt,
          reportData: importedTimesheets.reportData,
        })
        .from(importedTimesheets)
        .innerJoin(appUsers, eq(appUsers.clerkUserId, importedTimesheets.freelancerId))
        .where(eq(importedTimesheets.companyId, companyId))
        .orderBy(desc(importedTimesheets.periodStart), desc(importedTimesheets.importedAt))
        .limit(300)
    : []
  const submittedTimesheetRows = role === 'client'
    ? await db
        .select({
          id: submittedTimesheets.id,
          freelancerId: submittedTimesheets.freelancerId,
          freelancerName: appUsers.displayName,
          periodStart: submittedTimesheets.periodStart,
          periodEnd: submittedTimesheets.periodEnd,
          fileChecksum: submittedTimesheets.fileChecksum,
          checksumVerified: submittedTimesheets.checksumVerified,
          submittedAt: submittedTimesheets.submittedAt,
        })
        .from(submittedTimesheets)
        .innerJoin(appUsers, eq(appUsers.clerkUserId, submittedTimesheets.freelancerId))
        .where(eq(submittedTimesheets.companyId, companyId))
        .orderBy(desc(submittedTimesheets.periodStart), desc(submittedTimesheets.submittedAt))
        .limit(300)
    : []
  const monthlyReportRows = role === 'freelancer' && visibleProjectIds.length
    ? await db
        .select({
          id: timeEntries.id,
          projectId: projects.id,
          projectName: projects.name,
          startedAt: timeEntries.startedAt,
          endedAt: timeEntries.endedAt,
          autoStopAt: timeEntries.autoStopAt,
          source: timeEntries.source,
        })
        .from(timeEntries)
        .innerJoin(projects, eq(projects.id, timeEntries.projectId))
        .where(and(
          eq(timeEntries.companyId, companyId),
          eq(timeEntries.clerkUserId, clerkUserId),
          lt(timeEntries.startedAt, monthEnd),
          or(isNull(timeEntries.endedAt), gt(timeEntries.endedAt, monthStart)),
          inArray(timeEntries.projectId, visibleProjectIds),
        ))
        .orderBy(asc(timeEntries.startedAt))
    : []
  const reportEntryIds = role === 'client'
    ? []
    : Array.from(new Set(periodReportRows.flatMap((report) =>
        (report.entriesSnapshot as PeriodReportEntrySnapshot[]).map((entry) => entry.entryId),
      )))
  const visibleReportEntryIds = role === 'client' || !reportEntryIds.length
    ? new Set(reportEntryIds)
    : new Set((await db
        .select({ id: timeEntries.id })
        .from(timeEntries)
        .where(and(
          eq(timeEntries.companyId, companyId),
          eq(timeEntries.clerkUserId, clerkUserId),
          inArray(timeEntries.id, reportEntryIds),
          visibleProjectIds.length
            ? inArray(timeEntries.projectId, visibleProjectIds)
            : sql`false`,
        ))).map((entry) => entry.id))

  const activeWorkers = sessions.filter((session) => session.status === 'active').length
  const current = sessions.find((session) => session.clerkUserId === clerkUserId)
  const currentSegments = current
    ? await db.select({ startedAt: timeEntries.startedAt, endedAt: timeEntries.endedAt, autoStopAt: timeEntries.autoStopAt })
        .from(timeEntries)
        .where(eq(timeEntries.sessionId, current.id))
    : []
  const elapsedSeconds = currentSegments.reduce((total, segment) => {
    if (!segment.endedAt) return total
    const end = Math.min(segment.endedAt.getTime(), segment.autoStopAt?.getTime() ?? segment.endedAt.getTime())
    return total + Math.max(0, end - segment.startedAt.getTime()) / 1000
  }, 0)
  const openSegment = currentSegments.find((segment) => !segment.endedAt)
  const segmentStartedAt = openSegment?.startedAt ?? null

  return {
    profile: { id: profile.clerkUserId, name: profile.displayName, email: profile.email, hourlyRate: profile.hourlyRate },
    company,
    companies: companyRows.map((row) => ({ id: row.id, name: row.name, role: row.role as MemberRole })),
    role,
    weeklyLimitMinutes: selectedCompany.weeklyLimitMinutes,
    metrics: {
      hoursToday,
      hoursWeek,
      hoursMonth,
      allTimeSeconds: Number(allTimeEntryTotals?.seconds ?? 0),
      activeWorkers,
    },
    weeklyHours,
    projects: projectSummaries,
    team: role === 'client' ? memberRows.map((member) => {
      const hoursThisMonth = freelancerHoursThisMonth.get(member.id) ?? 0
      return {
      ...member,
      active: sessions.some((session) => session.status === 'active' && session.clerkUserId === member.id),
      hoursThisWeek: entryRows
        .filter((entry) => entry.clerkUserId === member.id)
        .reduce((total, entry) => total + intervalMs(entry, weekStart, dayEnd), 0) / 3_600_000,
      hoursThisMonth,
      expectedBillThisMonth: hoursThisMonth * Number(member.hourlyRate),
      assignedProjects: assignedProjectsByFreelancer.get(member.id) ?? [],
      }
    }) : [],
    currentSession: current ? {
      id: current.id,
      status: current.status,
      startedAt: current.startedAt.toISOString(),
      segmentStartedAt: segmentStartedAt?.toISOString() ?? null,
      autoStopAt: openSegment?.autoStopAt?.toISOString() ?? null,
      weeklyLimitWeekStart: current.weeklyLimitWeekStart,
      elapsedSeconds,
      projectId: current.projectId,
      projectName: current.projectName,
    } : null,
    otherWorkspaceSession: otherWorkspaceSession
      ? {
          ...otherWorkspaceSession,
          status: otherWorkspaceSession.status as 'active' | 'paused',
        }
      : null,
    reports: reportRows.map((report) => ({ id: report.id, name: report.name, date: String(report.date), summary: report.summary })),
    monthlyReportEntries: monthlyReportRows.map((entry) => ({
      ...entry,
      startedAt: entry.startedAt.toISOString(),
      endedAt: entry.endedAt?.toISOString() ?? null,
      autoStopAt: entry.autoStopAt?.toISOString() ?? null,
    })),
    importedTimesheets: importedTimesheetRows.map((timesheet) => ({
      ...timesheet,
      periodStart: String(timesheet.periodStart),
      periodEnd: String(timesheet.periodEnd),
      importedAt: timesheet.importedAt.toISOString(),
    })),
    submittedTimesheets: submittedTimesheetRows.map((timesheet) => ({
      ...timesheet,
      periodStart: String(timesheet.periodStart),
      periodEnd: String(timesheet.periodEnd),
      submittedAt: timesheet.submittedAt.toISOString(),
    })),
    activityAlerts: alertRows.map((alert) => ({
      ...alert,
      event: alert.event as 'started' | 'stopped',
      eventAt: alert.eventAt.toISOString(),
    })),
    periodReports: periodReportRows.map((report) => ({
      ...report,
      periodType: report.periodType as 'weekly' | 'monthly',
      periodStart: String(report.periodStart),
      periodEnd: String(report.periodEnd),
      status: report.status as 'submitted' | 'approved' | 'disputed',
      entriesSnapshot: (report.entriesSnapshot as PeriodReportEntrySnapshot[])
        .filter((entry) => role === 'client' || visibleReportEntryIds.has(entry.entryId)),
      totalSeconds: role === 'client'
        ? report.totalSeconds
        : (report.entriesSnapshot as PeriodReportEntrySnapshot[])
            .filter((entry) => visibleReportEntryIds.has(entry.entryId))
            .reduce((total, entry) => total + entry.durationSeconds, 0),
    })),
    timeEntries: entryRows.slice(0, 8).map((entry) => ({
      id: entry.id,
      name: entry.name,
      clerkUserId: entry.clerkUserId,
      projectId: entry.projectId,
      projectName: entry.projectName,
      startedAt: entry.startedAt.toISOString(),
      endedAt: entry.endedAt?.toISOString() ?? null,
      autoStopAt: entry.autoStopAt?.toISOString() ?? null,
      source: entry.source,
      removable: Boolean(entry.endedAt && entry.sessionStatus === 'stopped'),
    })),
  }
}
