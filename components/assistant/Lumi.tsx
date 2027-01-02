'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import dynamic from 'next/dynamic'
import s from './Lumi.module.css'
import LumiCore from './LumiCore'
import { ArrowRightIcon, CloseIcon, TrashIcon, MovieDnaIcon, WatchlistIcon, SearchIcon, RatingsIcon, FilmIcon } from '@/components/icons'
import type { Reply } from './picks'
import { isAccountRequest, type Proposal } from '@/lib/lumi-agent'
import { extractTastes, refine, type Brief } from '@/lib/lumi'

type PersonalReply = Reply & { brief?: Brief; changes?: string[]; anchorId?: number; proposal?: Proposal; links?: { title: string; href: string }[] }
type Message = PersonalReply & { role: 'user' | 'assistant' }
const TasteTwin = dynamic(() => import('./TasteTwin'))
const PickFeedback = dynamic(() => import('./LumiTools').then(module => module.PickFeedback))
const TrackPicks = dynamic(() => import('./LumiTools').then(module => module.TrackPicks))
const TasteMemory = dynamic(() => import('./TasteMemory').then(module => module.TasteMemory))

const TasteLab = dynamic(() => import('@/components/pro/taste/WhyDidILoveThat'))
type Tool = 'chat' | 'twin' | 'taste' | 'demo'
const OpenLab = createContext<(() => void) | null>(null)

export function OpenTasteLab() {
  const openLab = useContext(OpenLab)
  return <button className="mb-6 text-ns-secondary-readable" onClick={() => openLab?.()}>Explore why you loved a film with Lumi →</button>
}

