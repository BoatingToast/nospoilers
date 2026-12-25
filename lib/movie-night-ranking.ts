/**
 * Group ranking for Movie Night. Every film is scored for every person first
 * (see services/movie-night.ts); this module only decides how those individual
 * matches combine. It is pure so the planner can rerank instantly in the
 * browser and a live room can apply exactly the same rules on the server.
 */

export type MovieNightMood = 'crowd' | 'tense' | 'chill' | 'deep' | 'wildcard'

export interface GroupMemberFit {
  userId: string
  /** 1-99 predicted match for this person, or their own rating if they saw it. */
  match: number
  seen: boolean
  /** Already on this person's want-to-watch list. */
  wants: boolean
  /** Breaks one of this person's stated boundaries. */
  blocked: boolean
}

export interface GroupCandidate {
  tmdbId: number
  genreIds: number[]
  runtime: number | null
  /** 0-1 fit per mood, computed from the film's tone rather than its genre alone. */
  moods: Record<MovieNightMood, number>
  members: GroupMemberFit[]
}

export interface GroupFilters {
  mood: MovieNightMood
  maxRuntime: number | null
  vetoGenres: number[]
  unseenOnly: boolean
  /** Drop films that anyone is likely to dislike. */
  avoidDivisive: boolean
}

export interface GroupPick<T extends GroupCandidate> {
  candidate: T
  /** 1-99, what the group sees. */
  groupFit: number
  /** Ordering value: group fit plus mood and watchlist nudges. */
  value: number
  members: GroupMemberFit[]
  average: number
  lowest: number
}

/** Below this, a person is more likely than not to be bored. */
const LIKELY_DISLIKE = 45
/** Enough that a grim thriller cannot top a chill night, however loved it is. */
const MOOD_POINTS = 16
/** A film that is the opposite of tonight's mood only appears as a last resort. */
const OFF_MOOD = 0.2
const OFF_MOOD_PENALTY = 20
const WANTS_POINTS = 8
/** Nobody means a seven-hour film by "any length". */
const LONGEST_EVENING = 210

/**
 * Half average, half the least-happy person. A plain average happily picks a
 * film four people love and one hates; a pure minimum picks bland films.
 */
export function groupFit(matches: number[]): number {
  if (matches.length === 0) return 0
  const average = matches.reduce((sum, match) => sum + match, 0) / matches.length
  return average * 0.5 + Math.min(...matches) * 0.5
}

export function rankForGroup<T extends GroupCandidate>(
  candidates: T[],
  memberIds: string[],
  filters: GroupFilters,
): GroupPick<T>[] {
  if (memberIds.length === 0) return []
  const selected = new Set(memberIds)
  const vetoes = new Set(filters.vetoGenres)

  return candidates.flatMap(candidate => {
    const members = candidate.members.filter(member => selected.has(member.userId))
    if (members.length === 0 || members.some(member => member.blocked)) return []
    if (filters.unseenOnly && members.some(member => member.seen)) return []
    // Unknown facts fail a filter: a surprise 3-hour film ruins the night.
    if (filters.maxRuntime !== null && (!candidate.runtime || candidate.runtime > filters.maxRuntime)) return []
    if ((candidate.runtime ?? 0) > LONGEST_EVENING) return []
    if (vetoes.size > 0 && (candidate.genreIds.length === 0 || candidate.genreIds.some(id => vetoes.has(id)))) return []

    const matches = members.map(member => member.match)
    const lowest = Math.min(...matches)
    if (filters.avoidDivisive && lowest < LIKELY_DISLIKE) return []

    const fit = groupFit(matches)
    const mood = candidate.moods[filters.mood]
    const wants = members.filter(member => member.wants).length / members.length
    return [{
      candidate,
      members,
      lowest,
      average: matches.reduce((sum, match) => sum + match, 0) / matches.length,
      groupFit: Math.max(1, Math.min(99, Math.round(fit))),
      value: fit + (mood - 0.5) * MOOD_POINTS - (mood < OFF_MOOD ? OFF_MOOD_PENALTY : 0) + wants * WANTS_POINTS,
    }]
  }).sort((a, b) => b.value - a.value || a.candidate.tmdbId - b.candidate.tmdbId)
}

