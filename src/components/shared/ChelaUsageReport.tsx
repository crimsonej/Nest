'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, Gauge, MessageSquare, RefreshCw, ShieldAlert, Users } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { EmptyState } from '../ui/EmptyState'
import { cn, formatDate, formatDateTime, formatRelativeTime } from '@/lib/utils'
import { errorMessage } from '@/lib/exam-prep'

interface Report {
  days: number
  summary: { users: number; students: number; messages: number; explains: number; drafts: number; flagged: number; flagged_users: number; limit_hits: number; limit_users: number }
  daily: { day: string; messages: number; users: number; flagged: number }[]
  users: { id: string; full_name: string | null; reg_number: string | null; role: string; messages: number; flagged: number; limit_hits: number; last_used: string }[]
  flagged_messages: { created_at: string; full_name: string | null; reg_number: string | null; excerpt: string | null }[]
}

/** How students use Chela: who, how much, and which messages she refused. */
export function ChelaUsageReport() {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [days, setDays] = useState(30)
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [onlyFlagged, setOnlyFlagged] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('ai_usage_report', { target_assistant: 'chela', days })
    if (error) toast.error(errorMessage(error, 'Could not load Chela usage.'))
    setReport((data as Report) || null)
    setLoading(false)
  }, [days, supabase, toast])

  useEffect(() => {
    load()
  }, [load])

  const s = report?.summary
  const users = (report?.users || []).filter((u) => !onlyFlagged || u.flagged > 0 || u.limit_hits > 0)
  const daily = (report?.daily || []).map((d) => ({ ...d, label: formatDate(d.day, { month: 'short', day: 'numeric' }) }))

  return (
    <Card>
      <div className="space-y-6 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-black">Chela usage</h2>
            <p className="text-xs text-text-muted">
              Who uses Chela and how. Normal messages are only counted, not stored. Messages Chela refuses for breaking your rules are kept so you can review them.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-border bg-surface p-1 text-xs font-semibold" role="tablist" aria-label="Period">
              {[7, 30, 90].map((d) => (
                <button key={d} type="button" role="tab" aria-selected={days === d} onClick={() => setDays(d)}
                  className={cn('rounded-lg px-2.5 py-1.5', days === d ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary')}>
                  {d} days
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" onClick={load} loading={loading} aria-label="Refresh"><RefreshCw className="h-4 w-4" /></Button>
          </div>
        </div>

        {loading && !report ? (
          <div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((k) => <div key={k} className="h-20 animate-pulse rounded-2xl bg-surface-hover" />)}</div>
        ) : !s || (s.messages === 0 && s.limit_hits === 0 && s.flagged === 0) ? (
          <EmptyState icon={MessageSquare} title="No Chela messages yet" description={`Nobody has chatted with Chela in the last ${days} days. Once she has an API key and students use her, the numbers show up here.`} />
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile icon={Users} label="Students who used Chela" value={s.students} sub={s.users > s.students ? `+${s.users - s.students} staff` : undefined} />
              <Tile icon={MessageSquare} label="Messages" value={s.messages} sub={`${s.explains} were "Ask Chela why" from results`} />
              <Tile icon={ShieldAlert} label="Refused messages" value={s.flagged} sub={`from ${s.flagged_users} ${s.flagged_users === 1 ? 'person' : 'people'}`} tone={s.flagged ? 'warning' : undefined} />
              <Tile icon={Gauge} label="Hit the daily limit" value={s.limit_users} sub={`${s.limit_hits} blocked attempts`} tone={s.limit_users ? 'warning' : undefined} />
            </dl>

            {daily.length > 1 && (
              <div>
                <h3 className="text-sm font-bold">Messages per day</h3>
                <div className="mt-3 h-48" role="img" aria-label="Bar chart of Chela messages per day">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={daily} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
                      <CartesianGrid stroke="var(--color-border)" strokeOpacity={0.5} vertical={false} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} minTickGap={12} />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                      <Tooltip cursor={{ fill: 'var(--color-surface-hover)' }} content={({ active, payload }) => {
                        const p = active && payload?.[0]?.payload
                        if (!p) return null
                        return (
                          <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                            <p className="font-bold text-text-primary">{p.label}: {p.messages} messages</p>
                            <p className="text-text-secondary">{p.users} people · {p.flagged} refused</p>
                          </div>
                        )
                      }} />
                      <Bar dataKey="messages" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">People</h3>
                <label className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} />
                  Only show possible misuse
                </label>
              </div>
              <div className="mt-2 overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-[11px] font-bold uppercase tracking-wider text-text-muted">
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2 text-right">Messages</th>
                      <th className="px-3 py-2 text-right">Refused</th>
                      <th className="px-3 py-2 text-right">Limit hits</th>
                      <th className="px-3 py-2">Last used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} className="border-b border-border/60 last:border-0">
                        <td className="px-3 py-2.5">
                          <span className="block font-semibold">{u.full_name || 'Unknown'}{u.role !== 'student' && <Badge variant="secondary" className="ml-2">{u.role}</Badge>}</span>
                          <span className="block text-xs text-text-muted">{u.reg_number || '–'}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{u.messages}</td>
                        <td className={cn('px-3 py-2.5 text-right tabular-nums', u.flagged && 'font-bold text-warning')}>{u.flagged}</td>
                        <td className={cn('px-3 py-2.5 text-right tabular-nums', u.limit_hits && 'font-bold text-warning')}>{u.limit_hits}</td>
                        <td className="px-3 py-2.5 text-xs text-text-muted">{formatRelativeTime(u.last_used)}</td>
                      </tr>
                    ))}
                    {users.length === 0 && (
                      <tr><td colSpan={5} className="px-3 py-6 text-center text-xs text-text-muted">No one matches.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold"><Ban className="h-4 w-4 text-warning" /> Refused messages</h3>
              <p className="text-xs text-text-muted">What students asked when Chela said no (latest 100). Use it to spot misuse or to adjust what Chela may do.</p>
              {report!.flagged_messages.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-center text-xs text-text-muted">No refused messages in this period.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {report!.flagged_messages.map((m, i) => (
                    <li key={i} className="rounded-xl border border-warning/30 bg-warning/5 p-3">
                      <p className="text-xs font-semibold text-text-secondary">{m.full_name || 'Unknown'}{m.reg_number ? ` · ${m.reg_number}` : ''} · {formatDateTime(m.created_at)}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm">&ldquo;{m.excerpt || '(no text)'}&rdquo;</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  )
}

function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Users; label: string; value: number; sub?: string; tone?: 'warning' }) {
  return (
    <div className={cn('rounded-2xl border p-4', tone === 'warning' ? 'border-warning/40 bg-warning/5' : 'border-border')}>
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted"><Icon className="h-3.5 w-3.5" />{label}</dt>
      <dd className="mt-1 text-2xl font-black tabular-nums">{value}</dd>
      {sub && <p className="text-xs text-text-muted">{sub}</p>}
    </div>
  )
}