export default function Lumi({ children }: { children: ReactNode }) {
  const { data, status } = useSession()
  const pathname = usePathname()
  const owner = data?.user?.id
  const key = 'nospoilers-lumi-' + (owner ?? 'guest')
  const [loaded, setLoaded] = useState('')
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [view, setView] = useState<Tool>('chat')
  const back = useRef<HTMLButtonElement>(null)
  const contentArea = useRef<HTMLDivElement>(null)
  const currentMovie = pathname.match(/^\/movie\/(\d+)$/)?.[1]
  const ready = loaded === key && status !== 'loading'

  useEffect(() => {
    if (status === 'loading') return
    let history: Message[] = []
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || '[]')
      if (Array.isArray(saved) && saved.every(m => typeof m?.content === 'string' &&
        ['user', 'assistant'].includes(m.role) && (!m.films || Array.isArray(m.films) &&
          m.films.every((film: { id: number; title: string }) => Number.isSafeInteger(film?.id) && typeof film.title === 'string')))) {
        history = saved
      }
    } catch {
      // Session storage can be disabled.
    }
    setMessages(history)
    setDraft('')
    setBusy(false)
    setLoaded(key)
    return () => request.current?.abort()
  }, [key, status])

  useEffect(() => {
    if (!ready) return
    try {
      sessionStorage.setItem(key, JSON.stringify(messages))
    } catch {
      // Keep chatting in memory when storage is unavailable.
    }
  }, [key, ready, messages])

  useEffect(() => {
    if (open && log.current && messages.length) log.current.scrollTop = log.current.scrollHeight
  }, [messages, busy, open, view])

  useEffect(() => {
    if (!open) return
    if (view === 'chat') input.current?.focus({ preventScroll: true })
    if (view !== 'chat') {
      contentArea.current?.scrollTo(0, 0)
      back.current?.focus()
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        closePanel()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [open, view])

  useEffect(() => {
    const url = new URL(window.location.href)
    const tool = url.searchParams.get('lumi')
    if (tool !== 'chat' && tool !== 'demo') return
    setView(tool)
    setOpen(true)
    url.searchParams.delete('lumi')
    window.history.replaceState(window.history.state, '', url)
  }, [pathname])

  function closePanel() {
    setOpen(false)
    requestAnimationFrame(() => launcher.current?.focus())
  }

  async function decide(proposal: Proposal, action: 'confirm' | 'cancel') {
    if (!ready || busy) return
    setBusy(true)
    const controller = new AbortController()
    request.current = controller
    try {
      const response = await fetch('/api/lumi/confirm', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: proposal.id, action }),
      })
      const result = await response.json()
      if (controller.signal.aborted) return
      setMessages(previous => [...previous, {
        role: 'assistant', content: result.content, changes: [],
        links: result.href ? [{ title: 'View changes', href: result.href }] : [],
      }])
      if (response.ok && action === 'confirm') window.dispatchEvent(new Event('lumi-taste-change'))
    } catch {
      if (!controller.signal.aborted) setMessages(previous => [...previous, {
        role: 'assistant', content: 'I couldn’t verify the result. Check the destination before trying again.', changes: [],
      }])
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  async function send(text: string) {
    const content = text.trim()
    if (!ready || busy || !content) return
    if (/^(?:open |show )?taste (?:twin|lab)[!.]?$/i.test(content)) {
      setView(/twin/i.test(content) ? 'twin' : 'taste')
      setDraft('')
      return
    }
    const next: Message[] = [...messages.slice(-38), { role: 'user', content }]
    setMessages(next)
    setDraft('')
    setBusy(true)
    input.current?.focus()
    const controller = new AbortController()
    request.current = controller
    const signal = controller.signal
    const seen = messages.flatMap(message => message.films?.map(film => film.id) ?? [])
    const last = messages.slice().reverse().find(message => message.brief)
    const tracking = !!owner && /\b(?:notify me|let me know|track (?:this|daily)|keep (?:an eye out|looking)|every (?:day|morning)|daily (?:alert|picks?|matches)|alert me)\b/i.test(content)
    const account = !!owner && isAccountRequest(content)
    const previous = messages.slice().reverse().find(message => message.films?.length)?.films?.map(film => film.id)
    const explaining = !account && /^(why|how did you|what made you)/i.test(content) && last?.films?.length
    const followUp = /^(another|more options|try again|something else|too serious|too slow|lighter|shorter|faster|less |more )/i.test(content)
    const fresh = /^(start over|reset|new search|use my ratings|pick for tonight|more like this|my watchlist)/i.test(content)
    const prior = fresh ? undefined : last?.brief
    const movie = currentMovie && (account || /more like this|pac(e|ing)|slow|drag/i.test(content))
      ? Number(currentMovie) : !account && prior && !/watch\s?list/i.test(content) ? last?.anchorId : undefined
    let reply: PersonalReply
    try {
      const tool = /^(find a movie:|use my ratings|more like |similar to )/i.test(content)
      const generalChat = !!owner && /^(who |explain |tell me about|what is |how does |can you explain)/i.test(content)
      const personal = owner && !generalChat && !/^(find a movie:|more like (?!this)|similar to )/i.test(content) &&
        (fresh || movie || prior || followUp || /watch\s?list|double feature|recommend|what should i watch|i (love|hate|prefer)|remember|too (slow|serious)|under \d/i.test(content))
      if (tracking && last?.brief && /^(?:track (?:this|daily)|keep (?:an eye out|looking)|notify me|alert me|let me know)(?: daily| about (?:these|this)| when (?:there are )?more(?: match(?:es)?)?)?[!.]?$/i.test(content)) {
        reply = {
          content: 'Review your search below. Choose Track daily to turn on alerts.',
          brief: last.brief, films: [], changes: [],
        }
      } else if (explaining && last?.films) {
        reply = {
          content: last.films.map(film => film.title + ' — ' + film.detail).join('\n\n'),
          changes: [],
        }
      } else if (tracking || account || personal) {
        const response = await fetch('/api/lumi', {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: content, movie, previous, seen: fresh ? [] : seen, brief: prior }),
        })
        if (response.ok) {
          reply = await response.json()
          if (tracking && reply.brief && !reply.proposal) reply.content += '\nReview the search and choose Track daily to start alerts.'
        }
        else if (response.status === 429) reply = { content: 'Please wait a minute before asking for more picks.' }
        else reply = { content: 'I couldn’t load your personal picks. Please try again.' }
      } else if (currentMovie && content === 'More like this') {
        const { similarMovies } = await import('./picks')
        if (signal.aborted) return
        reply = await similarMovies(Number(currentMovie), 'this movie', seen, signal)
      } else if (!owner || tool) {
        const brief = refine(prior ?? { tastes: [] }, content)
        const requestText = tool ? content : [
          content, ...brief.tastes.filter(key => !key.startsWith('-')), brief.limit && 'under ' + brief.limit + ' min',
        ].filter(Boolean).join(' ')
        const { pick } = await import('./picks')
        if (signal.aborted) return
        reply = { ...await pick(requestText, seen, signal), brief: tool ? undefined : brief }
      } else {
        const response = await fetch('/api/pro/concierge', {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: next.slice(-12).map(({ role, content }) => ({ role, content: content.slice(0, 1200) })) }),
        })
        const payload = await response.json()
        if (response.ok && payload.message) reply = { content: payload.message }
        else if (response.status === 503 || response.status === 403) {
          const { pick } = await import('./picks')
          if (signal.aborted) return
          const fallback = await pick(content, seen, signal)
          reply = { ...fallback, content: 'Live AI is offline. ' + fallback.content }
        }
        else reply = { content: 'Live chat is busy. Please try again in a few minutes.' }
      }
    } catch {
      reply = { content: 'I couldn’t reach that service. Try again or ask for a cozy pick.' }
    }
    if (signal.aborted) return
    setMessages([...next, { role: 'assistant', ...reply }])
    setBusy(false)
  }

  const prompts = ['Pick for tonight', 'Something cozy', 'Double feature']
  if (currentMovie) prompts.unshift('More like this')
  if (owner) {
    prompts.unshift('My watchlist', 'My stats', 'My ratings', 'My collections', 'My recommendations', 'My notifications', 'What can you do?')
    if (currentMovie) prompts.unshift('Add this to my watchlist', 'Mark this watched', 'Check the pacing')
  }
  const latest = ready ? messages.at(-1) : undefined
  const changes = latest?.changes ?? (latest?.role === 'assistant' ? extractTastes(messages.at(-2)?.content ?? '') : [])
  if (latest?.brief && owner && !latest.proposal) prompts.unshift('Too serious', 'Too slow', 'Start over')
  if (owner && latest?.films?.length && !latest.proposal) {
    prompts.unshift('Add #1 to my watchlist', 'Save these to a new collection called Movie night')
  }
  function chat() {
    return (
    <>
      <div ref={log} role="log" aria-label="Conversation with Lumi" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm leading-relaxed sm:p-6">
        {ready && messages.length === 0 && <div className={s.home}>
          <LumiCore />
          <h3>What’s on your mind?</h3>
          <p>{owner ? 'Plan a night, explore your taste or manage your library.' : 'Tell me a mood or try a sample movie night.'}</p>
          <div className={s.grid}>
            <button onClick={() => setView('twin')}><MovieDnaIcon size={20} />Taste Twin</button>
            <button onClick={() => void send(currentMovie ? 'More like this' : 'Pick for tonight')}><FilmIcon size={20} />{currentMovie ? 'More like this' : 'Pick for tonight'}</button>
            {owner ? <button onClick={() => void send('My watchlist')}><WatchlistIcon size={20} />My watchlist</button>
              : <button onClick={() => { setDraft('Find a movie: '); input.current?.focus() }}><SearchIcon size={20} />Find a movie</button>}
            {owner ? <button onClick={() => setView('taste')}><RatingsIcon size={20} />Taste Lab</button>
              : <Link href="/login" onClick={closePanel}><RatingsIcon size={20} />Sign in</Link>}
          </div>
        </div>}
        {ready && messages.map((message, index) => (
          <div key={index} className={message.role === 'user' ? 'ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-ns-secondary px-4 py-3 text-ns-secondary-foreground' : 'space-y-2'}>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
            {message.films?.map((film, position) => (
              <div key={film.id} className="space-y-1.5">
                <Link href={`/movie/${film.id}`} onClick={closePanel} className="flex items-center justify-between gap-2 rounded-xl border border-ns-border bg-ns-surface-2 p-3 hover:border-ns-secondary">
                  <span>{owner && (message.films?.length ?? 0) > 1 && <span className="mr-2 text-xs text-ns-muted">#{position + 1}</span>}<strong>{film.title}</strong> {film.year || ''}
                    {film.detail && <span className="block text-xs leading-5 text-ns-muted">{film.detail}</span>}
                  </span>
                  <ArrowRightIcon size={16} className="shrink-0 text-ns-secondary-readable" />
                </Link>
                {owner && message.brief && !message.proposal && <PickFeedback id={film.id} title={film.title} />}
              </div>
            ))}
            {owner && index === messages.length - 1 && message.brief && !message.anchorId && !message.proposal && message.films &&
              <TrackPicks brief={message.brief} seen={messages.flatMap(entry => entry.films?.map(film => film.id) ?? [])} />}
            {message.links?.map(link => <Link key={link.href} className="block font-medium underline" href={link.href}
              onClick={closePanel}>{link.title} →</Link>)}
            {owner && message.proposal && <div className="space-y-2 rounded-2xl border border-ns-secondary p-3">
              <strong className="block [overflow-wrap:anywhere]">{message.proposal.summary}</strong>
              {index === messages.length - 1 ? <>
                <p className="text-xs text-ns-muted">Preview expires in 10 minutes.</p>
                <div className="flex gap-2">
                  <button disabled={busy} onClick={() => void decide(message.proposal!, 'confirm')}
                    className="rounded-xl bg-ns-secondary px-4 py-2 font-semibold text-ns-secondary-foreground">Confirm change</button>
                  <button disabled={busy} onClick={() => void decide(message.proposal!, 'cancel')}
                    className="rounded-xl border border-ns-border px-4 py-2">Cancel</button>
                </div>
              </> : <span className="text-xs text-ns-muted">Past preview</span>}
            </div>}
          </div>
        ))}
        {busy && <p role="status" className="text-ns-secondary-readable">Lumi is thinking…</p>}
      </div>
      <div className={s.deck}>
        {open && ready && owner && <TasteMemory onReview={() => setView('taste')} key={owner} changes={changes} />}
        <div className="flex min-w-0 gap-2 overflow-x-auto whitespace-nowrap pb-1">
          {prompts.filter(prompt => messages.length || !['My watchlist', 'Pick for tonight', 'More like this'].includes(prompt)).map(prompt => (
            <button key={prompt} disabled={!ready || busy} onClick={() => void send(prompt)} className="rounded-full bg-ns-surface-2 px-3 py-2 text-xs font-semibold hover:bg-ns-surface-3 disabled:opacity-50">{prompt}</button>
          ))}
          {(messages.length > 0) && <button disabled={busy || !ready} onClick={() => { setDraft('Find a movie: '); input.current?.focus() }} className="rounded-full bg-ns-surface-2 px-3 py-2 text-xs font-semibold hover:bg-ns-surface-3">Find a movie</button>}
        </div>
        <form onSubmit={event => { event.preventDefault(); void send(draft) }} className="flex items-center rounded-2xl bg-ns-bg p-1.5 ring-1 ring-ns-border focus-within:ring-ns-secondary-readable">
          <textarea ref={input} rows={1} aria-label="Message Lumi" maxLength={900} value={ready ? draft : ''}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void send(draft)
              }
            }}
            placeholder="Ask Lumi anything about movies…" className="min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-base outline-none" />
          <button aria-label="Send message" disabled={!ready || busy || !draft.trim()} className="grid size-11 place-items-center rounded-xl bg-ns-secondary text-ns-secondary-foreground disabled:bg-ns-surface-3 disabled:text-ns-muted">
            <ArrowRightIcon className="-rotate-90" size={19} />
          </button>
        </form>
      </div>
    </>
    )
  }

  return (
    <OpenLab.Provider value={() => { setView('taste'); setOpen(true) }}>
      {children}
        <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-[80] sm:bottom-6 sm:right-6 print:hidden">
          {open && (
            <section role="dialog" aria-label="NoSpoilers assistant" className={s.panel + ' ' + s.popup}>
              <header className={s.bar}>
                <span className={s.core} aria-hidden="true" />
                <h2>Lumi</h2>
                {view === 'chat' && messages.length > 0 && <>
                  <button onClick={() => setView('twin')}>Taste Twin</button>
                  {owner && <button onClick={() => setView('taste')}>Taste Lab</button>}
                </>}
                {view !== 'chat' && <button ref={back} onClick={() => setView('chat')}>← Chat</button>}
                {messages.length > 0 && view === 'chat' && <button aria-label="Clear conversation" disabled={busy} onClick={() => setMessages([])}><TrashIcon size={17} /></button>}
                <button aria-label="Close Lumi" onClick={closePanel}><CloseIcon size={20} /></button>
              </header>
              {view === 'chat' ? chat() : (
                <div ref={contentArea} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-sm sm:p-7">
                  {view === 'twin'
                    ? <TasteTwin key={key} member={!!owner} close={closePanel} />
                    : owner && ready
                      ? <TasteLab key={key + view} userId={owner} demo={view === 'demo'} onDemo={() => setView('demo')} />
                      : <Link href="/login" onClick={closePanel}>Sign in to open Taste Lab →</Link>}
                </div>
              )}
            </section>
          )}
          <button ref={launcher} aria-label="Ask Lumi, NoSpoilers assistant" aria-expanded={open} onClick={() => { setView('chat'); setOpen(true) }}
            className={open ? 'hidden' : s.launch}>
            <span className={s.core} /><span className="hidden sm:inline">Ask Lumi</span>
          </button>
        </div>
    </OpenLab.Provider>
  )
}
