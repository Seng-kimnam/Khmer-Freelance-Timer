import { sql } from 'drizzle-orm'
import type { MonthlyTimesheetData } from '@/lib/monthly-timesheet'
import {
  boolean,
  check,
  date,
  foreignKey,
  integer,
  index,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

export const companies = pgTable('companies', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  manualTimeEnabled: boolean('manual_time_enabled').default(false).notNull(),
})

export const appUsers = pgTable('app_users', {
  clerkUserId: text('clerk_user_id').primaryKey(),
  displayName: text('display_name').notNull(),
  email: text('email').notNull(),
  hourlyRate: numeric('hourly_rate', { precision: 10, scale: 2 }).default('0.00').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('app_users_hourly_rate_check', sql`${table.hourlyRate} >= 0 AND ${table.hourlyRate} <= 100000`),
])

export const memberships = pgTable('memberships', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  clerkUserId: text('clerk_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  weeklyLimitMinutes: integer('weekly_hour_limit_minutes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('memberships_company_id_clerk_user_id_key').on(table.companyId, table.clerkUserId),
  check('memberships_role_check', sql`${table.role} in ('client', 'freelancer')`),
  check('memberships_weekly_hour_limit_check', sql`${table.weeklyLimitMinutes} is null or (${table.weeklyLimitMinutes} >= 0 and ${table.weeklyLimitMinutes} <= 10080 and ${table.weeklyLimitMinutes} % 15 = 0)`),
  index('memberships_user_company_idx').on(table.clerkUserId, table.companyId),
])

export const projects = pgTable('projects', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  status: text('status').notNull().default('active'),
  createdBy: text('created_by').notNull().references(() => appUsers.clerkUserId),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('projects_id_company_id_key').on(table.id, table.companyId),
  check('projects_status_check', sql`${table.status} in ('active', 'completed', 'archived')`),
  index('projects_company_status_idx').on(table.companyId, table.status),
])

export const projectMembers = pgTable('project_members', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  clerkUserId: text('clerk_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.projectId, table.clerkUserId] })])

export const tasks = pgTable('tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  status: text('status').notNull().default('todo'),
  assigneeId: text('assignee_id').references(() => appUsers.clerkUserId, { onDelete: 'set null' }),
  dueDate: date('due_date'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  foreignKey({ columns: [table.projectId, table.companyId], foreignColumns: [projects.id, projects.companyId] }).onDelete('cascade'),
  unique('tasks_id_project_id_key').on(table.id, table.projectId),
  check('tasks_status_check', sql`${table.status} in ('todo', 'in_progress', 'completed')`),
  index('tasks_company_status_assignee_idx').on(table.companyId, table.status, table.assigneeId),
])

export const workSessions = pgTable('work_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  clerkUserId: text('clerk_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull(),
  taskId: uuid('task_id'),
  status: text('status').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  autoStopAt: timestamp('auto_stop_at', { withTimezone: true }),
  weeklyLimitWeekStart: date('weekly_limit_week_start'),
}, (table) => [
  foreignKey({ columns: [table.projectId, table.companyId], foreignColumns: [projects.id, projects.companyId] }).onDelete('cascade'),
  foreignKey({ columns: [table.taskId, table.projectId], foreignColumns: [tasks.id, tasks.projectId] }).onDelete('set null'),
  unique('work_sessions_id_company_id_key').on(table.id, table.companyId),
  check('work_sessions_status_check', sql`${table.status} in ('active', 'paused', 'stopped')`),
  check('work_sessions_time_check', sql`${table.endedAt} is null or ${table.endedAt} >= ${table.startedAt}`),
  uniqueIndex('work_sessions_one_open_per_user').on(table.clerkUserId).where(sql`${table.status} in ('active', 'paused')`),
])

export const timeEntries = pgTable('time_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => workSessions.id, { onDelete: 'cascade' }),
  companyId: uuid('company_id').notNull(),
  clerkUserId: text('clerk_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull(),
  taskId: uuid('task_id'),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  autoStopAt: timestamp('auto_stop_at', { withTimezone: true }),
  source: text('source').notNull().default('timer'),
}, (table) => [
  foreignKey({ columns: [table.sessionId, table.companyId], foreignColumns: [workSessions.id, workSessions.companyId] }).onDelete('cascade'),
  foreignKey({ columns: [table.projectId, table.companyId], foreignColumns: [projects.id, projects.companyId] }).onDelete('cascade'),
  foreignKey({ columns: [table.taskId, table.projectId], foreignColumns: [tasks.id, tasks.projectId] }).onDelete('set null'),
  check('time_entries_time_check', sql`${table.endedAt} is null or ${table.endedAt} >= ${table.startedAt}`),
  check('time_entries_source_check', sql`${table.source} in ('timer', 'manual')`),
  index('time_entries_company_user_started_idx').on(table.companyId, table.clerkUserId, table.startedAt),
])

export const workReports = pgTable('work_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  clerkUserId: text('clerk_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  reportDate: date('report_date').defaultNow().notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index('work_reports_company_date_idx').on(table.companyId, table.reportDate)])

