"use server";

import { createHash, randomBytes } from "node:crypto";
import { auth, currentUser } from "@clerk/nextjs/server";
import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/action-state";
import { getAppUrl } from "@/lib/app-url";
import {
  appUsers,
  companyInvites,
  companies,
  importedTimesheets,
  memberships,
  projectMembers,
  projects,
  periodReports,
  submittedTimesheets,
  timeActivityAlerts,
  timeEntries,
  workReports,
  workSessions,
} from "@/lib/db/schema";
import {
  getMonthlyTimesheetCanonicalData,
  isMonthlyTimesheetData,
  parseMonthlyTimesheetCsv,
} from "@/lib/monthly-timesheet";
import { sendInviteEmail } from "@/lib/invite-email";
import { sendTimeAlertEmail } from "@/lib/time-alert-email";

async function requireIdentity() {
  const { userId } = await auth();
  if (!userId) throw new Error("Please sign in to continue.");
  const user = await currentUser();
  const email =
    user?.primaryEmailAddress?.emailAddress ??
    user?.emailAddresses[0]?.emailAddress;
  if (!user || !email) throw new Error("A verified email address is required.");
  const displayName =
    [user.firstName, user.lastName].filter(Boolean).join(" ") ||
    email.split("@")[0];
  await db
    .insert(appUsers)
    .values({ clerkUserId: userId, displayName, email })
    .onConflictDoUpdate({
      target: appUsers.clerkUserId,
      set: { displayName, email, updatedAt: new Date() },
    });
  return { userId, email: email.toLowerCase(), displayName };
}

async function requireMembership(
  clientOnly = false,
  requestedCompanyId?: string,
) {
  const identity = await requireIdentity();
  const [membership] = await db
    .select({
      id: memberships.id,
      companyId: memberships.companyId,
      role: memberships.role,
      weeklyLimitMinutes: memberships.weeklyLimitMinutes,
    })
    .from(memberships)
    .where(
      and(
        eq(memberships.clerkUserId, identity.userId),
        requestedCompanyId
          ? eq(memberships.companyId, requestedCompanyId)
          : undefined,
      ),
    )
    .limit(1);
  if (!membership)
    throw new Error("Create or join a workspace before continuing.");
  if (clientOnly && membership.role !== "client")
    throw new Error("Only a client can do that.");
  return { ...identity, ...membership };
}

async function requireProjectCreator(requestedCompanyId?: string) {
  const membership = await requireMembership(false, requestedCompanyId);
  if (membership.role !== "client" && membership.role !== "freelancer") {
    throw new Error(
      "Only clients and freelancers can create projects.",
    );
  }
  return membership;
}

function textValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function textValues(formData: FormData, key: string) {
  const values = formData.getAll(key);
  if (values.some((value) => typeof value !== "string"))
    throw new Error("Invalid project assignment.");
  return [
    ...new Set(
      values
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
}

function fail(error: unknown): ActionState {
  return {
    ok: false,
    message:
      error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.",
  };
}

function getErrorCode(error: unknown): string | null {
  let current = error;
  const seen = new Set<object>();
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if ("code" in current && typeof current.code === "string") {
      return current.code;
    }
    current = "cause" in current ? current.cause : null;
  }
  return null;
}

function success(message: string): ActionState {
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  revalidatePath("/team");
  return { ok: true, message };
}

function utcWeekStart(date = new Date()) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return start;
}

async function getWeeklyUsedSeconds(
  companyId: string,
  userId: string,
  weekStart = utcWeekStart(),
  excludeEntryId?: string,
) {
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const [total] = await db
    .select({
      seconds: sql<number>`coalesce(sum(greatest(0, extract(epoch from (
        least(
          coalesce(${timeEntries.endedAt}, now()),
          coalesce(${timeEntries.autoStopAt}, now()),
          ${weekEnd},
          now()
        ) - greatest(${timeEntries.startedAt}, ${weekStart})
      )))), 0)`,
    })
    .from(timeEntries)
    .where(and(
      eq(timeEntries.companyId, companyId),
      eq(timeEntries.clerkUserId, userId),
      lt(timeEntries.startedAt, weekEnd),
      or(
        isNull(timeEntries.endedAt),
        gt(timeEntries.endedAt, weekStart),
      ),
      excludeEntryId ? ne(timeEntries.id, excludeEntryId) : undefined,
    ));
  return Number(total?.seconds ?? 0);
}

async function alertCompanyClients({
  companyId,
  actorUserId,
  freelancerName,
  projectId,
  projectName,
  event,
}: {
  companyId: string;
  actorUserId: string;
  freelancerName: string;
  projectId: string;
  projectName: string;
  event: "started" | "stopped";
}) {
  try {
    const clients = await db
      .select({ userId: memberships.clerkUserId, email: appUsers.email })
      .from(memberships)
      .innerJoin(appUsers, eq(appUsers.clerkUserId, memberships.clerkUserId))
      .where(and(
        eq(memberships.companyId, companyId),
        eq(memberships.role, "client"),
      ));
    if (!clients.length) return null;

    const eventAt = new Date();
    await db.insert(timeActivityAlerts).values(clients.map((client) => ({
      companyId,
      recipientUserId: client.userId,
      actorUserId,
      projectId,
      event,
      eventAt,
    })));
    return await sendTimeAlertEmail({
      recipients: clients.map((client) => client.email),
      freelancerName,
      projectName,
      event,
      occurredAt: eventAt,
    });
  } catch (error) {
    console.error("Could not save a freelancer timer alert.", error);
    return "The client activity alert could not be saved.";
  }
}

export async function createCompanyAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireIdentity();
    const name = textValue(formData, "name");
    const workspaceRole = textValue(formData, "role");
    if (name.length < 2 || name.length > 80)
      throw new Error("Workspace name must be between 2 and 80 characters.");
    if (workspaceRole !== "client" && workspaceRole !== "freelancer")
      throw new Error("Choose whether you are a client or freelancer.");
    const [company] = await db
      .insert(companies)
      .values({ name, createdBy: identity.userId })
      .returning({ id: companies.id });
    await db.insert(memberships).values({
      companyId: company.id,
      clerkUserId: identity.userId,
      role: workspaceRole,
    });
    return success(
      workspaceRole === "freelancer"
        ? "Freelancer workspace created."
        : "Business workspace created. You’re now the owner.",
    );
  } catch (error) {
    return fail(error);
  }
}

