"use client";

import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
} from "react";
import {
  Archive,
  Check,
  Clipboard,
  Edit2,
  Pause,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  TimerReset,
  UserMinus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createInviteAction,
  createManualTimeEntryAction,
  createProjectAction,
  removeFreelancerAction,
  setFreelancerWeeklyLimitAction,
  removeTimeEntryAction,
  setHourlyRateAction,
  setManualTimeAction,
  setProjectArchivedAction,
  submitReportAction,
  timerAction,
  updateProjectAction,
} from "@/app/actions/tracker";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { ActionFeedback, useActionToast } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { getAppUrl } from "@/lib/app-url";
import { formatTimerDuration } from "@/lib/time-format";
import type { DashboardData } from "@/lib/tracker";

type ProjectOption = DashboardData["projects"][number];
type TeamOption = DashboardData["team"][number];

function currentUtcWeekKey() {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function formatUsd(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(amount);
}

export function RemoveTimeEntryButton({
  companyId,
  entryId,
  projectName,
}: {
  companyId: string;
  entryId: string;
  projectName: string;
}) {
  const [state, action, pending] = useActionState(
    removeTimeEntryAction,
    initialActionState,
  );
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (state.ok) close();
  }, [close, state.ok]);

  return (
    <>
      <Button
        aria-label={`Delete time entry for ${projectName}`}
        className="delete-entry-trigger"
        onClick={() => setOpen(true)}
        size="icon-sm"
        title="Delete time entry"
        type="button"
        variant="ghost"
      >
        <Trash2 />
      </Button>
      <dialog
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        className="delete-confirm-dialog"
        onCancel={close}
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
        onClose={close}
        ref={dialogRef}
      >
        <span className="delete-confirm-icon" aria-hidden="true">
          <Trash2 size={20} />
        </span>
        <h2 id={titleId}>Delete time entry?</h2>
        <p className="py-4" id={descriptionId}>
          Remove the time entry for <strong>{projectName}</strong>? This cannot
          be undone.
        </p>
        <form action={action} className="delete-confirm-form">
          <input name="companyId" type="hidden" value={companyId} />
          <input name="entryId" type="hidden" value={entryId} />
          <div className="delete-confirm-actions">
            <Button
              autoFocus
              disabled={pending}
              onClick={close}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <Button
              className="delete-confirm-submit"
              disabled={pending}
              type="submit"
            >
              <Trash2 data-icon="inline-start" />
              {pending ? "Deleting…" : "Delete entry"}
            </Button>
          </div>
          <ActionFeedback state={state} />
        </form>
      </dialog>
    </>
  );
}