/**
 * Choose a ballot. Films are taken one at a time; after each, people it suits
 * count a little less, so nobody faces a ballot built for someone else. Later
 * films also give way when they repeat the genres already on the ballot.
 */
export function buildBallot<T extends GroupCandidate>(ranked: GroupPick<T>[], size: number): GroupPick<T>[] {
  const remaining = ranked.slice(0, Math.max(size * 5, 40))
  const ballot: GroupPick<T>[] = []
  const satisfied = new Map<string, number>()

  while (remaining.length > 0 && ballot.length < size) {
    let best = 0
    let bestValue = -Infinity
    remaining.forEach((pick, index) => {
      let weightTotal = 0
      let weighted = 0
      for (const member of pick.members) {
        const weight = 1 / (1 + (satisfied.get(member.userId) ?? 0))
        weightTotal += weight
        weighted += member.match * weight
      }
      const repeats = ballot.filter(other =>
        other.candidate.genreIds.length > 0 &&
        other.candidate.genreIds[0] === pick.candidate.genreIds[0]).length
      const value = pick.value + (weighted / weightTotal - pick.average) * 0.5 - Math.min(4, repeats) * 0.75
      if (value > bestValue) {
        best = index
        bestValue = value
      }
    })
    const [pick] = remaining.splice(best, 1)
    ballot.push(pick)
    for (const member of pick.members) {
      const gain = Math.max(0, member.match - 55) / 20
      satisfied.set(member.userId, (satisfied.get(member.userId) ?? 0) + gain)
    }
  }
  return ballot
}

/** For live rooms, where strangers may be present: names nobody. */
export function describeGroupPick({ members, lowest }: Pick<GroupPick<GroupCandidate>, 'members' | 'lowest'>): string {
  const strong = members.filter(member => member.match >= 65).length
  if (strong === members.length) return 'A strong match for everyone we could score.'
  if (strong > 0 && lowest >= LIKELY_DISLIKE) return 'A favorite for part of the room and a fair fit for the rest.'
  if (strong > 0) return 'A bold pick: some of you should love it, others less so.'
  return 'Common ground: a fair fit all round.'
}

function names(list: string[]): string {
  // "You" only opens a sentence; inside one it is "you", and goes last.
  const ordered = [...list.filter(name => name !== 'You'), ...list.filter(name => name === 'You').map(() => 'you')]
  return ordered.length < 2 ? ordered.join('') : `${ordered.slice(0, -1).join(', ')} and ${ordered[ordered.length - 1]}`
}

/** Say who it is for and who is compromising, in one or two short sentences. */
export function explainGroupPick(
  pick: Pick<GroupPick<GroupCandidate>, 'members' | 'lowest'>,
  nameOf: (userId: string) => string,
): string {
  const { members } = pick
  const wanting = members.filter(member => member.wants).map(member => nameOf(member.userId))
  const strong = members.filter(member => member.match >= 65).map(member => nameOf(member.userId))
  const weakest = nameOf([...members].sort((a, b) => a.match - b.match)[0]?.userId ?? '')
  const wants = wanting.length > 0 ? `Already on the list for ${names(wanting)}. ` : ''

  if (members.length === 1) return `${wants}${strong.length ? 'A strong match for your taste.' : 'A reasonable match for your taste.'}`
  if (strong.length === members.length) return `${wants}A strong match for everyone.`
  if (strong.length === 0) return `${wants}Common ground: nobody's favorite, but a fair fit for all of you.`
  return `${wants}Strongest for ${names(strong)}. ${weakest === 'You' ? 'You are' : `${weakest} is`} the one compromising.`
}
