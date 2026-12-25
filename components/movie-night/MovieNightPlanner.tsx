'use client'

import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Avatar from '@/components/ui/Avatar'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import EmptyState from '@/components/ui/EmptyState'
import Input from '@/components/ui/Input'
import PageHeader from '@/components/ui/PageHeader'
import MovieNightIcebreaker from './MovieNightIcebreaker'
import {
  buildBallot,
  describeGroupPick,
  explainGroupPick,
  rankForGroup,
  type GroupFilters,
  type GroupPick,
  type MovieNightMood,
} from '@/lib/movie-night-ranking'
import { formatYear, tmdbImageUrl } from '@/lib/utils'
import { ArrowRightIcon, CheckIcon, ChevronIcon, CloseIcon, FilterIcon, FriendsIcon } from '@/components/icons'
import type { MovieNightCandidate, MovieNightParticipant, MovieNightSeed } from '@/types'
import styles from './movie-night.module.css'

const GENRE_NAMES: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
  18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western',
}

const MOODS: { key: MovieNightMood; label: string }[] = [
  { key: 'crowd', label: 'Crowd pleaser' },
  { key: 'chill', label: 'Chill' },
  { key: 'tense', label: 'Tense' },
  { key: 'deep', label: 'Thoughtful' },
  { key: 'wildcard', label: 'Wildcard' },
]

const VETO_GENRES = [27, 10749, 99, 16, 28, 53, 35, 18, 878, 80]
const RUNTIME_OPTIONS = [
  { value: null, label: 'Any' },
  { value: 100, label: '1h 40m' },
  { value: 120, label: '2h' },
  { value: 150, label: '2h 30m' },
]
const BALLOT_SIZE = 10

const DEFAULT_FILTERS: GroupFilters = { mood: 'crowd', maxRuntime: null, vetoGenres: [], unseenOnly: true, avoidDivisive: false }

type RankedPick = GroupPick<MovieNightCandidate>

function formatRuntime(minutes: number | null): string | null {
  if (!minutes) return null
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

function movieFacts(movie: MovieNightCandidate): string {
  return [
    formatYear(movie.releaseDate),
    formatRuntime(movie.runtime),
    movie.genreIds.map(id => GENRE_NAMES[id]).filter(Boolean).slice(0, 2).join(', '),
  ].filter(Boolean).join(' · ')
}

const pillClass = (active: boolean) => [
  'min-h-11 rounded-full px-4 text-sm font-semibold transition-colors duration-150',
  active ? 'bg-ns-text text-ns-bg' : 'bg-ns-surface-2 text-ns-muted hover:bg-ns-surface-3 hover:text-ns-text',
].join(' ')

/** Slides rows to their new rank when the group or filters change the order. */
function useFlipList(order: string) {
  const listRef = useRef<HTMLOListElement>(null)
  const positions = useRef(new Map<string, number>())

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) {
      positions.current = new Map()
      return
    }
    const animate = document.documentElement.dataset.motion === 'on'
    const origin = list.getBoundingClientRect().top
    const next = new Map<string, number>()

    list.querySelectorAll<HTMLElement>('[data-flip-id]').forEach(row => {
      const id = row.dataset.flipId as string
      const top = row.getBoundingClientRect().top - origin
      const previous = positions.current.get(id)
      next.set(id, top)
      if (!animate || positions.current.size === 0) return
      if (previous === undefined) {
        row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
      } else if (Math.abs(previous - top) > 1) {
        row.animate(
          [{ transform: `translateY(${previous - top}px)` }, { transform: 'none' }],
          { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
        )
      }
    })
    positions.current = next
  }, [order])

  return listRef
}

function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl text-left"
    >
      <span className="text-sm text-ns-text">{label}</span>
      <span
        aria-hidden="true"
        className={`relative h-6 w-10 flex-shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-ns-secondary' : 'bg-ns-surface-3'}`}
      >
        <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-ns-text transition-transform duration-200 ease-[var(--ns-ease-snap)] ${on ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  )
}