export function TimerPanel({
  data,
  projectId,
}: {
  data: DashboardData;
  projectId?: string;
}) {
  const autoStopFormRef = useRef<HTMLFormElement>(null);
  const rolloverFormRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [optimisticSession, setOptimisticSession] = useOptimistic(
    data.currentSession,
  );
  const [state, action, pending] = useActionState(
    async (previousState: ActionState, formData: FormData) => {
      const intent = formData.get("intent");
      const sessionId = formData.get("sessionId");
      const currentSession = optimisticSession;

      if (currentSession && sessionId === currentSession.id) {
        if (intent === "pause" && currentSession.status === "active") {
          const elapsedSeconds =
            currentSession.elapsedSeconds +
            (currentSession.segmentStartedAt
              ? Math.max(
                  0,
                  (Date.now() -
                    new Date(currentSession.segmentStartedAt).getTime()) /
                    1000,
                )
              : 0);
          setOptimisticSession({
            ...currentSession,
            status: "paused",
            elapsedSeconds,
            segmentStartedAt: null,
          });
        } else if (intent === "resume" && currentSession.status === "paused") {
          setOptimisticSession({
            ...currentSession,
            status: "active",
            segmentStartedAt: new Date().toISOString(),
          });
        } else if (intent === "stop") {
          setOptimisticSession(null);
        }
      } else if (!currentSession && intent === "start") {
        const projectId = formData.get("projectId");
        const project = data.projects.find((item) => item.id === projectId);
        if (project) {
          const startedAt = new Date().toISOString();
          setOptimisticSession({
            id: `starting-${project.id}`,
            status: "active",
            startedAt,
            segmentStartedAt: startedAt,
            autoStopAt: null,
            weeklyLimitWeekStart: null,
            elapsedSeconds: 0,
            projectId: project.id,
            projectName: project.name,
          });
        }
      }

      return timerAction(previousState, formData);
    },
    initialActionState,
  );
  const [rateState, rateAction, ratePending] = useActionState(
    setHourlyRateAction,
    initialActionState,
  );
  const [now, setNow] = useState(0);
  const [online, setOnline] = useState(true);
  const sessionOnAnotherProject =
    projectId &&
    data.currentSession &&
    data.currentSession.projectId !== projectId
      ? data.currentSession
      : null;
  const session =
    optimisticSession &&
    (!projectId || optimisticSession.projectId === projectId)
      ? optimisticSession
      : null;
  const otherWorkspaceSession = data.otherWorkspaceSession;

  useEffect(() => {
    const updateConnection = () => setOnline(window.navigator.onLine);
    updateConnection();
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  useEffect(() => {
    if (data.currentSession?.status !== "active") return;
    const interval = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(interval);
  }, [data.currentSession?.id, data.currentSession?.status, router]);

  useEffect(() => {
    if (!session || session.status !== "active" || !session.segmentStartedAt)
      return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [session?.id, session?.status, session?.segmentStartedAt]);

  useEffect(() => {
    if (
      !session ||
      session.status !== "active" ||
      data.weeklyLimitMinutes === null ||
      !session.weeklyLimitWeekStart ||
      !online ||
      pending
    ) {
      return;
    }

    const currentWeek = currentUtcWeekKey();
    if (session.weeklyLimitWeekStart < currentWeek) {
      const rollover = window.setTimeout(
        () => rolloverFormRef.current?.requestSubmit(),
        0,
      );
      return () => window.clearTimeout(rollover);
    }

    const nextWeek = new Date(`${currentWeek}T00:00:00.000Z`);
    nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
    const timeout = window.setTimeout(
      () => rolloverFormRef.current?.requestSubmit(),
      Math.max(0, nextWeek.getTime() - Date.now() + 100),
    );
    return () => window.clearTimeout(timeout);
  }, [
    data.weeklyLimitMinutes,
    online,
    pending,
    session?.id,
    session?.status,
    session?.weeklyLimitWeekStart,
  ]);

  const liveSeconds =
    session?.status === "active" && session.segmentStartedAt
      ? Math.max(0, (now - new Date(session.segmentStartedAt).getTime()) / 1000)
      : 0;
  const displayedSeconds = (session?.elapsedSeconds ?? 0) + liveSeconds;
  const visibleTimerSeconds =
    session?.status === "active"
      ? Math.max(1, Math.ceil(displayedSeconds))
      : displayedSeconds;
  const remainingWeekSeconds =
    data.weeklyLimitMinutes === null
      ? null
      : Math.max(
          0,
          data.weeklyLimitMinutes * 60 - data.metrics.hoursWeek * 3600,
        );
  useEffect(() => {
    if (
      !session ||
      session.status !== "active" ||
      !session.autoStopAt ||
      (session.weeklyLimitWeekStart !== null &&
        session.weeklyLimitWeekStart < currentUtcWeekKey()) ||
      !online ||
      pending
    ) {
      return;
    }
    const delay = Math.max(
      0,
      new Date(session.autoStopAt).getTime() - Date.now(),
    );
    const timeout = window.setTimeout(
      () => autoStopFormRef.current?.requestSubmit(),
      delay,
    );
    return () => window.clearTimeout(timeout);
  }, [
    online,
    pending,
    session?.autoStopAt,
    session?.id,
    session?.status,
    session?.weeklyLimitWeekStart,
  ]);

  const hourlyRate = Number(data.profile.hourlyRate) || 0;
  const hasHourlyRate =
    Number.isFinite(hourlyRate) && hourlyRate > 0 && hourlyRate <= 100000;
  const sessionEarnings = (displayedSeconds / 3600) * hourlyRate;

  return (
    <section className="timer-card" aria-label="Time tracker">
      <div className="timer-card-head">
        <h3>Time tracker</h3>
        <span>{session ? session.status : "Ready when you are"}</span>
      </div>
      <div className="timer-card-body">
        <div className="timer-display" aria-live="off">
          {formatTimerDuration(visibleTimerSeconds)}
          {session && session.status === "active" && (
            <form action={action} className="sr-only" ref={rolloverFormRef}>
              <input name="companyId" type="hidden" value={data.company.id} />
              <input name="intent" type="hidden" value="rollover" />
              <input name="sessionId" type="hidden" value={session.id} />
              <button type="submit">Reset weekly timer limit</button>
            </form>
          )}
        </div>
        <p className="timer-project-name">
          {session?.projectName ??
            data.projects.find((project) => project.id === projectId)?.name ??
            "Choose a project to begin"}
        </p>
        <div className="earnings-summary" aria-live="off">
          <span>Session earnings estimate</span>
          <strong>{formatUsd(sessionEarnings)}</strong>
        </div>
        <form action={rateAction} className="hourly-rate-form">
          <label className="form-label" htmlFor="hourly-rate">
            Hourly rate (USD)
          </label>
          <div className="hourly-rate-controls">
            <input
              className="form-control"
              id="hourly-rate"
              name="hourlyRate"
              type="number"
              min="0.01"
              max="100000"
              step="0.01"
              inputMode="decimal"
              defaultValue={hourlyRate.toFixed(2)}
              required
              aria-describedby={
                !hasHourlyRate ? "hourly-rate-required" : undefined
              }
            />
            <Button variant="outline" type="submit" disabled={ratePending}>
              {ratePending ? "Saving…" : "Save rate"}
            </Button>
          </div>
          <ActionFeedback state={rateState} />
          {!hasHourlyRate && (
            <p id="hourly-rate-required" className="timer-helper" role="alert">
              Set your hourly rate before starting a timer.
            </p>
          )}
        </form>
        {!session ? (
          <>
            {sessionOnAnotherProject && (
              <div className="timer-session-warning" role="status">
                <p>
                  You have a {sessionOnAnotherProject.status} timer on{" "}
                  {sessionOnAnotherProject.projectName}. Stop it before starting
                  a timer for this project.
                </p>
                <Button
                  onClick={() =>
                    router.push(
                      `/timer?companyId=${encodeURIComponent(data.company.id)}&projectId=${encodeURIComponent(sessionOnAnotherProject.projectId)}`,
                    )
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Open that timer
                </Button>
              </div>
            )}
            {otherWorkspaceSession && (
              <div className="timer-session-warning" role="status">
                <p>
                  You have a {otherWorkspaceSession.status} timer in{" "}
                  {otherWorkspaceSession.companyName}. Open that workspace to
                  manage it before starting another timer.
                </p>
                {data.companies.some(
                  (company) => company.id === otherWorkspaceSession.companyId,
                ) && (
                  <Button
                    onClick={() =>
                      router.push(
                        `/timer?companyId=${encodeURIComponent(otherWorkspaceSession.companyId)}`,
                      )
                    }
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Open that timer
                  </Button>
                )}
              </div>
            )}
            <form action={action} className="form-panel">
              <input type="hidden" name="companyId" value={data.company.id} />
              <input type="hidden" name="intent" value="start" />
              <label className="form-label" htmlFor="timer-project">
                Project
              </label>
              <select
                className="form-select"
                id="timer-project"
                name="projectId"
                required
                defaultValue={projectId ?? ""}
              >
                <option value="" disabled>
                  Select a project
                </option>
                {data.projects
                  .filter(
                    (project) =>
                      project.status === "active" &&
                      (!projectId || project.id === projectId),
                  )
                  .map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
              </select>
              <Button
                type="submit"
                disabled={
                  pending ||
                  !online ||
                  Boolean(sessionOnAnotherProject) ||
                  Boolean(otherWorkspaceSession) ||
                  !hasHourlyRate ||
                  (remainingWeekSeconds !== null &&
                    remainingWeekSeconds <= 0) ||
                  !data.projects.some((project) => project.status === "active")
                }
              >
                <Play data-icon="inline-start" />
                {pending ? "Starting…" : "Start timer"}
              </Button>
              <ActionFeedback state={state} />
            </form>
          </>
        ) : (
          <>
            <div className="timer-controls">
              {session.status === "active" ? (
                <form action={action}>
                  <input
                    type="hidden"
                    name="companyId"
                    value={data.company.id}
                  />
                  <input type="hidden" name="intent" value="pause" />
                  <input type="hidden" name="sessionId" value={session.id} />
                  <Button
                    variant="outline"
                    type="submit"
                    disabled={pending || !online}
                  >
                    <Pause data-icon="inline-start" />
                    Pause
                  </Button>
                </form>
              ) : (
                <form action={action}>
                  <input
                    type="hidden"
                    name="companyId"
                    value={data.company.id}
                  />
                  <input type="hidden" name="intent" value="resume" />
                  <input type="hidden" name="sessionId" value={session.id} />
                  <Button
                    type="submit"
                    disabled={pending || !online || !hasHourlyRate}
                  >
                    <Play data-icon="inline-start" />
                    Resume
                  </Button>
                </form>
              )}
              <form ref={autoStopFormRef} action={action}>
                <input type="hidden" name="companyId" value={data.company.id} />
                <input type="hidden" name="intent" value="stop" />
                <input type="hidden" name="sessionId" value={session.id} />
                <Button
                  variant="outline"
                  type="submit"
                  disabled={pending || !online}
                >
                  <Square data-icon="inline-start" />
                  Stop
                </Button>
              </form>
            </div>
            <ActionFeedback state={state} />
            <p className="timer-helper">
              {remainingWeekSeconds === null
                ? "Time is saved as work intervals. Paused time is never included in your totals."
                : `Weekly cap: ${formatTimerDuration(remainingWeekSeconds)} remaining. The timer stops when it is reached.`}
            </p>
          </>
        )}
      </div>
      <div className="timer-stat-row ">
        <span>Tracked today</span>
        <strong>{data.metrics.hoursToday.toFixed(1)} hrs</strong>
      </div>
      <div className="timer-stat-row">
        <span>This week</span>
        <strong>{data.metrics.hoursWeek.toFixed(1)} hrs</strong>
      </div>
    </section>
  );
}

export function ManualTimeForm({
  data,
  projectId,
}: {
  data: DashboardData;
  projectId?: string;
}) {
  const [state, action, pending] = useActionState(
    createManualTimeEntryAction,
    initialActionState,
  );
  const [startOffset, setStartOffset] = useState(0);
  const [endOffset, setEndOffset] = useState(0);
  const activeProjects = data.projects.filter(
    (project) =>
      project.status === "active" && (!projectId || project.id === projectId),
  );
  return (
    <form action={action} className="panel form-panel">
      <h3>Add a past work interval</h3>
      <p className="form-hint">
        This creates an auditable manual entry. Existing time cannot overlap.
      </p>
      <input type="hidden" name="companyId" value={data.company.id} />
      <input type="hidden" name="startedTimezoneOffset" value={startOffset} />
      <input type="hidden" name="endedTimezoneOffset" value={endOffset} />
      <label className="form-label" htmlFor="manual-project">
        Project
      </label>
      <select
        className="form-select"
        id="manual-project"
        name="projectId"
        required
        defaultValue={projectId ?? ""}
      >
        <option value="" disabled>
          Select a project
        </option>
        {activeProjects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      <div className="form-row">
        <div className="form-field">
          <label className="form-label" htmlFor="manual-start">
            Started
          </label>
          <input
            className="form-control"
            id="manual-start"
            name="startedAt"
            type="datetime-local"
            required
            onChange={(event) =>
              setStartOffset(
                new Date(event.currentTarget.value).getTimezoneOffset(),
              )
            }
          />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="manual-end">
            Ended
          </label>
          <input
            className="form-control"
            id="manual-end"
            name="endedAt"
            type="datetime-local"
            required
            onChange={(event) =>
              setEndOffset(
                new Date(event.currentTarget.value).getTimezoneOffset(),
              )
            }
          />
        </div>
      </div>
      <Button type="submit" disabled={pending || !activeProjects.length}>
        <Plus data-icon="inline-start" />
        {pending ? "Saving…" : "Save manual time"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

export function ManualTimeSettings({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(
    setManualTimeAction,
    initialActionState,
  );
  const nextValue = data.company.manualTimeEnabled ? "false" : "true";
  return (
    <form action={action} className="panel manual-setting">
      <input type="hidden" name="companyId" value={data.company.id} />
      <div>
        <span className="manual-setting-icon">
          <Clock3Icon />
        </span>
        <div>
          <h3>Manual time entry</h3>
          <p>
            {data.company.manualTimeEnabled
              ? "Team members can add a past work interval."
              : "Manual additions are currently disabled."}
          </p>
        </div>
      </div>
      <Button
        variant={data.company.manualTimeEnabled ? "outline" : "default"}
        type="submit"
        name="enabled"
        value={nextValue}
        disabled={pending}
      >
        {pending
          ? "Saving…"
          : data.company.manualTimeEnabled
            ? "Disable"
            : "Enable"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

function Clock3Icon() {
  return <TimerReset size={16} />;
}

export function WeeklyLimitForm({
  data,
  member,
}: {
  data: DashboardData;
  member: TeamOption;
}) {
  const [state, action, pending] = useActionState(
    setFreelancerWeeklyLimitAction,
    initialActionState,
  );
  return (
    <form action={action} className="weekly-limit-form">
      <input name="companyId" type="hidden" value={data.company.id} />
      <input name="freelancerId" type="hidden" value={member.id} />
      <label className="sr-only" htmlFor={`weekly-limit-${member.id}`}>
        Weekly limit for {member.name}, in hours
      </label>
      <input
        aria-label={`Weekly limit for ${member.name}, in hours`}
        className="form-control"
        defaultValue={
          member.weeklyLimitMinutes === null
            ? ""
            : (member.weeklyLimitMinutes / 60).toString()
        }
        id={`weekly-limit-${member.id}`}
        max="168"
        min="0"
        name="weeklyLimitHours"
        placeholder="No limit"
        step="0.25"
        type="number"
      />
      <Button disabled={pending} size="sm" type="submit">
        {pending ? "Saving…" : "Set hours"}
      </Button>
      <span className="weekly-limit-usage">
        {member.hoursThisWeek.toFixed(1)}h used this week
      </span>
      <ActionFeedback state={state} />
    </form>
  );
}

export function RemoveFreelancerForm({
  data,
  member,
}: {
  data: DashboardData;
  member: TeamOption;
}) {
  const [state, action, pending] = useActionState(
    removeFreelancerAction,
    initialActionState,
  );
  return (
    <div className="remove-freelancer-form ">
      <ActionDialog
        className="remove-freelancer-dialog "
        title={`Remove ${member.name}?`}
        trigger={
          <Button size="sm" type="button" variant="destructive">
            <UserMinus data-icon="inline-start" />
            Remove
          </Button>
        }
      >
        {(close) => (
          <form action={action} className="remove-freelancer-confirmation">
            <input name="companyId" type="hidden" value={data.company.id} />
            <input name="freelancerId" type="hidden" value={member.id} />
            <div className="remove-freelancer-warning">
              <UserMinus aria-hidden="true" size={18} />
              <p>
                This removes {member.name} from the workspace and stops active
                timers. Their time history will be kept.
              </p>
            </div>
            <div className="remove-freelancer-actions">
              <Button onClick={close} type="button" variant="outline">
                Cancel
              </Button>
              <Button disabled={pending} type="submit" variant="destructive">
                {pending ? "Removing…" : "Remove freelancer"}
              </Button>
            </div>
            <ActionFeedback state={state} />
          </form>
        )}
      </ActionDialog>
    </div>
  );
}

type ProjectEditor = DashboardData["projects"][number];

function ActionDialog({
  title,
  trigger,
  children,
  className,
}: {
  title: string;
  trigger: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <dialog
        className={`form-dialog ${className ?? ""}`}
        onCancel={close}
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
        onClose={close}
        ref={dialogRef}
        aria-label={title}
      >
        <div className="form-dialog-head">
          <h2>{title}</h2>
          <Button
            aria-label="Close dialog"
            onClick={close}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            ×
          </Button>
        </div>
        {children(close)}
      </dialog>
    </>
  );
}

export function CreateProjectDialog({ data }: { data: DashboardData }) {
  return (
    <ActionDialog
      title="Add a project"
      trigger={
        <Button type="button">
          <Plus data-icon="inline-start" />
          Add project
        </Button>
      }
    >
      {(close) => <ProjectForm data={data} onSuccess={close} />}
    </ActionDialog>
  );
}

function ProjectForm({
  data,
  project,
  onSuccess,
}: {
  data: DashboardData;
  project?: ProjectEditor;
  onSuccess: () => void;
}) {
  const serverAction = project ? updateProjectAction : createProjectAction;
  const [state, action, pending] = useActionState(
    serverAction,
    initialActionState,
  );

  useEffect(() => {
    if (state.ok) onSuccess();
  }, [onSuccess, state.ok]);

  return (
    <form action={action} className="form-panel">
      <input type="hidden" name="companyId" value={data.company.id} />
      {project && <input type="hidden" name="projectId" value={project.id} />}
      <label
        className="form-label"
        htmlFor={
          project ? `edit-project-name-${project.id}` : "new-project-name"
        }
      >
        Project name
      </label>
      <input
        className="form-control"
        id={project ? `edit-project-name-${project.id}` : "new-project-name"}
        name="name"
        placeholder="Project name"
        minLength={2}
        maxLength={80}
        defaultValue={project?.name ?? ""}
        required
      />
      <label
        className="form-label"
        htmlFor={
          project
            ? `edit-project-description-${project.id}`
            : "new-project-description"
        }
      >
        Description
      </label>
      <textarea
        className="form-textarea"
        id={
          project
            ? `edit-project-description-${project.id}`
            : "new-project-description"
        }
        name="description"
        placeholder="What is this project about?"
        maxLength={300}
        defaultValue={project?.description ?? ""}
      />
      {data.role === "client" && (
        <fieldset className="project-assignees">
          <legend>Assign freelancers</legend>
          <p>
            Only selected freelancers can view and track time on this project.
          </p>
          {data.team.some((member) => member.role === "freelancer") ? (
            <div className="project-assignee-list">
              {data.team
                .filter((member) => member.role === "freelancer")
                .map((member) => {
                  const inputId = `${project?.id ?? "new"}-assignee-${member.id}`;
                  return (
                    <label htmlFor={inputId} key={member.id}>
                      <input
                        defaultChecked={
                          project?.assignedFreelancerIds.includes(member.id) ??
                          false
                        }
                        id={inputId}
                        name="assignedFreelancerIds"
                        type="checkbox"
                        value={member.id}
                      />
                      <span>
                        {member.name} <small>{member.email}</small>
                      </span>
                    </label>
                  );
                })}
            </div>
          ) : (
            <p className="form-hint">
              Invite freelancers before assigning them.
            </p>
          )}
        </fieldset>
      )}
      <Button className="dialog-submit" type="submit" disabled={pending}>
        {project ? (
          <Check data-icon="inline-start" />
        ) : (
          <Plus data-icon="inline-start" />
        )}
        {pending ? "Saving…" : project ? "Save changes" : "Create project"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

export function EditProjectDialog({
  data,
  project,
}: {
  data: DashboardData;
  project: ProjectEditor;
}) {
  return (
    <ActionDialog
      title="Edit project"
      trigger={
        <Button
          aria-label={`Edit ${project.name}`}
          size="icon-sm"
          type="button"
          variant="outline"
        >
          <Edit2 />
        </Button>
      }
    >
      {(close) => (
        <ProjectForm data={data} onSuccess={close} project={project} />
      )}
    </ActionDialog>
  );
}

export function ProjectArchiveControl({
  data,
  project,
}: {
  data: DashboardData;
  project: ProjectEditor;
}) {
  const archived = project.status === "archived";
  const [state, action, pending] = useActionState(
    setProjectArchivedAction,
    initialActionState,
  );
  return (
    <form action={action}>
      <input name="companyId" type="hidden" value={data.company.id} />
      <input name="projectId" type="hidden" value={project.id} />
      <input
        name="archived"
        type="hidden"
        value={archived ? "false" : "true"}
      />
      <Button
        aria-label={
          archived ? `Restore ${project.name}` : `Archive ${project.name}`
        }
        disabled={pending}
        size="icon-sm"
        title={archived ? "Restore project" : "Archive project"}
        type="submit"
        variant="outline"
      >
        <Archive />
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

export function InviteForm({ data }: { data: DashboardData }) {
  const [state, action, pending] = useActionState(
    createInviteAction,
    initialActionState,
  );
  const [copied, setCopied] = useState(false);
  const showToast = useActionToast();
  async function copyInvite() {
    if (!state.inviteToken) return;
    try {
      await navigator.clipboard.writeText(
        new URL(
          `/join/${state.inviteToken}`,
          getAppUrl(window.location.origin),
        ).toString(),
      );
      setCopied(true);
      showToast({ message: "Invite link copied.", ok: true });
    } catch (error) {
      showToast({
        message:
          error instanceof Error
            ? `Could not copy invite link: ${error.message}`
            : "Could not copy invite link.",
        ok: false,
      });
    }
  }
  return (
    <form action={action} className="panel form-panel">
      <h3>Invite a teammate</h3>
      <p className="form-hint">
        We&apos;ll email a private, single-use invitation to this address.
      </p>
      <input type="hidden" name="companyId" value={data.company.id} />
      <label className="sr-only" htmlFor="invite-email">
        Teammate email address
      </label>
      <input
        className="form-control"
        id="invite-email"
        name="email"
        type="email"
        placeholder="name@company.com"
        maxLength={254}
        required
      />
      <label className="form-label" htmlFor="invite-role">
        Team role
      </label>
      <select
        className="form-select"
        defaultValue="freelancer"
        id="invite-role"
        name="role"
      >
        <option value="client">Client</option>
        <option value="freelancer">Freelancer</option>
      </select>
      <Button type="submit" disabled={pending}>
        <Send data-icon="inline-start" />
        {pending ? "Sending…" : "Send invitation"}
      </Button>
      <ActionFeedback state={state} />
      {state.inviteToken && (
        <div className="invite-result">
          <span>
            Expires in 7 days · invitee must sign in with the matching email
          </span>
          <button
            className="flex justify-center items-center gap-x-2"
            type="button"
            onClick={copyInvite}
          >
            {copied ? <Check size={14} /> : <Clipboard size={14} />}
            {copied ? " Link copied" : " Copy invite link"}
          </button>
        </div>
      )}
    </form>
  );
}

export function ReportForm({
  data,
  today,
}: {
  data: DashboardData;
  today: string;
}) {
  const [state, action, pending] = useActionState(
    submitReportAction,
    initialActionState,
  );
  return (
    <form action={action} className="panel form-panel">
      <h3>Share your progress</h3>
      <p className="form-hint">
        A few lines are enough. Your report stays with this workspace.
      </p>
      <input type="hidden" name="companyId" value={data.company.id} />
      <label className="sr-only" htmlFor="report-date">
        Report date
      </label>
      <input
        className="form-control"
        id="report-date"
        type="date"
        name="reportDate"
        defaultValue={today}
      />
      <label className="sr-only" htmlFor="report-summary">
        What did you work on?
      </label>
      <textarea
        className="form-textarea"
        id="report-summary"
        name="summary"
        placeholder="What moved forward today? Anything your team should know?"
        minLength={10}
        maxLength={1200}
        required
      />
      <Button type="submit" disabled={pending}>
        <Send data-icon="inline-start" />
        {pending ? "Submitting…" : "Submit daily report"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}

export function ProjectSymbol() {
  return (
    <span className="project-symbol" aria-hidden="true">
      <TimerReset size={17} />
    </span>
  );
}
