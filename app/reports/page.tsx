import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { CompanySetup } from "@/components/company-setup";
import { Dashboard } from "@/components/dashboard";
import { getDashboardData, syncCurrentProfile } from "@/lib/tracker";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/");

  const [{ companyId }, profile] = await Promise.all([
    searchParams,
    syncCurrentProfile(),
  ]);
  if (!profile) return <CompanySetup name="there" />;
  const data = await getDashboardData(userId, profile, companyId);
  if (!data) return <CompanySetup name={profile.displayName} />;

  return (
    <Dashboard
      data={data}
      route="reports"
      today={new Date().toISOString().slice(0, 10)}
    />
  );
}
