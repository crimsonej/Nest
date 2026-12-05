'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { History, Plus, Send, Sparkles, Trash2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import type { ReviewQuestion } from '@/lib/exam-prep'

interface Message {
  role: 'user' | 'assistant'
  content: string
  error?: boolean
  /** A fresh reply that is still being typed out on screen. */
  typing?: boolean
}

type ThinkingKind = 'chat' | 'explain' | 'help' | 'staff'

const THINKING_STEPS: Record<ThinkingKind, string[]> = {
  chat: ['Reading your question…', 'Looking at your results…', 'Thinking it through…', 'Writing a reply…'],
  explain: ['Looking at the question…', 'Working out the answer step by step…', 'Checking why each option is right or wrong…', 'Writing it up for you…'],
  help: ['Reading your question…', 'Looking through the Help page…', 'Finding the right steps…', 'Writing a reply…'],
  staff: ['Reading the question…', 'Going through the results…', 'Spotting patterns…', 'Writing a summary…'],
}

export interface ChelaSeed {
  /** Shown as the student's message. */
  message: string
  review?: ReviewQuestion
  /** Changes every time so the same question can be asked twice. */
  key: number
}

interface ChelaChatProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bankId?: string
  seed?: ChelaSeed | null
  /** Render inside the page (coordinator workspace) instead of as a floating panel. */
  inline?: boolean
  /** 'staff' gives Chela the bank's results and talks to the coordinator. */
  mode?: 'student' | 'staff'
  /** On the Help page Chela opens with set-up and lab questions. */
  topic?: 'study' | 'help'
}

const STARTERS = ['Which topic should I revise first?', 'Quiz me with 3 quick questions', 'Explain VLAN tagging simply', 'Give me tips for objective exams']
const HELP_STARTERS = ['eNSP says error 40. What do I do?', 'My router keeps showing ##### forever', 'How do I install eNSP on Windows 11 24H2?', 'Can I use eNSP on a MacBook?']
const STAFF_STARTERS = ['How are students doing this week?', 'Which topics are weakest and why?', 'Which students need help?', 'Which questions might be badly worded?', 'Which topics need more questions?']

