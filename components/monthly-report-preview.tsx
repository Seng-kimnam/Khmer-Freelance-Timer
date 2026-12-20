"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createMonthlyTimesheetCsv,
  getMonthlyTimesheetCanonicalData,
} from "@/lib/monthly-timesheet";
import type { DashboardData } from "@/lib/tracker";

const REPORT_TIME_ZONE = "Asia/Phnom_Penh";

type ReportEntry = DashboardData["monthlyReportEntries"][number];

function formatHours(seconds: number) {
  return (seconds / 3600).toFixed(2);
}

function formatMoney(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatTime(value: Date) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: REPORT_TIME_ZONE,
  }).format(value);
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: REPORT_TIME_ZONE,
  }).format(value);
}

function getDateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: REPORT_TIME_ZONE,
  }).format(value);
}

function entryTimeRange(
  entry: ReportEntry,
  monthStart: number,
  monthEnd: number,
  now: number,
) {
  const start = Math.max(new Date(entry.startedAt).getTime(), monthStart);
  const end = Math.min(
    entry.endedAt ? new Date(entry.endedAt).getTime() : now,
    entry.autoStopAt ? new Date(entry.autoStopAt).getTime() : now,
    monthEnd,
    now,
  );
  return {
    start: new Date(start),
    end: new Date(Math.max(start, end)),
    durationSeconds: Math.floor(Math.max(0, end - start) / 1000),
  };
}