export async function createProjectAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(
      textValue(formData, "companyId"),
    );
    const name = textValue(formData, "name");
    const description = textValue(formData, "description");
    if (name.length < 2 || name.length > 80)
      throw new Error("Project name must be between 2 and 80 characters.");
    if (description.length > 300)
      throw new Error("Description must be 300 characters or fewer.");
    const assignedFreelancerIds =
      creator.role === "client"
        ? textValues(formData, "assignedFreelancerIds")
        : [];
    await db.transaction(async (tx) => {
      if (assignedFreelancerIds.length) {
        const validFreelancers = await tx
          .select({ id: memberships.clerkUserId })
          .from(memberships)
          .where(and(
            eq(memberships.companyId, creator.companyId),
            eq(memberships.role, "freelancer"),
            inArray(memberships.clerkUserId, assignedFreelancerIds),
          ));
        if (validFreelancers.length !== assignedFreelancerIds.length)
          throw new Error("One or more selected freelancers are unavailable.");
      }

      const [project] = await tx
        .insert(projects)
        .values({
          companyId: creator.companyId,
          createdBy: creator.userId,
          name,
          description,
        })
        .returning({ id: projects.id });
      const clients = await tx
        .select({ clerkUserId: memberships.clerkUserId })
        .from(memberships)
        .where(and(
          eq(memberships.companyId, creator.companyId),
          eq(memberships.role, "client"),
        ));
      const projectMemberIds = [
        ...new Set([
          ...clients.map((member) => member.clerkUserId),
          ...(creator.role === "freelancer"
            ? [creator.userId]
            : assignedFreelancerIds),
        ]),
      ];
      if (projectMemberIds.length) {
        await tx
          .insert(projectMembers)
          .values(
            projectMemberIds.map((clerkUserId) => ({
              projectId: project.id,
              clerkUserId,
            })),
          )
          .onConflictDoNothing();
      }
    });
    return success("Project added to your workspace.");
  } catch (error) {
    return fail(error);
  }
}

export async function updateProjectAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(
      textValue(formData, "companyId"),
    );
    const projectId = textValue(formData, "projectId");
    const name = textValue(formData, "name");
    const description = textValue(formData, "description");
    if (!projectId) throw new Error("Choose a project to update.");
    if (name.length < 2 || name.length > 80)
      throw new Error("Project name must be between 2 and 80 characters.");
    if (description.length > 300)
      throw new Error("Description must be 300 characters or fewer.");
    const assignedFreelancerIds =
      creator.role === "client"
        ? textValues(formData, "assignedFreelancerIds")
        : null;
    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(projects)
        .set({ name, description })
        .where(and(
          eq(projects.id, projectId),
          eq(projects.companyId, creator.companyId),
        ))
        .returning({ id: projects.id });
      if (!updated) throw new Error("Project not found in this workspace.");

      if (assignedFreelancerIds === null) {
        const [assignment] = await tx
          .select({ projectId: projectMembers.projectId })
          .from(projectMembers)
          .where(and(
            eq(projectMembers.projectId, projectId),
            eq(projectMembers.clerkUserId, creator.userId),
          ))
          .limit(1);
        if (!assignment)
          throw new Error("This project is not assigned to you.");
        return;
      }

      if (assignedFreelancerIds.length) {
        const validFreelancers = await tx
          .select({ id: memberships.clerkUserId })
          .from(memberships)
          .where(and(
            eq(memberships.companyId, creator.companyId),
            eq(memberships.role, "freelancer"),
            inArray(memberships.clerkUserId, assignedFreelancerIds),
          ));
        if (validFreelancers.length !== assignedFreelancerIds.length)
          throw new Error("One or more selected freelancers are unavailable.");
      }

      const currentFreelancerAssignments = await tx
        .select({ id: projectMembers.clerkUserId })
        .from(projectMembers)
        .innerJoin(memberships, and(
          eq(memberships.companyId, creator.companyId),
          eq(memberships.clerkUserId, projectMembers.clerkUserId),
          eq(memberships.role, "freelancer"),
        ))
        .where(eq(projectMembers.projectId, projectId));
      const selectedIds = new Set(assignedFreelancerIds);
      const removedFreelancerIds = currentFreelancerAssignments
        .map((assignment) => assignment.id)
        .filter((id) => !selectedIds.has(id));

      if (removedFreelancerIds.length) {
        const now = new Date();
        const openSessions = await tx
          .select({
            id: workSessions.id,
            autoStopAt: workSessions.autoStopAt,
          })
          .from(workSessions)
          .where(and(
            eq(workSessions.companyId, creator.companyId),
            eq(workSessions.projectId, projectId),
            inArray(workSessions.clerkUserId, removedFreelancerIds),
            inArray(workSessions.status, ["active", "paused"]),
          ))
          .for("update");
        for (const session of openSessions) {
          const endedAt =
            session.autoStopAt && session.autoStopAt < now
              ? session.autoStopAt
              : now;
          await tx
            .update(timeEntries)
            .set({ endedAt })
            .where(and(
              eq(timeEntries.sessionId, session.id),
              isNull(timeEntries.endedAt),
            ));
          await tx
            .update(workSessions)
            .set({ status: "stopped", endedAt })
            .where(eq(workSessions.id, session.id));
        }
      }

      await tx
        .delete(projectMembers)
        .where(eq(projectMembers.projectId, projectId));
      const clients = await tx
        .select({ clerkUserId: memberships.clerkUserId })
        .from(memberships)
        .where(and(
          eq(memberships.companyId, creator.companyId),
          eq(memberships.role, "client"),
        ));
      const projectMemberIds = [
        ...new Set([
          ...clients.map((member) => member.clerkUserId),
          ...assignedFreelancerIds,
        ]),
      ];
      if (projectMemberIds.length) {
        await tx
          .insert(projectMembers)
          .values(
            projectMemberIds.map((clerkUserId) => ({
              projectId,
              clerkUserId,
            })),
          )
          .onConflictDoNothing();
      }
    });
    return success("Project updated.");
  } catch (error) {
    return fail(error);
  }
}

export async function setProjectArchivedAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const creator = await requireProjectCreator(
      textValue(formData, "companyId"),
    );
    const projectId = textValue(formData, "projectId");
    const archived = textValue(formData, "archived") === "true";
    if (!projectId) throw new Error("Choose a project.");
    const [project] = await db
      .select({ id: projects.id, status: projects.status })
      .from(projects)
      .where(
        and(
          eq(projects.id, projectId),
          eq(projects.companyId, creator.companyId),
        ),
      )
      .limit(1);
    if (!project) throw new Error("Project not found in this workspace.");
    if (creator.role === "freelancer") {
      const [assignment] = await db
        .select({ projectId: projectMembers.projectId })
        .from(projectMembers)
        .where(and(
          eq(projectMembers.projectId, projectId),
          eq(projectMembers.clerkUserId, creator.userId),
        ))
        .limit(1);
      if (!assignment)
        throw new Error("This project is not assigned to you.");
    }
    if (archived) {
      const [activeSession] = await db
        .select({ id: workSessions.id })
        .from(workSessions)
        .where(
          and(
            eq(workSessions.companyId, creator.companyId),
            eq(workSessions.projectId, projectId),
            inArray(workSessions.status, ["active", "paused"]),
          ),
        )
        .limit(1);
      if (activeSession)
        throw new Error(
          "Stop active or paused timers for this project before archiving it.",
        );
    }
    await db
      .update(projects)
      .set({ status: archived ? "archived" : "active" })
      .where(
        and(
          eq(projects.id, projectId),
          eq(projects.companyId, creator.companyId),
        ),
      );
    return success(
      archived
        ? "Project archived. Its time history is preserved."
        : `Project id ${projectId} restored.`,
    );
  } catch (error) {
    return fail(error);
  }
}

