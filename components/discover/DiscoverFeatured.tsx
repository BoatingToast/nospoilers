'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ArrowRightIcon, StarIcon } from '@/components/icons'
import { tmdbImageUrl } from '@/lib/utils'
import PosterImage from './PosterImage'
import styles from './Cinema.module.css'

export interface FeaturedFilm {
  id: number
  title: string
  posterPath: string | null
  backdrop: string | null
  genres: string[]
  year: string
  rating: string | null
}

export default function DiscoverFeatured({ films }: { films: FeaturedFilm[] }) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [inView, setInView] = useState(false)
  const [holding, setHolding] = useState(false)
  const [canAnimate, setCanAnimate] = useState(false)
  const stage = useRef<HTMLElement>(null)
  const start = useRef<number | null>(null)
  const dragged = useRef(false)
  const count = films.length
  const film = films[index] ?? films[0]

  useEffect(() => {
    setCanAnimate(document.documentElement.dataset.motion === 'on')
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.4 })
    if (stage.current) observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!canAnimate || !playing || !inView || holding || count < 2) return
    const timer = window.setInterval(() => {
      if (document.hidden || document.documentElement.dataset.motionPaused) return
      setIndex(current => (current + 1) % count)
    }, 7000)
    return () => window.clearInterval(timer)
  }, [canAnimate, playing, inView, holding, count, index])

  function step(direction: number) {
    setIndex(current => (current + direction + count) % count)
  }

  if (!film) return null
  return (
    <section ref={stage} className={styles.stage} aria-labelledby="featured-film-title"
      onMouseEnter={() => setHolding(true)} onMouseLeave={() => setHolding(false)}
      onFocusCapture={() => setHolding(true)} onBlurCapture={() => setHolding(false)}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft') step(-1)
        if (event.key === 'ArrowRight') step(1)
      }}
      onPointerMove={event => {
        if (event.pointerType !== 'mouse' || !canAnimate || document.documentElement.dataset.motionPaused) return
        const rect = event.currentTarget.getBoundingClientRect()
        const x = (event.clientX - rect.left) / rect.width - 0.5
        const y = (event.clientY - rect.top) / rect.height - 0.5
        event.currentTarget.style.setProperty('--dx', x * 24 + 'px')
        event.currentTarget.style.setProperty('--dy', y * 18 + 'px')
      }}
    >
      {films.map((item, i) => {
        // Keep only neighboring backdrops mounted to limit image downloads.
        const distance = Math.abs(index - i)
        if (distance > 1 && distance < count - 1) return null
        const path = item.backdrop || item.posterPath
        return path && (
          <div key={item.id} className={styles.scene} data-active={index === i} aria-hidden>
            <Image src={tmdbImageUrl(path, item.backdrop ? 'w1280' : 'w500')} alt="" fill
              sizes="100vw" preload={i === 0} className={item.backdrop ? 'object-cover' : 'scale-125 object-cover blur-3xl'} />
          </div>
        )
      })}
      <div className={styles.interior}>
        <div className={styles.copy}>
          <p className="text-xs font-bold uppercase tracking-[.24em] text-white/80">In the spotlight</p>
          <div aria-live="polite" aria-atomic="true">
            <h2 id="featured-film-title" className="font-display">{film.title}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium text-white/85">
              <span>{film.year}</span>
              {film.rating && <span className="flex items-center gap-1.5"><StarIcon size={15} className="text-amber-300" />{film.rating}</span>}
              <span>{film.genres.join(' · ')}</span>
            </div>
          </div>
          <div className={styles.actions}>
            <Link href={`/movie/${film.id}`}>View movie <ArrowRightIcon size={17} /></Link>
            <Link href="/my-recommendations#tonight">Pick for tonight</Link>
          </div>
        </div>
        <div className={styles.orbit} role="group" aria-label="Featured films"
          onDragStart={event => event.preventDefault()}
          onPointerDown={event => {
            start.current = event.clientX
            dragged.current = false
            const target = event.target instanceof Element ? event.target.closest('a,button') : null
            const capture = target ?? event.currentTarget
            capture.setPointerCapture(event.pointerId)
          }}
          onPointerCancel={() => { start.current = null }}
          onPointerUp={event => {
            if (start.current === null) return
            const distance = event.clientX - start.current
            start.current = null
            if (Math.abs(distance) > 36) {
              dragged.current = true
              step(distance < 0 ? 1 : -1)
            }
          }}
          onClickCapture={event => {
            if (dragged.current && event.detail) {
              event.preventDefault()
              event.stopPropagation()
              dragged.current = false
            }
          }}
        >
          {films.map((item, i) => {
            const offset = (i - index + count) % count
            const slot = offset > count / 2 ? offset - count : offset
            const art = <PosterImage path={item.posterPath} size="w500" sizes="(max-width: 700px) 43vw, 25vw" preload={i === 0} />
            return (
              <div key={item.id} data-slot={slot} aria-hidden={Math.abs(slot) > 1} className={styles.poster}>
                {slot === 0
                  ? <Link href={`/movie/${item.id}`} aria-label={`View ${item.title}`}>{art}</Link>
                  : <button type="button" tabIndex={Math.abs(slot) > 1 ? -1 : 0} aria-label={`Show ${item.title}`} onClick={() => setIndex(i)}>{art}</button>}
              </div>
            )
          })}
        </div>
        {count > 1 && (
          <div className={styles.controls}>
            <button onClick={() => step(-1)} aria-label="Previous featured movie"><ArrowRightIcon size={18} className="rotate-180" /></button>
            <div className="flex items-center">
              {films.map((item, i) => (
                <button key={item.id} aria-pressed={index === i} aria-label={`Select ${item.title}`} onClick={() => setIndex(i)}><span /></button>
              ))}
            </div>
            <button onClick={() => step(1)} aria-label="Next featured movie"><ArrowRightIcon size={18} /></button>
            {canAnimate && <button onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause featured films' : 'Play featured films'}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
                <path d={playing ? 'M3 2h3v10H3zM8 2h3v10H8z' : 'M3 1l10 6-10 6z'} />
              </svg>
            </button>}
          </div>
        )}
      </div>
    </section>
  )
}
