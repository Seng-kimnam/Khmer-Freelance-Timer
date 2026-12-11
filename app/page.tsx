import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { AuthLanding } from '@/components/auth-landing'

export default async function HomePage() {
  const { userId } = await auth()
  if (userId) redirect('/dashboard')
  return <AuthLanding />
}
