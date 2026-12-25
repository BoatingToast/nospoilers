/**
 * Themed groups: one per leading favourite ("Movies That Feel Like X") and one
 * for the member's strongest Movie DNA trait. Both are cuts of the shared
 * ranking, so a film shows the same match here as everywhere else.
 */

import { prisma } from '@/lib/db'
import { explainScore, loadTasteContext, rankForContext, type RankedMovie } from './taste-engine'
import type { DNAScores, RecPersona } from '@/types'

// ─── DNA trait display config ─────────────────────────────────────────────────

const DNA_TRAIT_PERSONAS: Record<
  keyof DNAScores,
  { title: string; icon: string; description: string }
> = {
  complexityScore:      { title: 'Mind-Bending Films for Thinkers',  icon: '🧩', description: 'Layered stories that reward close attention' },
  emotionalImpactScore: { title: 'Emotionally Powerful Films',        icon: '❤️', description: 'Films that stay with you long after the credits' },
  suspenseScore:        { title: 'Edge-of-Your-Seat Thrillers',       icon: '⚡', description: 'Unrelenting tension from first frame to last' },
  darknessScore:        { title: 'Dark & Intense Cinema',             icon: '🌑', description: 'Films that don\'t flinch from the human condition' },
  actionScore:          { title: 'High-Octane Action',                icon: '💥', description: 'Kinetic cinema built for the big screen' },
  humorScore:           { title: 'Brilliantly Funny Films',           icon: '😄', description: 'Smart comedy with real cinematic craft' },
  realismScore:         { title: 'Grounded Realist Drama',            icon: '🎯', description: 'Cinema that feels like lived experience' },
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function getRecPersonas(userId: string): Promise<RecPersona[]> {
  const [context, profile] = await Promise.all([
    loadTasteContext(userId),
    prisma.tasteProfile.findUnique({ where: { userId } }),
  ])
  if (!context || context.favorites.length === 0) return []

  const { ranked, model } = await rankForContext(context)
  const used = new Set<number>()
  const present = (items: RankedMovie[]) => items.map(item => {
    used.add(item.movie.id)
    return {
      tmdbId:      item.movie.id,
      title:       item.movie.title,
      posterPath:  item.movie.posterPath,
      releaseDate: item.movie.releaseDate,
      matchScore:  item.score.match,
      explanation: explainScore(item, model),
    }
  })

  const personas: RecPersona[] = []
  for (const favorite of context.favorites) {
    if (personas.length >= 3) break
    const strength = (item: RankedMovie) => item.score.because.find(link => link.id === favorite.id)?.strength ?? 0
    const related = ranked
      .filter(item => !used.has(item.movie.id) && strength(item) > 0)
      .sort((a, b) => (strength(b) + b.score.value) - (strength(a) + a.score.value))
      .slice(0, 5)
    if (related.length < 3) continue
    personas.push({
      id:          `like-${favorite.id}`,
      title:       `Movies That Feel Like ${favorite.title}`,
      icon:        '🎬',
      description: `The closest matches to ${favorite.title}, ordered by your taste`,
      movies:      present(related),
    })
  }

  if (profile) {
    const traits = Object.keys(DNA_TRAIT_PERSONAS) as (keyof DNAScores)[]
    const topTrait = traits.reduce((best, key) => profile[key] > profile[best] ? key : best, traits[0])
    const matching = ranked
      .filter(item => !used.has(item.movie.id) && item.vibe[topTrait] >= 6.5)
      .slice(0, 5)
    if (profile[topTrait] >= 6 && matching.length >= 3) {
      personas.push({ id: `trait-${topTrait}`, ...DNA_TRAIT_PERSONAS[topTrait], movies: present(matching) })
    }
  }
  return personas
}
