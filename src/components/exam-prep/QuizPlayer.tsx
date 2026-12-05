'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, Clock, Flag, LayoutGrid, Loader2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { Button } from '../ui/Button'
import { useToast } from '@/hooks/useToast'
import { errorMessage, studentError, formatDuration, groupByKind, kindLabel, optionLetter, questionHint, type AttemptReview, type QuestionKind, type StartedAttempt } from '@/lib/exam-prep'

interface QuizPlayerProps {
  attempt: StartedAttempt
  onFinished: (review: AttemptReview) => void
}

/**
 * Full-screen test in the style of vendor certification exams: one question at a time,
 * timer, flag for review, question grid, then submit. Leaving also submits, so the
 * cooldown cannot be dodged by closing the test.
 */
export function QuizPlayer({ attempt, onFinished }: QuizPlayerProps) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [mounted, setMounted] = useState(false)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [flagged, setFlagged] = useState<Set<string>>(new Set())
  const [submitting, setSubmitting] = useState(false)
  const [confirm, setConfirm] = useState<'submit' | 'leave' | null>(null)
  const [gridOpen, setGridOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const submittedRef = useRef(false)

  // Grouped like the Huawei papers: single choice, then multiple choice, then true or false.
  const questions = useMemo(() => groupByKind(attempt.questions), [attempt.questions])
  const sections = useMemo(() => {
    const list: { kind: QuestionKind; start: number; count: number }[] = []
    questions.forEach((q, i) => {
      const last = list[list.length - 1]
      if (last && last.kind === q.kind) last.count += 1
      else list.push({ kind: q.kind, start: i, count: 1 })
    })
    return list
  }, [questions])
  const question = questions[index]
  const remaining = Math.max(0, (new Date(attempt.deadline_at).getTime() - now) / 1000)
  const answeredCount = questions.filter((q) => (answers[q.id] || []).length > 0).length
  const selection = question ? answers[question.id] || [] : []

  useEffect(() => {
    setMounted(true)
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (submittedRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [])

  const submit = useCallback(async () => {
    if (submittedRef.current) return
    submittedRef.current = true
    setSubmitting(true)
    setConfirm(null)
    const { data, error } = await supabase.rpc('submit_exam_attempt', { target_attempt: attempt.attempt_id, submitted_answers: answers })
    if (error || !data) {
      submittedRef.current = false
      setSubmitting(false)
      toast.error(studentError(error, 'Could not submit. Check your connection and try again.'))
      return
    }
    onFinished(data as AttemptReview)
  }, [answers, attempt.attempt_id, onFinished, supabase, toast])

  useEffect(() => {
    if (remaining === 0 && !submittedRef.current) {
      toast.info('Time is up. Your answers have been submitted.')
      submit()
    }
  }, [remaining, submit, toast])

  function toggleOption(optionId: string) {
    if (!question) return
    setAnswers((current) => {
      const existing = current[question.id] || []
      const next = question.kind === 'multiple'
        ? existing.includes(optionId) ? existing.filter((id) => id !== optionId) : [...existing, optionId]
        : [optionId]
      return { ...current, [question.id]: next }
    })
  }

  function toggleFlag() {
    if (!question) return
    setFlagged((current) => {
      const next = new Set(current)
      if (next.has(question.id)) next.delete(question.id)
      else next.add(question.id)
      return next
    })
  }

  function goTo(target: number) {
    setIndex(Math.min(questions.length - 1, Math.max(0, target)))
    setGridOpen(false)
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (confirm || submitting || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'ArrowRight') goTo(index + 1)
      else if (event.key === 'ArrowLeft') goTo(index - 1)
      else if (event.key.toLowerCase() === 'f') toggleFlag()
      else if (/^[a-h]$/i.test(event.key) && question) {
        const option = question.options[event.key.toLowerCase().charCodeAt(0) - 97]
        if (option) toggleOption(option.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!mounted || !question) return null

  const lowTime = remaining <= 60
  const unanswered = questions.length - answeredCount

  const grid = (
    <div className="space-y-3">
      {sections.map((section) => (
        <div key={section.kind}>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-text-muted">{kindLabel(section.kind)} · {section.count}</p>
    <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
      {questions.slice(section.start, section.start + section.count).map((q, offset) => {
        const i = section.start + offset
        const answered = (answers[q.id] || []).length > 0
        return (
          <button
            key={q.id}
            type="button"
            onClick={() => goTo(i)}
            aria-label={`Question ${i + 1}${answered ? ', answered' : ''}${flagged.has(q.id) ? ', flagged' : ''}`}
            aria-current={i === index ? 'step' : undefined}
            className={cn(
              'relative flex h-9 items-center justify-center rounded-lg border text-xs font-bold transition-colors',
              i === index && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
              answered ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border bg-surface text-text-secondary hover:border-primary/40'
            )}
          >
            {i + 1}
            {flagged.has(q.id) && <Flag className="absolute -right-1 -top-1 h-3 w-3 fill-warning text-warning" aria-hidden="true" />}
          </button>
        )
      })}
    </div>
        </div>
      ))}
    </div>
  )

  const currentSection = sections.find((section) => index >= section.start && index < section.start + section.count)

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-text-primary" role="dialog" aria-modal="true" aria-label={attempt.bank_title}>
      <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2.5 sm:px-5">
        <button type="button" onClick={() => setConfirm('leave')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary" aria-label="Leave test">
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{attempt.bank_title}</p>
          <p className="text-xs text-text-muted">{attempt.is_random ? 'Random test' : 'Custom test'} · {answeredCount}/{questions.length} answered</p>
        </div>
        <div
          className={cn('flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm font-bold tabular-nums', lowTime ? 'border-danger/50 bg-danger/10 text-danger' : 'border-border bg-surface-hover')}
          title="Time remaining"
          aria-live={lowTime ? 'polite' : 'off'}
        >
          <Clock className="h-4 w-4" aria-hidden="true" />
          {formatDuration(remaining)}
        </div>
        <Button size="sm" onClick={() => setConfirm('submit')} loading={submitting} className="hidden sm:inline-flex">Submit</Button>
      </header>

      <div className="h-1 bg-surface-hover" aria-hidden="true">
        <div className="h-full bg-primary transition-all duration-300" style={{ width: `${(answeredCount / questions.length) * 100}%` }} />
      </div>

      <div className="flex min-h-0 flex-1">
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-primary">Question {index + 1} of {questions.length}</span>
              <span
                className={cn(
                  'rounded-full px-2.5 py-1',
                  question.kind === 'multiple' ? 'bg-secondary/15 text-secondary' : question.kind === 'true_false' ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success'
                )}
              >
                {kindLabel(question.kind)}
              </span>
              <span className="rounded-full bg-surface-hover px-2.5 py-1 text-text-secondary">{question.topic_name}</span>
              {flagged.has(question.id) && <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2.5 py-1 text-warning"><Flag className="h-3 w-3" /> Flagged</span>}
            </div>

            {currentSection && index === currentSection.start && sections.length > 1 && (
              <p className="mt-4 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs text-text-secondary">
                <span className="font-bold text-text-primary">Part {sections.indexOf(currentSection) + 1}: {kindLabel(currentSection.kind)}</span>
                {' · '}{currentSection.count} question{currentSection.count === 1 ? '' : 's'} · {questionHint(currentSection)}
              </p>
            )}

            <h2 className="mt-4 whitespace-pre-wrap text-base font-semibold leading-relaxed sm:text-lg">{question.prompt}</h2>
            <p className="mt-2 text-xs font-semibold text-text-muted">{questionHint(question)}</p>

            {question.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={question.image_url} alt="Figure for this question" className="mt-4 max-h-80 w-auto rounded-xl border border-border bg-white object-contain" />
            )}

            <div className="mt-5 space-y-2.5" role={question.kind === 'multiple' ? 'group' : 'radiogroup'} aria-label="Answer options">
              {question.options.map((option, optionIndex) => {
                const selected = selection.includes(option.id)
                return (
                  <button
                    key={option.id}
                    type="button"
                    role={question.kind === 'multiple' ? 'checkbox' : 'radio'}
                    aria-checked={selected}
                    onClick={() => toggleOption(option.id)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-xl border px-4 py-3.5 text-left text-sm transition-all',
                      selected ? 'border-primary bg-primary/10 shadow-sm' : 'border-border bg-surface hover:border-primary/40 hover:bg-surface-hover'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center border text-xs font-bold',
                        question.kind === 'multiple' ? 'rounded-md' : 'rounded-full',
                        selected ? 'border-primary bg-primary text-white' : 'border-border text-text-secondary'
                      )}
                      aria-hidden="true"
                    >
                      {selected && question.kind === 'multiple' ? <Check className="h-3.5 w-3.5" /> : optionLetter(optionIndex)}
                    </span>
                    <span className="pt-0.5 leading-relaxed">{option.text}</span>
                  </button>
                )
              })}
            </div>

            <p className="mt-6 hidden text-xs text-text-muted sm:block">Tip: press A–{optionLetter(question.options.length - 1)} to pick, ← → to move, F to flag.</p>
          </div>
        </main>

        <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-border bg-surface p-4 lg:block" aria-label="Question navigator">
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-text-muted">Questions</p>
          {grid}
          <Legend />
        </aside>
      </div>

      <footer className="flex items-center gap-2 border-t border-border bg-surface px-3 py-2.5 sm:px-5">
        <Button variant="outline" size="sm" onClick={() => goTo(index - 1)} disabled={index === 0} aria-label="Previous question">
          <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Previous</span>
        </Button>
        <Button variant={flagged.has(question.id) ? 'secondary' : 'ghost'} size="sm" onClick={toggleFlag} aria-pressed={flagged.has(question.id)}>
          <Flag className="h-4 w-4" /> <span className="hidden sm:inline">{flagged.has(question.id) ? 'Flagged' : 'Flag'}</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setGridOpen(true)} className="lg:hidden" aria-label="Show all questions">
          <LayoutGrid className="h-4 w-4" />
        </Button>
        <div className="flex-1" />
        {index < questions.length - 1 ? (
          <Button size="sm" onClick={() => goTo(index + 1)}>Next <ArrowRight className="h-4 w-4" /></Button>
        ) : (
          <Button size="sm" onClick={() => setConfirm('submit')} loading={submitting}>Finish</Button>
        )}
      </footer>

      {gridOpen && (
        <div className="fixed inset-0 z-[60] flex items-end bg-black/50 lg:hidden" onClick={() => setGridOpen(false)}>
          <div className="w-full rounded-t-3xl border-t border-border bg-surface p-5" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <p className="text-sm font-bold">Jump to a question</p>
              <button type="button" onClick={() => setGridOpen(false)} className="rounded-lg p-1.5 text-text-muted hover:bg-surface-hover" aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
            {grid}
            <Legend />
            <Button className="mt-4 w-full" onClick={() => { setGridOpen(false); setConfirm('submit') }}>Submit test</Button>
          </div>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" onClick={() => setConfirm(null)}>
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-2xl" onClick={(event) => event.stopPropagation()} role="alertdialog" aria-labelledby="confirm-title">
            <h3 id="confirm-title" className="text-lg font-bold">{confirm === 'leave' ? 'Leave and submit?' : 'Submit your answers?'}</h3>
            {confirm === 'leave' && <p className="mt-2 text-sm text-text-secondary">Leaving ends the test. Your answers so far are marked and the cooldown starts.</p>}
            <ul className="mt-3 space-y-1 text-sm text-text-secondary">
              <li>{answeredCount} of {questions.length} answered</li>
              {unanswered > 0 && <li className="font-semibold text-warning">{unanswered} unanswered (count as wrong)</li>}
              {flagged.size > 0 && <li>{flagged.size} flagged for review</li>}
            </ul>
            <div className="mt-6 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setConfirm(null)}>Keep going</Button>
              <Button className="flex-1" variant={confirm === 'leave' ? 'danger' : 'primary'} onClick={submit} loading={submitting}>
                {confirm === 'leave' ? 'Leave & submit' : 'Submit'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {submitting && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-background/70 backdrop-blur-sm">
          <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 shadow-xl">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm font-semibold">Marking your answers…</span>
          </div>
        </div>
      )}
    </div>,
    document.body
  )
}

function Legend() {
  return (
    <ul className="mt-4 space-y-1.5 text-xs text-text-muted">
      <li className="flex items-center gap-2"><span className="h-3.5 w-3.5 rounded border border-primary/50 bg-primary/15" aria-hidden="true" />Answered</li>
      <li className="flex items-center gap-2"><span className="h-3.5 w-3.5 rounded border border-border bg-surface" aria-hidden="true" />Not answered</li>
      <li className="flex items-center gap-2"><Flag className="h-3.5 w-3.5 fill-warning text-warning" aria-hidden="true" />Flagged</li>
    </ul>
  )
}
