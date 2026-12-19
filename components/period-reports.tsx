"use client";

import { useActionState } from "react";
import {
  reviewPeriodReportAction,
  submitPeriodReportAction,
} from "@/app/actions/tracker";
import { ActionFeedback } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { formatCambodiaDateTime } from "@/lib/time-format";
import type { DashboardData } from "@/lib/tracker";

function formatDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600).toString().padStart(2, "0");
  const minutes = Math.floor((total % 3600) / 60).toString().padStart(2, "0");
  const remainder = (total % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

function PeriodReportForm({
  data,
  today,
}: {
  data: DashboardData;
  today: string;
}) {
  const [state, action, pending] = useActionState(
    submitPeriodReportAction,
    initialActionState,
  );
  return (
    <form action={action} className="panel form-panel">
      <h3>Submit a time report</h3>
      <p className="form-hint">
        Your tracked intervals and total hours are attached for client review.
      </p>
      <input name="companyId" type="hidden" value={data.company.id} />
      <label className="form-label" htmlFor="report-period-type">
        Report period
      </label>
      <select
        className="form-select"
        defaultValue="weekly"
        id="report-period-type"
        name="periodType"
      >
        <option value="weekly">Calendar week (Monday–Sunday)</option>
        <option value="monthly">Calendar month</option>
      </select>
      <label className="form-label" htmlFor="report-period-date">
        Pick a date in the period
      </label>
      <input
        className="form-control"
        defaultValue={today}
        id="report-period-date"
        name="periodDate"
        required
        type="date"
      />
      <label className="form-label" htmlFor="period-report-summary">
        Work summary
      </label>
      <textarea
        className="form-textarea"
        id="period-report-summary"
        maxLength={1200}
        minLength={10}
        name="summary"
        placeholder="Summarize what you delivered during this period."
        required
      />
      <Button disabled={pending} type="submit">
        {pending ? "Submitting…" : "Submit for review"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

function ReportCard({
  data,
  report,
}: {
  data: DashboardData;
  report: DashboardData["periodReports"][number];
}) {
  const [state, action, pending] = useActionState(
    reviewPeriodReportAction,
    initialActionState,
  );
  const periodLabel = report.periodType === "weekly" ? "Weekly" : "Monthly";
  const start = new Date(`${report.periodStart}T00:00:00.000Z`);
  const end = new Date(`${report.periodEnd}T00:00:00.000Z`);
  const dateRange = `${start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })} – ${end.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })}`;

  return (
    <article className="period-report-card">
      <div className="panel-head">
        <div>
          <h3>{periodLabel} report · {report.name}</h3>
          <p>{dateRange}</p>
        </div>
        <span className={`status-badge ${report.status}`}>
          {report.status}
        </span>
      </div>
      <div className="period-report-total">
        <span>Total tracked</span>
        <strong>{formatDuration(report.totalSeconds)}</strong>
      </div>
      <p className="period-report-summary">{report.summary}</p>
      <div className="period-report-entries">
        <strong>Time entries</strong>
        {report.entriesSnapshot.length ? (
          report.entriesSnapshot.map((entry) => (
            <div className="period-report-entry" key={entry.entryId}>
              <span>{entry.projectName}</span>
              <time dateTime={entry.startedAt}>
                {formatCambodiaDateTime(entry.startedAt)}
              </time>
              <strong>{formatDuration(entry.durationSeconds)}</strong>
            </div>
          ))
        ) : (
          <p className="form-hint">No tracked intervals in this period.</p>
        )}
      </div>
      {report.reviewNote && (
        <p className="period-report-review-note">
          Client note: {report.reviewNote}
        </p>
      )}
      {data.role === "client" && report.status === "submitted" && (
        <form action={action} className="period-report-review">
          <input name="companyId" type="hidden" value={data.company.id} />
          <input name="reportId" type="hidden" value={report.id} />
          <label className="sr-only" htmlFor={`review-note-${report.id}`}>
            Review note (required when disputing)
          </label>
          <textarea
            className="form-textarea"
            id={`review-note-${report.id}`}
            maxLength={1000}
            name="reviewNote"
            placeholder="Optional approval note, or explain a dispute."
          />
          <div>
            <Button
              disabled={pending}
              name="decision"
              type="submit"
              value="approved"
            >
              Approve
            </Button>
            <Button
              disabled={pending}
              name="decision"
              type="submit"
              value="disputed"
              variant="outline"
            >
              Dispute
            </Button>
          </div>
          <ActionFeedback state={state} />
        </form>
      )}
    </article>
  );
}

export function PeriodReports({
  data,
  today,
}: {
  data: DashboardData;
  today: string;
}) {
  return (
    <div className="content-grid period-reports-layout">
      <div className="content-stack">
        {data.role === "freelancer" && (
          <PeriodReportForm data={data} today={today} />
        )}
        <section className="panel">
          <div className="panel-head">
            <div>
              <h3>{data.role === "client" ? "Reports to review" : "Your submitted reports"}</h3>
              <p>
                {data.role === "client"
                  ? "Review tracked time and approve or dispute each report."
                  : "Calendar-week and calendar-month time summaries."}
              </p>
            </div>
            <span className="status-badge">{data.periodReports.length}</span>
          </div>
          {data.periodReports.length ? (
            <div className="period-report-list">
              {data.periodReports.map((report) => (
                <ReportCard data={data} key={report.id} report={report} />
              ))}
            </div>
          ) : (
            <p className="form-hint">
              {data.role === "client"
                ? "No freelancer reports have been submitted yet."
                : "Submit a weekly or monthly report when you’re ready."}
            </p>
          )}
        </section>
      </div>
      {data.role === "client" && (
        <section className="panel report-validation-help">
          <h3>Validate reported hours</h3>
          <p>
            Each submission includes a saved snapshot of the freelancer’s
            recorded intervals and total tracked time for that calendar period.
          </p>
        </section>
      )}
    </div>
  );
}
