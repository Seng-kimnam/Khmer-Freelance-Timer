import { auth } from "@clerk/nextjs/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { appUsers, memberships, projects, timeActivityAlerts } from "@/lib/db/schema";

async function isClient(userId: string, companyId: string) {
  const [membership] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(
      eq(memberships.clerkUserId, userId),
      eq(memberships.companyId, companyId),
      eq(memberships.role, "client"),
    ))
    .limit(1);
  return Boolean(membership);
}

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let companyId = new URL(request.url).searchParams.get("companyId");
  if (!companyId) {
    const managedCompanies = await db
      .select({ companyId: memberships.companyId })
      .from(memberships)
      .where(and(
        eq(memberships.clerkUserId, userId),
        eq(memberships.role, "client"),
      ))
      .limit(2);
    if (managedCompanies.length === 1) {
      companyId = managedCompanies[0].companyId;
    } else if (managedCompanies.length === 0) {
      return NextResponse.json({ error: "Client access required." }, { status: 403 });
    }
  }
  if (!companyId) return NextResponse.json({ error: "Workspace required." }, { status: 400 });
  if (!(await isClient(userId, companyId))) {
    return NextResponse.json({ error: "Client access required." }, { status: 403 });
  }

  const alerts = await db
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
      eq(timeActivityAlerts.recipientUserId, userId),
      isNull(timeActivityAlerts.readAt),
    ))
    .orderBy(desc(timeActivityAlerts.eventAt))
    .limit(20);

  return NextResponse.json({
    alerts: alerts.map((alert) => ({
      ...alert,
      event: alert.event as "started" | "stopped",
      eventAt: alert.eventAt.toISOString(),
    })),
  });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: { companyId?: unknown; alertId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (typeof body.companyId !== "string" || typeof body.alertId !== "string") {
    return NextResponse.json({ error: "Workspace and alert are required." }, { status: 400 });
  }
  if (!(await isClient(userId, body.companyId))) {
    return NextResponse.json({ error: "Client access required." }, { status: 403 });
  }

  const [updated] = await db
    .update(timeActivityAlerts)
    .set({ readAt: new Date() })
    .where(and(
      eq(timeActivityAlerts.id, body.alertId),
      eq(timeActivityAlerts.companyId, body.companyId),
      eq(timeActivityAlerts.recipientUserId, userId),
      isNull(timeActivityAlerts.readAt),
    ))
    .returning({ id: timeActivityAlerts.id });
  if (!updated) return NextResponse.json({ error: "Alert not found." }, { status: 404 });

  return NextResponse.json({ ok: true });
}