/** Chela the study buddy: a floating chat panel. */
export function ChelaChat({ open, onOpenChange, bankId, seed, inline = false, mode = 'student', topic = 'study' }: ChelaChatProps) {
  const staff = mode === 'staff'
  const pathname = usePathname()
  // Links to Help articles go to this workspace's own Help page.
  const helpPath = `/${(pathname || '/student').split('/')[1] || 'student'}/help`
  const supabase = useMemo(() => createClient(), [])
  const [name, setName] = useState('Chela')
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [thinkingKind, setThinkingKind] = useState<ThinkingKind>('chat')
  const scrollToEnd = () => listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const lastSeed = useRef<number | null>(null)

  // Chat sessions: the conversation is saved, survives a refresh and can be reopened.
  const chatContext: 'study' | 'help' | 'staff' = staff ? 'staff' : topic === 'help' ? 'help' : 'study'
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [sessions, setSessions] = useState<{ id: string; title: string; updated_at: string }[]>([])
  const restored = useRef(false)
  const messagesRef = useRef<Message[]>([])
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const openSession = async (id: string) => {
    const { data } = await supabase.from('chela_messages').select('role, content').eq('session_id', id).order('created_at').limit(200)
    setMessages(((data as Message[]) || []).map((m) => ({ role: m.role, content: m.content })))
    setSessionId(id)
    setHistoryOpen(false)
  }

  const loadSessions = async () => {
    let query = supabase.from('chela_sessions').select('id, title, updated_at').eq('context', chatContext).order('updated_at', { ascending: false }).limit(30)
    if (bankId && chatContext !== 'help') query = query.eq('bank_id', bankId)
    const { data } = await query
    setSessions((data as typeof sessions) || [])
    return (data as typeof sessions) || []
  }

  // Reopen the latest chat (from the last two weeks) when the page loads.
  useEffect(() => {
    if (restored.current || enabled !== true) return
    restored.current = true
    loadSessions().then((list) => {
      const latest = list[0]
      // Never replace a conversation the person has already started (e.g. "Ask Chela" on a question).
      if (latest && Date.now() - new Date(latest.updated_at).getTime() < 14 * 24 * 60 * 60 * 1000 && messagesRef.current.length === 0) openSession(latest.id)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, bankId, chatContext])

  const newChat = () => {
    setMessages([])
    setSessionId(null)
    setHistoryOpen(false)
  }

  const deleteSession = async (id: string) => {
    if (!window.confirm('Delete this chat? This cannot be undone.')) return
    await supabase.from('chela_sessions').delete().eq('id', id)
    if (id === sessionId) newChat()
    loadSessions()
  }

  // Only show Chela when she can actually answer (switched on and has a key).
  useEffect(() => {
    fetch('/api/chela')
      .then((r) => r.json())
      .then((data) => {
        setName(data.name || 'Chela')
        setEnabled(Boolean(data.available))
      })
      .catch(() => setEnabled(false))
  }, [])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, loading])

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 150)
  }, [open])

  async function send(text: string, review?: ReviewQuestion, fresh = false) {
    const content = text.trim()
    if (!content || loading) return
    // A fresh chat (e.g. "Ask Chela" on a test question) does not carry the previous conversation.
    const next: Message[] = [...(fresh ? [] : messages.filter((m) => !m.error)), { role: 'user', content }]
    setMessages(next)
    setInput('')
    setThinkingKind(staff ? 'staff' : review ? 'explain' : topic === 'help' ? 'help' : 'chat')
    setLoading(true)
    try {
      const response = await fetch('/api/chela', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: next,
          session_id: fresh ? null : sessionId,
          bank_id: bankId,
          mode,
          help_path: helpPath,
          topic,
          review: review ? { prompt: review.prompt, options: review.options, correct: review.correct, chosen: review.chosen, topic_name: review.topic_name } : undefined,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || `${name} could not answer right now.`)
      setMessages((current) => [...current, { role: 'assistant', content: data.reply, typing: true }])
      if (typeof data.session_id === 'string') setSessionId(data.session_id)
      if (typeof data.remaining === 'number') setRemaining(data.remaining)
    } catch (error) {
      const fallback = `${name} is taking a short break. Please try again in a few minutes.`
      setMessages((current) => [...current, { role: 'assistant', content: staff && error instanceof Error ? error.message : (error instanceof Error && !/fetch|network|json|token|undefined/i.test(error.message) ? error.message : fallback), error: true }])
    } finally {
      setLoading(false)
    }
  }

  // A seed comes from "Ask Chela" on a reviewed question.
  useEffect(() => {
    if (!seed || lastSeed.current === seed.key) return
    lastSeed.current = seed.key
    onOpenChange(true)
    // A question from a test starts its own chat.
    restored.current = true
    setSessionId(null)
    send(seed.message, seed.review, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed])

  if (enabled === false && !inline) return null

  return (
    <>
      {!open && !inline && (
        <motion.button
          type="button"
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.96 }}
          onClick={() => onOpenChange(true)}
          className="fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-full bg-gradient-to-r from-primary to-secondary py-3 pl-3 pr-4 text-sm font-bold text-white shadow-xl"
          aria-label={`Ask ${name}, your study buddy`}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><Sparkles className="h-4 w-4" /></span>
          Ask {name}
        </motion.button>
      )}

      <AnimatePresence>
        {(open || inline) && (
          <motion.section
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className={inline
              ? 'flex h-[min(620px,75dvh)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-md'
              : 'fixed inset-x-3 bottom-3 z-[60] flex max-h-[min(640px,calc(100dvh-1.5rem))] flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[400px]'}
            aria-label={`${name}, study buddy chat`}
          >
            <header className="flex items-center gap-3 bg-gradient-to-r from-primary to-secondary px-4 py-3 text-white">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20"><Sparkles className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black">{name}</p>
                <p className="text-[11px] text-white/80">{staff ? 'Ask about results, topics and students' : 'Your study buddy'}{remaining !== null ? ` · ${remaining} messages left today` : ''}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!historyOpen) loadSessions()
                  setHistoryOpen((value) => !value)
                }}
                className={cn('rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white', historyOpen && 'bg-white/20 text-white')}
                aria-label="Past chats"
                aria-expanded={historyOpen}
                title="Past chats"
              >
                <History className="h-4 w-4" />
              </button>
              {(messages.length > 0 || historyOpen) && (
                <button type="button" onClick={newChat} className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white" aria-label="Start a new chat" title="New chat">
                  <Plus className="h-4 w-4" />
                </button>
              )}
              {!inline && (
                <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white" aria-label="Close chat">
                  <X className="h-5 w-5" />
                </button>
              )}
            </header>

            {historyOpen && (
              <div className="min-h-[240px] flex-1 overflow-y-auto px-3 py-3">
                <div className="mb-2 flex items-center justify-between px-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-text-muted">Past chats</p>
                  <button type="button" onClick={newChat} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10">
                    <Plus className="h-3.5 w-3.5" /> New chat
                  </button>
                </div>
                {sessions.length === 0 ? (
                  <p className="px-1 py-6 text-center text-sm text-text-muted">No saved chats yet.</p>
                ) : (
                  <ul className="space-y-1">
                    {sessions.map((item) => (
                      <li key={item.id} className={cn('group flex items-center gap-1 rounded-xl', item.id === sessionId && 'bg-primary/10')}>
                        <button type="button" onClick={() => openSession(item.id)} className="min-w-0 flex-1 rounded-xl px-3 py-2 text-left hover:bg-surface-hover">
                          <span className="block truncate text-sm font-semibold text-text-primary">{item.title}</span>
                          <span className="block text-[11px] text-text-muted">
                            {new Date(item.updated_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                          </span>
                        </button>
                        <button type="button" onClick={() => deleteSession(item.id)} className="rounded-lg p-2 text-text-muted opacity-70 hover:bg-danger/10 hover:text-danger group-hover:opacity-100" aria-label={`Delete chat: ${item.title}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div ref={listRef} className={cn('min-h-[240px] flex-1 space-y-3 overflow-y-auto px-4 py-4', historyOpen && 'hidden')} aria-live="polite">
              {messages.length === 0 && (
                <div className="space-y-3">
                  <div className="rounded-2xl rounded-tl-md bg-surface-hover px-3.5 py-2.5 text-sm leading-relaxed">
                    {staff
                      ? <>Hi! I&apos;m {name}. I can see this bank&apos;s results and questions. Ask me how students are doing, which topics or students need attention, or how to improve the questions.</>
                      : <>Hi! I&apos;m {name} 👋 I can explain topics, help you understand questions you got wrong, and suggest what to revise. What are we studying?</>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(staff ? STAFF_STARTERS : topic === 'help' ? HELP_STARTERS : STARTERS).map((starter) => (
                      <button key={starter} type="button" onClick={() => send(starter)} className="rounded-full border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10">
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((message, i) => (
                <div key={i} className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                      message.role === 'user' ? 'rounded-tr-md bg-primary text-white' : message.error ? 'rounded-tl-md border border-danger/40 bg-danger/10 text-danger' : 'rounded-tl-md bg-surface-hover text-text-primary'
                    )}
                  >
                    {message.role === 'assistant' && !message.error ? (
                      message.typing ? (
                        <TypedReply
                          text={message.content}
                          onProgress={scrollToEnd}
                          onDone={() => setMessages((current) => current.map((item, index) => (index === i ? { ...item, typing: false } : item)))}
                        />
                      ) : (
                        <RichText text={message.content} />
                      )
                    ) : (
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    )}
                  </div>
                </div>
              ))}
              <AnimatePresence>{loading && <ThinkingBubble key="thinking" name={name} kind={thinkingKind} />}</AnimatePresence>
            </div>

            <form
              className="flex items-end gap-2 border-t border-border p-3"
              onSubmit={(event) => {
                event.preventDefault()
                send(input)
              }}
            >
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    send(input)
                  }
                }}
                rows={1}
                maxLength={1500}
                placeholder={`Ask ${name} anything about your topics…`}
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
                aria-label={`Message ${name}`}
              />
              <button type="submit" disabled={!input.trim() || loading} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-white transition-opacity disabled:opacity-40" aria-label="Send">
                <Send className="h-4 w-4" />
              </button>
            </form>
            <p className="px-4 pb-2 text-center text-[10px] text-text-muted">{name} can make mistakes. Check important facts with your notes.</p>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  )
}

/** Shown while Chela works: bouncing dots and what she is doing right now. */
function ThinkingBubble({ name, kind }: { name: string; kind: ThinkingKind }) {
  const reduceMotion = useReducedMotion()
  const steps = THINKING_STEPS[kind]
  const [step, setStep] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setStep((value) => Math.min(value + 1, steps.length - 1)), kind === 'explain' ? 3200 : 1800)
    return () => window.clearInterval(timer)
  }, [kind, steps.length])

  return (
    <motion.div
      className="flex items-start gap-2"
      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      role="status"
      aria-label={`${name} is thinking`}
    >
      <motion.span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-secondary text-white"
        animate={reduceMotion ? undefined : { scale: [1, 1.08, 1] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
      </motion.span>
      <div className="rounded-2xl rounded-tl-md bg-surface-hover px-3.5 py-2.5">
        <div className="flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map((dot) => (
            <motion.span
              key={dot}
              className="h-2 w-2 rounded-full bg-primary"
              animate={reduceMotion ? { opacity: [0.4, 1, 0.4] } : { y: [0, -5, 0], opacity: [0.5, 1, 0.5] }}
              transition={{ duration: 0.9, repeat: Infinity, delay: dot * 0.15, ease: 'easeInOut' }}
            />
          ))}
        </div>
        <AnimatePresence mode="wait">
          <motion.p
            key={step}
            className="mt-1.5 text-[11px] font-medium text-text-muted"
            initial={reduceMotion ? false : { opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
            transition={{ duration: 0.2 }}
          >
            {steps[step]}
          </motion.p>
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

/** Types a fresh reply out quickly (about 1–2 seconds whatever its length). Tap to show it all. */
function TypedReply({ text, onDone, onProgress }: { text: string; onDone: () => void; onProgress?: () => void }) {
  const reduceMotion = useReducedMotion()
  const [shown, setShown] = useState(reduceMotion ? text.length : 0)
  const doneRef = useRef(false)

  useEffect(() => {
    if (reduceMotion) {
      onDone()
      return
    }
    const step = Math.max(2, Math.ceil(text.length / 90))
    const timer = window.setInterval(() => {
      setShown((value) => {
        const next = Math.min(text.length, value + step)
        if (next >= text.length) window.clearInterval(timer)
        return next
      })
    }, 16)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  useEffect(() => {
    onProgress?.()
    if (shown >= text.length && !doneRef.current) {
      doneRef.current = true
      onDone()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])

  return (
    <div onClick={() => setShown(text.length)} className="cursor-text">
      <RichText text={text.slice(0, shown)} />
      {shown < text.length && <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 animate-pulse rounded-sm bg-primary align-baseline" aria-hidden="true" />}
    </div>
  )
}

/** Minimal, safe markdown: paragraphs, bullet/numbered lists, **bold**, `code`. */
function RichText({ text }: { text: string }) {
  const blocks: { type: 'p' | 'ul' | 'ol'; lines: string[] }[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/)
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/)
    const type = bullet ? 'ul' : numbered ? 'ol' : 'p'
    const content = bullet?.[1] ?? numbered?.[1] ?? line
    if (!content.trim()) {
      blocks.push({ type: 'p', lines: [] })
      continue
    }
    const last = blocks[blocks.length - 1]
    if (last && last.type === type && (type !== 'p' || last.lines.length)) last.lines.push(content)
    else blocks.push({ type, lines: [content] })
  }
  return (
    <div className="space-y-2">
      {blocks.filter((b) => b.lines.length).map((block, i) =>
        block.type === 'p' ? (
          <p key={i}>{block.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></Fragment>)}</p>
        ) : block.type === 'ul' ? (
          <ul key={i} className="list-disc space-y-1 pl-5">{block.lines.map((l, j) => <li key={j}><Inline text={l} /></li>)}</ul>
        ) : (
          <ol key={i} className="list-decimal space-y-1 pl-5">{block.lines.map((l, j) => <li key={j}><Inline text={l} /></li>)}</ol>
        )
      )}
    </div>
  )
}

function Inline({ text }: { text: string }) {
  // Bold first (it may wrap a link), then links and code.
  const parts = text.split(/(\*\*(?:[^*]|\*(?!\*))+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g)
  return (
    <>
      {parts.map((part, i) => {
        const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
        if (link) {
          const [, label, href] = link
          // Only links inside Nest or to https pages; anything else is shown as text.
          if (href.startsWith('/') && !href.startsWith('//')) {
            return <Link key={i} href={href} className="font-semibold text-primary underline underline-offset-2">{label}</Link>
          }
          if (href.startsWith('https://')) {
            return <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">{label}</a>
          }
          return <Fragment key={i}>{label}</Fragment>
        }
        // Bold text may itself contain a link or code.
        return part.startsWith('**') && part.endsWith('**') ? <strong key={i}><Inline text={part.slice(2, -2)} /></strong>
        : part.startsWith('`') && part.endsWith('`') ? <code key={i} className="rounded bg-background px-1 py-0.5 font-mono text-[12px]">{part.slice(1, -1)}</code>
        : <Fragment key={i}>{part}</Fragment>
      })}
    </>
  )
}
