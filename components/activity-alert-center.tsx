"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";
import { formatCambodiaDateTime } from "@/lib/time-format";

type ActivityAlert = {
  id: string;
  actorName: string;
  projectName: string;
  event: "started" | "stopped";
  eventAt: string;
};

export function ActivityAlertCenter({
  companyId,
  initialAlerts,
}: {
  companyId: string;
  initialAlerts: ActivityAlert[];
}) {
  const [alerts, setAlerts] = useState(initialAlerts);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/time-alerts?companyId=${encodeURIComponent(companyId)}`,
        { cache: "no-store" },
      );
      const result = (await response.json()) as {
        alerts?: ActivityAlert[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Could not load client alerts.");
      }
      if (!Array.isArray(result.alerts)) {
        throw new Error("The client alerts response was invalid.");
      }
      setAlerts(result.alerts);
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not load client alerts.",
      );
    }
  }, [companyId]);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  async function markRead(alertId: string) {
    try {
      const response = await fetch("/api/time-alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId, companyId }),
      });
      if (!response.ok) throw new Error("Could not mark this alert as read.");
      setAlerts((current) => current.filter((alert) => alert.id !== alertId));
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not mark this alert as read.",
      );
    }
  }

  return (
    <div className="activity-alert-center">
      <button
        aria-expanded={open}
        aria-label={`Client activity alerts, ${alerts.length} unread`}
        className="activity-alert-trigger"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <Bell size={16} />
        {alerts.length > 0 && <span>{alerts.length}</span>}
      </button>
      {open && (
        <section aria-label="Client activity alerts" className="activity-alert-menu">
          <div className="panel-head">
            <div>
              <h3>Freelancer activity</h3>
              <p>Timer start and stop alerts</p>
            </div>
            <Bell size={16} color="var(--accent)" />
          </div>
          {error && <p className="form-message error">{error}</p>}
          {alerts.length ? (
            <div className="activity-alert-list">
              {alerts.map((alert) => (
                <article className="activity-alert-row" key={alert.id}>
                  <div>
                    <strong>
                      {alert.actorName} {alert.event} a timer
                    </strong>
                    <p>{alert.projectName}</p>
                    <time dateTime={alert.eventAt}>
                      {formatCambodiaDateTime(alert.eventAt)}
                    </time>
                  </div>
                  <button
                    aria-label="Mark alert as read"
                    onClick={() => void markRead(alert.id)}
                    type="button"
                  >
                    <Check size={14} />
                  </button>
                </article>
              ))}
            </div>
          ) : !error ? (
            <p className="form-hint">No unread activity alerts.</p>
          ) : null}
        </section>
      )}
    </div>
  );
}
