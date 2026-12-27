'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { cn } from '@/lib/utils'
import {
  DashboardIcon, FilmIcon, FriendsIcon, MovieDnaIcon, PulseIcon, RecsIcon, ReviewsIcon, SearchIcon, TimelineIcon, TrendingIcon,
} from '@/components/icons'

const GROUPS = [
  { label: 'Platform', items: [
    { href: '/admin', label: 'Overview', Icon: DashboardIcon },
    { href: '/admin/members', label: 'Members', Icon: FriendsIcon },
    { href: '/admin/behavior', label: 'Behavior', Icon: PulseIcon },
    { href: '/admin/searches', label: 'Searches', Icon: SearchIcon },
  ] },
  { label: 'Entertainment', items: [
    { href: '/admin/titles', label: 'Film demand', Icon: FilmIcon },
    { href: '/admin/taste', label: 'Taste', Icon: MovieDnaIcon },
    { href: '/admin/market', label: 'Market', Icon: TrendingIcon },
  ] },
  { label: 'Data', items: [
    { href: '/admin/research', label: 'Audience research', Icon: ReviewsIcon },
    { href: '/admin/learning', label: 'Learning', Icon: RecsIcon },
    { href: '/admin/data', label: 'Collection', Icon: TimelineIcon },
  ] },
]

function NavLinks() {
  const pathname = usePathname()
  const range = useSearchParams().get('range')
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto pb-2 lg:sticky lg:top-28 lg:block lg:space-y-6 lg:overflow-visible lg:pb-0">
      {GROUPS.map(group => (
        <div key={group.label} className="flex gap-1 lg:block">
          <h2 className="hidden px-3 pb-2 text-sm font-semibold text-ns-subtle lg:block">{group.label}</h2>
          {group.items.map(({ href, label, Icon }) => {
            const active = href === '/admin' ? pathname === href : pathname.startsWith(href)
              || (href === '/admin/research' && pathname.startsWith('/admin/studies'))
            return (
              <Link
                key={href}
                href={range ? `${href}?range=${encodeURIComponent(range)}` : href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 flex-shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-colors',
                  active ? 'bg-ns-surface-2 text-ns-text' : 'text-ns-muted hover:bg-ns-surface hover:text-ns-text',
                )}
              >
                <Icon size={16} className="flex-shrink-0" />
                {label}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

export default function AdminNav() {
  return <Suspense fallback={<div className="h-11" />}><NavLinks /></Suspense>
}
