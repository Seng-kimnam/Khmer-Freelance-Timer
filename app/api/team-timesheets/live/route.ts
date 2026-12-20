import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { memberships } from "@/lib/db/schema";
import { getRealtime, submittedTimesheetIdsQuery } from "@/lib/realtime";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId)
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (
    !payload ||
    typeof payload !== "object" ||
    !("companyId" in payload) ||
    typeof payload.companyId !== "string" ||
    !UUID_PATTERN.test(payload.companyId)
  ) {
    return Response.json({ error: "Invalid workspace." }, { status: 400 });
  }
  const companyId = payload.companyId;

  const [membership] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.companyId, companyId),
        eq(memberships.clerkUserId, userId),
        eq(memberships.role, "client"),
      ),
    )
    .limit(1);
  if (!membership)
    return Response.json({ error: "Not found." }, { status: 404 });

  const realtimeUrl = process.env.NEON_REALTIME_URL;
  if (!realtimeUrl)
    return Response.json(
      { error: "Realtime is not configured on the server." },
      { status: 503 },
    );

  const query = submittedTimesheetIdsQuery(companyId, userId);
  const sealedQuery = await getRealtime().seal({ query });
  return Response.json(
    { realtimeUrl, sealedQuery },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
