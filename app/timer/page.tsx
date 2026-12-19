import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { CompanySetup } from "@/components/company-setup";
import { Dashboard } from "@/components/dashboard";
import { getDashboardData, syncCurrentProfile } from "@/lib/tracker";

export default async function TimerPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string; projectId?: string }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/");

  const [{ companyId, projectId }, profile] = await Promise.all([
    searchParams,
    syncCurrentProfile(),
  ]);
  if (!profile) return <CompanySetup name="there" />;
  const data = await getDashboardData(userId, profile, companyId);
  if (!data) return <CompanySetup name={profile.displayName} />;
  if (projectId && !data.projects.some((project) => project.id === projectId)) {
    redirect(`/project?companyId=${encodeURIComponent(data.company.id)}`);
  }

  return (
    <Dashboard
      data={data}
      route="timer"
      selectedProjectId={projectId}
      today={new Date().toISOString().slice(0, 10)}
    />
  );
}
