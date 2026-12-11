"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BriefcaseBusiness,
  CalendarDays,
  FileText,
  LayoutDashboard,
  ListChecks,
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
  managerOnly?: boolean;
  employeeOnly?: boolean;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "projects", label: "Projects", icon: BriefcaseBusiness },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "team", label: "Team", icon: Users, managerOnly: true },
  { id: "my-time", label: "My time", icon: Activity },
  { id: "reports", label: "Reports", icon: FileText },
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
  tasks: { title: "Tasks", description: "Clear owners, visible progress." },
  team: { title: "Team", description: "People and progress, together." },
  "my-time": { title: "My time", description: "Track your work with context." },
  reports: { title: "Reports", description: "The story behind the hours." },
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function Dashboard({ data }: { data: DashboardData }) {
  const [view, setView] = useState<DashboardView>("overview");
  const [online, setOnline] = useState(true);
  const router = useRouter();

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
  const title = viewContent[view];
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  function changeCompany(companyId: string) {
    router.push(`/dashboard?companyId=${encodeURIComponent(companyId)}`);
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
            return (
              <button
                key={item.id}
                type="button"
                aria-current={view === item.id ? "page" : undefined}
                onClick={() => setView(item.id)}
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
            <time dateTime={new Date().toISOString().slice(0, 10)}>
              {dateLabel}
            </time>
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
          <DashboardPanels data={data} view={view} onViewChange={setView} />
        </div>
      </main>
    </div>
  );
}
