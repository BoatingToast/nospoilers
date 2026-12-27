import type { Metadata } from 'next'
import AdminNav from '@/components/admin/AdminNav'
import { requireAdminPage } from '@/lib/admin-page'

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } }

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdminPage()
  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <AdminNav />
      <div className="mt-6 min-w-0 lg:mt-0">{children}</div>
    </div>
  )
}
