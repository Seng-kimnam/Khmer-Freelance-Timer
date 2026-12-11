"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  DollarSign,
  Download,
  FileText,
  ListChecks,
  Plus,
  Users,
  Zap,
} from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import {
  CreateProjectDialog,
  CreateTaskDialog,
  DeleteTaskControl,
  EditProjectDialog,
  EditTaskDialog,
  InviteForm,
  ManualTimeForm,
  ManualTimeSettings,
  ProjectArchiveControl,
  ProjectSymbol,
  ReportForm,
  TaskStatusControl,
  TimerPanel,
} from "@/components/tracker-forms";
import type { DashboardData } from "@/lib/tracker";

export type DashboardView =
  | "overview"
  | "projects"
  | "tasks"
  | "team"
  | "my-time"
  | "reports";

function MetricCard({
  icon,
  label,
  value,
  foot,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  foot: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-card-head">
        <span>{label}</span>
        <span className="metric-icon">{icon}</span>
      </div>
      <div className="metric-value">{value}</div>
      <p className="metric-foot">{foot}</p>
    </article>
  );
}

const moneyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

function EarningsMetric({ data }: { data: DashboardData }) {
  const segmentStartedAt =
    data.currentSession?.status === "active"
      ? data.currentSession.segmentStartedAt
      : null;
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!segmentStartedAt) return;
    const update = () => setNow(Date.now());
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [segmentStartedAt]);

  const liveSeconds =
    segmentStartedAt && now
      ? Math.max(0, (now - new Date(segmentStartedAt).getTime()) / 1000)
      : 0;
  const totalSeconds = data.metrics.allTimeSeconds + liveSeconds;
  const earnings =
    (totalSeconds / 3600) * (Number(data.profile.hourlyRate) || 0);

  return (
    <MetricCard
      icon={<DollarSign size={15} />}
      label="All-time earnings"
      value={moneyFormatter.format(earnings)}
      foot={`${Math.floor(totalSeconds / 60)} tracked minutes`}
    />
  );
}

function Metrics({ data }: { data: DashboardData }) {
  return (
    <div className="metric-grid">
      <MetricCard
        icon={<Clock3 size={15} />}
        label="Tracked today"
        value={`${data.metrics.hoursToday.toFixed(1)}h`}
        foot="Across recorded work intervals"
      />
      <MetricCard
        icon={<CalendarDays size={15} />}
        label="Past 7 days"
        value={`${data.metrics.hoursWeek.toFixed(1)}h`}
        foot="Time connected to real work"
      />
      <MetricCard
        icon={<Zap size={15} />}
        label={data.role === "manager" ? "Working now" : "Timer status"}
        value={
          data.role === "manager"
            ? `${data.metrics.activeWorkers}`
            : data.currentSession?.status === "active"
              ? "On"
              : "Off"
        }
        foot={
          data.role === "manager"
            ? "Teammates with an active timer"
            : data.currentSession?.status === "paused"
              ? "Your timer is paused"
              : "Your personal timer"
        }
      />
      <MetricCard
        icon={<ListChecks size={15} />}
        label="Open tasks"
        value={`${data.metrics.openTasks}`}
        foot={
          data.role === "manager"
            ? "Across active projects"
            : "Assigned or available to you"
        }
      />
      <EarningsMetric data={data} />
    </div>
  );
}

function WeeklyChart({ data }: { data: DashboardData }) {
  const maxHours = Math.max(2, ...data.weeklyHours.map((day) => day.hours));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Time, at a glance</h3>
          <p>Daily recorded time across the past week</p>
        </div>
        <span className="status-badge active">Last 7 days</span>
      </div>
      <div
        className="chart-area"
        role="img"
        aria-label={`Recorded time by day. Total: ${data.metrics.hoursWeek.toFixed(1)} hours.`}
      >
        {data.weeklyHours.map((day) => (
          <div className="chart-column" key={day.date}>
            <div className="chart-bar-track">
              <div
                className={`chart-bar${day.date === new Date().toISOString().slice(0, 10) ? " today" : ""}`}
                style={{
                  height: `${Math.max(day.hours ? 5 : 2, (day.hours / maxHours) * 100)}%`,
                }}
              />
            </div>
            <span className="chart-label">{day.label}</span>
          </div>
        ))}
      </div>
      <div className="chart-legend">
        <span>Recorded hours</span>
        <strong>{data.metrics.hoursWeek.toFixed(1)} hrs</strong>
      </div>
    </section>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty-state">
      <div>
        <strong>{title}</strong>
        {detail}
      </div>
    </div>
  );
}

