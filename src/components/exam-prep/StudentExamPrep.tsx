'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpenCheck, CheckCircle2, Clock, Dices, FileText, Flame, GraduationCap, History, Hourglass, Layers, ListChecks, Play, Target, Trophy, XCircle } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { useExamUnits } from '@/hooks/useExamUnits'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Select } from '../ui/Select'
import { EmptyState } from '../ui/EmptyState'
import { cn, formatDate, formatRelativeTime } from '@/lib/utils'
import { PastPapers } from './PastPapers'
import { ChelaChat, type ChelaSeed } from './ChelaChat'
import { useQuizSession } from './useQuizSession'
import { ExamCountdown } from './ExamCountdown'
import {
  MAX_TEST_QUESTIONS,
  errorMessage, studentError,
  formatDuration,
  formatMinutesLeft,
  masteryLabel,
  percentOf,
  type ExamBank,
  type MyProgress,
} from '@/lib/exam-prep'

type Tab = 'practice' | 'progress' | 'papers'

export function StudentExamPrep() {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const { units } = useExamUnits('student')
  const [banks, setBanks] = useState<ExamBank[]>([])
  const [bankId, setBankId] = useState('')
  const [progress, setProgress] = useState<MyProgress | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('practice')
  const [mode, setMode] = useState<'random' | 'topics'>('random')
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(new Set())
  const [count, setCount] = useState(20)
  const [now, setNow] = useState(() => Date.now())
  const [chelaOpen, setChelaOpen] = useState(false)
  const [chelaSeed, setChelaSeed] = useState<ChelaSeed | null>(null)

  const bank = banks.find((b) => b.id === bankId) || null

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    supabase
      .from('exam_banks')
      .select('*, course_unit:course_units(code, name)')
      .eq('is_published', true)
      .order('title')
      .then(({ data, error }) => {
        if (error) toast.error(studentError(error, 'Could not load the question banks. Please refresh the page.'))
        const list = (data as ExamBank[]) || []
        setBanks(list)
        setBankId((current) => current || list[0]?.id || '')
        if (!list.length) setLoading(false)
      })
  }, [supabase, toast])

  const loadProgress = useCallback(async () => {
    if (!bankId) return
    setLoading(true)
    const { data, error } = await supabase.rpc('exam_my_progress', { target_bank: bankId })
    if (error) toast.error(studentError(error, 'Could not load your progress. Please refresh the page.'))
    setProgress((data as MyProgress) || null)
    setLoading(false)
  }, [bankId, supabase, toast])

  useEffect(() => {
    loadProgress()
  }, [loadProgress])

  useEffect(() => {
    if (bank) setCount(Math.min(bank.default_questions, bank.max_questions))
    setSelectedTopics(new Set())
  }, [bank?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const session = useQuizSession({
    onDone: loadProgress,
    onAskChela: (question) =>
      setChelaSeed({
        key: Date.now(),
        review: question,
        message: question.is_correct ? `Can you explain this question more? "${question.prompt.slice(0, 160)}"` : `Why was my answer wrong? "${question.prompt.slice(0, 160)}"`,
      }),
  })

  const topics = progress?.topics || []
  const attempts = progress?.attempts || []
  const maxQuestions = Math.min(bank?.max_questions || MAX_TEST_QUESTIONS, MAX_TEST_QUESTIONS)
  const availableQuestions = mode === 'random'
    ? topics.reduce((sum, t) => sum + t.question_count, 0)
    : topics.filter((t) => selectedTopics.has(t.id)).reduce((sum, t) => sum + t.question_count, 0)
  const effectiveCount = Math.min(count, availableQuestions || count)
  const cooldownLeft = formatMinutesLeft(progress?.next_allowed_at || null, now)
  const wins = attempts.filter((a) => a.passed).length
  const losses = attempts.length - wins
  const average = attempts.length ? Math.round(attempts.reduce((s, a) => s + Number(a.percent), 0) / attempts.length) : null
  const streak = (() => {
    let n = 0
    for (const a of attempts) {
      if (!a.passed) break
      n += 1
    }
    return n
  })()

  function toggleTopic(id: string) {
    setSelectedTopics((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function practiseTopic(id: string) {
    setMode('topics')
    setSelectedTopics(new Set([id]))
    setTab('practice')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function startTest() {
    if (!bank) return
    if (mode === 'topics' && selectedTopics.size === 0) return toast.error('Pick at least one topic, or switch to a random test.')
    await session.start(bank.id, mode === 'topics' ? Array.from(selectedTopics) : null, effectiveCount)
  }

  const chartData = [...attempts].reverse().slice(-20).map((a, i) => ({
    n: i + 1,
    percent: Math.round(Number(a.percent)),
    label: formatDate(a.submitted_at),
    score: `${a.score}/${a.total}`,
  }))

  return (
    <div className="space-y-6 pb-24">
      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-5 shadow-lg backdrop-blur-xl sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
              <GraduationCap className="h-3.5 w-3.5" /> Exam Prep
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-text-primary sm:text-3xl">{bank?.title || 'Get ready for your papers'}</h1>
            <p className="mt-1 text-sm text-text-secondary">{bank?.description || 'Build your own objective tests, track every topic and learn from your mistakes.'}</p>
          </div>
          {banks.length > 1 && (
            <Select value={bankId} onChange={setBankId} options={banks.map((b) => ({ value: b.id, label: b.title }))} className="sm:w-60" />
          )}
        </div>
        {bank && (
          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <HeaderStat icon={Trophy} label="Wins" value={wins} />
            <HeaderStat icon={XCircle} label="Losses" value={losses} />
            <HeaderStat icon={Target} label="Average" value={average === null ? '–' : `${average}%`} />
            <HeaderStat icon={Flame} label="Win streak" value={streak} />
          </dl>
        )}
      </div>

      {bank && <ExamCountdown bank={bank} />}

      {!loading && banks.length === 0 && (
        <Card>
          <EmptyState icon={ListChecks} title="No question banks yet" description="When your coordinator publishes a question bank (like Huawei HCIA-Datacom) it shows up here." />
        </Card>
      )}

      {bank && (
        <>
          <div className="grid grid-cols-3 gap-1 rounded-2xl border border-border bg-surface p-1" role="tablist">
            {([
              ['practice', 'Practice', Play],
              ['progress', 'My progress', History],
              ['papers', 'Past papers', FileText],
            ] as [Tab, string, typeof Play][]).map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={cn('flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-semibold transition-colors sm:gap-2 sm:px-3 sm:text-sm',
                  tab === id ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary')}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>

          {tab === 'practice' && (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {/* Test builder */}
              <Card className="h-fit">
                <div className="p-4 sm:p-5">
                  <h2 className="text-base font-bold">Start a test</h2>
                  <p className="mt-0.5 text-xs text-text-muted">Up to {maxQuestions} questions. Results show straight after you submit.</p>

                  <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Test type">
                    {([
                      ['random', 'Random', 'Questions from every topic', Dices],
                      ['topics', 'Choose topics', 'Focus on what you need', Layers],
                    ] as const).map(([value, title, hint, Icon]) => (
                      <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => setMode(value)}
                        className={cn('rounded-xl border p-3 text-left transition-colors', mode === value ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/40')}>
                        <Icon className={cn('h-5 w-5', mode === value ? 'text-primary' : 'text-text-muted')} />
                        <p className="mt-1.5 text-sm font-bold">{title}</p>
                        <p className="text-xs text-text-muted">{hint}</p>
                      </button>
                    ))}
                  </div>

                  {mode === 'topics' && (
                    <fieldset className="mt-4">
                      <div className="flex items-center justify-between">
                        <legend className="text-xs font-bold uppercase tracking-wider text-text-muted">Topics ({selectedTopics.size} selected)</legend>
                        <button type="button" className="text-xs font-semibold text-primary hover:underline"
                          onClick={() => setSelectedTopics(selectedTopics.size === topics.length ? new Set() : new Set(topics.map((t) => t.id)))}>
                          {selectedTopics.size === topics.length ? 'Clear' : 'Select all'}
                        </button>
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {topics.map((topic) => (
                          <li key={topic.id}>
                            <label className={cn('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors', selectedTopics.has(topic.id) ? 'border-primary/60 bg-primary/5' : 'border-border hover:bg-surface-hover')}>
                              <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={selectedTopics.has(topic.id)} onChange={() => toggleTopic(topic.id)} disabled={topic.question_count === 0} />
                              <span className="min-w-0 flex-1 truncate font-medium">{topic.name}</span>
                              <span className="shrink-0 text-xs text-text-muted">{topic.question_count} Qs</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </fieldset>
                  )}

                  <div className="mt-5">
                    <div className="flex items-baseline justify-between">
                      <label htmlFor="question-count" className="text-xs font-bold uppercase tracking-wider text-text-muted">Number of questions</label>
                      <span className="text-2xl font-black tabular-nums text-text-primary">{effectiveCount}</span>
                    </div>
                    <input id="question-count" type="range" min={1} max={maxQuestions} value={Math.min(count, maxQuestions)} onChange={(e) => setCount(Number(e.target.value))}
                      className="mt-2 w-full accent-[var(--color-primary)]" />
                    <div className="mt-2 flex flex-wrap gap-2">
                      {[10, 20, 30, 40].filter((n) => n <= maxQuestions).map((n) => (
                        <button key={n} type="button" onClick={() => setCount(n)}
                          className={cn('rounded-lg border px-3 py-1 text-xs font-bold', count === n ? 'border-primary bg-primary text-white' : 'border-border text-text-secondary hover:border-primary/40')}>
                          {n}
                        </button>
                      ))}
                    </div>
                    {availableQuestions > 0 && count > availableQuestions && (
                      <p className="mt-2 text-xs text-warning">Only {availableQuestions} questions are available in your selection.</p>
                    )}
                    <p className="mt-3 flex items-center gap-1.5 text-xs text-text-muted">
                      <Clock className="h-3.5 w-3.5" /> Time allowed: about {Math.ceil((effectiveCount * bank.seconds_per_question) / 60)} min · Pass mark {bank.pass_mark}%
                    </p>
                  </div>

                  {cooldownLeft ? (
                    <div className="mt-5 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="status">
                      <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      <div>
                        <p className="font-bold">Cooldown: next test in {cooldownLeft}</p>
                        <p className="text-xs text-text-secondary">Review your last results or chat with Chela meanwhile.</p>
                      </div>
                    </div>
                  ) : null}

                  <Button className="mt-5 w-full" size="lg" onClick={startTest} loading={session.starting}
                    disabled={Boolean(cooldownLeft) || availableQuestions === 0 || (mode === 'topics' && selectedTopics.size === 0)}>
                    <Play className="h-4 w-4" /> Start {effectiveCount}-question test
                  </Button>
                  <p className="mt-2 text-center text-[11px] text-text-muted">After each test there is a 30–60 minute cooldown, depending on its size, your score and your pace.</p>
                </div>
              </Card>

              {/* Topic progress */}
              <Card className="h-fit">
                <div className="p-4 sm:p-5">
                  <h2 className="text-base font-bold">Your topics</h2>
                  <p className="mt-0.5 text-xs text-text-muted">Based on every question you have answered. Tap a topic to practise it.</p>
                  {loading ? (
                    <div className="mt-4 space-y-3">{[0, 1, 2, 3].map((k) => <div key={k} className="h-12 animate-pulse rounded-xl bg-surface-hover" />)}</div>
                  ) : (
                    <ul className="mt-4 space-y-2">
                      {topics.map((topic) => {
                        const pct = percentOf(topic.correct, topic.answered)
                        return (
                          <li key={topic.id}>
                            <button type="button" onClick={() => practiseTopic(topic.id)} className="w-full rounded-xl px-2 py-2 text-left transition-colors hover:bg-surface-hover" disabled={topic.question_count === 0}>
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="min-w-0 truncate text-sm font-semibold">{topic.name}</span>
                                <span className="shrink-0 text-xs font-bold tabular-nums">{pct === null ? '–' : `${pct}%`}</span>
                              </div>
                              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-hover" role="presentation">
                                <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${pct ?? 0}%` }} />
                              </div>
                              <p className="mt-1 text-[11px] text-text-muted">
                                {masteryLabel(pct, topic.answered)} · {topic.correct}/{topic.answered} correct
                                {topic.recent_percent !== null && topic.answered >= 5 ? ` · last 10: ${topic.recent_percent}%` : ''}
                              </p>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </Card>
            </div>
          )}

          {tab === 'progress' && (
            <div className="space-y-6">
              <Card>
                <div className="p-4 sm:p-5">
                  <h2 className="text-base font-bold">Score per test</h2>
                  <p className="mt-0.5 text-xs text-text-muted">Your last {chartData.length || 0} tests. The dashed line is the pass mark ({bank.pass_mark}%).</p>
                  {chartData.length < 2 ? (
                    <EmptyState icon={BookOpenCheck} title={chartData.length ? 'One test so far' : 'No tests yet'} description="Your progress line appears after two tests." />
                  ) : (
                    <div className="mt-4 h-64" role="img" aria-label={`Line chart of your last ${chartData.length} test scores`}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
                          <CartesianGrid stroke="var(--color-border)" strokeOpacity={0.5} vertical={false} />
                          <XAxis dataKey="n" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                          <ReferenceLine y={bank.pass_mark} stroke="var(--color-text-muted)" strokeDasharray="4 4" />
                          <Tooltip
                            cursor={{ stroke: 'var(--color-border)' }}
                            content={({ active, payload }) => {
                              const p = active && payload?.[0]?.payload
                              if (!p) return null
                              return (
                                <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                                  <p className="font-bold text-text-primary">Test {p.n}: {p.percent}%</p>
                                  <p className="text-text-muted">{p.score} correct · {p.label}</p>
                                </div>
                              )
                            }}
                          />
                          <Line type="monotone" dataKey="percent" stroke="var(--color-primary)" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: 'var(--color-surface)' }} activeDot={{ r: 6 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </Card>

              <Card>
                <div className="border-b border-border px-4 py-3 sm:px-5">
                  <h2 className="text-base font-bold">Test history</h2>
                </div>
                {attempts.length === 0 ? (
                  <EmptyState icon={History} title="No tests yet" description="Finish a test and it shows up here with your score." />
                ) : (
                  <ul className="divide-y divide-border">
                    {attempts.map((attempt) => (
                      <li key={attempt.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                        <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-black tabular-nums', attempt.passed ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger')}>
                          {Math.round(Number(attempt.percent))}%
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1.5 text-sm font-bold">
                            {attempt.passed ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4 text-danger" />}
                            {attempt.passed ? 'Win' : 'Loss'} · {attempt.score}/{attempt.total}
                          </p>
                          <p className="text-xs text-text-muted">
                            {attempt.is_random ? 'Random' : `${attempt.topic_count} topic${attempt.topic_count === 1 ? '' : 's'}`} · {formatDuration(attempt.duration_seconds || 0)} · {formatRelativeTime(attempt.submitted_at)}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => session.showReview(attempt.id)}>Review</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

          {tab === 'papers' && (units.length ? <PastPapers units={units} canUpload={false} /> : (
            <Card><EmptyState icon={FileText} title="No course units" description="Past papers are shared per course unit. Enrol in your units to see them." /></Card>
          ))}
        </>
      )}

      {session.element}
      {!session.active && <ChelaChat open={chelaOpen} onOpenChange={setChelaOpen} bankId={bankId || undefined} seed={chelaSeed} />}
    </div>
  )
}

function HeaderStat({ icon: Icon, label, value }: { icon: typeof Target; label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-border/60 bg-surface/70 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
        <Icon className="h-3.5 w-3.5" /> <span className="truncate">{label}</span>
      </dt>
      <dd className="mt-0.5 text-xl font-black tabular-nums text-text-primary">{value}</dd>
    </div>
  )
}
