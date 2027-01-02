'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { ArrowRightIcon, CloseIcon, TrashIcon } from '@/components/icons'
import dynamic from 'next/dynamic'
import type { Reply } from './picks'
import { isAccountRequest, type Proposal } from '@/lib/lumi-agent'
import { extractTastes, refine, type Brief } from '@/lib/lumi'

type PersonalReply = Reply & { brief?: Brief; changes?: string[]; anchorId?: number; proposal?: Proposal; links?: { title: string; href: string }[] }
type Message = PersonalReply & { role: 'user' | 'assistant' }
type ProContext = { avatarName: string; silhouette: string; energy: string; watchProgress: number }
const PickFeedback = dynamic(() => import('./LumiTools').then(module => module.PickFeedback))
const TrackPicks = dynamic(() => import('./LumiTools').then(module => module.TrackPicks))
const TasteMemory = dynamic(() => import('./TasteMemory').then(module => module.TasteMemory))

const Conversation = createContext<((context?: ProContext) => ReactNode) | null>(null)

export function LumiConversation(context: ProContext) {
  const renderChat = useContext(Conversation)
  return renderChat?.(context) ?? null
}

function Spark() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 28 28" fill="currentColor">
      <path d="M12 3Q13 13 23 15Q13 16 12 27Q10 16 1 15Q10 13 12 3M22 0Q22 6 28 6Q22 7 22 13Q21 7 16 6Q21 6 22 0"/>
    </svg>
  )
}

export default function Lumi({ children }: { children: ReactNode }) {
  const { data, status } = useSession()
  const pathname = usePathname()
  const full = pathname === '/pro/lumi'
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
  const visible = full || open
  const live = full || data?.user.hasProAccess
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
    if (visible && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages, busy, visible, full])

  useEffect(() => {
    if (!open || full) return
    input.current?.focus()
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        closePanel()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [open, full])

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

  async function send(text: string, context?: ProContext) {
    const content = text.trim()
    if (!ready || busy || !content) return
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
      const generalChat = live && /^(who |explain |tell me about|what is |how does |can you explain)/i.test(content)
      const personal = owner && !generalChat && !/^(find a movie:|more like (?!this)|similar to )/i.test(content) &&
        (!live || fresh || movie || prior || followUp || /watch\s?list|double feature|recommend|what should i watch|i (love|hate|prefer)|remember|too (slow|serious)|under \d/i.test(content))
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
      } else if (!live || tool) {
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
          body: JSON.stringify({ context, messages: next.slice(-12).map(({ role, content }) => ({ role, content: content.slice(0, 1200) })) }),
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
  const chat = (context?: ProContext) => (
    <>
      <div ref={log} role="log" aria-label="Conversation with Lumi" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 text-sm leading-relaxed">
        <div className="rounded-2xl rounded-tl-sm bg-ns-surface-2 px-4 py-3">
          {owner ? 'Try “Find three movies under two hours from my watchlist and make a collection called Friday”. You’ll review changes here.' : 'Tell me a mood or try “More like Arrival” for a spoiler-free pick.'}
          {live && !full && <Link href="/pro/lumi" onClick={() => setOpen(false)} className="mt-2 block font-semibold text-ns-secondary-readable">Open full chat →</Link>}
        </div>
        {ready && messages.map((message, index) => (
          <div key={index} className={message.role === 'user' ? 'ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-ns-secondary px-4 py-3 text-ns-secondary-foreground' : 'space-y-2'}>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
            {message.films?.map((film, position) => (
              <div key={film.id} className="space-y-1.5">
                <Link href={`/movie/${film.id}`} onClick={() => setOpen(false)} className="flex items-center justify-between gap-2 rounded-xl border border-ns-border bg-ns-surface-2 p-3 hover:border-ns-secondary">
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
              onClick={() => setOpen(false)}>{link.title} →</Link>)}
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
      <div className="space-y-3 border-t border-ns-border p-4">
        {visible && ready && owner && <TasteMemory key={owner} changes={changes} />}
        <div className="flex gap-2 overflow-x-auto whitespace-nowrap pb-1">
          {prompts.map(prompt => (
            <button key={prompt} disabled={!ready || busy} onClick={() => void send(prompt, context)} className="rounded-full bg-ns-surface-2 px-3 py-2 text-xs font-semibold hover:bg-ns-surface-3 disabled:opacity-50">{prompt}</button>
          ))}
          {full && messages.length > 0 && <button disabled={busy} className="px-2 text-xs" onClick={() => setMessages([])}>Clear conversation</button>}
          <button disabled={busy || !ready} onClick={() => { setDraft('Find a movie: '); input.current?.focus() }} className="rounded-full bg-ns-surface-2 px-3 py-2 text-xs font-semibold hover:bg-ns-surface-3">Find a movie</button>
        </div>
        <form onSubmit={event => { event.preventDefault(); void send(draft, context) }} className="flex items-center rounded-2xl bg-ns-bg p-1.5 ring-1 ring-ns-border focus-within:ring-ns-secondary-readable">
          <textarea ref={input} rows={1} aria-label="Message Lumi" maxLength={900} value={ready ? draft : ''}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void send(draft, context)
              }
            }}
            placeholder="Ask Lumi…" className="min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-base outline-none" />
          <button aria-label="Send message" disabled={!ready || busy || !draft.trim()} className="grid size-11 place-items-center rounded-xl bg-ns-secondary text-ns-secondary-foreground disabled:bg-ns-surface-3 disabled:text-ns-muted">
            <ArrowRightIcon className="-rotate-90" size={19} />
          </button>
        </form>
      </div>
    </>
  )

  return (
    <Conversation.Provider value={chat}>
      {children}
      {!full && (
        <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 sm:bottom-6 sm:right-6 print:hidden">
          {open && (
            <section role="dialog" aria-label="NoSpoilers assistant" className="flex h-[min(580px,calc(100dvh-3rem-env(safe-area-inset-bottom)))] w-[min(390px,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-ns-border bg-ns-surface shadow-2xl">
              <header className="flex items-center gap-3 border-b border-ns-border bg-gradient-to-r from-ns-secondary/20 to-ns-surface px-4 py-3">
                <span className="text-ns-secondary-readable"><Spark /></span>
                <div className="flex-1">
                  <h2 className="font-display text-xl font-bold">Lumi</h2>
                  <p className="text-xs text-ns-muted">NoSpoilers assistant</p>
                </div>
                {messages.length > 0 && <button aria-label="Clear conversation" disabled={busy} onClick={() => setMessages([])} className="grid size-10 place-items-center rounded-full text-ns-muted hover:bg-ns-surface-3"><TrashIcon size={17} /></button>}
                <button aria-label="Close Lumi" onClick={closePanel} className="grid size-10 place-items-center rounded-full hover:bg-ns-surface-3"><CloseIcon size={20} /></button>
              </header>
              {chat()}
            </section>
          )}
          <button ref={launcher} aria-label="Ask Lumi, NoSpoilers assistant" aria-expanded={open} onClick={() => setOpen(true)}
            className={open ? 'hidden' : 'flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-ns-secondary p-3 font-bold text-ns-secondary-foreground shadow-lg ring-1 ring-ns-secondary-readable/50 transition hover:bg-ns-secondary-hover sm:px-5'}>
            <Spark /><span className="hidden sm:inline">Ask Lumi</span>
          </button>
        </div>
      )}
    </Conversation.Provider>
  )
}
