'use client'

import { useCallback, useState } from 'react'
import { ExternalLink, HelpCircle, SearchCheck, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useToast } from '@/hooks/useToast'
import { cn, formatRelativeTime } from '@/lib/utils'
import { Button } from '../ui/Button'
import { optionLetter, type ExamQuestion } from '@/lib/exam-prep'

const BATCH = 5

/** Runs the fact-checker over many questions, five per request, with progress. */
export function useFactCheck(onUpdated: () => void) {
  const toast = useToast()
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const run = useCallback(async (ids: string[]) => {
    if (!ids.length) return
    const tally = { confirmed: 0, doubtful: 0, unverifiable: 0 }
    setProgress({ done: 0, total: ids.length })
    let failure = ''
    for (let i = 0; i < ids.length; i += BATCH) {
      const res = await fetch('/api/exam-prep/fact-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question_ids: ids.slice(i, i + BATCH) }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { failure = data.error || 'Fact-check failed.'; break }
      for (const r of data.results || []) tally[r.verdict as keyof typeof tally] += 1
      if (data.errors?.length && !data.results?.length) { failure = data.errors[0]; break }
      setProgress({ done: Math.min(ids.length, i + BATCH), total: ids.length })
    }
    setProgress(null)
    onUpdated()
    const checked = tally.confirmed + tally.doubtful + tally.unverifiable
    if (checked) toast.success(`${checked} checked: ${tally.confirmed} confirmed, ${tally.doubtful} doubtful, ${tally.unverifiable} could not be verified`)
    if (failure) toast.error(failure)
  }, [onUpdated, toast])

  return { run, progress, running: progress !== null }
}

export function FactCheckProgress({ progress }: { progress: { done: number; total: number } | null }) {
  if (!progress) return null
  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs font-semibold" role="status">
      <div className="flex items-center justify-between"><span className="flex items-center gap-2"><SearchCheck className="h-4 w-4 animate-pulse text-primary" />Checking against web sources…</span><span>{progress.done} of {progress.total}</span></div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-hover"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} /></div>
    </div>
  )
}

const LOOK = {
  confirmed: { icon: ShieldCheck, label: 'Confirmed by sources', box: 'border-success/40 bg-success/5', text: 'text-success' },
  doubtful: { icon: ShieldAlert, label: 'Doubtful: sources disagree', box: 'border-warning/50 bg-warning/10', text: 'text-warning' },
  unverifiable: { icon: HelpCircle, label: 'Could not verify', box: 'border-border bg-surface-hover', text: 'text-text-secondary' },
} as const

/** The stored fact-check result for a question, with sources and a one-click fix. */
export function FactCheckResult({ question, onUseSuggested, busy }: { question: ExamQuestion; onUseSuggested?: (ids: string[]) => void; busy?: boolean }) {
  const [open, setOpen] = useState(question.fact_status === 'doubtful')
  if (!question.fact_status) return null
  const look = LOOK[question.fact_status]
  const Icon = look.icon
  const letters = (ids: string[]) => ids.map((id) => optionLetter(question.options.findIndex((o) => o.id === id))).join(', ')
  return (
    <div className={cn('mt-2 rounded-lg border px-3 py-2 text-xs', look.box)}>
      <button type="button" onClick={() => setOpen(!open)} className={cn('flex w-full items-center gap-1.5 text-left font-bold', look.text)} aria-expanded={open}>
        <Icon className="h-3.5 w-3.5 shrink-0" />
        {look.label}
        {question.fact_status === 'doubtful' && question.fact_suggested?.length ? `: they point to ${letters(question.fact_suggested)}` : ''}
        <span className="ml-auto font-normal text-text-muted">{question.fact_checked_at ? formatRelativeTime(question.fact_checked_at) : ''}</span>
      </button>
      {open && (
        <div className="mt-1.5 space-y-1.5 text-text-secondary">
          {question.fact_note && <p className="leading-relaxed">{question.fact_note}</p>}
          {!!question.fact_sources?.length && (
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              {question.fact_sources.map((s, i) => (
                <a key={i} href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">
                  {s.title}<ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </p>
          )}
          {question.fact_status === 'doubtful' && question.fact_suggested?.length && onUseSuggested ? (
            <Button size="sm" variant="outline" onClick={() => onUseSuggested(question.fact_suggested!)} disabled={busy}>
              Use {letters(question.fact_suggested)} as the answer
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}
