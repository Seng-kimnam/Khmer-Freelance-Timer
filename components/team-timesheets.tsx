"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { ArrowLeft, ArrowRight, Download, FileUp, X } from "lucide-react";
import {
  importMonthlyTimesheetAction,
  removeImportedTimesheetAction,
} from "@/app/actions/tracker";
import { ActionFeedback } from "@/components/action-feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import { LiveSubmittedTimesheets } from "@/components/live-submitted-timesheets";
import { PeriodReports } from "@/components/period-reports";
import { initialActionState } from "@/lib/action-state";
import type { DashboardData } from "@/lib/tracker";
import type { MonthlyTimesheetData } from "@/lib/monthly-timesheet";

type ImportedTimesheet = DashboardData["importedTimesheets"][number];
type Freelancer = DashboardData["team"][number];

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

function parseTimesheetFile(file: File) {
  if (!file.name.toLowerCase().endsWith(".csv"))
    throw new Error("Choose a monthly timesheet CSV file.");
  if (file.size > 800_000)
    throw new Error("The timesheet CSV must be smaller than 800 KB.");
}

function monthLabel(month: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00.000Z`));
}

function reportTotals(reportData: MonthlyTimesheetData) {
  return reportData.entries.reduce(
    (totals, entry) => {
      totals.totalSeconds += entry.durationSeconds;
      if (entry.source === "manual")
        totals.manualSeconds += entry.durationSeconds;
      return totals;
    },
    { totalSeconds: 0, manualSeconds: 0 },
  );
}

function RemoveImportedTimesheetButton({
  companyId,
  timesheetId,
}: {
  companyId: string;
  timesheetId: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    removeImportedTimesheetAction,
    initialActionState,
  );

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [router, state]);

  return (
    <form action={action} className="team-timesheet-remove">
      <input name="companyId" type="hidden" value={companyId} />
      <input name="timesheetId" type="hidden" value={timesheetId} />
      <Button
        disabled={pending}
        size="sm"
        type="submit"
        variant="outline"
      >
        {pending ? "Removing…" : "Remove"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

export function TeamTimesheets({
  data,
  today,
}: {
  data: DashboardData;
  today: string;
}) {
  const router = useRouter();
  const freelancers = data.team.filter((member) => member.role === "freelancer");
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [fileError, setFileError] = useState<string | null>(null);
  const importFormRef = useRef<HTMLFormElement>(null);
  const timesheetDataRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedFreelancerId, setSelectedFreelancerId] = useState<string | null>(
    null,
  );
  const [importState, importAction, importPending] = useActionState(
    importMonthlyTimesheetAction,
    initialActionState,
  );
  const importedTimesheets = data.importedTimesheets.filter(
    (timesheet) => timesheet.periodStart.slice(0, 7) === month,
  );
  const submittedTimesheets = data.submittedTimesheets.filter(
    (timesheet) => timesheet.periodStart.slice(0, 7) === month,
  );
  const selectedFreelancer = freelancers.find(
    (member) => member.id === selectedFreelancerId,
  );
  const selectedTimesheet = importedTimesheets.find(
    (timesheet) => timesheet.freelancerId === selectedFreelancerId,
  );
  const monthlyReports = data.periodReports.filter(
    (report) =>
      report.periodType === "monthly" &&
      report.periodStart.slice(0, 7) === month,
  );
  const totalSeconds = importedTimesheets.reduce(
    (total, timesheet) =>
      total + reportTotals(timesheet.reportData).totalSeconds,
    0,
  );
  const manualSeconds = importedTimesheets.reduce(
    (total, timesheet) =>
      total + reportTotals(timesheet.reportData).manualSeconds,
    0,
  );
  const totalToPay = importedTimesheets.reduce((total, timesheet) => {
    const seconds = reportTotals(timesheet.reportData).totalSeconds;
    return total + (seconds / 3600) * Number(timesheet.reportData.hourlyRate);
  }, 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedFreelancerId && !dialog.open) dialog.showModal();
    if (!selectedFreelancerId && dialog.open) dialog.close();
  }, [selectedFreelancerId]);

  useEffect(() => {
    if (importState.ok) router.refresh();
  }, [importState, router]);

  async function importFile(file?: File) {
    if (!file) return;
    setFileError(null);
    try {
      parseTimesheetFile(file);
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: "array",
        cellDates: false,
        raw: true,
      });
      const sheetName = workbook.SheetNames[0];
      const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
      if (!sheet) throw new Error("The CSV file does not contain a timesheet.");
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
        raw: true,
      });
      const header = rows[0];
      const values = rows[1];
      if (
        !header ||
        header[0] !== "format" ||
        header[1] !== "payload" ||
        header[2] !== "sha256" ||
        !values ||
        values[0] !== "khmer-freelance-timesheet-v1" ||
        typeof values[1] !== "string" ||
        typeof values[2] !== "string"
      ) {
        throw new Error("This CSV is not a supported monthly timesheet.");
      }
      const reportData: unknown = JSON.parse(values[1]);
      if (!reportData || typeof reportData !== "object")
        throw new Error("The timesheet data is invalid.");
      const hiddenInput = timesheetDataRef.current;
      const form = importFormRef.current;
      if (!hiddenInput || !form)
        throw new Error("The import form is not ready. Please try again.");
      hiddenInput.value = JSON.stringify({
        reportData,
        checksum: values[2],
      });
      form.requestSubmit();
    } catch (error) {
      setFileError(
        error instanceof Error
          ? error.message
          : "The timesheet could not be imported.",
      );
    }
  }

  function exportMonthCsv() {
    const rows = freelancers.map((freelancer) => {
      const timesheet = importedTimesheets.find(
        (item) => item.freelancerId === freelancer.id,
      );
      const savedReport = monthlyReports.find(
        (report) => report.clerkUserId === freelancer.id,
      );
      const totals = timesheet
        ? reportTotals(timesheet.reportData)
        : {
            totalSeconds: savedReport?.totalSeconds ?? 0,
            manualSeconds: 0,
          };
      const rate = timesheet
        ? Number(timesheet.reportData.hourlyRate)
        : Number(freelancer.hourlyRate);
      return {
        Freelancer: freelancer.name,
        Contracts: freelancer.assignedProjects
          .map((project) => project.name)
          .join(", "),
        Hours: formatHours(totals.totalSeconds),
        Manual: formatHours(totals.manualSeconds),
        Rate: rate > 0 ? formatMoney(rate) : "—",
        Amount:
          rate > 0
            ? formatMoney((totals.totalSeconds / 3600) * rate)
            : "—",
        Check: timesheet
          ? timesheet.checksumVerified
            ? "Verified"
            : "Edited"
          : savedReport
            ? "Submitted"
            : "No report",
      };
    });
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Team timesheets");
    XLSX.writeFile(workbook, `team-timesheets-${month}.csv`, {
      bookType: "csv",
    });
  }

  return (
    <>
      <section className="team-timesheets-page">
        <div className="team-timesheets-toolbar">
          <div>
            <h2>Team timesheets</h2>
            <p>Review each freelancer’s monthly report separately.</p>
          </div>
          <div className="team-timesheets-month">
            <Button
              aria-label="Previous month"
              onClick={() => {
                const previous = new Date(`${month}-01T00:00:00.000Z`);
                previous.setUTCMonth(previous.getUTCMonth() - 1);
                setMonth(previous.toISOString().slice(0, 7));
              }}
              size="icon"
              type="button"
              variant="outline"
            >
              <ArrowLeft />
            </Button>
            <strong>{monthLabel(month)}</strong>
            <Button
              aria-label="Next month"
              disabled={month >= currentMonth}
              onClick={() => {
                const next = new Date(`${month}-01T00:00:00.000Z`);
                next.setUTCMonth(next.getUTCMonth() + 1);
                setMonth(next.toISOString().slice(0, 7));
              }}
              size="icon"
              type="button"
              variant="outline"
            >
              <ArrowRight />
            </Button>
            <Button
              disabled={!freelancers.length}
              onClick={exportMonthCsv}
              type="button"
              variant="outline"
            >
              <Download data-icon="inline-start" />
              Export month CSV
            </Button>
          </div>
        </div>

        <section className="submitted-timesheets">
          <div className="panel-head">
            <div>
              <h3>Freelancer submissions</h3>
              <p>Download a submitted CSV, then drop it into the importer.</p>
            </div>
            <LiveSubmittedTimesheets
              companyId={data.company.id}
              initialIds={data.submittedTimesheets.map(
                (submission) => submission.id,
              )}
            />
          </div>
          {submittedTimesheets.length ? (
            <div className="report-list">
              {submittedTimesheets.map((submission) => (
                <article className="report-row" key={submission.id}>
                  <div className="report-row-head">
                    <strong>{submission.freelancerName}</strong>
                    <a
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                      download
                      href={`/api/team-timesheets/${encodeURIComponent(submission.id)}`}
                    >
                      <Download data-icon="inline-start" />
                      Download CSV
                    </a>
                  </div>
                  <p>
                    {monthLabel(submission.periodStart.slice(0, 7))} · submitted{" "}
                    {new Date(submission.submittedAt).toLocaleDateString()} ·{" "}
                    {submission.checksumVerified ? "checksum verified" : "edited"}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <p className="team-timesheets-empty">
              No freelancer CSV submissions for this month yet.
            </p>
          )}
        </section>

        <form
          action={importAction}
          className="hidden"
          ref={importFormRef}
        >
          <input name="companyId" type="hidden" value={data.company.id} />
          <input name="timesheetData" ref={timesheetDataRef} type="hidden" />
        </form>
        <label
          className={`team-timesheets-dropzone${importPending ? " pending" : ""}`}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void importFile(event.dataTransfer.files[0]);
          }}
        >
          <input
            accept=".csv,text/csv"
            aria-label="Import monthly timesheet CSV"
            disabled={importPending}
            onChange={(event) => {
              void importFile(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
            type="file"
          />
          <FileUp size={21} />
          <strong>{importPending ? "Importing timesheet…" : "Import timesheets"}</strong>
          <span>Drop a freelancer’s CSV here, or click to choose a file.</span>
        </label>
        {fileError && (
          <p className="team-timesheets-error" role="alert">
            {fileError}
          </p>
        )}
        <ActionFeedback state={importState} />

        <div className="team-timesheets-metrics">
          <article>
            <span>Freelancers</span>
            <strong>{freelancers.length}</strong>
          </article>
          <article>
            <span>Total hours</span>
            <strong>{formatHours(totalSeconds)}</strong>
          </article>
          <article>
            <span>Manual hours</span>
            <strong>{formatHours(manualSeconds)}</strong>
          </article>
          <article>
            <span>Total to pay</span>
            <strong>{formatMoney(totalToPay)}</strong>
          </article>
        </div>

        <div className="team-timesheets-table-wrap">
          <table className="team-timesheets-table">
            <thead>
              <tr>
                <th>Freelancer</th>
                <th>Contracts</th>
                <th>Hours</th>
                <th>Manual</th>
                <th>Your rate</th>
                <th>Amount</th>
                <th>Check</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {freelancers.length ? (
                freelancers.map((freelancer) => {
                  const timesheet = importedTimesheets.find(
                    (item) => item.freelancerId === freelancer.id,
                  );
                  const savedReport = monthlyReports.find(
                    (report) => report.clerkUserId === freelancer.id,
                  );
                  const totals = timesheet
                    ? reportTotals(timesheet.reportData)
                    : {
                        totalSeconds: savedReport?.totalSeconds ?? 0,
                        manualSeconds: 0,
                      };
                  const rate = timesheet
                    ? Number(timesheet.reportData.hourlyRate)
                    : Number(freelancer.hourlyRate);
                  return (
                    <tr key={freelancer.id}>
                      <td>
                        <strong>{freelancer.name}</strong>
                        <small>
                          {timesheet
                            ? `imported ${new Date(timesheet.importedAt).toLocaleDateString()}`
                            : savedReport
                              ? "submitted report"
                              : "no report imported"}
                        </small>
                      </td>
                      <td>
                        {freelancer.assignedProjects.length
                          ? freelancer.assignedProjects
                              .map((project) => project.name)
                              .join(", ")
                          : "—"}
                      </td>
                      <td>{formatHours(totals.totalSeconds)}</td>
                      <td>
                        {timesheet
                          ? formatHours(totals.manualSeconds)
                          : "—"}
                      </td>
                      <td>{rate > 0 ? formatMoney(rate) : "—"}</td>
                      <td>
                        {rate > 0
                          ? formatMoney((totals.totalSeconds / 3600) * rate)
                          : "—"}
                      </td>
                      <td>
                        <span
                          className={`timesheet-check${timesheet?.checksumVerified ? " verified" : timesheet ? " edited" : ""}`}
                        >
                          {timesheet
                            ? timesheet.checksumVerified
                              ? "Verified"
                              : "Edited"
                            : savedReport
                              ? "Submitted"
                              : "—"}
                        </span>
                      </td>
                      <td>
                        <div className="team-timesheets-row-actions">
                          <Button
                            disabled={!timesheet && !savedReport}
                            onClick={() =>
                              setSelectedFreelancerId(freelancer.id)
                            }
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            View
                          </Button>
                          {timesheet && (
                            <RemoveImportedTimesheetButton
                              companyId={data.company.id}
                              timesheetId={timesheet.id}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8}>No freelancers in this workspace yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="team-timesheets-note">
          “Verified” means the CSV checksum matches the file contents. “Edited”
          means its contents changed after export.
        </p>
      </section>

      <dialog
        aria-labelledby="team-timesheet-detail-title"
        className="team-timesheet-detail-dialog"
        onCancel={() => setSelectedFreelancerId(null)}
        onClose={() => setSelectedFreelancerId(null)}
        ref={dialogRef}
      >
        {selectedFreelancer && (
          <>
            <div className="team-timesheet-detail-head">
              <div>
                <h2 id="team-timesheet-detail-title">
                  {selectedFreelancer.name} · {monthLabel(month)}
                </h2>
                <p>Individual timesheet and submitted reports</p>
              </div>
              <Button
                aria-label="Close timesheet detail"
                onClick={() => setSelectedFreelancerId(null)}
                size="icon"
                type="button"
                variant="outline"
              >
                <X />
              </Button>
            </div>
            {selectedTimesheet ? (
              <div className="team-timesheet-import-detail">
                <div className="team-timesheet-import-summary">
                  <span>
                    {selectedTimesheet.checksumVerified
                      ? "Verified timesheet"
                      : "Edited timesheet"}
                  </span>
                  <strong>
                    {formatHours(
                      reportTotals(selectedTimesheet.reportData).totalSeconds,
                    )}{" "}
                    hours
                  </strong>
                  <span>
                    Rate:{" "}
                    {Number(selectedTimesheet.reportData.hourlyRate) > 0
                      ? formatMoney(
                          Number(selectedTimesheet.reportData.hourlyRate),
                        )
                      : "—"}
                    /hour
                  </span>
                </div>
                <div className="team-timesheets-table-wrap">
                  <table className="team-timesheets-table detail-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Project</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Hours</th>
                        <th>Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTimesheet.reportData.entries.map((entry) => (
                        <tr key={entry.entryId}>
                          <td>
                            {new Date(entry.startedAt).toLocaleDateString()}
                          </td>
                          <td>{entry.projectName}</td>
                          <td>
                            {new Date(entry.startedAt).toLocaleTimeString([], {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </td>
                          <td>
                            {entry.endedAt
                              ? new Date(entry.endedAt).toLocaleTimeString([], {
                                  hour: "numeric",
                                  minute: "2-digit",
                                })
                              : "—"}
                          </td>
                          <td>{formatHours(entry.durationSeconds)}</td>
                          <td>
                            {entry.source === "manual" ? "Manual" : "Timer"}
                          </td>
                        </tr>
                      ))}
                      {!selectedTimesheet.reportData.entries.length && (
                        <tr>
                          <td colSpan={6}>No time entries in this report.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="form-hint">
                No CSV has been imported for this month. The submitted report is
                shown below.
              </p>
            )}
            <PeriodReports
              data={data}
              freelancerId={selectedFreelancer.id}
              periodStart={`${month}-01`}
            />
          </>
        )}
      </dialog>
    </>
  );
}