function ExcelExportButton({
  fileName,
  sheetName,
  rows,
}: {
  fileName: string;
  sheetName: string;
  rows: Array<Record<string, string | number | null>>;
}) {
  const exportToExcel = () => {
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    XLSX.writeFile(workbook, fileName);
  };

  return (
    <Button
      disabled={!rows.length}
      onClick={exportToExcel}
      size="sm"
      type="button"
      variant="outline"
    >
      <Download data-icon="inline-start" />
      <span className="text-sm">Export Excel</span>
    </Button>
  );
}

const PAGE_SIZE = 8;

function Pagination({
  page,
  pageCount,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="List pages" className="list-pagination">
      <span>
        Page {page + 1} of {pageCount}
      </span>
      <div>
        <Button
          aria-label="Previous page"
          disabled={page === 0}
          onClick={() => onPageChange(page - 1)}
          size="icon-sm"
          type="button"
          variant="outline"
        >
          <ArrowLeft />
        </Button>
        <Button
          aria-label="Next page"
          disabled={page >= pageCount - 1}
          onClick={() => onPageChange(page + 1)}
          size="icon-sm"
          type="button"
          variant="outline"
        >
          <ArrowRight />
        </Button>
      </div>
    </nav>
  );
}

function TaskList({
  data,
  compact = false,
}: {
  data: DashboardData;
  compact?: boolean;
}) {
  const [page, setPage] = useState(0);
  const canManage = data.role === "manager" || data.role === "freelancer";
  const pageCount = Math.max(1, Math.ceil(data.tasks.length / PAGE_SIZE));
  useEffect(
    () => setPage((current) => Math.min(current, pageCount - 1)),
    [pageCount],
  );
  const tasks = compact
    ? data.tasks.slice(0, 5)
    : data.tasks.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>{compact ? "Tasks in motion" : "All tasks"}</h3>
          <p>Small steps, clearly owned</p>
        </div>
        <div className="list-panel-actions">
          <span className="status-badge">{data.tasks.length} total</span>
          {!compact && (
            <ExcelExportButton
              fileName="tasks.xlsx"
              sheetName="Tasks"
              rows={data.tasks.map((task) => ({
                Task: task.title,
                Project: task.projectName,
                Status: task.status,
                Assignee: task.assigneeName,
                "Due date": task.dueDate,
              }))}
            />
          )}
          {!compact && canManage && <CreateTaskDialog data={data} />}
        </div>
      </div>
      {tasks.length ? (
        <div className="task-list">
          {tasks.map((task) => (
            <div className="task-row" key={task.id}>
              <span
                className={`task-state ${task.status}`}
                aria-hidden="true"
              />
              <div className="task-row-main">
                <strong>{task.title}</strong>
                <span>
                  {task.projectName}
                  {data.role === "manager" && task.assigneeName
                    ? ` · ${task.assigneeName}`
                    : ""}
                  {task.dueDate ? ` · Due ${task.dueDate}` : ""}
                </span>
              </div>
              <div className="task-row-actions">
                <TaskStatusControl data={data} task={task} />
                {!compact && canManage && (
                  <>
                    <EditTaskDialog data={data} task={task} />
                    <DeleteTaskControl data={data} task={task} />
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No tasks here yet"
          detail="Create a task to give the work a clear next step."
        />
      )}
      {!compact && (
        <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
      )}
    </section>
  );
}

function ProjectCards({ data }: { data: DashboardData }) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(data.projects.length / PAGE_SIZE));
  const projects = data.projects.slice(
    page * PAGE_SIZE,
    (page + 1) * PAGE_SIZE,
  );
  const canManage = data.role === "manager" || data.role === "freelancer";
  useEffect(
    () => setPage((current) => Math.min(current, pageCount - 1)),
    [pageCount],
  );

  if (!data.projects.length)
    return (
      <EmptyState
        title="Your project space is open"
        detail="When a project is created, it will show up here."
      />
    );
  return (
    <div className="projects-grid">
      {projects.map((project) => {
        const progress = project.taskCount
          ? Math.round((project.completedCount / project.taskCount) * 100)
          : 0;
        return (
          <article className="project-card" key={project.id}>
            <div className="project-card-top">
              <ProjectSymbol />
              <div className="project-card-actions">
                <span
                  className={`status-badge${project.status === "active" ? " active" : ""}`}
                >
                  {project.status}
                </span>
                {canManage && (
                  <>
                    <EditProjectDialog data={data} project={project} />
                    <ProjectArchiveControl data={data} project={project} />
                  </>
                )}
              </div>
            </div>
            <h3>{project.name}</h3>
            <p>
              {project.description ||
                "A shared space for the next part of the work."}
            </p>
            <div className="project-progress-meta">
              <span>Task progress</span>
              <span>
                {project.completedCount}/{project.taskCount}
              </span>
            </div>
            <div
              className="project-progress-track"
              role="progressbar"
              aria-label={`${project.name} task progress`}
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="project-progress-fill"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="project-meta">
              <span>
                <ListChecks size={13} />
                {project.taskCount} tasks
              </span>
              <span>
                <Users size={13} />
                {project.peopleCount} people
              </span>
            </div>
          </article>
        );
      })}
      <div className="projects-pagination">
        <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
      </div>
    </div>
  );
}

function TeamPanel({ data }: { data: DashboardData }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Your team</h3>
          <p>Current workspace members</p>
        </div>
        <span className="status-badge">{data.team.length} people</span>
      </div>
      {data.team.length ? (
        <div className="team-list">
          {data.team.map((member) => (
            <div className="team-row" key={member.id}>
              <span className="team-avatar">
                {member.name
                  .split(/\s+/)
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </span>
              <div className="team-info">
                <strong>
                  {member.name}
                  {member.id === data.profile.id ? " (you)" : ""}
                </strong>
                <span>
                  {member.email} · {member.role}
                </span>
              </div>
              <span className={`team-status${member.active ? " online" : ""}`}>
                {member.active ? "Working" : "Away"}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No teammates yet"
          detail="Invite someone to start collaborating."
        />
      )}
    </section>
  );
}

function ReportsList({ data }: { data: DashboardData }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Recent work reports</h3>
          <p>
            {data.role === "manager"
              ? "The latest notes from your team"
              : "Your recent daily notes"}
          </p>
        </div>
        <FileText size={16} color="var(--accent)" />
      </div>
      {data.reports.length ? (
        <div className="report-list">
          {data.reports.map((report) => (
            <article className="report-row" key={report.id}>
              <div className="report-row-head">
                <strong>{report.name}</strong>
                <time dateTime={report.date}>
                  {new Date(`${report.date}T00:00:00`).toLocaleDateString(
                    "en-US",
                    { month: "short", day: "numeric" },
                  )}
                </time>
              </div>
              <p>{report.summary}</p>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title="Nothing shared yet"
          detail="Daily reports will appear here when your team submits them."
        />
      )}
    </section>
  );
}

function TimeHistory({ data }: { data: DashboardData }) {
  const now = Date.now();
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Recent time</h3>
          <p>
            {data.role === "manager"
              ? "Team activity over the past week"
              : "Your recorded work intervals"}
          </p>
        </div>
        <Clock3 size={16} color="var(--accent)" />
      </div>
      {data.timeEntries.length ? (
        <div className="report-list">
          {data.timeEntries.map((entry) => {
            const duration = Math.max(
              0,
              (entry.endedAt ? new Date(entry.endedAt).getTime() : now) -
                new Date(entry.startedAt).getTime(),
            );
            const hours = (duration / 3_600_000).toFixed(1);
            return (
              <article className="report-row" key={entry.id}>
                <div className="report-row-head">
                  <strong>
                    {entry.name} · {entry.projectName}
                    {entry.source === "manual" ? " · manual" : ""}
                  </strong>
                  <span>{hours} hrs</span>
                </div>
                <p>
                  {new Date(entry.startedAt).toLocaleString("en-US", {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                  {entry.endedAt
                    ? ` — ${new Date(entry.endedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
                    : " — In progress"}
                </p>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No time recorded yet"
          detail="Start your timer when you begin work on a project."
        />
      )}
    </section>
  );
}

export function DashboardPanels({
  data,
  view,
  onViewChange,
}: {
  data: DashboardData;
  view: DashboardView;
  onViewChange: (view: DashboardView) => void;
}) {
  if (view === "projects")
    return (
      <>
        <div className="section-intro">
          <div>
            <h2>Projects that move work forward.</h2>
            <p>
              {data.role === "freelancer"
                ? "A focused home for your independent work."
                : "Shared context for the work your team is doing."}
            </p>
          </div>
        </div>
        <section className="panel project-list-panel">
          <div className="panel-head">
            <div>
              <h3>Projects</h3>
              <p>{data.projects.length} in this workspace</p>
            </div>
            <div className="list-panel-actions">
              <ExcelExportButton
                fileName="projects.xlsx"
                sheetName="Projects"
                rows={data.projects.map((project) => ({
                  Project: project.name,
                  Description: project.description,
                  Status: project.status,
                  Tasks: project.taskCount,
                  "Completed tasks": project.completedCount,
                  People: project.peopleCount,
                }))}
              />
              {(data.role === "manager" || data.role === "freelancer") && (
                <CreateProjectDialog data={data} />
              )}
            </div>
          </div>
          <ProjectCards data={data} />
        </section>
      </>
    );

  if (view === "tasks")
    return (
      <>
        <div className="section-intro">
          <div>
            <h2>Make progress visible.</h2>
            <p>Update task status as work moves along.</p>
          </div>
        </div>
        <div className="section-spacer">
          <TaskList data={data} />
        </div>
      </>
    );

  if (view === "team")
    return (
      <>
        <div className="section-intro">
          <div>
            <h2>Good work is a team effort.</h2>
            <p>People and activity in {data.company.name}.</p>
          </div>
        </div>
        <div className="content-grid">
          <TeamPanel data={data} />
          <div className="content-stack">
            <InviteForm data={data} />
            <ManualTimeSettings data={data} />
            <ReportsList data={data} />
          </div>
        </div>
      </>
    );

  if (view === "my-time")
    return (
      <>
        <div className="section-intro">
          <div>
            <h2>Make time for focused work.</h2>
            <p>
              Your timer is linked to a project and saved in durable intervals.
            </p>
          </div>
        </div>
        <div className="content-grid">
          <div className="content-stack">
            <TimerPanel data={data} />
            {data.company.manualTimeEnabled && <ManualTimeForm data={data} />}
          </div>
          <TimeHistory data={data} />
        </div>
      </>
    );

  if (view === "reports")
    return (
      <>
        <div className="section-intro">
          <div>
            <h2>Close the loop on your day.</h2>
            <p>Share what moved forward and what the team should know.</p>
          </div>
        </div>
        <div className="content-grid">
          <ReportForm data={data} />
          <ReportsList data={data} />
        </div>
      </>
    );

  return (
    <>
      <div className="welcome-row">
        <div>
          <h2>Good work, {data.profile.name.split(" ")[0]}.</h2>
          <p>
            {data.role === "manager"
              ? "Here’s the rhythm of your team today."
              : "Here’s your workday, all in one place."}
          </p>
        </div>
        <span className="role-pill">
          <Check size={13} />
          {data.role === "manager"
            ? "Business owner"
            : data.role === "freelancer"
              ? "Freelancer"
              : "Employee"}
        </span>
      </div>
      <Metrics data={data} />
      <div className="content-grid">
        <div className="content-stack">
          <WeeklyChart data={data} />
          <TaskList data={data} compact />
          {data.role !== "employee" && <ReportsList data={data} />}
        </div>
        <div className="content-stack">
          <TimerPanel data={data} />
          {data.role === "manager" ? (
            <TeamPanel data={data} />
          ) : (
            <TimeHistory data={data} />
          )}
          {data.role === "manager" && (
            <div className="panel quick-link-panel">
              <h3>Keep the team moving</h3>
              <p>Create a focused project or bring the next teammate in.</p>
              <div className="quick-link-actions">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onViewChange("projects")}
                >
                  Add a project <ArrowRight data-icon="inline-end" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onViewChange("team")}
                >
                  Open team <ArrowRight data-icon="inline-end" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