/** One bar per person, so the group can see who a pick is really for. */
function MemberFits({ pick, people }: { pick: RankedPick; people: Map<string, MovieNightParticipant> }) {
  return (
    <ul className="space-y-3" aria-label="Predicted match for each person">
      {pick.members.map((member, index) => {
        const person = people.get(member.userId)
        if (!person) return null
        return (
          <li key={member.userId} className="flex items-center gap-3">
            <Avatar src={person.avatarUrl} username={person.username} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-semibold text-ns-text">
                  {person.isViewer ? 'You' : person.username}
                  {(member.wants || member.seen) && (
                    <span className="font-normal text-ns-muted"> · {member.seen ? 'seen it' : 'on their list'}</span>
                  )}
                </span>
                <span className="tabular-nums text-ns-muted">{member.match}%</span>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ns-surface-3">
                <div
                  className={`h-full rounded-full ${member.match >= 45 ? 'bg-ns-secondary' : 'bg-ns-warning'} ${styles.meter} ${styles.barGrow}`}
                  style={{ '--i': Math.min(index, 7), transform: `scaleX(${member.match / 100})` } as CSSProperties}
                />
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function TopPick({ pick, reason, people, onRemove }: {
  pick: RankedPick
  reason: string
  people: Map<string, MovieNightParticipant>
  onRemove: () => void
}) {
  const movie = pick.candidate
  return (
    <section aria-labelledby="movie-night-top-pick" className="rounded-3xl bg-ns-surface">
      <div key={movie.tmdbId} className={`grid gap-6 p-6 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-8 sm:p-8 lg:p-10 ${styles.cardIn}`}>
        <Link
          href={`/movie/${movie.tmdbId}`}
          aria-label={`Open ${movie.title}`}
          className="group relative mx-auto block aspect-[2/3] w-40 self-start overflow-hidden rounded-xl bg-ns-surface-2 sm:w-full"
        >
          <Image
            src={tmdbImageUrl(movie.posterPath, 'w342')}
            alt=""
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            sizes="(max-width: 640px) 160px, 200px"
            priority
          />
        </Link>

        <div className="min-w-0">
          <Badge variant="success" size="md">Best for this group · {pick.groupFit}% fit</Badge>
          <h2 id="movie-night-top-pick" className="mt-3 break-words font-display text-3xl text-ns-text sm:text-4xl">{movie.title}</h2>
          <p className="mt-2 text-base text-ns-muted">{movieFacts(movie)}</p>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-ns-text">{reason}</p>
          <div className="mt-6 max-w-md"><MemberFits pick={pick} people={people} /></div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button href={`/movie/${movie.tmdbId}`} variant="outline">View movie</Button>
            <Button onClick={onRemove} variant="ghost">
              <CloseIcon size={14} />
              Not this one
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}

function BallotRow({ pick, rank, reason, people, onRemove }: {
  pick: RankedPick
  rank: number
  reason: string
  people: Map<string, MovieNightParticipant>
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const movie = pick.candidate
  const detailId = `movie-night-fit-${movie.tmdbId}`

  return (
    <article data-flip-id={movie.tmdbId} className="py-4">
      <div className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-4">
        <Link
          href={`/movie/${movie.tmdbId}`}
          aria-hidden="true"
          tabIndex={-1}
          className="relative block aspect-[2/3] overflow-hidden rounded-lg bg-ns-surface-2"
        >
          <Image src={tmdbImageUrl(movie.posterPath, 'w185')} alt="" fill className="object-cover" sizes="64px" />
        </Link>
        <div className="min-w-0">
          <h3 className="font-heading text-lg font-bold leading-tight">
            <Link href={`/movie/${movie.tmdbId}`} className="text-ns-text transition-colors hover:text-ns-secondary-readable">
              <span className="tabular-nums text-ns-subtle">{rank}.</span> {movie.title}
            </Link>
          </h3>
          <p className="mt-1 text-sm text-ns-muted">{movieFacts(movie)}</p>
          <p className="mt-1 hidden text-sm leading-relaxed text-ns-muted sm:block">{reason}</p>
          <button
            type="button"
            onClick={() => setOpen(value => !value)}
            aria-expanded={open}
            aria-controls={detailId}
            className="-ml-2 mt-1 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm font-semibold text-ns-secondary-readable sm:min-h-10"
          >
            {pick.groupFit}% group fit
            <ChevronIcon direction="down" size={14} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${movie.title} from the ballot`}
          className="flex h-11 w-11 items-center justify-center rounded-full text-ns-muted transition-colors duration-150 hover:bg-ns-surface-2 hover:text-ns-text"
        >
          <CloseIcon size={15} />
        </button>
      </div>
      {open && (
        <div id={detailId} className="mt-3 max-w-md sm:pl-20">
          <p className="mb-3 text-sm leading-relaxed text-ns-muted sm:hidden">{reason}</p>
          <MemberFits pick={pick} people={people} />
        </div>
      )}
    </article>
  )
}

export default function MovieNightPlanner({ seed }: { seed: MovieNightSeed }) {
  const router = useRouter()
  const [sessionName, setSessionName] = useState('Movie night')
  const [selectedIds, setSelectedIds] = useState<string[]>(() => seed.participants.map(person => person.id).slice(0, 4))
  const [filters, setFilters] = useState<GroupFilters>(DEFAULT_FILTERS)
  const [removedIds, setRemovedIds] = useState<number[]>([])
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [error, setError] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)

  const people = useMemo(() => new Map(seed.participants.map(person => [person.id, person])), [seed.participants])
  const nameOf = (id: string) => {
    const person = people.get(id)
    return person?.isViewer ? 'You' : person?.username ?? 'Someone'
  }
  const hasFriends = seed.participants.length > 1

  const ballot = useMemo(() => buildBallot(
    rankForGroup(seed.candidates.filter(candidate => !removedIds.includes(candidate.tmdbId)), selectedIds, filters),
    BALLOT_SIZE,
  ), [filters, removedIds, seed.candidates, selectedIds])
  const [topPick, ...others] = ballot
  const listRef = useFlipList(others.map(pick => pick.candidate.tmdbId).join(','))

  const update = (change: Partial<GroupFilters>) => setFilters(current => ({ ...current, ...change }))
  const remove = (id: number) => setRemovedIds(current => [...current, id])

  function togglePerson(id: string) {
    setSelectedIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  }

  function toggleGenre(id: number) {
    update({ vetoGenres: filters.vetoGenres.includes(id) ? filters.vetoGenres.filter(value => value !== id) : [...filters.vetoGenres, id] })
  }

  async function startLiveRoom() {
    if (ballot.length < 2 || creatingRoom) return
    setCreatingRoom(true)
    setError('')
    try {
      const response = await fetch('/api/movie-night/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: sessionName,
          ...filters,
          candidates: ballot.map(pick => ({
            tmdbId:      pick.candidate.tmdbId,
            title:       pick.candidate.title,
            posterPath:  pick.candidate.posterPath,
            releaseDate: pick.candidate.releaseDate,
            genreIds:    pick.candidate.genreIds,
            runtime:     pick.candidate.runtime,
            voteAverage: pick.candidate.voteAverage,
            groupFit:    pick.groupFit,
            explanation: describeGroupPick(pick),
          })),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Could not open the room. Try again.')

      window.localStorage.setItem(`nospoilers:movie-night:${data.code}`, data.token)
      router.push(`/movie-night/${data.code}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open the room. Try again.')
      setCreatingRoom(false)
    }
  }

  function openRoomByCode(event: React.FormEvent) {
    event.preventDefault()
    if (joinCode.length !== 6) {
      setJoinError('Room codes have 6 characters.')
      return
    }
    router.push(`/movie-night/${joinCode}`)
  }

  function resetFilters() {
    setFilters({ ...DEFAULT_FILTERS, mood: filters.mood })
    setRemovedIds([])
  }

  const activeFilters = (filters.maxRuntime !== null ? 1 : 0) + filters.vetoGenres.length
    + (filters.unseenOnly ? 0 : 1) + (filters.avoidDivisive ? 1 : 0)
  const thinProfiles = seed.participants.filter(person => selectedIds.includes(person.id) && person.signals < 5)

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-16">
      <PageHeader
        title="Movie night."
        description="Pick who is watching. Every film is scored for each person, then ranked so nobody gets stuck with a film they will not enjoy."
        actions={(
          <form onSubmit={openRoomByCode} noValidate>
            <div className="flex h-12 items-center rounded-full bg-ns-surface p-1 focus-within:ring-1 focus-within:ring-ns-text">
              <input
                value={joinCode}
                onChange={event => { setJoinCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)); setJoinError('') }}
                placeholder="Have a room code?"
                aria-label="Room code"
                aria-invalid={joinError ? true : undefined}
                aria-describedby={joinError ? 'movie-night-join-error' : undefined}
                autoComplete="off"
                className="h-full w-44 min-w-0 flex-1 rounded-full bg-transparent px-4 text-base text-ns-text placeholder:text-ns-subtle focus:outline-none"
              />
              <button type="submit" className="h-full rounded-full bg-ns-surface-3 px-5 text-sm font-semibold text-ns-text">Join</button>
            </div>
            {joinError && <p id="movie-night-join-error" role="alert" className="mt-2 px-4 text-sm text-ns-danger">{joinError}</p>}
          </form>
        )}
      />

      <section aria-labelledby="movie-night-group" className="mt-8 rounded-3xl bg-ns-surface p-6 sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <h2 id="movie-night-group" className="font-heading text-xl font-bold text-ns-text">Who is watching?</h2>
          <Button href="/friends/find" variant="ghost" size="sm" className="hover:bg-ns-surface-2">
            <FriendsIcon size={15} />
            Find friends
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {seed.participants.map(person => {
            const selected = selectedIds.includes(person.id)
            return (
              <button
                key={person.id}
                type="button"
                onClick={() => togglePerson(person.id)}
                aria-pressed={selected}
                className={`flex min-h-14 max-w-full items-center gap-3 rounded-full py-1.5 pl-2 pr-5 text-left transition-colors duration-150 ${selected ? 'bg-ns-text text-ns-bg' : 'bg-ns-surface-2 text-ns-text hover:bg-ns-surface-3'}`}
              >
                <Avatar src={person.avatarUrl} username={person.username} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{person.isViewer ? 'You' : person.username}</span>
                  <span className={`block truncate text-xs ${selected ? 'text-ns-bg' : 'text-ns-muted'}`}>
                    {person.topGenres.slice(0, 2).join(', ') || 'No taste data yet'}
                  </span>
                </span>
                {selected && <CheckIcon size={15} className="flex-shrink-0" />}
              </button>
            )
          })}
        </div>
        {!hasFriends && (
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ns-muted">
            Watching with others? Open a room below and share the code. When voting starts, the ballot is rebuilt for every signed-in member who joined.
          </p>
        )}
        {thinProfiles.length > 0 && (
          <p className="mt-4 text-sm text-ns-muted">
            We know very little about {thinProfiles.map(person => nameOf(person.id) === 'You' ? 'your taste' : `${person.username}'s taste`).join(' and ')}, so those matches are rough. Rating a few films fixes that.
          </p>
        )}

        <h2 className="mt-7 font-heading text-xl font-bold text-ns-text">What is the mood?</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {MOODS.map(option => (
            <button
              key={option.key}
              type="button"
              onClick={() => update({ mood: option.key })}
              aria-pressed={filters.mood === option.key}
              className={pillClass(filters.mood === option.key)}
            >
              {option.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFiltersOpen(open => !open)}
            aria-expanded={filtersOpen}
            aria-controls="movie-night-filters"
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-ns-text transition-colors duration-150 hover:bg-ns-surface-2"
          >
            <FilterIcon size={16} />
            Limits
            {activeFilters > 0 && <span className="rounded-full bg-ns-accent px-2 text-xs tabular-nums text-ns-secondary-foreground">{activeFilters}</span>}
            <ChevronIcon direction="down" size={15} className={`transition-transform duration-200 ${filtersOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {filtersOpen && (
          <div id="movie-night-filters" className="mt-6 grid gap-6 border-t border-ns-border pt-6 lg:grid-cols-3">
            <div>
              <h3 className="mb-3 text-sm font-semibold text-ns-text">Longest runtime</h3>
              <div className="flex flex-wrap gap-2">
                {RUNTIME_OPTIONS.map(option => (
                  <button
                    key={option.label}
                    type="button"
                    onClick={() => update({ maxRuntime: option.value })}
                    aria-pressed={filters.maxRuntime === option.value}
                    className={pillClass(filters.maxRuntime === option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold text-ns-text">Not tonight</h3>
              <div className="flex flex-wrap gap-2">
                {VETO_GENRES.map(id => {
                  const active = filters.vetoGenres.includes(id)
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleGenre(id)}
                      aria-pressed={active}
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors duration-150 ${active ? 'bg-ns-danger/10 text-ns-danger' : 'bg-ns-surface-2 text-ns-muted hover:bg-ns-surface-3 hover:text-ns-text'}`}
                    >
                      {active && <CloseIcon size={12} />}
                      {GENRE_NAMES[id]}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="divide-y divide-ns-border">
              <Toggle label="Only films nobody has seen" on={filters.unseenOnly} onToggle={() => update({ unseenOnly: !filters.unseenOnly })} />
              <Toggle label="Skip films anyone may dislike" on={filters.avoidDivisive} onToggle={() => update({ avoidDivisive: !filters.avoidDivisive })} />
            </div>
          </div>
        )}
      </section>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {selectedIds.length === 0 ? (
            <EmptyState className="rounded-3xl" title="Choose who is watching" description="Select at least one person above to see picks." />
          ) : topPick ? (
            <TopPick
              pick={topPick}
              reason={explainGroupPick(topPick, nameOf)}
              people={people}
              onRemove={() => remove(topPick.candidate.tmdbId)}
            />
          ) : seed.candidates.length === 0 ? (
            <EmptyState
              className="rounded-3xl"
              title="No picks yet"
              description="Rate a few films or save some to your watchlist, and picks for your group will appear here."
              action={<Button href="/ratings">Rate films</Button>}
            />
          ) : (
            <EmptyState
              className="rounded-3xl"
              title="Nothing fits those limits"
              description="Every film was ruled out by a runtime, genre, or already-seen limit."
              action={<Button onClick={resetFilters} variant="outline">Clear limits</Button>}
            />
          )}

          {others.length > 0 && (
            <section aria-labelledby="movie-night-ballot" className="rounded-3xl bg-ns-surface px-5 py-6 sm:px-8 sm:py-8">
              <h2 id="movie-night-ballot" className="font-display text-2xl text-ns-text sm:text-3xl">Also on the ballot</h2>
              <p className="mt-1 text-sm text-ns-muted">A mix with something for each person. Remove a film and the next best takes its place.</p>
              <ol ref={listRef} className="mt-3 divide-y divide-ns-border">
                {others.map((pick, index) => (
                  <li key={pick.candidate.tmdbId}>
                    <BallotRow
                      pick={pick}
                      rank={index + 2}
                      reason={explainGroupPick(pick, nameOf)}
                      people={people}
                      onRemove={() => remove(pick.candidate.tmdbId)}
                    />
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24">
          <section className="rounded-3xl bg-ns-tile-rose p-6 sm:p-8">
            <h2 className="font-display text-2xl text-ns-text">Cannot agree? Vote.</h2>
            <p className="mt-2 text-base leading-relaxed text-ns-muted">
              Everyone votes in private on their own phone. Friends without an account can join too.
            </p>
            <div className="mt-5">
              <Input id="movie-night-name" label="Room name" value={sessionName} maxLength={40} onChange={event => setSessionName(event.target.value)} />
            </div>
            <Button onClick={startLiveRoom} loading={creatingRoom} disabled={ballot.length < 2} size="lg" className="mt-4 w-full">
              Open a voting room
              <ArrowRightIcon size={17} />
            </Button>
            {error && <p role="alert" className="mt-3 text-sm font-semibold text-ns-danger">{error}</p>}
          </section>

          <MovieNightIcebreaker
            players={seed.participants
              .filter(person => selectedIds.includes(person.id))
              .map(person => ({ id: person.id, label: person.isViewer ? 'You' : person.username }))}
          />
        </aside>
      </div>
    </div>
  )
}