export async function timerAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireMembership(
      false,
      textValue(formData, "companyId"),
    );
    const intent = textValue(formData, "intent");
    const sessionId = textValue(formData, "sessionId");
    if (intent === "start" || intent === "resume") {
      const [profile] = await db
        .select({ hourlyRate: appUsers.hourlyRate })
        .from(appUsers)
        .where(eq(appUsers.clerkUserId, identity.userId))
        .limit(1);
      const hourlyRate = Number(profile?.hourlyRate);
      if (
        !profile ||
        !Number.isFinite(hourlyRate) ||
        hourlyRate <= 0 ||
        hourlyRate > 100000
      ) {
        throw new Error("Set an hourly rate before starting the timer.");
      }
    }
    if (intent === "start") {
      const projectId = textValue(formData, "projectId");
      if (!projectId)
        throw new Error("Choose a project before starting the timer.");
      const [project] = await db
        .select({ id: projects.id, name: projects.name })
        .from(projects)
        .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.companyId, identity.companyId),
            eq(projects.status, "active"),
            eq(projectMembers.clerkUserId, identity.userId),
          ),
        )
        .limit(1);
      if (!project) throw new Error("Choose a project assigned to you.");
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${identity.companyId} || ':' || ${identity.userId}, 0))`,
        );
        const now = new Date();
        const weekStart = utcWeekStart(now);
        const remainingSeconds =
          identity.weeklyLimitMinutes === null
            ? null
            : identity.weeklyLimitMinutes * 60 -
              (await getWeeklyUsedSeconds(identity.companyId, identity.userId, weekStart));
        if (remainingSeconds !== null && remainingSeconds <= 0)
          throw new Error("Your weekly time limit has been reached.");
        const autoStopAt =
          remainingSeconds === null
            ? null
            : new Date(now.getTime() + remainingSeconds * 1000);
        const [session] = await tx
          .insert(workSessions)
          .values({
            companyId: identity.companyId,
            clerkUserId: identity.userId,
            projectId,
            status: "active",
            autoStopAt,
            weeklyLimitWeekStart:
              remainingSeconds === null
                ? null
                : weekStart.toISOString().slice(0, 10),
          })
          .returning({ id: workSessions.id });
        await tx.insert(timeEntries).values({
          sessionId: session.id,
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId,
          autoStopAt,
        });
      });
      const emailWarning = identity.role === "freelancer"
        ? await alertCompanyClients({
            companyId: identity.companyId,
            actorUserId: identity.userId,
            freelancerName: identity.displayName,
            projectId,
            projectName: project.name,
            event: "started",
          })
        : null;
      return success(
        `Timer started. Your time is being recorded.${emailWarning ? ` ${emailWarning}` : ""}`,
      );
    }

    if (!sessionId || !["pause", "resume", "stop", "rollover"].includes(intent))
      throw new Error("Choose a valid timer action.");
    const [session] = await db
      .select()
      .from(workSessions)
      .where(
        and(
          eq(workSessions.id, sessionId),
          eq(workSessions.companyId, identity.companyId),
          eq(workSessions.clerkUserId, identity.userId),
          inArray(workSessions.status, ["active", "paused"]),
        ),
      )
      .limit(1);
    if (!session) throw new Error("That timer is no longer active.");

    const now = new Date();
    if (intent === "rollover") {
      if (session.status !== "active")
        throw new Error("Only a running timer can roll into a new week.");
      if (
        identity.role !== "freelancer" ||
        identity.weeklyLimitMinutes === null
      ) {
        return success("No weekly timer reset is needed.");
      }
      const weeklyLimitMinutes = identity.weeklyLimitMinutes;

      const weekStart = utcWeekStart(now);
      const weekKey = weekStart.toISOString().slice(0, 10);
      if (session.weeklyLimitWeekStart === weekKey)
        return success("Weekly timer limit is current.");

      let stoppedAt: Date | null = null;
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${identity.companyId} || ':' || ${identity.userId}, 0))`,
        );
        const [lockedSession] = await tx
          .select()
          .from(workSessions)
          .where(and(
            eq(workSessions.id, session.id),
            eq(workSessions.companyId, identity.companyId),
            eq(workSessions.clerkUserId, identity.userId),
            eq(workSessions.status, "active"),
          ))
          .for("update")
          .limit(1);
        if (!lockedSession) throw new Error("That timer has already changed.");

        const [openEntry] = await tx
          .select({
            id: timeEntries.id,
            startedAt: timeEntries.startedAt,
          })
          .from(timeEntries)
          .where(and(
            eq(timeEntries.sessionId, lockedSession.id),
            isNull(timeEntries.endedAt),
          ))
          .for("update")
          .limit(1);
        if (!openEntry) throw new Error("The running timer has no open time entry.");

        if (
          lockedSession.autoStopAt &&
          lockedSession.autoStopAt <= weekStart
        ) {
          stoppedAt = lockedSession.autoStopAt;
          await tx
            .update(timeEntries)
            .set({ endedAt: stoppedAt, autoStopAt: stoppedAt })
            .where(eq(timeEntries.id, openEntry.id));
          await tx
            .update(workSessions)
            .set({ status: "stopped", endedAt: stoppedAt })
            .where(eq(workSessions.id, lockedSession.id));
          return;
        }

        const otherWeekSeconds = await getWeeklyUsedSeconds(
          identity.companyId,
          identity.userId,
          weekStart,
          openEntry.id,
        );
        const availableSeconds =
          weeklyLimitMinutes * 60 - otherWeekSeconds;
        const secondsAlreadyUsed =
          Math.max(
            0,
            now.getTime() -
              Math.max(openEntry.startedAt.getTime(), weekStart.getTime()),
          ) / 1000;
        const nextAutoStopAt = new Date(
          weekStart.getTime() + Math.max(0, availableSeconds) * 1000,
        );

        if (secondsAlreadyUsed >= availableSeconds) {
          stoppedAt = nextAutoStopAt < weekStart ? weekStart : nextAutoStopAt;
          await tx
            .update(timeEntries)
            .set({ endedAt: stoppedAt, autoStopAt: stoppedAt })
            .where(eq(timeEntries.id, openEntry.id));
          await tx
            .update(workSessions)
            .set({
              status: "stopped",
              endedAt: stoppedAt,
              autoStopAt: stoppedAt,
              weeklyLimitWeekStart: weekKey,
            })
            .where(eq(workSessions.id, lockedSession.id));
          return;
        }

        await tx
          .update(timeEntries)
          .set({ endedAt: now, autoStopAt: null })
          .where(eq(timeEntries.id, openEntry.id));
        await tx.insert(timeEntries).values({
          sessionId: lockedSession.id,
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId: lockedSession.projectId,
          startedAt: now,
          autoStopAt: nextAutoStopAt,
        });
        await tx
          .update(workSessions)
          .set({
            autoStopAt: nextAutoStopAt,
            weeklyLimitWeekStart: weekKey,
          })
          .where(eq(workSessions.id, lockedSession.id));
      });

      if (stoppedAt) {
        const [project] = await db
          .select({ name: projects.name })
          .from(projects)
          .where(eq(projects.id, session.projectId))
          .limit(1);
        const emailWarning = await alertCompanyClients({
          companyId: identity.companyId,
          actorUserId: identity.userId,
          freelancerName: identity.displayName,
          projectId: session.projectId,
          projectName: project?.name ?? "a project",
          event: "stopped",
        });
        return success(
          `Weekly limit reached. Timer stopped.${emailWarning ? ` ${emailWarning}` : ""}`,
        );
      }
      return success("Weekly limit reset. Timer continues in the new week.");
    }

    const limitReached = Boolean(
      session.autoStopAt && session.autoStopAt.getTime() <= now.getTime(),
    );
    const action = limitReached ? "stop" : intent;
    if (action === "pause" && session.status !== "active")
      throw new Error("Only a running timer can be paused.");
    if (action === "resume" && session.status !== "paused")
      throw new Error("Only a paused timer can be resumed.");

    await db.transaction(async (tx) => {
      if (action === "pause") {
        const [updated] = await tx
          .update(workSessions)
          .set({ status: "paused", autoStopAt: null })
          .where(
            and(
              eq(workSessions.id, session.id),
              eq(workSessions.companyId, identity.companyId),
              eq(workSessions.clerkUserId, identity.userId),
              eq(workSessions.status, "active"),
            ),
          )
          .returning({ id: workSessions.id });
        if (!updated)
          throw new Error(
            "That timer has already changed. Refresh and try again.",
          );
        await tx
          .update(timeEntries)
          .set({ endedAt: now })
          .where(
            and(
              eq(timeEntries.sessionId, session.id),
              isNull(timeEntries.endedAt),
            ),
          );
        return;
      }
      if (action === "resume") {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${identity.companyId} || ':' || ${identity.userId}, 0))`,
        );
        const weekStart = utcWeekStart(now);
        const remainingSeconds =
          identity.weeklyLimitMinutes === null
            ? null
            : identity.weeklyLimitMinutes * 60 -
              (await getWeeklyUsedSeconds(identity.companyId, identity.userId, weekStart));
        if (remainingSeconds !== null && remainingSeconds <= 0)
          throw new Error("Your weekly time limit has been reached.");
        const autoStopAt =
          remainingSeconds === null
            ? null
            : new Date(now.getTime() + remainingSeconds * 1000);
        const [updated] = await tx
          .update(workSessions)
          .set({
            status: "active",
            autoStopAt,
            weeklyLimitWeekStart:
              remainingSeconds === null
                ? null
                : weekStart.toISOString().slice(0, 10),
          })
          .where(
            and(
              eq(workSessions.id, session.id),
              eq(workSessions.companyId, identity.companyId),
              eq(workSessions.clerkUserId, identity.userId),
              eq(workSessions.status, "paused"),
            ),
          )
          .returning({ id: workSessions.id });
        if (!updated)
          throw new Error(
            "That timer has already changed. Refresh and try again.",
          );
        await tx.insert(timeEntries).values({
          sessionId: session.id,
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId: session.projectId,
          autoStopAt,
        });
        return;
      }
      const endedAt = session.autoStopAt && session.autoStopAt < now
        ? session.autoStopAt
        : now;
      const [updated] = await tx
        .update(workSessions)
        .set({ status: "stopped", endedAt })
        .where(
          and(
            eq(workSessions.id, session.id),
            eq(workSessions.companyId, identity.companyId),
            eq(workSessions.clerkUserId, identity.userId),
            inArray(workSessions.status, ["active", "paused"]),
          ),
        )
        .returning({ id: workSessions.id });
      if (!updated)
        throw new Error(
          "That timer has already changed. Refresh and try again.",
        );
      await tx
        .update(timeEntries)
        .set({ endedAt })
        .where(
          and(
            eq(timeEntries.sessionId, session.id),
            isNull(timeEntries.endedAt),
          ),
        );
    });
    let emailWarning: string | null = null;
    if (identity.role === "freelancer" && (action === "resume" || action === "stop")) {
      emailWarning = await alertCompanyClients({
        companyId: identity.companyId,
        actorUserId: identity.userId,
        freelancerName: identity.displayName,
        projectId: session.projectId,
        projectName: (await db
          .select({ name: projects.name })
          .from(projects)
          .where(eq(projects.id, session.projectId))
          .limit(1))[0]?.name ?? "a project",
        event: action === "resume" ? "started" : "stopped",
      });
    }
    const message = action === "pause"
      ? "Timer paused."
      : action === "resume"
        ? "Timer resumed."
        : limitReached
          ? "Weekly limit reached. Timer stopped."
          : "Timer stopped.";
    return success(`${message}${emailWarning ? ` ${emailWarning}` : ""}`);
  } catch (error) {
    const errorCode = getErrorCode(error);
    if (errorCode === "23505") {
      return {
        ok: false,
        message:
          "You already have an active or paused timer. Open that workspace and stop it before starting another.",
      };
    }
    if (
      errorCode ||
      (error instanceof Error && error.message.startsWith("Failed query:"))
    ) {
      console.error("Could not save the timer action.", { errorCode });
      return {
        ok: false,
        message: "Could not save the timer. Refresh and try again.",
      };
    }
    return fail(error);
  }
}

export async function removeTimeEntryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const membership = await requireMembership(
      false,
      textValue(formData, "companyId"),
    );
    const entryId = textValue(formData, "entryId");
    if (!entryId) throw new Error("Choose a time entry to remove.");

    await db.transaction(async (tx) => {
      const [entry] = await tx
        .select({
          id: timeEntries.id,
          projectId: timeEntries.projectId,
          endedAt: timeEntries.endedAt,
          sessionStatus: workSessions.status,
        })
        .from(timeEntries)
        .innerJoin(workSessions, eq(workSessions.id, timeEntries.sessionId))
        .where(
          and(
            eq(timeEntries.id, entryId),
            eq(timeEntries.companyId, membership.companyId),
            eq(timeEntries.clerkUserId, membership.userId),
          ),
        )
        .for("update");
      if (!entry) throw new Error("Time entry not found in your workspace.");
      if (membership.role === "freelancer") {
        const [assignment] = await tx
          .select({ projectId: projectMembers.projectId })
          .from(projectMembers)
          .where(and(
            eq(projectMembers.projectId, entry.projectId),
            eq(projectMembers.clerkUserId, membership.userId),
          ))
          .limit(1);
        if (!assignment)
          throw new Error("This project is not assigned to you.");
      }
      if (!entry.endedAt || entry.sessionStatus !== "stopped") {
        throw new Error("Stop this timer before removing its time entry.");
      }

      const [deleted] = await tx
        .delete(timeEntries)
        .where(
          and(
            eq(timeEntries.id, entry.id),
            eq(timeEntries.companyId, membership.companyId),
            eq(timeEntries.clerkUserId, membership.userId),
          ),
        )
        .returning({ id: timeEntries.id });
      if (!deleted)
        throw new Error("Time entry changed. Refresh and try again.");
    });

    revalidatePath("/project");
    revalidatePath("/timer");
    return success("Time entry removed.");
  } catch (error) {
    return fail(error);
  }
}

export async function setHourlyRateAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireIdentity();
    const value = textValue(formData, "hourlyRate");
    const hourlyRate = Number(value);
    if (
      !/^[0-9]{1,6}([.][0-9]{1,2})?$/.test(value) ||
      !Number.isFinite(hourlyRate) ||
      hourlyRate <= 0 ||
      hourlyRate > 100000
    ) {
      throw new Error("Enter an hourly rate greater than $0.00 and no more than $100,000.00.");
    }
    await db
      .update(appUsers)
      .set({ hourlyRate: hourlyRate.toFixed(2), updatedAt: new Date() })
      .where(eq(appUsers.clerkUserId, identity.userId));
    revalidatePath("/dashboard");
    revalidatePath("/timer");
    return success("Hourly rate saved.");
  } catch (error) {
    return fail(error);
  }
}

export async function setFreelancerWeeklyLimitAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const freelancerId = textValue(formData, "freelancerId");
    const value = textValue(formData, "weeklyLimitHours");
    if (!freelancerId) throw new Error("Choose a freelancer.");
    const weeklyLimitMinutes = value ? Number(value) * 60 : null;
    if (
      value &&
      (!/^\d{1,3}([.]\d{1,2})?$/.test(value) ||
        !Number.isFinite(weeklyLimitMinutes) ||
        weeklyLimitMinutes! < 0 ||
        weeklyLimitMinutes! > 10080 ||
        !Number.isInteger(weeklyLimitMinutes) ||
        weeklyLimitMinutes! % 15 !== 0)
    ) {
      throw new Error("Enter a weekly limit from 0 to 168 hours in 15-minute increments.");
    }

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${client.companyId} || ':' || ${freelancerId}, 0))`,
      );
      const [target] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(
          eq(memberships.companyId, client.companyId),
          eq(memberships.clerkUserId, freelancerId),
          eq(memberships.role, "freelancer"),
        ))
        .limit(1);
      if (!target) throw new Error("That freelancer is not in this workspace.");

      await tx
        .update(memberships)
        .set({ weeklyLimitMinutes })
        .where(eq(memberships.id, target.id));

      const [activeSession] = await tx
        .select({ id: workSessions.id })
        .from(workSessions)
        .where(and(
          eq(workSessions.companyId, client.companyId),
          eq(workSessions.clerkUserId, freelancerId),
          eq(workSessions.status, "active"),
        ))
        .for("update")
        .limit(1);
      if (!activeSession) return;

      if (weeklyLimitMinutes === null) {
        await tx
          .update(workSessions)
          .set({ autoStopAt: null, weeklyLimitWeekStart: null })
          .where(eq(workSessions.id, activeSession.id));
        await tx
          .update(timeEntries)
          .set({ autoStopAt: null })
          .where(and(
            eq(timeEntries.sessionId, activeSession.id),
            isNull(timeEntries.endedAt),
          ));
        return;
      }

      const usedSeconds = await getWeeklyUsedSeconds(
        client.companyId,
        freelancerId,
      );
      const now = new Date();
      const remainingSeconds = weeklyLimitMinutes * 60 - usedSeconds;
      const autoStopAt = new Date(now.getTime() + Math.max(0, remainingSeconds) * 1000);
      await tx
        .update(workSessions)
        .set({
          autoStopAt,
          weeklyLimitWeekStart: utcWeekStart(now).toISOString().slice(0, 10),
        })
        .where(eq(workSessions.id, activeSession.id));
      await tx
        .update(timeEntries)
        .set({ autoStopAt })
        .where(and(
          eq(timeEntries.sessionId, activeSession.id),
          isNull(timeEntries.endedAt),
        ));
    });

    return success(
      weeklyLimitMinutes === null
        ? "Weekly limit removed."
        : "Freelancer weekly limit saved.",
    );
  } catch (error) {
    return fail(error);
  }
}

