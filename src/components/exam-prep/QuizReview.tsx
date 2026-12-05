'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, CheckCircle2, Hourglass, Sparkles, Trophy, X, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/Button'
import { formatDuration, formatMinutesLeft, groupByKind, kindLabel, optionLetter, questionHint, type AttemptReview, type ReviewQuestion } from '@/lib/exam-prep'

interface QuizReviewProps {
  review: AttemptReview
  onClose: () => void
  onAskChela?: (question: ReviewQuestion) => void
  /** Set when staff open a student's test: wording changes and the cooldown note is hidden. */
  studentName?: string
}

type Filter = 'all' | 'wrong' | 'right'

/** Results shown right after a test: score, topic breakdown, cooldown, then every question. */
export function QuizReview({ review, onClose, onAskChela, studentName }: QuizReviewProps) {
  const staffView = Boolean(studentName)
  const [mounted, setMounted] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setMounted(true)
    document.body.style.overflow = 'hidden'
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => {
      document.body.style.overflow = ''
      window.clearInterval(timer)
    }
  }, [])

  const wrongCount = review.total - review.score
  const percent = Number(review.percent) || 0
  const cooldownLeft = formatMinutesLeft(review.cooldown_until, now)
  const topics = Object.values(review.topic_results || {}).sort((a, b) => a.right / a.total - b.right / b.total)

  // Grouped like the papers: single choice, multiple choice, true or false.
  const shown = useMemo(
    () =>
      groupByKind(review.questions)
        .map((question, index) => ({ question, number: index + 1 }))
        .filter(({ question }) => filter === 'all' || (filter === 'wrong' ? !question.is_correct : question.is_correct)),
    [filter, review.questions]
  )

  if (!mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-text-primary" role="dialog" aria-modal="true" aria-label="Test results">
      <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2.5 sm:px-5">
        <button type="button" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary" aria-label="Close results">
          <X className="h-5 w-5" />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-bold">{staffView ? `${studentName}: ${review.bank_title} test` : `${review.bank_title}: results`}</p>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
          <section className={cn('rounded-2xl border p-5 sm:p-6', review.passed ? 'border-success/40 bg-success/10' : 'border-danger/40 bg-danger/10')}>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <ScoreRing percent={percent} passed={review.passed} />
              <div className="flex-1">
                <p className={cn('flex items-center gap-2 text-lg font-black', review.passed ? 'text-success' : 'text-danger')}>
                  {review.passed ? <Trophy className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
                  {staffView ? (review.passed ? 'Passed' : 'Not passed') : review.passed ? 'Passed. That’s a win!' : 'Not passed this time'}
                </p>
                <p className="mt-1 text-sm text-text-secondary">{staffView ? `${studentName} got` : 'You got'} {review.score} of {review.total} right. The pass mark is {review.pass_mark}%.</p>
                <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
                  <Stat label="Correct" value={review.score} />
                  <Stat label="Wrong" value={wrongCount} />
                  <Stat label="Time" value={formatDuration(review.duration_seconds || 0)} />
                </dl>
              </div>
            </div>
          </section>

          {!staffView && (
          <section className="mt-4 flex items-start gap-3 rounded-2xl border border-border bg-surface p-4">
            <Hourglass className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="text-sm">
              <p className="font-bold">{cooldownLeft ? `Next test in ${cooldownLeft}` : 'You can take another test now'}</p>
              <p className="mt-0.5 text-text-secondary">
                Cooldown: {review.cooldown_minutes} min, set by how many questions you did, your score and how long you took. Use the time to go over your wrong answers{onAskChela ? ' with Chela' : ''}.
              </p>
            </div>
          </section>
          )}

          {topics.length > 0 && (
            <section className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
              <h2 className="text-sm font-bold">{staffView ? 'By topic' : 'How you did by topic'}</h2>
              <ul className="mt-3 space-y-3">
                {topics.map((topic) => {
                  const pct = Math.round((topic.right / topic.total) * 100)
                  return (
                    <li key={topic.name}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate font-semibold">{topic.name}</span>
                        <span className="shrink-0 tabular-nums text-text-secondary">{topic.right}/{topic.total} · {pct}%</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-hover" role="presentation">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(pct, 2)}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <div className="mt-6 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold">Review answers</h2>
            <div className="flex rounded-xl border border-border bg-surface p-1 text-xs font-semibold" role="tablist">
              {([['all', `All (${review.total})`], ['wrong', `Wrong (${wrongCount})`], ['right', `Right (${review.score})`]] as [Filter, string][]).map(([value, label]) => (
                <button key={value} type="button" role="tab" aria-selected={filter === value} onClick={() => setFilter(value)}
                  className={cn('rounded-lg px-2.5 py-1.5 transition-colors', filter === value ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary')}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ol className="mt-4 space-y-4">
            {shown.map(({ question, number }, position) => (
              <Fragment key={question.id}>
              {(position === 0 || shown[position - 1].question.kind !== question.kind) && (
                <li className="pt-2 text-xs font-bold uppercase tracking-wider text-text-muted" aria-hidden="true">
                  {kindLabel(question.kind)} · {shown.filter((item) => item.question.kind === question.kind).length}
                </li>
              )}
              <li className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white', question.is_correct ? 'bg-success' : 'bg-danger')} aria-label={question.is_correct ? 'Correct' : 'Wrong'}>
                    {question.is_correct ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-text-muted">
                      Question {number} · {kindLabel(question.kind)} · {question.topic_name} · {questionHint(question)}
                      {question.chosen.length === 0 && <span className="ml-1 text-warning">· Not answered</span>}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm font-semibold leading-relaxed">{question.prompt}</p>
                    {question.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={question.image_url} alt="Figure for this question" className="mt-3 max-h-64 rounded-xl border border-border bg-white object-contain" />
                    )}
                    <ul className="mt-3 space-y-1.5">
                      {question.options.map((option, optionIndex) => {
                        const isCorrect = question.correct.includes(option.id)
                        const picked = question.chosen.includes(option.id)
                        return (
                          <li key={option.id} className={cn('flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm', isCorrect ? 'border-success/50 bg-success/10' : picked ? 'border-danger/50 bg-danger/10' : 'border-transparent')}>
                            <span className="w-4 shrink-0 font-bold text-text-muted">{optionLetter(optionIndex)}</span>
                            <span className="flex-1">{option.text}{picked && <span className="ml-1.5 text-xs font-semibold text-text-muted">({staffView ? 'their answer' : 'your answer'})</span>}</span>
                            {isCorrect && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Correct answer" />}
                            {picked && !isCorrect && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-label="Wrong answer" />}
                          </li>
                        )
                      })}
                    </ul>
                    <p className="mt-3 text-sm">
                      <span className="font-semibold text-success">Correct answer: </span>
                      <span className="font-semibold">
                        {question.options
                          .map((option, optionIndex) => (question.correct.includes(option.id) ? optionLetter(optionIndex) : null))
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                      <span className="text-text-muted">
                        {' · '}{staffView ? 'Their answer' : 'Your answer'}:{' '}
                        {question.chosen.length
                          ? question.options.map((option, optionIndex) => (question.chosen.includes(option.id) ? optionLetter(optionIndex) : null)).filter(Boolean).join(', ')
                          : 'none'}
                      </span>
                    </p>
                    {question.explanation && (
                      <p className="mt-3 rounded-lg bg-surface-hover px-3 py-2.5 text-sm leading-relaxed text-text-secondary">
                        <span className="font-semibold text-text-primary">Why: </span>{question.explanation}
                      </p>
                    )}
                    {onAskChela && (
                      <button type="button" onClick={() => onAskChela(question)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-primary hover:bg-primary/10">
                        <Sparkles className="h-3.5 w-3.5" /> {question.is_correct ? 'Ask Chela to explain more' : 'Ask Chela why'}
                      </button>
                    )}
                  </div>
                </div>
              </li>
              </Fragment>
            ))}
            {shown.length === 0 && (
              <li className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-text-muted">
                {filter === 'wrong' ? 'No wrong answers. Nice work!' : 'Nothing to show here.'}
              </li>
            )}
          </ol>

          <div className="mt-8 flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </main>
    </div>,
    document.body
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-surface/70 px-2 py-2.5">
      <dd className="text-lg font-black tabular-nums text-text-primary">{value}</dd>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">{label}</dt>
    </div>
  )
}

function ScoreRing({ percent, passed }: { percent: number; passed: boolean }) {
  const radius = 42
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - Math.min(100, Math.max(0, percent)) / 100)
  return (
    <div className="relative mx-auto h-28 w-28 shrink-0 sm:mx-0" aria-label={`Score ${Math.round(percent)} percent`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" className="stroke-border" />
        <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset}
          className={cn('transition-all duration-700', passed ? 'stroke-success' : 'stroke-danger')} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-2xl font-black tabular-nums">{Math.round(percent)}%</span>
    </div>
  )
}
