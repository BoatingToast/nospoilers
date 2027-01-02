'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import Image from 'next/image'
import { tmdbImageUrl } from '@/lib/utils'
import { RadarShelf, PickFeedback } from '@/components/assistant/LumiTools'
import type { Reply } from '@/components/assistant/picks'

export function useLumiFilms() {
  const { data } = useSession()
  const owner = data?.user.id
  const [result, setResult] = useState<{ owner: string; films: Reply['films'] }>()
  useEffect(() => {
    if (!owner) return
    let controller: AbortController
    async function refresh() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      try {
        const response = await fetch('/api/lumi', {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ discover: true, text: '' }),
        })
        if (!response.ok) throw new Error()
        const { films } = await response.json()
        if (!signal.aborted && owner) setResult({ owner, films })
      } catch {
        if (!signal.aborted) setResult(undefined)
      }
    }
    void refresh()
    window.addEventListener('lumi-taste-change', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('lumi-taste-change', refresh)
    }
  }, [owner])
  return { owner, films: result?.owner === owner ? result?.films : undefined }
}

export default function LumiShelf({ owner, films }: ReturnType<typeof useLumiFilms>) {
  if (!owner) return null
  const radar = <RadarShelf key={owner} owner={owner} />
  if (!films?.length) return radar
  return (
  <>
    {radar}
    <section aria-label="Lumi picks">
      <h2 className="font-display text-3xl text-ns-text sm:text-4xl">Picked for you by Lumi</h2>
      <div className="mt-4 flex snap-x gap-3 overflow-x-auto pb-3">
        {films.map(film => (
          <div className="w-[185px] shrink-0 snap-start space-y-2" key={film.id}>
            <Link href={'/movie/' + film.id}
              className="group block rounded-xl">
              <div className="relative mb-2 aspect-[2/3] overflow-hidden rounded-xl bg-ns-surface">
                <Image src={tmdbImageUrl(film.posterPath ?? null, 'w342')} fill alt="" sizes="185px"
                  className="object-cover transition-transform group-hover:scale-105 motion-reduce:transform-none" />
              </div>
              <strong className="font-heading group-hover:text-ns-secondary-readable">{film.title}</strong>
              <span className="ml-1 text-sm text-ns-muted">{film.year || ''}</span>
              <p className="mt-1 text-xs leading-5 text-ns-muted">{film.detail}</p>
            </Link>
            <PickFeedback id={film.id} title={film.title} />
          </div>
        ))}
      </div>
    </section>
    </>
  )
}
