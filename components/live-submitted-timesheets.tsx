"use client";

import { useCallback, useEffect, useState } from "react";
import { createRealtimeClient } from "@neon/realtime/client";
import type { SealedLiveQuery } from "@neon/realtime/client";
import { drizzleParsers } from "@neon/realtime-drizzle/client";
import { RealtimeProvider, useLiveQuery } from "@neon/realtime-react";
import { useRouter } from "next/navigation";
import type { SubmittedTimesheetLiveRow } from "@/lib/realtime";

type LiveSetup = {
  realtimeUrl: string;
  sealedQuery: SealedLiveQuery<SubmittedTimesheetLiveRow>;
};

async function fetchLiveSetup(companyId: string): Promise<LiveSetup> {
  const response = await fetch("/api/team-timesheets/live", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ companyId }),
  });
  const payload = (await response.json().catch(() => null)) as
    | (LiveSetup & { error?: string })
    | null;
  if (!response.ok)
    throw new Error(payload?.error ?? "Could not connect live updates.");
  if (!payload?.realtimeUrl || !payload.sealedQuery)
    throw new Error("The live update service returned an invalid response.");
  return payload;
}

function LiveSubscription({
  companyId,
  initialData,
  realtimeUrl,
  sealedQuery,
}: LiveSetup & {
  companyId: string;
  initialData: readonly SubmittedTimesheetLiveRow[];
}) {
  const [client] = useState(() =>
    createRealtimeClient({
      url: realtimeUrl,
      parsers: { ...drizzleParsers },
    }),
  );
  return (
    <RealtimeProvider client={client}>
      <LiveSubscriptionStatus
        companyId={companyId}
        initialData={initialData}
        sealedQuery={sealedQuery}
      />
    </RealtimeProvider>
  );
}

function LiveSubscriptionStatus({
  companyId,
  initialData,
  sealedQuery,
}: {
  companyId: string;
  initialData: readonly SubmittedTimesheetLiveRow[];
  sealedQuery: SealedLiveQuery<SubmittedTimesheetLiveRow>;
}) {
  const router = useRouter();
  const refreshQuery = useCallback(
    async () => (await fetchLiveSetup(companyId)).sealedQuery,
    [companyId],
  );
  const { status, error, utils } = useLiveQuery(sealedQuery, {
    refreshQuery,
    initialData,
  });

  useEffect(
    () =>
      utils.onUpdate((update) => {
        if (update.type === "changes") router.refresh();
      }),
    [router, utils],
  );

  if (status === "error") {
    return (
      <span
        className="timesheet-live-status error"
        role="alert"
        title={error instanceof Error ? error.message : "Connection failed"}
      >
        Live updates unavailable
      </span>
    );
  }
  if (status === "connecting" || status === "stale") {
    return (
      <span className="timesheet-live-status reconnecting" role="status">
        {status === "connecting" ? "Connecting…" : "Reconnecting…"}
      </span>
    );
  }
  if (status === "live")
    return (
      <span className="timesheet-live-status" role="status">
        Live updates on
      </span>
    );
  return (
    <span className="timesheet-live-status error" role="alert">
      Live updates unavailable
    </span>
  );
}

export function LiveSubmittedTimesheets({
  companyId,
  initialIds,
}: {
  companyId: string;
  initialIds: string[];
}) {
  const [setup, setSetup] = useState<LiveSetup | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchLiveSetup(companyId)
      .then((result) => {
        if (active) setSetup(result);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not connect live updates.",
          );
      });
    return () => {
      active = false;
    };
  }, [companyId]);

  if (error) {
    return (
      <span className="timesheet-live-status error" role="alert" title={error}>
        Live updates unavailable
      </span>
    );
  }
  if (!setup) {
    return (
      <span className="timesheet-live-status connecting" role="status">
        Connecting live updates…
      </span>
    );
  }
  return (
    <LiveSubscription
      companyId={companyId}
      initialData={initialIds.map((id) => ({ id }))}
      {...setup}
    />
  );
}
