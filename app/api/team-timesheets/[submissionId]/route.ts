import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { memberships, submittedTimesheets } from "@/lib/db/schema";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ submissionId: string }> },
) {
  const { userId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const { submissionId } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      submissionId,
    )
  ) {
    return new Response("Not found", { status: 404 });
  }
  const [submission] = await db
    .select({
      csvContent: submittedTimesheets.csvContent,
      periodStart: submittedTimesheets.periodStart,
    })
    .from(submittedTimesheets)
    .innerJoin(
      memberships,
      and(
        eq(memberships.companyId, submittedTimesheets.companyId),
        eq(memberships.clerkUserId, userId),
        eq(memberships.role, "client"),
      ),
    )
    .where(eq(submittedTimesheets.id, submissionId))
    .limit(1);

  if (!submission) return new Response("Not found", { status: 404 });

  return new Response(submission.csvContent, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="timesheet-${submission.periodStart}.csv"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}
