import type { Metadata } from 'next'
import AdminDashboard from '@/components/audience/AdminDashboard'
import { requireAdminPage } from '@/lib/admin-page'

export const metadata: Metadata = { title: 'Audience research' }

export default async function AdminResearchPage() {
  await requireAdminPage()
  return <AdminDashboard />
}