export function MonthlyReportPreview({
  data,
  today,
}: {
  data: DashboardData;
  today: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const now = generatedAt?.getTime() ?? Date.now();
  const date = new Date(`${today}T00:00:00.000Z`);
  const monthStart = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
  );
  const monthEnd = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
  );
  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(monthStart);
  const rate = Number(data.profile.hourlyRate);
  const entries = data.monthlyReportEntries.map((entry) => {
    return {
      ...entry,
      ...entryTimeRange(entry, monthStart.getTime(), monthEnd.getTime(), now),
    };
  });
  const totalSeconds = entries.reduce(
    (total, entry) => total + entry.durationSeconds,
    0,
  );
  const manualSeconds = entries.reduce(
    (total, entry) =>
      total + (entry.source === "manual" ? entry.durationSeconds : 0),
    0,
  );
  const daysWorked = new Set(
    entries
      .filter((entry) => entry.durationSeconds > 0)
      .map((entry) => getDateKey(entry.start)),
  ).size;
  const projects = Array.from(
    entries.reduce((totals, entry) => {
      const current = totals.get(entry.projectId) ?? {
        projectName: entry.projectName,
        hours: 0,
        manualHours: 0,
      };
      current.hours += entry.durationSeconds;
      if (entry.source === "manual")
        current.manualHours += entry.durationSeconds;
      totals.set(entry.projectId, current);
      return totals;
    }, new Map<string, { projectName: string; hours: number; manualHours: number }>()),
  );
  const formattedGeneratedAt = generatedAt
    ? new Intl.DateTimeFormat("en-US", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: REPORT_TIME_ZONE,
      }).format(generatedAt)
    : "";

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      if (!globalThis.crypto?.subtle)
        throw new Error("Secure CSV export is unavailable in this browser.");
      const reportGeneratedAt = generatedAt ?? new Date();
      const reportData = {
        version: 1 as const,
        companyId: data.company.id,
        freelancerId: data.profile.id,
        freelancerName: data.profile.name,
        periodStart: monthStart.toISOString().slice(0, 10),
        periodEnd: new Date(monthEnd.getTime() - 1)
          .toISOString()
          .slice(0, 10),
        hourlyRate: rate.toFixed(2),
        generatedAt: reportGeneratedAt.toISOString(),
        entries: entries.map((entry) => ({
          entryId: entry.id,
          projectId: entry.projectId,
          projectName: entry.projectName,
          startedAt: entry.startedAt,
          endedAt: entry.endedAt,
          source: entry.source === "manual" ? "manual" as const : "timer" as const,
          durationSeconds: entry.durationSeconds,
        })),
      };
      const canonical = getMonthlyTimesheetCanonicalData(reportData);
      const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(canonical),
      );
      const checksum = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      const csv = createMonthlyTimesheetCsv(reportData, checksum);
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `timesheet-${reportData.periodStart.slice(0, 7)}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : "The CSV could not be exported.",
      );
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <Button
        onClick={() => {
          setGeneratedAt(new Date());
          setOpen(true);
        }}
        type="button"
        variant="outline"
      >
        <Download data-icon="inline-start" />
        Download monthly report
      </Button>
      <dialog
        aria-labelledby={titleId}
        className="monthly-report-dialog"
        onCancel={() => setOpen(false)}
        onClose={() => setOpen(false)}
        ref={dialogRef}
      >
        <div className="monthly-report-modal-head">
          <div>
            <h2 id={titleId}>Monthly report preview</h2>
            <p>Review your timesheet before saving it as a PDF.</p>
          </div>
          <div className="monthly-report-actions">
            <Button
              disabled={exporting}
              onClick={exportCsv}
              type="button"
              variant="outline"
            >
              <Download data-icon="inline-start" />
              {exporting ? "Exporting…" : "Export month CSV"}
            </Button>
            <Button onClick={() => window.print()} type="button">
              <Download data-icon="inline-start" />
              Save as PDF
            </Button>
            <Button
              aria-label="Close report preview"
              onClick={() => setOpen(false)}
              size="icon"
              type="button"
              variant="outline"
            >
              <X />
            </Button>
          </div>
        </div>
        <p className="monthly-report-print-hint">
          In the print dialog, choose “Save as PDF” to download the report.
        </p>
        {exportError && (
          <p className="monthly-report-export-error" role="alert">
            {exportError}
          </p>
        )}
        <article className="monthly-report-paper">
          <header className="monthly-report-header">
            <div>
              <p className="monthly-report-brand">
                The Freelancer Time Tracker · Monthly timesheet
              </p>
              <h2>Freelancer: {data.profile.name}</h2>
            </div>
            <div className="monthly-report-period">
              <strong>{monthLabel}</strong>
              <span>Generated {formattedGeneratedAt}</span>
            </div>
          </header>
          <div className="monthly-report-metrics">
            <div>
              <span>Total hours</span>
              <strong>{formatHours(totalSeconds)}</strong>
            </div>
            <div>
              <span>Manual hours</span>
              <strong>{formatHours(manualSeconds)}</strong>
            </div>
            <div>
              <span>Days worked</span>
              <strong>{daysWorked}</strong>
            </div>
            <div>
              <span>Amount</span>
              <strong>
                {rate > 0 ? formatMoney((totalSeconds / 3600) * rate) : "—"}
              </strong>
            </div>
          </div>
          <section className="monthly-report-section">
            <h2>By project</h2>
            <div className="monthly-report-table-wrap">
              <table className="monthly-report-table">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Client</th>
                    <th>Hours</th>
                    <th>Manual</th>
                    <th>Rate</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.length ? (
                    projects.map(([projectId, totals]) => (
                      <tr key={projectId}>
                        <td>{totals.projectName}</td>
                        <td>—</td>
                        <td>{formatHours(totals.hours)}</td>
                        <td>
                          {totals.manualHours
                            ? formatHours(totals.manualHours)
                            : "—"}
                        </td>
                        <td>{rate > 0 ? formatMoney(rate) : "—"}</td>
                        <td>
                          {rate > 0
                            ? formatMoney((totals.hours / 3600) * rate)
                            : "—"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6}>No tracked time this month.</td>
                    </tr>
                  )}
                  <tr className="monthly-report-total">
                    <th>Total</th>
                    <td />
                    <th>{formatHours(totalSeconds)}</th>
                    <th>{manualSeconds ? formatHours(manualSeconds) : "—"}</th>
                    <td />
                    <th>
                      {rate > 0
                        ? formatMoney((totalSeconds / 3600) * rate)
                        : "—"}
                    </th>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className="monthly-report-section">
            <h2>Day by day</h2>
            <div className="monthly-report-table-wrap">
              <table className="monthly-report-table monthly-report-daily-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Project</th>
                    <th>From</th>
                    <th>To</th>
                    <th>Hours</th>
                    <th>Memo</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.length ? (
                    entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{formatDate(entry.start)}</td>
                        <td>{entry.projectName}</td>
                        <td>{formatTime(entry.start)}</td>
                        <td>{formatTime(entry.end)}</td>
                        <td>{formatHours(entry.durationSeconds)}</td>
                        <td>—</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6}>No tracked time this month.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </article>
      </dialog>
    </>
  );
}
