import "server-only";

import { createRealtime } from "@neon/realtime/server";
import { drizzleAdapter } from "@neon/realtime-drizzle";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { memberships, submittedTimesheets } from "@/lib/db/schema";

let realtime: ReturnType<typeof create> | undefined;

function create() {
  const secret = process.env.NEON_REALTIME_SECRET;
  if (!secret) throw new Error("NEON_REALTIME_SECRET is not configured.");
  return createRealtime({
    secret,
    db: "neondb",
    adapter: drizzleAdapter(),
    debugMode: process.env.NODE_ENV === "development",
  });
}

export function getRealtime() {
  return (realtime ??= create());
}

export function submittedTimesheetIdsQuery(
  companyId: string,
  clerkUserId: string,
) {
  return db
    .select({ id: submittedTimesheets.id })
    .from(submittedTimesheets)
    .innerJoin(
      memberships,
      and(
        eq(memberships.companyId, submittedTimesheets.companyId),
        eq(memberships.clerkUserId, clerkUserId),
        eq(memberships.role, "client"),
      ),
    )
    .where(eq(submittedTimesheets.companyId, companyId))
    .orderBy(asc(submittedTimesheets.id));
}

export type SubmittedTimesheetLiveRow = Awaited<
  ReturnType<typeof submittedTimesheetIdsQuery>
>[number];