export const timeActivityAlerts = pgTable('time_activity_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  recipientUserId: text('recipient_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  actorUserId: text('actor_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  eventAt: timestamp('event_at', { withTimezone: true }).defaultNow().notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
}, (table) => [
  check('time_activity_alerts_event_check', sql`${table.event} in ('started', 'stopped')`),
  index('time_activity_alerts_recipient_company_event_idx').on(table.recipientUserId, table.companyId, table.eventAt),
])

export type PeriodReportEntrySnapshot = {
  entryId: string
  projectName: string
  startedAt: string
  endedAt: string | null
  durationSeconds: number
}

export const periodReports = pgTable('period_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  clerkUserId: text('clerk_user_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  periodType: text('period_type').notNull(),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  summary: text('summary').notNull(),
  totalSeconds: integer('total_seconds').notNull(),
  entriesSnapshot: jsonb('entries_snapshot').$type<PeriodReportEntrySnapshot[]>().notNull(),
  status: text('status').notNull().default('submitted'),
  reviewedBy: text('reviewed_by').references(() => appUsers.clerkUserId, { onDelete: 'set null' }),
  reviewNote: text('review_note'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('period_reports_company_user_period_key').on(table.companyId, table.clerkUserId, table.periodType, table.periodStart),
  check('period_reports_period_type_check', sql`${table.periodType} in ('weekly', 'monthly')`),
  check('period_reports_status_check', sql`${table.status} in ('submitted', 'approved', 'disputed')`),
  check('period_reports_period_dates_check', sql`${table.periodEnd} >= ${table.periodStart}`),
  check('period_reports_total_seconds_check', sql`${table.totalSeconds} >= 0`),
  index('period_reports_company_period_idx').on(table.companyId, table.periodStart, table.status),
])

export const importedTimesheets = pgTable('imported_timesheets', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  freelancerId: text('freelancer_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  importedBy: text('imported_by').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  fileChecksum: text('file_checksum').notNull(),
  computedChecksum: text('computed_checksum').notNull(),
  checksumVerified: boolean('checksum_verified').notNull(),
  reportData: jsonb('report_data').$type<MonthlyTimesheetData>().notNull(),
  importedAt: timestamp('imported_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('imported_timesheets_company_freelancer_period_key').on(
    table.companyId,
    table.freelancerId,
    table.periodStart,
  ),
  check('imported_timesheets_period_dates_check', sql`${table.periodEnd} >= ${table.periodStart}`),
  index('imported_timesheets_company_period_idx').on(table.companyId, table.periodStart),
])

export const submittedTimesheets = pgTable('submitted_timesheets', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  freelancerId: text('freelancer_id').notNull().references(() => appUsers.clerkUserId, { onDelete: 'cascade' }),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  fileChecksum: text('file_checksum').notNull(),
  checksumVerified: boolean('checksum_verified').notNull(),
  csvContent: text('csv_content').notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('submitted_timesheets_company_freelancer_period_key').on(
    table.companyId,
    table.freelancerId,
    table.periodStart,
  ),
  check('submitted_timesheets_period_dates_check', sql`${table.periodEnd} >= ${table.periodStart}`),
  index('submitted_timesheets_company_period_idx').on(table.companyId, table.periodStart),
])

export const companyInvites = pgTable('company_invites', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role').notNull().default('freelancer'),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }),
  createdBy: text('created_by').notNull().references(() => appUsers.clerkUserId),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [check('company_invites_role_check', sql`${table.role} in ('client', 'freelancer')`)])
