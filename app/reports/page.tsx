import { redirect } from "next/navigation";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const { companyId } = await searchParams;
  const query = companyId ? `?companyId=${encodeURIComponent(companyId)}` : "";
  redirect(`/dashboard${query}`);
}
