"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  ClipboardList,
  Clock3,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
  Users,
  WifiOff,
} from "lucide-react";
import { ActivityAlertCenter } from "@/components/activity-alert-center";
import {
  DashboardPanels,
  type DashboardView,
} from "@/components/dashboard-panels";
import { TimerExitGuard } from "@/components/timer-exit-guard";
import type { DashboardData } from "@/lib/tracker";
import { formatTimerDuration, getCambodiaDateKey } from "@/lib/time-format";

const navigation: Array<{
  id: DashboardView;
  label: string;
  icon: typeof LayoutDashboard;
  href?: string;
  clientOnly?: boolean;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, href: "/dashboard" },
  { id: "projects", label: "Projects", icon: BriefcaseBusiness, href: "/project" },
  { id: "team", label: "Team", icon: Users, href: "/team", clientOnly: true },
  { id: "reports", label: "Reports", icon: ClipboardList, href: "/reports" },
];

const viewContent: Record<
  DashboardView,
  { title: string; description: string }
> = {
  overview: {
    title: "Overview",
    description: "A little more room to do good work.",
  },
  projects: {
    title: "Projects",
    description: "Shared focus for the work ahead.",
  },
  team: { title: "Team", description: "People and progress, together." },
  reports: { title: "Reports", description: "Tracked hours ready for review." },
  "project-time": {
    title: "Project time",
    description: "Track work against a project.",
  },
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function Dashboard({
  data,
  today,
  route = "dashboard",
  selectedProjectId,
}: {
  data: DashboardData;
  today: string;
  route?: "dashboard" | "projects" | "timer" | "reports" | "team";
  selectedProjectId?: string;
}) {
  const [dashboardView, setDashboardView] =
    useState<DashboardView>("overview");
  const view =
    route === "projects"
      ? "projects"
      : route === "timer"
        ? "project-time"
        : route === "reports"
          ? "reports"
          : route === "team"
            ? "team"
            : dashboardView;
  const [online, setOnline] = useState(true);
  const [dateLabel, setDateLabel] = useState(() =>
    new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "Asia/Phnom_Penh",
    }).format(new Date(`${today}T00:00:00.000Z`)),
  );
  const [dateTime, setDateTime] = useState(() =>
    getCambodiaDateKey(new Date(`${today}T00:00:00.000Z`)),
  );
  const [timerNow, setTimerNow] = useState(0);
  const router = useRouter();

  useEffect(() => {
    const now = new Date();
    setDateLabel(
      new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        timeZone: "Asia/Phnom_Penh",
      }).format(now),
    );
    setDateTime(getCambodiaDateKey(now));
  }, []);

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
    if (data.currentSession?.status !== "active") {
      setTimerNow(0);
      return;
    }

    const updateTimer = () => setTimerNow(Date.now());
    updateTimer();
    const interval = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(interval);
  }, [
    data.currentSession?.id,
    data.currentSession?.segmentStartedAt,
    data.currentSession?.status,
  ]);
  useEffect(() => {
    if (route === "timer" || data.currentSession?.status !== "active") return;
    const interval = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(interval);
  }, [data.currentSession?.id, data.currentSession?.status, route, router]);
  useEffect(() => {
    if (data.currentSession?.status !== "active") return;
    let allowUnload = false;
    const allowConfirmedTimerExit = () => {
      allowUnload = true;
    };
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      if (allowUnload) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("app:timer-exit-confirmed", allowConfirmedTimerExit);
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => {
      window.removeEventListener("app:timer-exit-confirmed", allowConfirmedTimerExit);
      window.removeEventListener("beforeunload", warnBeforeLeaving);
    };
  }, [data.currentSession?.status]);
  const navigationItems = navigation
    .filter((item) => !item.clientOnly || data.role === "client");
  const roleLabel =
    data.role === "client" ? "Client" : "Freelancer";
  const selectedProject =
    data.projects.find((project) => project.id === selectedProjectId) ?? null;
  const session =
    data.currentSession &&
    (!selectedProjectId || data.currentSession.projectId === selectedProjectId)
      ? data.currentSession
      : null;
  const liveSeconds =
    session?.status === "active" &&
    session.segmentStartedAt &&
    timerNow > 0
      ? Math.max(
          0,
          (timerNow - new Date(session.segmentStartedAt).getTime()) / 1000,
        )
      : 0;
  const elapsedSeconds = (session?.elapsedSeconds ?? 0) + liveSeconds;
  const timerReadout = formatTimerDuration(
    session?.status === "active"
      ? Math.max(1, Math.ceil(elapsedSeconds))
      : elapsedSeconds,
  );
  const watchProjectId = selectedProjectId ?? session?.projectId;
  const watchHref = `/timer?companyId=${encodeURIComponent(data.company.id)}${
    watchProjectId ? `&projectId=${encodeURIComponent(watchProjectId)}` : ""
  }`;
  const title =
    view === "project-time" && selectedProject
      ? { title: selectedProject.name, description: "Track time for this project." }
      : viewContent[view];
  function changeCompany(companyId: string) {
    const path =
      route === "projects"
        ? "/project"
        : route === "timer"
          ? "/timer"
          : route === "reports"
            ? "/reports"
            : route === "team"
              ? "/team"
              : "/dashboard";
    router.push(`${path}?companyId=${encodeURIComponent(companyId)}`);
  }
  function openProjectTime(projectId: string) {
    router.push(
      `/timer?companyId=${encodeURIComponent(data.company.id)}&projectId=${encodeURIComponent(projectId)}`,
    );
  }
  function changeView(nextView: DashboardView) {
    if (nextView === "projects") {
      router.push(`/project?companyId=${encodeURIComponent(data.company.id)}`);
      return;
    }
    if (nextView === "project-time") {
      router.push(`/timer?companyId=${encodeURIComponent(data.company.id)}`);
      return;
    }
    if (nextView === "reports") {
      router.push(`/reports?companyId=${encodeURIComponent(data.company.id)}`);
      return;
    }
    if (nextView === "team") {
      router.push(`/team?companyId=${encodeURIComponent(data.company.id)}`);
      return;
    }
    setDashboardView(nextView);
  }

  return (
    <div className="dashboard-app">
      <aside className="app-sidebar">
        <a
          className="brand-lockup"
          href="/dashboard"
          aria-label="Freelancer Timer KH dashboard"
        >
          <span className="brand-mark">
            <span />
          </span>
          <span className="brand-name">Freelancer Timer KH</span>
        </a>
        <div className="workspace-switcher">
          <span className="workspace-avatar">
            {initials(data.company.name)}
          </span>
          <div className="workspace-meta">
            <label className="sr-only" htmlFor="workspace-select">
              Active workspace
            </label>
            <select
              id="workspace-select"
              className="workspace-select"
              value={data.company.id}
              onChange={(event) => changeCompany(event.target.value)}
              aria-label="Active workspace"
            >
              {data.companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
            <span>{roleLabel} workspace</span>
          </div>
          <Settings2 size={14} aria-hidden="true" />
        </div>
        <p className="sidebar-label">Workspace</p>
        <nav className="sidebar-nav" aria-label="Dashboard navigation">
          {navigationItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            if (item.href) {
              return (
                <Link
                  key={item.id}
                  href={`${item.href}?companyId=${encodeURIComponent(data.company.id)}`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon size={16} strokeWidth={1.8} />
                  {item.label}
                </Link>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => changeView(item.id)}
              >
                <Icon size={16} strokeWidth={1.8} />
                {item.label}
              </button>
            );
          })}
        </nav>
        <Link
          className="sidebar-watch-link"
          href={watchHref}
          aria-current={view === "project-time" ? "page" : undefined}
          aria-label={`${session?.status === "active" ? "Running" : session?.status === "paused" ? "Paused" : "No"} timer, ${timerReadout}`}
          data-status={session?.status ?? "idle"}
        >
          <span className="sidebar-watch-face">
            <Clock3 className="sidebar-watch-icon" size={26} strokeWidth={1.5} />
            <time
              className="sidebar-watch-time"
              dateTime={`PT${Math.floor(elapsedSeconds)}S`}
              aria-hidden="true"
            >
              {timerReadout}
            </time>
          </span>
        </Link>
        <div className="sidebar-bottom">
          <div className="sidebar-help">
            <ShieldCheck size={15} />
            <span>
              Time is recorded in intervals. Paused time stays paused.
            </span>
          </div>
          <div className="sidebar-user">
            <span className="user-initials">{initials(data.profile.name)}</span>
            <div className="sidebar-user-name">
              <strong>{data.profile.name}</strong>
              <span>{data.profile.email}</span>
            </div>
            <div className="user-button-wrap">
              <TimerExitGuard
                companyId={data.company.id}
                initials={initials(data.profile.name)}
                session={data.currentSession}
              />
            </div>
          </div>
        </div>
      </aside>

      <main className="app-main">
        <header className="app-topbar">
          <div className="page-heading">
            <h1>{title.title}</h1>
            <p>{title.description}</p>
          </div>
          <a className="mobile-brand" href="/dashboard">
            <span className="brand-mark">
              <span />
            </span>
            <span className="brand-name">Freelancer Timer KH</span>
          </a>
          <div className="topbar-date">
            {data.role === "client" && (
              <ActivityAlertCenter
                companyId={data.company.id}
                initialAlerts={data.activityAlerts}
              />
            )}
            <CalendarDays size={16} />
            <time dateTime={dateTime}>{dateLabel}</time>
            <span className="mobile-user">
              <TimerExitGuard
                companyId={data.company.id}
                initials={initials(data.profile.name)}
                session={data.currentSession}
              />
            </span>
          </div>
        </header>
        {!online && (
          <div className="offline-notice" role="status">
            <WifiOff size={15} />
            Offline. Timer changes and reports need a connection; nothing is
            queued.
          </div>
        )}
        <div className="dashboard-content" key={`${data.company.id}-${view}`}>
          <DashboardPanels
            data={data}
            today={dateTime}
            view={view}
            onViewChange={changeView}
            selectedProject={selectedProject}
            onProjectSelect={openProjectTime}
          />
        </div>
      </main>
    </div>
  );
}
