'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ArrowRightIcon, ChevronIcon } from '@/components/icons'
import type { GalleryRoom } from './collection'
import type { GalleryControls } from './gallery'
import styles from './Cinema.module.css'

const arrows = [
  ['ArrowUp', 'up', 'Walk forward'],
  ['ArrowLeft', 'left', 'Turn left'],
  ['ArrowDown', 'down', 'Walk backward'],
  ['ArrowRight', 'right', 'Turn right'],
] as const

export default function DiscoverFeatured({ rooms }: { rooms: GalleryRoom[] }) {
  const stage = useRef<HTMLElement>(null)
  const mount = useRef<HTMLDivElement>(null)
  const controls = useRef<GalleryControls | null>(null)
  const currentRoom = useRef(0)
  const [roomIndex, setRoomIndex] = useState(0)
  const [selected, select] = useState(0)
  const [view, setView] = useState<'loading' | 'walking' | 'error'>('loading')
  const [sound, setSound] = useState(false)
  const room = rooms[roomIndex] ?? rooms[0]
  const film = room.films[selected] ?? room.films[0]

  useEffect(() => {
    const host = mount.current
    if (!host) return
    let disposed = false
    // A lost graphics context should preserve the current exhibition and
    // the ability to walk. Rebuild in CSS and restore the current room.
    function start(software: boolean) {
      import('./gallery').then(({ createGallery }) => {
        if (disposed || !host) return
        const recover = () => {
          if (disposed) return
          controls.current?.dispose()
          controls.current = null
          setSound(false)
          if (!software) start(true)
          else setView('error')
        }
        try {
          const api = createGallery(host, rooms, select, recover, software)
          controls.current = api
          if (currentRoom.current) api.changeRoom(currentRoom.current)
          setView('walking')
        } catch (error) {
          console.error('Film museum setup failed', error)
          recover()
        }
      }).catch(() => { if (!disposed) setView('error') })
    }
    start(false)
    return () => {
      disposed = true
      controls.current?.dispose()
      controls.current = null
    }
  }, [rooms])

  function changeRoom(index: number) {
    currentRoom.current = index
    setRoomIndex(index)
    select(0)
    controls.current?.changeRoom(index)
    mount.current?.focus({ preventScroll: true })
  }

  return (
    <section ref={stage} className={styles.gallery} aria-label="Walkable film museum">
      <div ref={mount} className={styles.viewport} tabIndex={view === 'walking' ? 0 : -1}
        aria-label="Use the arrow keys to walk and turn. Drag to look around. Select a poster to inspect it." />
      <div className={styles.header}>
        <div>
          <p className={styles.label}>Film museum</p>
          <div className={styles.picker}>
            <select aria-label="Choose gallery" value={roomIndex} disabled={view === 'loading'} onChange={event => changeRoom(Number(event.target.value))}>
              {rooms.map((item, i) => <option key={item.title} value={i}>{item.title}</option>)}
            </select>
            <ChevronIcon direction="down" size={18} />
          </div>
        </div>
        <div className={styles.tools}>
          <a href="#catalog" onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen()
          }}>Browse list ↓</a>
          {view === 'walking' && <>
            <button type="button" aria-label="Spatial ambience" aria-pressed={sound}
              onClick={() => setSound(controls.current?.toggleAudio() ?? false)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
                <path d="M3 9h4l5-4v14l-5-4H3z" />
                <path d={sound ? 'M16 8q4 4 0 8M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'} />
              </svg>
            </button>
            {typeof document !== 'undefined' && document.fullscreenEnabled &&
              <button type="button" aria-label="Toggle fullscreen" onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen()
                else void stage.current?.requestFullscreen()
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" />
                </svg>
              </button>}
          </>}
        </div>
      </div>
      {view === 'walking' ? (
        <div className={styles.pad} role="group" aria-label="Walk through gallery">
          {arrows.map(([key, direction, label]) => (
            <button key={key} type="button" aria-label={label}
              onPointerDown={event => {
                if (event.button !== 0) return
                event.currentTarget.setPointerCapture(event.pointerId)
                controls.current?.press(key, true)
              }}
              onPointerUp={() => controls.current?.press(key, false)}
              onPointerCancel={() => controls.current?.press(key, false)}
              onLostPointerCapture={() => controls.current?.press(key, false)}
              onClick={event => {
                if (!event.detail) controls.current?.step(key)
              }}>
              <ChevronIcon direction={direction} size={20} />
            </button>
          ))}
        </div>
      ) : (
        <div className={styles.loading} role="status">
          {view === 'loading' ? 'Entering the museum…' : (
            <button type="button" onClick={() => window.location.reload()}>Reload film museum ↻</button>
          )}
        </div>
      )}
      <div className={styles.caption}>
        <div aria-live="polite" aria-atomic="true">
          <p className={styles.label}>{[film.year, ...film.genres, film.rating && '★ ' + film.rating].filter(Boolean).join('   ·   ')}</p>
          <h2 className="font-display">{film.title}</h2>
        </div>
        <Link href={`/movie/${film.id}`}>View movie <ArrowRightIcon size={16} /></Link>
      </div>
      <div className={styles.guide}>
        {view === 'walking' && <span>↑ ↓ Walk · ← → Turn · Drag to look</span>}
        <Link href="/my-recommendations#tonight">Pick for tonight ↗</Link>
      </div>
    </section>
  )
}
