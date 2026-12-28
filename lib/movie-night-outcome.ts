export type MovieNightOutcomeVote = 'watch' | 'maybe' | 'pass'

export interface MovieNightOutcomeCandidate {
  id: string
  position: number
  groupFit: number
  votes: { value: MovieNightOutcomeVote | string }[]
}

export type MovieNightOutcome =
  | { status: 'runoff'; matchedCandidateId: null; finalists: string[] }
  | { status: 'matched'; matchedCandidateId: string }
  | { status: 'no_match'; matchedCandidateId: null }
  | null

/**
 * Resolve a completed Movie Night ballot without exposing individual choices.
 * A unanimous Watch ends the ballot early; a completed all-Pass ballot has no
 * winner. Otherwise a Pass costs as much as a Watch earns, so a film the whole
 * room can live with beats one that some love and others rejected.
 */
export function decideMovieNightOutcome(
  candidates: MovieNightOutcomeCandidate[],
  participantCount: number,
): MovieNightOutcome {
  if (participantCount < 2 || candidates.length === 0) return null

  const unanimous = candidates.find(candidate =>
    candidate.votes.filter(vote => vote.value === 'watch').length === participantCount,
  )
  if (unanimous) return { status: 'matched', matchedCandidateId: unanimous.id }

  const allFinished = candidates.every(candidate => candidate.votes.length === participantCount)
  if (!allFinished) return null

  const hasPositiveVote = candidates.some(candidate =>
    candidate.votes.some(vote => vote.value === 'watch' || vote.value === 'maybe'),
  )
  if (!hasPositiveVote) return { status: 'no_match', matchedCandidateId: null }

  const score = (candidate: MovieNightOutcomeCandidate) => candidate.votes.reduce((total, vote) => {
    if (vote.value === 'watch') return total + 2
    if (vote.value === 'maybe') return total + 1
    return total - 2
  }, 0)

  const ranked = [...candidates].sort((a, b) =>
    score(b) - score(a) || b.groupFit - a.groupFit || a.position - b.position,
  )
  const best = ranked[0]
  if (ranked.length > 1 && score(best) === score(ranked[1])) {
    return { status: 'runoff', matchedCandidateId: null, finalists: ranked.slice(0, 2).map(c => c.id) }
  }

  return best ? { status: 'matched', matchedCandidateId: best.id } : null
}