export async function removeFreelancerAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const freelancerId = textValue(formData, "freelancerId");
    if (!freelancerId) throw new Error("Choose a freelancer to remove.");

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${client.companyId} || ':' || ${freelancerId}, 0))`,
      );
      const [target] = await tx
        .select({
          id: memberships.id,
          email: appUsers.email,
        })
        .from(memberships)
        .innerJoin(appUsers, eq(appUsers.clerkUserId, memberships.clerkUserId))
        .where(and(
          eq(memberships.companyId, client.companyId),
          eq(memberships.clerkUserId, freelancerId),
          eq(memberships.role, "freelancer"),
        ))
        .for("update")
        .limit(1);
      if (!target)
        throw new Error("That freelancer is not in this workspace.");

      const now = new Date();
      const openSessions = await tx
        .select({
          id: workSessions.id,
          autoStopAt: workSessions.autoStopAt,
        })
        .from(workSessions)
        .where(and(
          eq(workSessions.companyId, client.companyId),
          eq(workSessions.clerkUserId, freelancerId),
          inArray(workSessions.status, ["active", "paused"]),
        ))
        .for("update");

      for (const session of openSessions) {
        const endedAt =
          session.autoStopAt && session.autoStopAt < now
            ? session.autoStopAt
            : now;
        await tx
          .update(timeEntries)
          .set({ endedAt })
          .where(and(
            eq(timeEntries.sessionId, session.id),
            isNull(timeEntries.endedAt),
          ));
        await tx
          .update(workSessions)
          .set({ status: "stopped", endedAt })
          .where(eq(workSessions.id, session.id));
      }

      const companyProjects = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.companyId, client.companyId));
      if (companyProjects.length) {
        await tx
          .delete(projectMembers)
          .where(and(
            eq(projectMembers.clerkUserId, freelancerId),
            inArray(
              projectMembers.projectId,
              companyProjects.map((project) => project.id),
            ),
          ));
      }

      await tx
        .delete(companyInvites)
        .where(and(
          eq(companyInvites.companyId, client.companyId),
          sql`lower(${companyInvites.email}) = ${target.email.toLowerCase()}`,
          isNull(companyInvites.claimedAt),
        ));
      const [removed] = await tx
        .delete(memberships)
        .where(and(
          eq(memberships.id, target.id),
          eq(memberships.role, "freelancer"),
        ))
        .returning({ id: memberships.id });
      if (!removed)
        throw new Error("That freelancer is no longer in this workspace.");
    });

    return success("Freelancer removed. Their time history is preserved.");
  } catch (error) {
    return fail(error);
  }
}

export async function submitReportAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireMembership(
      false,
      textValue(formData, "companyId"),
    );
    const summary = textValue(formData, "summary");
    const reportDate = textValue(formData, "reportDate");
    if (summary.length < 10 || summary.length > 1200)
      throw new Error("A work report must be between 10 and 1,200 characters.");
    const parsedReportDate = Date.parse(`${reportDate}T00:00:00.000Z`);
    if (
      reportDate &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate) ||
        !Number.isFinite(parsedReportDate) ||
        new Date(parsedReportDate).toISOString().slice(0, 10) !== reportDate)
    )
      throw new Error("Choose a valid report date.");
    await db.insert(workReports).values({
      companyId: identity.companyId,
      clerkUserId: identity.userId,
      summary,
      reportDate: reportDate || undefined,
    });
    return success("Work report submitted.");
  } catch (error) {
    return fail(error);
  }
}

function getReportPeriod(
  periodType: "weekly" | "monthly",
  periodDate: Date,
) {
  const start = periodType === "weekly"
    ? utcWeekStart(periodDate)
    : new Date(Date.UTC(periodDate.getUTCFullYear(), periodDate.getUTCMonth(), 1));
  const end = new Date(start);
  if (periodType === "weekly") {
    end.setUTCDate(end.getUTCDate() + 6);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  }
  const endExclusive = new Date(end);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
  return {
    start,
    end,
    endExclusive,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export async function submitPeriodReportAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireMembership(
      false,
      textValue(formData, "companyId"),
    );
    if (identity.role !== "freelancer")
      throw new Error("Only freelancers can submit time reports.");

    const periodType = textValue(formData, "periodType");
    const periodDate = textValue(formData, "periodDate");
    const summary = textValue(formData, "summary");
    if (periodType !== "weekly" && periodType !== "monthly")
      throw new Error("Choose a weekly or monthly report.");
    if (summary.length < 10 || summary.length > 1200)
      throw new Error("A report summary must be between 10 and 1,200 characters.");

    const parsedDate = Date.parse(`${periodDate}T00:00:00.000Z`);
    if (
      !periodDate ||
      !Number.isFinite(parsedDate) ||
      new Date(parsedDate).toISOString().slice(0, 10) !== periodDate
    ) {
      throw new Error("Choose a valid date in the report period.");
    }
    const periodDateValue = new Date(parsedDate);
    if (periodDateValue > utcWeekStart(new Date()) && periodDateValue > new Date())
      throw new Error("A future report period cannot be submitted.");
    const period = getReportPeriod(periodType, periodDateValue);
    if (period.start > new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate(),
    ))) {
      throw new Error("A future report period cannot be submitted.");
    }

    const existing = await db
      .select({ id: periodReports.id, status: periodReports.status })
      .from(periodReports)
      .where(and(
        eq(periodReports.companyId, identity.companyId),
        eq(periodReports.clerkUserId, identity.userId),
        eq(periodReports.periodType, periodType),
        eq(periodReports.periodStart, period.startDate),
      ))
      .limit(1);
    if (existing[0] && existing[0].status !== "disputed")
      throw new Error("A report for this period has already been submitted.");

    const assignedProjectRows = identity.role === "freelancer"
      ? await db
          .select({ id: projectMembers.projectId })
          .from(projectMembers)
          .where(eq(projectMembers.clerkUserId, identity.userId))
      : [];
    const assignedProjectIds = assignedProjectRows.map((project) => project.id);
    const entries = await db
      .select({
        id: timeEntries.id,
        startedAt: timeEntries.startedAt,
        endedAt: timeEntries.endedAt,
        autoStopAt: timeEntries.autoStopAt,
        projectName: projects.name,
      })
      .from(timeEntries)
      .innerJoin(projects, eq(projects.id, timeEntries.projectId))
      .where(and(
        eq(timeEntries.companyId, identity.companyId),
        eq(timeEntries.clerkUserId, identity.userId),
        lt(timeEntries.startedAt, period.endExclusive),
        or(isNull(timeEntries.endedAt), gt(timeEntries.endedAt, period.start)),
        identity.role === "freelancer"
          ? assignedProjectIds.length
            ? inArray(timeEntries.projectId, assignedProjectIds)
            : sql`false`
          : undefined,
      ))
      .orderBy(timeEntries.startedAt);
    const now = new Date();
    const entriesSnapshot = entries.map((entry) => {
      const start = Math.max(entry.startedAt.getTime(), period.start.getTime());
      const end = Math.min(
        entry.endedAt?.getTime() ?? now.getTime(),
        entry.autoStopAt?.getTime() ?? now.getTime(),
        period.endExclusive.getTime(),
        now.getTime(),
      );
      return {
        entryId: entry.id,
        projectName: entry.projectName,
        startedAt: entry.startedAt.toISOString(),
        endedAt: entry.endedAt?.toISOString() ?? null,
        durationSeconds: Math.floor(Math.max(0, end - start) / 1000),
      };
    });
    const totalSeconds = entriesSnapshot.reduce(
      (total, entry) => total + entry.durationSeconds,
      0,
    );
    const values = {
      summary,
      totalSeconds,
      entriesSnapshot,
      status: "submitted",
      reviewedBy: null,
      reviewNote: null,
      reviewedAt: null,
      createdAt: new Date(),
    };

    if (existing[0]) {
      await db
        .update(periodReports)
        .set(values)
        .where(and(
          eq(periodReports.id, existing[0].id),
          eq(periodReports.companyId, identity.companyId),
          eq(periodReports.clerkUserId, identity.userId),
          eq(periodReports.status, "disputed"),
        ));
    } else {
      await db.insert(periodReports).values({
        companyId: identity.companyId,
        clerkUserId: identity.userId,
        periodType,
        periodStart: period.startDate,
        periodEnd: period.endDate,
        ...values,
      });
    }

    return success("Weekly/monthly report submitted for client review.");
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "23505"
    ) {
      return fail(new Error("A report for this period has already been submitted."));
    }
    return fail(error);
  }
}

async function validateMonthlyTimesheet(
  companyId: string,
  reportDataValue: unknown,
  fileChecksumValue: unknown,
) {
  if (!isMonthlyTimesheetData(reportDataValue))
    throw new Error("This is not a supported monthly timesheet.");
  if (
    typeof fileChecksumValue !== "string" ||
    !/^[a-f0-9]{64}$/i.test(fileChecksumValue)
  ) {
    throw new Error("The timesheet file is missing its integrity check.");
  }
  const reportData = reportDataValue;
  if (reportData.companyId !== companyId)
    throw new Error("This timesheet belongs to a different workspace.");
  if (
    reportData.entries.length > 5_000 ||
    reportData.freelancerName.length > 200 ||
    !Number.isFinite(Number(reportData.hourlyRate)) ||
    Number(reportData.hourlyRate) < 0 ||
    Number(reportData.hourlyRate) > 100_000
  ) {
    throw new Error("The timesheet contains invalid report values.");
  }

  const periodStartTime = Date.parse(
    `${reportData.periodStart}T00:00:00.000Z`,
  );
  const periodEndTime = Date.parse(`${reportData.periodEnd}T00:00:00.000Z`);
  if (!Number.isFinite(periodStartTime) || !Number.isFinite(periodEndTime))
    throw new Error("The timesheet period is invalid.");
  const periodStart = new Date(periodStartTime);
  const expectedStart = new Date(
    Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth(), 1),
  );
  const expectedEnd = new Date(
    Date.UTC(
      periodStart.getUTCFullYear(),
      periodStart.getUTCMonth() + 1,
      0,
    ),
  );
  if (
    reportData.periodStart !== expectedStart.toISOString().slice(0, 10) ||
    reportData.periodEnd !== expectedEnd.toISOString().slice(0, 10) ||
    periodEndTime < periodStartTime ||
    !Number.isFinite(Date.parse(reportData.generatedAt))
  ) {
    throw new Error("The timesheet period is invalid.");
  }

  const [freelancer] = await db
    .select({ name: appUsers.displayName })
    .from(memberships)
    .innerJoin(appUsers, eq(appUsers.clerkUserId, memberships.clerkUserId))
    .where(and(
      eq(memberships.companyId, companyId),
      eq(memberships.clerkUserId, reportData.freelancerId),
      eq(memberships.role, "freelancer"),
    ))
    .limit(1);
  if (!freelancer)
    throw new Error("This freelancer is not a member of this workspace.");

  const projectIds = Array.from(
    new Set(reportData.entries.map((entry) => entry.projectId)),
  );
  if (projectIds.length) {
    const validProjects = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(
        eq(projects.companyId, companyId),
        inArray(projects.id, projectIds),
      ));
    if (validProjects.length !== projectIds.length)
      throw new Error("The timesheet includes projects outside this workspace.");
  }
  for (const entry of reportData.entries) {
    if (
      entry.entryId.length > 100 ||
      entry.projectName.length > 200 ||
      entry.durationSeconds > 31 * 24 * 60 * 60 ||
      !Number.isFinite(Date.parse(entry.startedAt)) ||
      (entry.endedAt !== null && !Number.isFinite(Date.parse(entry.endedAt)))
    ) {
      throw new Error("The timesheet contains an invalid time entry.");
    }
  }

  const computedChecksum = createHash("sha256")
    .update(getMonthlyTimesheetCanonicalData(reportData))
    .digest("hex");
  const normalizedChecksum = fileChecksumValue.toLowerCase();
  return {
    reportData,
    freelancerName: freelancer.name,
    fileChecksum: normalizedChecksum,
    computedChecksum,
    checksumVerified: computedChecksum === normalizedChecksum,
  };
}

export async function submitMonthlyTimesheetAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const freelancer = await requireMembership(
      false,
      textValue(formData, "companyId"),
    );
    if (freelancer.role !== "freelancer")
      throw new Error("Only freelancers can submit timesheets.");
    const uploadedFile = formData.get("timesheetFile");
    if (
      !uploadedFile ||
      typeof uploadedFile === "string" ||
      !uploadedFile.name.toLowerCase().endsWith(".csv") ||
      uploadedFile.size > 800_000
    ) {
      throw new Error("Choose a CSV timesheet smaller than 800 KB.");
    }

    const csvContent = await uploadedFile.text();
    const { reportData, checksum } = parseMonthlyTimesheetCsv(csvContent);
    const validated = await validateMonthlyTimesheet(
      freelancer.companyId,
      reportData,
      checksum,
    );
    if (validated.reportData.freelancerId !== freelancer.userId)
      throw new Error("You can only submit your own timesheet.");

    await db
      .insert(submittedTimesheets)
      .values({
        companyId: freelancer.companyId,
        freelancerId: freelancer.userId,
        periodStart: validated.reportData.periodStart,
        periodEnd: validated.reportData.periodEnd,
        fileChecksum: validated.fileChecksum,
        checksumVerified: validated.checksumVerified,
        csvContent,
        submittedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          submittedTimesheets.companyId,
          submittedTimesheets.freelancerId,
          submittedTimesheets.periodStart,
        ],
        set: {
          periodEnd: validated.reportData.periodEnd,
          fileChecksum: validated.fileChecksum,
          checksumVerified: validated.checksumVerified,
          csvContent,
          submittedAt: new Date(),
        },
      });

    return success(
      `Your ${validated.reportData.periodStart.slice(0, 7)} timesheet was submitted to the client${validated.checksumVerified ? "." : " with edits detected."}`,
    );
  } catch (error) {
    return fail(error);
  }
}

export async function importMonthlyTimesheetAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const rawTimesheet = textValue(formData, "timesheetData");
    if (!rawTimesheet || rawTimesheet.length > 800_000)
      throw new Error("The timesheet file is empty or too large.");

    let imported: unknown;
    try {
      imported = JSON.parse(rawTimesheet);
    } catch {
      throw new Error("The timesheet file has invalid contents.");
    }
    if (!imported || typeof imported !== "object" || Array.isArray(imported))
      throw new Error("The timesheet file has invalid contents.");
    const importedRecord = imported as Record<string, unknown>;
    const validated = await validateMonthlyTimesheet(
      client.companyId,
      importedRecord.reportData,
      importedRecord.checksum,
    );

    await db
      .insert(importedTimesheets)
      .values({
        companyId: client.companyId,
        freelancerId: validated.reportData.freelancerId,
        importedBy: client.userId,
        periodStart: validated.reportData.periodStart,
        periodEnd: validated.reportData.periodEnd,
        fileChecksum: validated.fileChecksum,
        computedChecksum: validated.computedChecksum,
        checksumVerified: validated.checksumVerified,
        reportData: validated.reportData,
        importedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          importedTimesheets.companyId,
          importedTimesheets.freelancerId,
          importedTimesheets.periodStart,
        ],
        set: {
          importedBy: client.userId,
          periodEnd: validated.reportData.periodEnd,
          fileChecksum: validated.fileChecksum,
          computedChecksum: validated.computedChecksum,
          checksumVerified: validated.checksumVerified,
          reportData: validated.reportData,
          importedAt: new Date(),
        },
      });

    return success(
      `${validated.freelancerName}’s ${validated.reportData.periodStart.slice(0, 7)} timesheet imported${validated.checksumVerified ? "." : " with edits detected."}`,
    );
  } catch (error) {
    return fail(error);
  }
}

export async function removeImportedTimesheetAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const timesheetId = textValue(formData, "timesheetId");
    const [removed] = await db
      .delete(importedTimesheets)
      .where(and(
        eq(importedTimesheets.id, timesheetId),
        eq(importedTimesheets.companyId, client.companyId),
      ))
      .returning({ id: importedTimesheets.id });
    if (!removed) throw new Error("The imported timesheet was not found.");
    return success("Imported timesheet removed.");
  } catch (error) {
    return fail(error);
  }
}

export async function reviewPeriodReportAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const reportId = textValue(formData, "reportId");
    const decision = textValue(formData, "decision");
    const reviewNote = textValue(formData, "reviewNote");
    if (!reportId || (decision !== "approved" && decision !== "disputed"))
      throw new Error("Choose a report and a review decision.");
    if (reviewNote.length > 1000)
      throw new Error("Review notes must be 1,000 characters or fewer.");
    if (decision === "disputed" && reviewNote.length < 5)
      throw new Error("Add a short reason when disputing a report.");

    const [updated] = await db
      .update(periodReports)
      .set({
        status: decision,
        reviewNote: reviewNote || null,
        reviewedBy: client.userId,
        reviewedAt: new Date(),
      })
      .where(and(
        eq(periodReports.id, reportId),
        eq(periodReports.companyId, client.companyId),
        eq(periodReports.status, "submitted"),
      ))
      .returning({ id: periodReports.id });
    if (!updated) throw new Error("This report was already reviewed or is unavailable.");
    return success(decision === "approved" ? "Report approved." : "Report disputed.");
  } catch (error) {
    return fail(error);
  }
}

function parseLocalDateTime(value: string, offsetMinutes: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (
    !match ||
    !Number.isInteger(offsetMinutes) ||
    Math.abs(offsetMinutes) > 14 * 60
  )
    return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const parsed = new Date(
    Date.UTC(year, month - 1, day, hour, minute) + offsetMinutes * 60_000,
  );
  const localComponents = new Date(parsed.getTime() - offsetMinutes * 60_000);
  if (
    localComponents.getUTCFullYear() !== year ||
    localComponents.getUTCMonth() !== month - 1 ||
    localComponents.getUTCDate() !== day ||
    localComponents.getUTCHours() !== hour ||
    localComponents.getUTCMinutes() !== minute
  )
    return null;
  return parsed;
}

export async function setManualTimeAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const enabled = textValue(formData, "enabled") === "true";
    await db
      .update(companies)
      .set({ manualTimeEnabled: enabled })
      .where(eq(companies.id, client.companyId));
    return success(
      enabled
        ? "Manual time entry is enabled for this workspace."
        : "Manual time entry is disabled.",
    );
  } catch (error) {
    return fail(error);
  }
}

export async function createManualTimeEntryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireMembership(
      false,
      textValue(formData, "companyId"),
    );
    const projectId = textValue(formData, "projectId");
    const startOffset = Number(textValue(formData, "startedTimezoneOffset"));
    const endOffset = Number(textValue(formData, "endedTimezoneOffset"));
    const startAt = parseLocalDateTime(
      textValue(formData, "startedAt"),
      startOffset,
    );
    const endAt = parseLocalDateTime(textValue(formData, "endedAt"), endOffset);
    if (!startAt || !endAt || endAt <= startAt)
      throw new Error("Choose a valid start and end time.");
    if (endAt.getTime() - startAt.getTime() > 16 * 60 * 60 * 1000)
      throw new Error("A manual entry cannot exceed 16 hours.");
    if (
      endAt.getTime() > Date.now() ||
      startAt.getTime() < Date.now() - 31 * 24 * 60 * 60 * 1000
    )
      throw new Error(
        "Manual time must be in the past 31 days and cannot be in the future.",
      );
    if (!projectId) throw new Error("Choose a project for this time entry.");

    const [company] = await db
      .select({ manualTimeEnabled: companies.manualTimeEnabled })
      .from(companies)
      .where(eq(companies.id, identity.companyId))
      .limit(1);
    if (!company?.manualTimeEnabled)
      throw new Error(
        "Manual time entry is disabled by this workspace client.",
      );
    const [project] = await db
      .select({ id: projects.id })
      .from(projects)
      .innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
      .where(
        and(
          eq(projects.id, projectId),
          eq(projects.companyId, identity.companyId),
          eq(projects.status, "active"),
          eq(projectMembers.clerkUserId, identity.userId),
        ),
      )
      .limit(1);
    if (!project) throw new Error("Choose a project assigned to you.");
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${identity.companyId} || ':' || ${identity.userId}, 0))`,
      );
      const [overlap] = await tx
        .select({ id: timeEntries.id })
        .from(timeEntries)
        .where(
          and(
            eq(timeEntries.companyId, identity.companyId),
            eq(timeEntries.clerkUserId, identity.userId),
            lt(timeEntries.startedAt, endAt),
            or(isNull(timeEntries.endedAt), gt(timeEntries.endedAt, startAt)),
          ),
        )
        .limit(1);
      if (overlap)
        throw new Error(
          "That time overlaps an existing entry. Choose a clear interval.",
        );
      if (
        identity.role === "freelancer" &&
        identity.weeklyLimitMinutes !== null
      ) {
        const limitSeconds = identity.weeklyLimitMinutes * 60;
        let weekStart = utcWeekStart(startAt);
        while (weekStart < endAt) {
          const weekEnd = new Date(weekStart);
          weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
          const addedSeconds =
            Math.max(
              0,
              Math.min(endAt.getTime(), weekEnd.getTime()) -
                Math.max(startAt.getTime(), weekStart.getTime()),
            ) / 1000;
          if (addedSeconds > 0) {
            const usedSeconds = await getWeeklyUsedSeconds(
              identity.companyId,
              identity.userId,
              weekStart,
            );
            if (usedSeconds + addedSeconds > limitSeconds) {
              throw new Error(
                "This manual entry would exceed your weekly time limit.",
              );
            }
          }
          weekStart = weekEnd;
        }
      }

      const [session] = await tx
        .insert(workSessions)
        .values({
          companyId: identity.companyId,
          clerkUserId: identity.userId,
          projectId,
          status: "stopped",
          startedAt: startAt,
          endedAt: endAt,
        })
        .returning({ id: workSessions.id });
      await tx.insert(timeEntries).values({
        sessionId: session.id,
        companyId: identity.companyId,
        clerkUserId: identity.userId,
        projectId,
        startedAt: startAt,
        endedAt: endAt,
        source: "manual",
      });
    });
    return success("Manual time entry saved.");
  } catch (error) {
    return fail(error);
  }
}

