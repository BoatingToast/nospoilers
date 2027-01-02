'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'

const filters = ['Scary imagery', 'Fighting', 'Family distress', 'Over 90 min'] as const
type Sensitivity = typeof filters[number]
type Pick = { id: number; title: string; year: number; reason: string; review: string; flags: Sensitivity[] }

// Editorial selections. Keep plot details and third-party review text off the shelf.
const films: Pick[] = [
  { id: 227973, title: 'The Peanuts Movie', year: 2015, reason: 'Gentle schoolyard humor and a familiar comic-strip look.', review: 'snoopy-and-charlie-brown-the-peanuts-movie', flags: ['Scary imagery', 'Fighting'] },
  { id: 11870, title: 'Big Fat Liar', year: 2002, reason: 'A brisk live-action comedy for fans of elaborate pranks.', review: 'big-fat-liar', flags: ['Fighting'] },
  { id: 8392, title: 'My Neighbor Totoro', year: 1988, reason: 'A slower pace, lush landscapes and room to daydream.', review: 'my-neighbor-totoro', flags: ['Scary imagery', 'Family distress'] },
  { id: 116149, title: 'Paddington', year: 2014, reason: 'Warm live-action comedy with plenty of physical humor.', review: 'paddington', flags: ['Scary imagery', 'Fighting', 'Family distress', 'Over 90 min'] },
  { id: 12, title: 'Finding Nemo', year: 2003, reason: 'Bright underwater animation with a fast adventure rhythm.', review: 'finding-nemo-3d', flags: ['Scary imagery', 'Fighting', 'Family distress', 'Over 90 min'] },
  { id: 137106, title: 'The Lego Movie', year: 2014, reason: 'Fast visual jokes for builders and grown-ups alike.', review: 'lego-movie-the', flags: ['Scary imagery', 'Fighting', 'Family distress', 'Over 90 min'] },
  { id: 263109, title: 'Shaun the Sheep Movie', year: 2015, reason: 'Almost wordless slapstick for a mixed-language group.', review: 'shaun-the-sheep-movie', flags: ['Scary imagery', 'Family distress'] },
]

export function useFamilyFilms() {
  const [avoid, setAvoid] = useState<Sensitivity[]>([])
  const picks = useMemo(() => films.filter(film => !film.flags.some(flag => avoid.includes(flag))), [avoid])
  return { avoid, setAvoid, picks }
}

export default function FamilyNight({ avoid, setAvoid, picks }: ReturnType<typeof useFamilyFilms>) {
  return (
    <section aria-labelledby="family-night" className="border-y border-ns-border py-8">
      <h2 id="family-night" className="font-display text-3xl text-ns-text">Family movie night</h2>
      <fieldset className="mt-4 flex flex-wrap gap-2">
        <legend className="mb-3 text-sm text-ns-muted">What should we skip? Choose all that apply.</legend>
        {filters.map(flag => (
          <button key={flag} type="button" aria-pressed={avoid.includes(flag)}
            className="min-h-11 rounded-full bg-ns-surface-2 px-4 text-sm font-semibold text-ns-text aria-pressed:bg-ns-text aria-pressed:text-ns-bg"
            onClick={() => setAvoid(prev => prev.includes(flag) ? prev.filter(f => f !== flag) : [...prev, flag])}>
            {avoid.includes(flag) && '✓ '}{flag}
          </button>
        ))}
      </fieldset>
      <p role="status" className="mt-4 text-sm text-ns-muted">{picks.length} of {films.length} picks · Editorial filters cover common concerns. Parent reviews contain spoilers.</p>
      {!picks.length && <button onClick={() => setAvoid([])} className="mt-3 text-ns-secondary-readable underline">Clear filters to see all films</button>}
      <ul className="mt-3 grid auto-cols-[82%] grid-flow-col snap-x gap-5 overflow-x-auto pb-3 sm:auto-cols-[44%] lg:auto-cols-[30%]">
        {picks.map(film => (
          <li key={film.id} className="snap-start border-t border-ns-border py-4">
            <Link className="block hover:underline" href={`/movie/${film.id}`}>
              <strong className="text-lg text-ns-text">{film.title}</strong> <span className="text-sm text-ns-muted">{film.year}</span>
              <span className="mt-1 block text-sm leading-relaxed text-ns-muted">{film.reason}</span>
            </Link>
            <a className="mt-2 inline-block py-1 text-sm text-ns-secondary-readable hover:underline" target="_blank" rel="noreferrer"
              href={`https://childrenandmedia.org.au/movie-reviews/movies/${film.review}`}>Parent review ↗</a>
          </li>
        ))}
      </ul>
    </section>
  )
}
