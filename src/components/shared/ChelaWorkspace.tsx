'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, Bot, CheckCircle2, Clock, Lightbulb, Play, Settings2, Sparkles, Wand2, Zap } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Select } from '../ui/Select'
import { EmptyState } from '../ui/EmptyState'
import { cn, formatDateTime, formatRelativeTime } from '@/lib/utils'
import { ChelaChat } from '../exam-prep/ChelaChat'
import { errorMessage } from '@/lib/exam-prep'

interface ChelaStatus {
  enabled: boolean
  provider: string
  model: string
  has_key: boolean
  keySource: string
  autopilot_enabled: boolean
  autopilot_max_per_run: number
  autopilot_daily_insights: boolean
  autopilot_last_run_at: string | null
  autopilot_last_result: string | null
  usage_24h: number
  users_24h: number
}

interface Activity {
  id: number
  bank_id: string | null
  kind: 'autopilot' | 'suggestions' | 'insight' | 'error' | 'info'
  title: string
  body: string | null
  created_at: string
}

const ACTIVITY_ICON = { autopilot: Bot, suggestions: Sparkles, insight: Lightbulb, error: AlertTriangle, info: CheckCircle2 }

/** Chela's page for coordinators: status, autopilot, chat with her, her work and notes. */
export function ChelaWorkspace({ basePath }: { basePath: '/coordinator' | '/admin' }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [status, setStatus] = useState<ChelaStatus | null>(null)
  const [banks, setBanks] = useState<{ id: string; title: string }[]>([])
  const [bankId, setBankId] = useState('')
  const [pending, setPending] = useState<Record<string, number>>({})
  const [activity, setActivity] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [settingsRes, banksRes, pendingRes, activityRes] = await Promise.all([
      fetch('/api/ai-assistants').then((r) => r.json()).catch(() => ({})),
      supabase.from('exam_banks').select('id, title').order('title'),
      supabase.from('exam_questions').select('bank_id').eq('source', 'ai').eq('needs_review', true).limit(5000),
      supabase.from('chela_activity').select('id, bank_id, kind, title, body, created_at').order('created_at', { ascending: false }).limit(40),
    ])
    const chela = (settingsRes.assistants || []).find((a: { id: string }) => a.id === 'chela')
    setStatus(chela || null)
    const bankList = banksRes.data || []
    setBanks(bankList)
    setBankId((current) => current || bankList[0]?.id || '')
    const counts: Record<string, number> = {}
    for (const row of pendingRes.data || []) counts[row.bank_id] = (counts[row.bank_id] || 0) + 1
    setPending(counts)
    setActivity((activityRes.data as Activity[]) || [])
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    load()
  }, [load])

  async function saveAutopilot(patch: Partial<ChelaStatus>) {
    if (!status) return
    setSaving(true)
    setStatus({ ...status, ...patch })
    const res = await fetch('/api/ai-assistants', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'chela', ...patch }) })
    const data = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) {
      toast.error(data.error || 'Could not save.')
      load()
    }
  }

  async function runNow() {
    setRunning(true)
    const res = await fetch('/api/chela/autopilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'manual' }) })
    const data = await res.json().catch(() => ({}))
    setRunning(false)
    if (!res.ok) return toast.error(data.error || data.result || 'Chela could not run.')
    toast.success(data.result || 'Chela finished')
    load()
  }

  async function test() {
    setTesting(true)
    setTestMessage(null)
    const res = await fetch('/api/ai-assistants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test', id: 'chela' }) })
    const data = await res.json().catch(() => ({}))
    setTesting(false)
    setTestMessage(res.ok ? { ok: true, text: `Awake: ${data.model} answered in ${(data.ms / 1000).toFixed(1)} s` } : { ok: false, text: data.error || 'Chela did not answer.' })
  }

  const totalPending = Object.values(pending).reduce((a, b) => a + b, 0)
  const ready = Boolean(status?.enabled && status?.has_key)
  const insights = activity.filter((a) => a.kind === 'insight')
  const bankTitle = (id: string | null) => banks.find((b) => b.id === id)?.title

  return (
    <div className="space-y-6">
      {/* Header + status */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-secondary/5 to-transparent p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-secondary text-white shadow-lg"><Sparkles className="h-7 w-7" /></span>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">Study buddy</div>
              <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Chela</h1>
              <p className="mt-1 max-w-2xl text-sm text-text-secondary">
                Chela helps students revise, writes new questions from your materials, watches how students are doing, and tells you what needs attention.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={test} loading={testing} disabled={!status?.has_key}><Zap className="h-4 w-4" /> Check she&apos;s awake</Button>
            <Link href={`${basePath}/ai-assistants`} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border/80 bg-surface/75 px-3 py-1.5 text-xs font-semibold hover:border-primary/40">
              <Settings2 className="h-4 w-4" /> Key, model &amp; rules
            </Link>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatusTile label="Status" value={!status ? '…' : !status.enabled ? 'Switched off' : !status.has_key ? 'Needs a key' : 'Awake'} tone={ready ? 'good' : 'warn'} />
          <StatusTile label="Model" value={status ? status.model.split('/').pop() || status.model : '…'} sub={status ? `${status.provider}${status.keySource === 'shared' ? ' · shared key' : ''}` : undefined} />
          <StatusTile label="Waiting for your review" value={String(totalPending)} sub="suggested questions" tone={totalPending ? 'warn' : undefined} />
          <StatusTile label="Student messages (24 h)" value={String(status?.usage_24h ?? 0)} sub={`from ${status?.users_24h ?? 0} people`} />
        </dl>
        {testMessage && <p className={cn('mt-3 rounded-xl px-3 py-2 text-xs font-semibold', testMessage.ok ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger')} role="status">{testMessage.text}</p>}
        {status && !ready && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 text-xs font-semibold text-warning" role="alert">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {!status.enabled ? 'Chela is switched off, so students can’t chat and autopilot won’t run.' : 'Chela has no API key, so she can’t do anything yet.'}{' '}
            <Link href={`${basePath}/ai-assistants`} className="underline">Fix it on AI Assistants</Link>
          </p>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Chat with Chela */}
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-bold">Ask Chela</h2>
              <p className="text-xs text-text-muted">She sees the selected bank&apos;s results, topics and question supply.</p>
            </div>
            {banks.length > 1 && <Select value={bankId} onChange={setBankId} options={banks.map((b) => ({ value: b.id, label: b.title }))} className="sm:w-60" />}
          </div>
          {bankId ? (
            <ChelaChat key={bankId} inline mode="staff" open onOpenChange={() => {}} bankId={bankId} />
          ) : (
            <Card><EmptyState icon={Bot} title="No question banks yet" description="Create a bank in Exam Prep and Chela can start helping." /></Card>
          )}
        </div>

        <div className="space-y-6">
          {/* Autopilot */}
          <Card>
            <div className="space-y-4 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold"><Wand2 className="h-4 w-4 text-primary" /> Autopilot</h2>
                  <p className="mt-0.5 text-xs text-text-muted">
                    Every 2 hours Chela checks each bank. Where a topic has few questions or students have seen most of them, she writes new suggestions (from your materials when there are any).
                    Once a day she writes you a short note on how students are doing. Nothing reaches students until you approve it.
                  </p>
                </div>
                <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={Boolean(status?.autopilot_enabled)} disabled={!status || saving}
                    onChange={(e) => saveAutopilot({ autopilot_enabled: e.target.checked })} />
                  On
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label="Most suggestions per run" value={String(status?.autopilot_max_per_run ?? 10)} onChange={(v) => saveAutopilot({ autopilot_max_per_run: Number(v) })}
                  options={['5', '10', '15', '20'].map((v) => ({ value: v, label: `${v} questions` }))} disabled={!status} />
                <label className="flex items-center gap-2 self-end rounded-xl border border-border px-3 py-2.5 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={Boolean(status?.autopilot_daily_insights)} disabled={!status || saving}
                    onChange={(e) => saveAutopilot({ autopilot_daily_insights: e.target.checked })} />
                  Daily note on students
                </label>
              </div>
              <div className="flex flex-col gap-3 rounded-xl bg-surface-hover p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold"><Clock className="h-3.5 w-3.5" /> Last run: {status?.autopilot_last_run_at ? formatRelativeTime(status.autopilot_last_run_at) : 'not yet'}</p>
                  {status?.autopilot_last_result && <p className="mt-0.5 text-text-secondary">{status.autopilot_last_result}</p>}
                </div>
                <Button size="sm" onClick={runNow} loading={running} disabled={!ready}><Play className="h-4 w-4" /> Run now</Button>
              </div>
            </div>
          </Card>

          {/* Waiting suggestions */}
          <Card>
            <div className="p-4 sm:p-5">
              <h2 className="text-base font-bold">Questions waiting for your review</h2>
              {banks.length === 0 ? (
                <p className="mt-2 text-xs text-text-muted">No banks yet.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {banks.map((b) => (
                    <li key={b.id}>
                      <Link href={`${basePath}/exam-prep?bank=${b.id}&tab=chela`} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-surface-hover">
                        <span className="min-w-0 flex-1 truncate font-semibold">{b.title}</span>
                        {pending[b.id] ? <Badge variant="warning">{pending[b.id]} waiting</Badge> : <span className="text-xs text-text-muted">All reviewed</span>}
                        <ArrowRight className="h-4 w-4 shrink-0 text-text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Notes and activity */}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <div className="p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-base font-bold"><Lightbulb className="h-4 w-4 text-primary" /> Chela&apos;s notes for you</h2>
            {insights.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-center text-xs text-text-muted">
                {loading ? 'Loading…' : 'No notes yet. Chela writes one a day for each bank once students are taking tests.'}
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {insights.slice(0, 5).map((n) => (
                  <li key={n.id} className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                    <p className="text-xs font-semibold text-text-muted">{bankTitle(n.bank_id) || 'All banks'} · {formatDateTime(n.created_at)}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{n.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <div className="p-4 sm:p-5">
            <h2 className="text-base font-bold">What Chela has been doing</h2>
            {activity.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-center text-xs text-text-muted">{loading ? 'Loading…' : 'Nothing yet. Press "Run now" or wait for her next scheduled run.'}</p>
            ) : (
              <ol className="mt-3 space-y-2">
                {activity.filter((a) => a.kind !== 'insight').slice(0, 15).map((a) => {
                  const Icon = ACTIVITY_ICON[a.kind] || CheckCircle2
                  return (
                    <li key={a.id} className="flex gap-3 rounded-xl px-2 py-2 hover:bg-surface-hover">
                      <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', a.kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-primary/10 text-primary')}><Icon className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{a.title}</p>
                        {a.body && <p className="text-xs text-text-secondary">{a.body}</p>}
                        <p className="text-[11px] text-text-muted">{bankTitle(a.bank_id) ? `${bankTitle(a.bank_id)} · ` : ''}{formatRelativeTime(a.created_at)}</p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

function StatusTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'warn' }) {
  return (
    <div className={cn('rounded-xl border px-3 py-2.5', tone === 'good' ? 'border-success/40 bg-success/5' : tone === 'warn' ? 'border-warning/40 bg-warning/5' : 'border-border/60 bg-surface/70')}>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-lg font-black">{value}</dd>
      {sub && <p className="truncate text-[11px] text-text-muted">{sub}</p>}
    </div>
  )
}
