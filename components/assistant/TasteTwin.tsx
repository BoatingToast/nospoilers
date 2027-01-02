'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { genreName } from '@/lib/taste/catalog'
import { modes, simulate, type TwinData } from '@/lib/lumi-twin'
import s from './Lumi.module.css'

const sample: TwinData = {
  preferences: [], ratings: [],
  queue: [
    { tmdbId: 8392, title: 'My Neighbor Totoro', runtime: 86, genreIds: [16, 10751, 14] },
    { tmdbId: 329865, title: 'Arrival', runtime: 116, genreIds: [878, 18] },
    { tmdbId: 419430, title: 'Get Out', runtime: 104, genreIds: [27, 53] },
    { tmdbId: 76, title: 'Before Sunrise', runtime: 101, genreIds: [10749, 18] },
  ],
}

export default function TasteTwin({ member, close }: { member: boolean; close: () => void }) {
  const [data, setData] = useState<TwinData | null>(member ? null : sample)
  const [failed, setFailed] = useState(false)
  const [minutes, setMinutes] = useState(120)
  const [mode, setMode] = useState<keyof typeof modes>('Familiar')
  const [skip, setSkip] = useState(0)
  useEffect(() => {
    if (!member) return
    const controller = new AbortController()
    fetch('/api/lumi/twin', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!controller.signal.aborted) setData(result)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [member])

  const picks = data ? simulate(data, minutes, mode) : []
  const pick = picks[skip]
  const baseline = data && simulate(data, minutes, 'Familiar')[0]
  const unknown = data?.queue.filter(film => !film.runtime).length
  return <div className={s.twin}>
    <h3>Taste Twin</h3>
    {!data ? <p role="status">{failed ? 'I couldn’t load your library. Reopen Taste Twin to retry.' : 'Reading your watchlist…'}</p> : <>
      <p>{member ? `${data.ratings.length} recent ratings · ${data.queue.length} unrated films in your queue · ${data.preferences.length} genre preferences`
        : <>Sample watchlist · <Link href="/login" onClick={close}>Sign in to use your library</Link></>}</p>
      <label>Time tonight <strong>{minutes} min</strong>
        <input type="range" min={60} max={300} step={5} value={minutes}
          onChange={event => { setMinutes(Number(event.target.value)); setSkip(0) }} />
      </label>
      <div className={s.modes}>
        {(Object.keys(modes) as (keyof typeof modes)[]).map(key =>
          <button key={key} aria-pressed={key === mode} onClick={() => { setMode(key); setSkip(0) }}>{key}</button>)}
      </div>
      <div aria-live="polite" className={s.result}>
        {pick ? <>
          <small>{skip + 1} / {picks.length} · {pick.film.runtime} min</small>
          <Link href={'/movie/' + pick.film.tmdbId} onClick={close}>{pick.film.title} ↗</Link>
          <p>{pick.match && `${genreName(pick.match)} fits this mood. `}
            {pick.saved && `You saved a preference for ${genreName(pick.saved)}. `}
            {pick.strongest && `Your ${pick.strongest.count} ${genreName(pick.strongest.id)} ratings average above your usual score. `}
            {!pick.match && !pick.saved && !pick.strongest && 'This fits your time budget. I have limited evidence for a taste match.'}</p>
          {mode !== 'Familiar' && !skip && baseline && baseline.film.tmdbId !== pick.film.tmdbId &&
            <p>With your usual preferences, I’d pick {baseline.film.title}.</p>}
          {picks.length > 1 && <button onClick={() => setSkip((skip + 1) % picks.length)}>Try another →</button>}
        </> : <p>{data.queue.length ? 'No eligible films. Try more time or review your saved genre exclusions.' : 'Add unwatched films to your watchlist to try a scenario.'}</p>}
      </div>
      <p>Uses genre patterns and saved genre choices. Skips genres marked “Less” and films missing runtimes ({unknown}). Changes here last for this preview only.</p>
    </>}
  </div>
}
