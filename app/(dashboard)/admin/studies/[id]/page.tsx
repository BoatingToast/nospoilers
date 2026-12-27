import type { Metadata } from 'next'
import StudyResults from '@/components/audience/StudyResults'
import { requireAdminPage } from '@/lib/admin-page'
export const metadata: Metadata = {
  title: 'Admin study report',
  robots: { index: false, follow: false },
}
export default async function AdminStudyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  return <StudyResults id={(await params).id} admin />
}
