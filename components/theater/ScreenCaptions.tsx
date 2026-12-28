'use client'

import { useEffect, useMemo, useState } from 'react'
import { parseCaptions, reachedCaptions, type Cue } from '@/lib/caption-track'
import { hudControl } from './TheaterShared'

export function useScreenCaptions(video: HTMLVideoElement | null, track: string | null) {
  const [mode, setMode] = useState<'off' | 'cc' | 'recap'>('off')
  const [lines, setLines] = useState<Cue[]>([])
  const cues = useMemo(() => track ? parseCaptions(track) : [], [track])
  useEffect(() => {
    if (!video || !track || mode === 'off') return
    const player = video
    // Updating the room component redraws the theater controls. Only do it
    // when the visible dialogue changes, never for an idle playback tick.
    function sync() {
      const clock = player.currentTime
      const next = mode === 'recap' ? reachedCaptions(cues, clock).slice(-4) :
        cues.filter(c => c.start <= clock && c.end > clock)
      setLines(old => old.length === next.length && old.every((c, i) => c === next[i]) ? old : next)
    }
    sync()
    video.addEventListener('timeupdate', sync)
    return () => video.removeEventListener('timeupdate', sync)
  }, [mode, track, video, cues])
  if (!track || !video) return {}
  return {
    controls: <>
      <button aria-label="English captions" aria-pressed={mode === 'cc'} className={hudControl + ' aria-pressed:bg-white aria-pressed:text-black'}
        onClick={() => { setLines([]); setMode(mode === 'cc' ? 'off' : 'cc') }}>CC</button>
      <button aria-label="Last four captions" aria-pressed={mode === 'recap'} className={hudControl + ' aria-pressed:bg-white aria-pressed:text-black'}
        onClick={() => { setLines([]); setMode(mode === 'recap' ? 'off' : 'recap') }}>Catch up</button>
    </>,
    overlay: mode !== 'off' && (
      <div className="pointer-events-none absolute inset-x-3 bottom-32 z-10 max-h-[40vh] overflow-hidden mx-auto flex max-w-2xl flex-col justify-end text-center">
        {mode === 'recap' && <span className="bg-black/90 px-2 text-sm text-white">Recent dialogue · {lines.length ? 'Live' : 'No lines yet'}</span>}
        {lines.map((cue, i) => <p key={i} className="mx-auto w-fit max-w-full whitespace-pre-wrap break-words bg-black/90 px-3 py-1 text-base text-white sm:text-xl">{cue.text}</p>)}
      </div>
    ),
  }
}
