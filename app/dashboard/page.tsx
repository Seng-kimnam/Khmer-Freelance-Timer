import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { CompanySetup } from '@/components/company-setup'
import { Dashboard } from '@/components/dashboard'
import { getDashboardData, syncCurrentProfile } from '@/lib/tracker'

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ companyId?: string }> }) {
  const { userId } = await auth()
  if (!userId) redirect('/')

  const [{ companyId }, profile] = await Promise.all([searchParams, syncCurrentProfile()])
  if (!profile) return <CompanySetup name="there" />
  const data = await getDashboardData(userId, profile, companyId)
  if (!data) return <CompanySetup name={profile.displayName} />
  const today = new Date().toISOString().slice(0, 10)
  return <Dashboard data={data} today={today} />
}
