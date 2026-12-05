'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, ChevronDown, Download, Hourglass, RefreshCw, Search, Target, Trophy, Users } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { EmptyState } from '../ui/EmptyState'
import { cn, formatDate, formatRelativeTime } from '@/lib/utils'
import { errorMessage, formatMinutesLeft, masteryLabel, type AttemptReview, type BankAnalytics as Analytics, type ExamBank } from '@/lib/exam-prep'
import { QuizReview } from './QuizReview'

export function BankAnalytics({ bank }: { bank: ExamBank }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [data, setData] = useState<Analytics | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // A student's finished tests, loaded when their row is opened.
  const [tests, setTests] = useState<Record<string, { id: string; submitted_at: string; score: number; total: number; percent: number; passed: boolean; is_random: boolean }[]>>({})
  const [review, setReview] = useState<{ data: AttemptReview; name: string } | null>(null)

  async function loadTests(userId: string) {
    if (tests[userId]) return
    const { data: rows, error } = await supabase
      .from('exam_attempts')
      .select('id, submitted_at, score, total, percent, passed, is_random')
      .eq('bank_id', bank.id)
      .eq('user_id', userId)
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(50)
    if (error) return toast.error(errorMessage(error, 'Could not load this student\'s tests.'))
    setTests((current) => ({ ...current, [userId]: (rows as typeof current[string]) || [] }))
  }

  async function openTest(attemptId: string, name: string) {
    setBusy(attemptId)
    const { data: result, error } = await supabase.rpc('get_exam_attempt_review', { target_attempt: attemptId })
    setBusy(null)
    if (error || !result) return toast.error(errorMessage(error, 'Could not open that test.'))
    setReview({ data: result as AttemptReview, name })
  }

  const load = useCallback(async () => {
    setLoading(true)
    const { data: result, error } = await supabase.rpc('exam_bank_analytics', { target_bank: bank.id })
    if (error) toast.error(errorMessage(error, 'Could not load analytics.'))
    setData((result as Analytics) || null)
    setLoading(false)
  }, [bank.id, supabase, toast])

  useEffect(() => {
    load()
  }, [load])

  // Answer keys for the "hardest questions" list.
  const [answerKeys, setAnswerKeys] = useState<Record<string, string>>({})
  useEffect(() => {
    const ids = (data?.hardest_questions || []).map((q) => q.id)
    if (!ids.length) return
    supabase
      .from('exam_questions')
      .select('id, options, correct')
      .in('id', ids)
      .then(({ data: rows }) => {
        const next: Record<string, string> = {}
        for (const row of (rows as { id: string; options: { id: string; text: string }[]; correct: string[] }[]) || []) {
          next[row.id] = row.options
            .map((option, i) => (row.correct.includes(option.id) ? `${String.fromCharCode(65 + i)}. ${option.text}` : null))
            .filter(Boolean)
            .join(' · ')
        }
        setAnswerKeys(next)
      })
  }, [data, supabase])

  async function resetCooldown(userId: string, name: string) {
    setBusy(userId)
    const { error } = await supabase.rpc('exam_reset_cooldown', { target_bank: bank.id, target_user: userId })
    setBusy(null)
    if (error) return toast.error(errorMessage(error, 'Could not reset the cooldown.'))
    toast.success(`${name} can take a test now`)
    load()
  }

  async function resetStudent(userId: string, name: string) {
    if (!window.confirm(`Delete all of ${name}'s results in ${bank.title}? This cannot be undone.`)) return
    setBusy(userId)
    const { error } = await supabase.rpc('exam_reset_progress', { target_bank: bank.id, target_user: userId })
    setBusy(null)
    if (error) return toast.error(errorMessage(error, 'Could not reset progress.'))
    toast.success(`${name}'s progress was reset`)
    load()
  }

  function exportCsv() {
    if (!data) return
    const topicNames = data.topics.map((t) => t.name)
    const header = ['Name', 'Reg number', 'Tests', 'Wins', 'Losses', 'Average %', 'Best %', 'Last test', ...topicNames.map((n) => `${n} %`)]
    const rows = data.students.map((s) => [
      s.full_name, s.reg_number || '', s.attempts, s.wins, s.losses, s.average ?? '', s.best ?? '', s.last_attempt ? formatDate(s.last_attempt) : '',
      ...topicNames.map((n) => s.topics?.find((t) => t.name === n)?.percent ?? ''),
    ])
    const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${bank.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-results.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  if (loading && !data) {
    return <div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((k) => <div key={k} className="h-24 animate-pulse rounded-2xl bg-surface-hover" />)}</div>
  }
  if (!data || data.summary.attempts === 0) {
    return (
      <Card>
        <EmptyState icon={BarChart3} title="No results yet" description="Once students start taking tests, you will see how they are doing and which topics they are best in." />
      </Card>
    )
  }

  const topicChart = data.topics.filter((t) => t.answered > 0).map((t) => ({ name: t.name, percent: t.percent ?? 0, answered: t.answered, students: t.students }))
  const best = [...topicChart].sort((a, b) => b.percent - a.percent)[0]
  const worst = [...topicChart].sort((a, b) => a.percent - b.percent)[0]
  const trend = data.trend.map((d) => ({ ...d, label: formatDate(d.day, { month: 'short', day: 'numeric' }) }))
  const students = data.students.filter((s) => {
    const q = search.trim().toLowerCase()
    return !q || s.full_name?.toLowerCase().includes(q) || s.reg_number?.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={load} loading={loading}><RefreshCw className="h-4 w-4" /> Refresh</Button>
        <Button size="sm" variant="outline" onClick={exportCsv}><Download className="h-4 w-4" /> Export CSV</Button>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={Users} label="Students taking tests" value={data.summary.students} />
        <Tile icon={BarChart3} label="Tests taken" value={data.summary.attempts} sub={`${data.summary.questions_answered} questions answered`} />
        <Tile icon={Target} label="Average score" value={`${data.summary.average ?? 0}%`} />
        <Tile icon={Trophy} label="Pass rate" value={`${data.summary.pass_rate ?? 0}%`} sub={`Pass mark ${bank.pass_mark}%`} />
      </dl>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <div className="p-4 sm:p-5">
            <h3 className="text-base font-bold">Topic strength</h3>
            <p className="mt-0.5 text-xs text-text-muted">
              Share of answers that were correct in each topic.
              {best && worst && best.name !== worst.name ? ` Strongest: ${best.name}. Weakest: ${worst.name}.` : ''}
            </p>
            <div className="mt-4" style={{ height: Math.max(180, topicChart.length * 44) }} role="img" aria-label="Bar chart of percent correct per topic">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topicChart} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 0 }} barCategoryGap={10}>
                  <CartesianGrid stroke="var(--color-border)" strokeOpacity={0.5} horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                  <YAxis type="category" dataKey="name" width={150} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }}
                    tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)} />
                  <Tooltip cursor={{ fill: 'var(--color-surface-hover)' }} content={({ active, payload }) => {
                    const p = active && payload?.[0]?.payload
                    if (!p) return null
                    return (
                      <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                        <p className="font-bold text-text-primary">{p.name}</p>
                        <p className="text-text-secondary">{p.percent}% correct · {p.answered} answers · {p.students} students</p>
                      </div>
                    )
                  }} />
                  <Bar dataKey="percent" fill="var(--color-primary)" radius={[0, 4, 4, 0]} maxBarSize={22}>
                    <LabelList dataKey="percent" position="right" formatter={(v: number) => `${v}%`} style={{ fontSize: 11, fill: 'var(--color-text-secondary)', fontWeight: 700 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>

        <Card>
          <div className="p-4 sm:p-5">
            <h3 className="text-base font-bold">Average score by day</h3>
            <p className="mt-0.5 text-xs text-text-muted">Last 90 days.</p>
            {trend.length < 2 ? (
              <EmptyState icon={BarChart3} title="Not enough days yet" description="The trend appears after tests on two different days." />
            ) : (
              <div className="mt-4 h-64" role="img" aria-label="Line chart of average score per day">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
                    <CartesianGrid stroke="var(--color-border)" strokeOpacity={0.5} vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} minTickGap={16} />
                    <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                    <Tooltip cursor={{ stroke: 'var(--color-border)' }} content={({ active, payload }) => {
                      const p = active && payload?.[0]?.payload
                      if (!p) return null
                      return (
                        <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                          <p className="font-bold text-text-primary">{p.label}: {p.average}% average</p>
                          <p className="text-text-secondary">{p.attempts} tests · {p.pass_rate}% passed</p>
                        </div>
                      )
                    }} />
                    <Line type="monotone" dataKey="average" stroke="var(--color-primary)" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: 'var(--color-surface)' }} activeDot={{ r: 6 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h3 className="text-base font-bold">Students</h3>
            <p className="text-xs text-text-muted">Select a student to see their topics.</p>
          </div>
          <div className="sm:w-64">
            <Input placeholder="Search name or reg number" value={search} onChange={(e) => setSearch(e.target.value)} icon={<Search className="h-4 w-4" />} aria-label="Search students" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-bold uppercase tracking-wider text-text-muted">
                <th className="px-4 py-2.5 sm:px-5">Student</th>
                <th className="px-3 py-2.5 text-right">Tests</th>
                <th className="px-3 py-2.5 text-right">W / L</th>
                <th className="px-3 py-2.5 text-right">Average</th>
                <th className="px-3 py-2.5">Best topic</th>
                <th className="px-3 py-2.5">Weakest topic</th>
                <th className="px-3 py-2.5">Cooldown</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {students.map((s) => {
                const sorted = [...(s.topics || [])].filter((t) => t.answered >= 3).sort((a, b) => b.percent - a.percent)
                const left = formatMinutesLeft(s.cooldown_until)
                const open = expanded === s.id
                return (
                  <Fragment key={s.id}>
                    <tr className={cn('border-b border-border/60 transition-colors hover:bg-surface-hover/60', open && 'bg-surface-hover/60')}>
                      <td className="px-4 py-3 sm:px-5">
                        <button type="button" onClick={() => { setExpanded(open ? null : s.id); if (!open) loadTests(s.id) }} className="flex items-center gap-2 text-left" aria-expanded={open}>
                          <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-muted transition-transform', open && 'rotate-180')} />
                          <span>
                            <span className="block font-semibold text-text-primary">{s.full_name || 'Unnamed'}</span>
                            <span className="block text-xs text-text-muted">{s.reg_number || '–'} · last {formatRelativeTime(s.last_attempt)}</span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{s.attempts}</td>
                      <td className="px-3 py-3 text-right tabular-nums"><span className="text-success">{s.wins}</span> / <span className="text-danger">{s.losses}</span></td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums">{s.average ?? 0}%</td>
                      <td className="px-3 py-3 text-xs">{sorted[0] ? `${sorted[0].name} (${sorted[0].percent}%)` : '–'}</td>
                      <td className="px-3 py-3 text-xs">{sorted.length > 1 ? `${sorted[sorted.length - 1].name} (${sorted[sorted.length - 1].percent}%)` : '–'}</td>
                      <td className="px-3 py-3 text-xs">{left ? <span className="inline-flex items-center gap-1 font-semibold text-warning"><Hourglass className="h-3.5 w-3.5" />{left}</span> : <span className="text-text-muted">Ready</span>}</td>
                      <td className="px-3 py-3 text-right">
                        {left && <Button size="sm" variant="outline" onClick={() => resetCooldown(s.id, s.full_name)} loading={busy === s.id}>Lift cooldown</Button>}
                      </td>
                    </tr>
                    {open && (
                      <tr className="border-b border-border/60 bg-surface-hover/30">
                        <td colSpan={8} className="px-4 py-4 sm:px-5">
                          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                            {(s.topics || []).map((t) => (
                              <div key={t.topic_id}>
                                <div className="flex items-baseline justify-between gap-3 text-xs">
                                  <span className="truncate font-semibold">{t.name}</span>
                                  <span className="shrink-0 tabular-nums text-text-secondary">{t.correct}/{t.answered} · {t.percent}% · {masteryLabel(t.percent, t.answered)}</span>
                                </div>
                                <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-hover"><div className="h-full rounded-full bg-primary" style={{ width: `${t.percent}%` }} /></div>
                              </div>
                            ))}
                          </div>
                          <div className="mt-5">
                            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted">Tests taken</p>
                            {!tests[s.id] ? (
                              <div className="h-10 animate-pulse rounded-xl bg-surface-hover" />
                            ) : tests[s.id].length === 0 ? (
                              <p className="text-xs text-text-muted">No finished tests yet.</p>
                            ) : (
                              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {tests[s.id].map((t) => (
                                  <li key={t.id}>
                                    <button
                                      type="button"
                                      onClick={() => openTest(t.id, s.full_name || 'Student')}
                                      disabled={busy === t.id}
                                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2 text-left text-xs transition-colors hover:border-primary/40 disabled:opacity-60"
                                    >
                                      <span>
                                        <span className="block font-semibold text-text-primary">{formatDate(t.submitted_at)}</span>
                                        <span className="text-text-muted">{t.total} questions · {t.is_random ? 'random' : 'chosen topics'}</span>
                                      </span>
                                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 font-bold tabular-nums', t.passed ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger')}>
                                        {t.score}/{t.total} · {Math.round(Number(t.percent) || 0)}%
                                      </span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                            <p className="mt-1.5 text-[11px] text-text-muted">Open a test to see every question, their answers and the correct answers.</p>
                          </div>
                          <div className="mt-4 flex flex-wrap gap-2 text-xs text-text-muted">
                            Best test: {s.best ?? 0}% ·
                            <button type="button" className="font-semibold text-danger hover:underline" onClick={() => resetStudent(s.id, s.full_name)}>Reset this student&apos;s results</button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {review && <QuizReview review={review.data} studentName={review.name} onClose={() => setReview(null)} />}

      {data.hardest_questions.length > 0 && (
        <Card>
          <div className="border-b border-border px-4 py-3 sm:px-5">
            <h3 className="text-base font-bold">Hardest questions</h3>
            <p className="text-xs text-text-muted">Lowest share of correct answers (answered at least 3 times). Worth re-teaching, or checking the answer key.</p>
          </div>
          <ol className="divide-y divide-border">
            {data.hardest_questions.map((q) => (
              <li key={q.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <span className="mt-0.5 w-12 shrink-0 text-right text-sm font-black tabular-nums">{q.percent}%</span>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm">{q.prompt}</p>
                  {answerKeys[q.id] && <p className="mt-0.5 text-xs text-success"><span className="font-semibold">Answer:</span> {answerKeys[q.id]}</p>}
                  <p className="text-xs text-text-muted">{q.topic} · {q.answered} answers</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  )
}

function Tile({ icon: Icon, label, value, sub }: { icon: typeof Users; label: string; value: string | number; sub?: string }) {
  return (
    <Card>
      <div className="p-4">
        <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted"><Icon className="h-3.5 w-3.5" />{label}</dt>
        <dd className="mt-1 text-2xl font-black tabular-nums text-text-primary">{value}</dd>
        {sub && <p className="text-xs text-text-muted">{sub}</p>}
      </div>
    </Card>
  )
}
