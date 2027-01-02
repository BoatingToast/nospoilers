'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import LumiShelf, { useLumiFilms } from './LumiShelf'
import FamilyNight, { useFamilyFilms } from './FamilyNight'
import DiscoverCarousel from './DiscoverCarousel'
import DiscoverFeatured from './DiscoverFeatured'
import type { GalleryRoom } from './collection'

const preference = 'discover-view'
const views = ['Browse', 'Museum'] as const
type View = typeof views[number]

export default function DiscoverModes({ rooms, children, more }: {
  rooms: GalleryRoom[]
  children: ReactNode
  more: ReactNode
}) {
  const [mode, setMode] = useState<View>('Browse')
  const router = useRouter()
  const personal = useLumiFilms()
  const family = useFamilyFilms()
  const familyKey = family.picks.map(film => film.id).join(',')
  const [posters, setPosters] = useState<Record<number, string>>({})

  useEffect(() => {
    if (mode !== 'Museum' || !familyKey) return
    const controller = new AbortController()
    async function loadArtwork() {
      const entries = await Promise.all(familyKey.split(',').map(async value => {
        const id = Number(value)
        try {
          const response = await fetch('/api/movies/' + id, { signal: controller.signal })
          const film = response.ok ? await response.json() : null
          return film?.poster_path ? [[id, film.poster_path] as const] : []
        } catch {
          return [] // This exhibit can still show its title when artwork is unavailable.
        }
      }))
      if (!controller.signal.aborted) setPosters(Object.fromEntries(entries.flat()))
    }
    void loadArtwork()
    return () => controller.abort()
  }, [mode, familyKey, rooms])

  const museum = useMemo(() => {
    const connected = [...rooms]
    if (family.picks.length) {
      const films = family.picks.map(item => ({
        id: item.id, title: item.title, year: String(item.year), genres: ['Family'],
        posterPath: posters[item.id] ?? null, backdrop: null, rating: null,
      }))
      connected.splice(3, 0, { title: 'Family movie night', films })
    }
    if (personal.films?.length) {
      const films = personal.films.map(item => ({
        id: item.id, title: item.title, year: String(item.year || ''), genres: [],
        posterPath: item.posterPath ?? null, backdrop: null, rating: null,
      }))
      connected.splice(1, 0, { title: 'Picked for you by Lumi', films })
    }
    return connected
  }, [rooms, family.picks, personal.films, posters])

  useEffect(() => {
    try {
      if (localStorage.getItem(preference) === 'Museum' && !location.hash) setMode('Museum')
    } catch { /* Private browsing may disable storage. */ }
  }, [])

  // Refresh the shared server-rendered catalog, respecting its existing TMDb
  // caching. A backgrounded tab catches up as soon as the viewer returns.
  useEffect(() => {
    const refresh = () => { if (!document.hidden) router.refresh() }
    const interval = window.setInterval(refresh, 300_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [router])

  function choose(next: View) {
    setMode(next)
    try { localStorage.setItem(preference, next) } catch { /* Session-only choice. */ }
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search)
  }

  return (
    <>
      <div className="flex items-center justify-center gap-1 bg-[#100f10] py-2" role="group" aria-label="Discover view">
        {views.map(view => (
          <button type="button" key={view} aria-pressed={mode === view} onClick={() => choose(view)}
            className="flex min-h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold text-ns-muted transition-colors hover:text-white aria-pressed:bg-[#fff2db] aria-pressed:text-[#231b14]">
            <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" fill="none" aria-hidden>
              <path d={view === 'Browse' ? 'M3 4h18v9H3zM3 17h5v3H3zM10 17h5v3h-5zM17 17h4v3h-4z' : 'M2 9l10-6 10 6H2zm2 3v6m5-6v6m6-6v6m5-6v6M2 21h20'} />
            </svg>
            {view}
          </button>
        ))}
      </div>
      {mode === 'Browse' ? (
        <>
          <DiscoverCarousel films={rooms[0].films.slice(0, 5)} />
          {children}
          <div className="mx-auto mt-16 w-[89%] max-w-[1500px] space-y-12 lg:space-y-20">
            <LumiShelf {...personal} />
            <FamilyNight {...family} />
          </div>
          {more}
        </>
      ) : (
        <DiscoverFeatured rooms={museum} onBrowse={() => choose('Browse')} />
      )}
    </>
  )
}