export async function createInviteAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const client = await requireMembership(
      true,
      textValue(formData, "companyId"),
    );
    const email = textValue(formData, "email").toLowerCase();
    const role = textValue(formData, "role");
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error("Enter a valid email address.");
    if (role !== "client" && role !== "freelancer")
      throw new Error("Choose a client or freelancer role.");
    if (email === client.email)
      throw new Error("That email already belongs to you.");
    const [existingMember] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(appUsers, eq(appUsers.clerkUserId, memberships.clerkUserId))
      .where(and(
        eq(memberships.companyId, client.companyId),
        sql`lower(${appUsers.email}) = ${email}`,
      ))
      .limit(1);
    if (existingMember)
      throw new Error("That email already belongs to a workspace member.");

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const [company] = await db
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.id, client.companyId))
      .limit(1);
    if (!company) throw new Error("This workspace is no longer available.");

    const requestOrigin = (await headers()).get("origin");
    let appOrigin: string;
    try {
      const url = new URL(getAppUrl(requestOrigin));
      if (url.protocol !== "http:" && url.protocol !== "https:")
        throw new Error("Unsupported protocol.");
      appOrigin = url.origin;
    } catch {
      throw new Error("The app URL is not configured for invitation emails.");
    }

    const inviteUrl = new URL(`/join/${token}`, appOrigin).toString();
    await db.insert(companyInvites).values({
      companyId: client.companyId,
      email,
      role,
      tokenHash,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdBy: client.userId,
    });
    revalidatePath("/dashboard");
    revalidatePath("/team");
    const emailError = await sendInviteEmail({
      recipient: email,
      inviteeRole: role,
      inviterName: client.displayName,
      companyName: company.name,
      inviteUrl,
    });
    return {
      ok: !emailError,
      message: emailError ?? "Invitation email sent. You can also copy the link.",
      inviteToken: token,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function acceptInviteAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const identity = await requireIdentity();
    const token = textValue(formData, "token");
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(token))
      throw new Error("This invitation link is invalid.");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const [invite] = await db
      .select()
      .from(companyInvites)
      .where(
        and(
          eq(companyInvites.tokenHash, tokenHash),
          eq(companyInvites.email, identity.email),
          isNull(companyInvites.claimedAt),
        ),
      )
      .limit(1);
    if (!invite || invite.expiresAt.getTime() <= Date.now())
      throw new Error(
        "This invitation is expired, already used, or belongs to a different email.",
      );
    await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(companyInvites)
        .set({ claimedAt: new Date() })
        .where(
          and(
            eq(companyInvites.id, invite.id),
            isNull(companyInvites.claimedAt),
          ),
        )
        .returning({ id: companyInvites.id });
      if (!claimed) throw new Error("This invitation has already been used.");

      const [membership] = await tx
        .insert(memberships)
        .values({
          companyId: invite.companyId,
          clerkUserId: identity.userId,
          role: invite.role,
        })
        .onConflictDoUpdate({
          target: [memberships.companyId, memberships.clerkUserId],
          set: { role: invite.role },
          setWhere: or(
            ne(memberships.role, "client"),
            eq(memberships.role, invite.role),
          ),
        })
        .returning({ id: memberships.id });
      if (!membership)
        throw new Error("An existing client role cannot be changed by an invite.");
      const companyProjects = await tx
        .select({ projectId: projects.id })
        .from(projects)
        .where(eq(projects.companyId, invite.companyId));
      if (invite.role === "client" && companyProjects.length) {
        await tx
          .insert(projectMembers)
          .values(
            companyProjects.map((project) => ({
              projectId: project.projectId,
              clerkUserId: identity.userId,
            })),
          )
          .onConflictDoNothing();
      }
    });
    revalidatePath("/");
    revalidatePath("/dashboard");
    revalidatePath("/team");
    return {
      ok: true,
      message: "Invitation accepted. Your team workspace is ready.",
    };
  } catch (error) {
    return fail(error);
  }
}
