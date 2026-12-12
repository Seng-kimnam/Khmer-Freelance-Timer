"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  Clock3,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
  Users,
  WifiOff,
} from "lucide-react";
import {
  DashboardPanels,
  type DashboardView,
} from "@/components/dashboard-panels";
import { TimerExitGuard } from "@/components/timer-exit-guard";
import type { DashboardData } from "@/lib/tracker";

const navigation: Array<{
  id: DashboardView;
  label: string;
  icon: typeof LayoutDashboard;
  href?: string;
  managerOnly?: boolean;
  employeeOnly?: boolean;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, href: "/dashboard" },
  { id: "projects", label: "Projects", icon: BriefcaseBusiness, href: "/project" },
  // { id: "project-time", label: "Time tracking", icon: Clock3, href: "/timer" },
  { id: "team", label: "Team", icon: Users, managerOnly: true },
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

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function Dashboard({
  data,
  today,
  route = "dashboard",
  selectedProjectId,
}: {
  data: DashboardData;
  today: string;
  route?: "dashboard" | "projects" | "timer";
  selectedProjectId?: string;
}) {
  const [dashboardView, setDashboardView] =
    useState<DashboardView>("overview");
  const view =
    route === "projects"
      ? "projects"
      : route === "timer"
        ? "project-time"
        : dashboardView;
  const [online, setOnline] = useState(true);
  const [dateLabel, setDateLabel] = useState(() =>
    new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${today}T00:00:00.000Z`)),
  );
  const [dateTime, setDateTime] = useState(today);
  const router = useRouter();

  useEffect(() => {
    const now = new Date();
    setDateLabel(
      new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
      }).format(now),
    );
    setDateTime(formatLocalDate(now));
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
    .filter((item) => !item.managerOnly || data.role === "manager")
    .filter((item) => !item.employeeOnly || data.role === "employee");
  const roleLabel =
    data.role === "manager"
      ? "Business owner"
      : data.role === "freelancer"
        ? "Freelancer"
        : "Employee";
  const selectedProject =
    data.projects.find((project) => project.id === selectedProjectId) ?? null;
  const title =
    view === "project-time" && selectedProject
      ? { title: selectedProject.name, description: "Track time for this project." }
      : viewContent[view];
  function changeCompany(companyId: string) {
    const path = route === "projects" ? "/project" : route === "timer" ? "/timer" : "/dashboard";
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
            today={today}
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
