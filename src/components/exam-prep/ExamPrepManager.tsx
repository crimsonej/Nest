'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, BarChart3, FileText, GraduationCap, ListChecks, Plus, Settings2, Sparkles, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { useExamUnits, type ExamRole } from '@/hooks/useExamUnits'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'
import { Modal } from '../ui/Modal'
import { EmptyState } from '../ui/EmptyState'
import { cn } from '@/lib/utils'
import { BankAnalytics } from './BankAnalytics'
import { BankQuestions } from './BankQuestions'
import { BankChela } from './BankChela'
import { PastPapers } from './PastPapers'
import { MAX_TEST_QUESTIONS, errorMessage, type ExamBank, type UnitOption } from '@/lib/exam-prep'

type Tab = 'analytics' | 'questions' | 'chela' | 'settings' | 'papers'

/** Exam Prep for coordinators, admins and lecturers. */
export function ExamPrepManager({ role }: { role: Exclude<ExamRole, 'student'> }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const { units } = useExamUnits(role)
  const [banks, setBanks] = useState<(ExamBank & { questions?: { count: number }[]; topics?: { count: number }[] })[]>([])
  const [loading, setLoading] = useState(true)
  const [bankId, setBankId] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('analytics')
  const [createOpen, setCreateOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('exam_banks')
      .select('*, course_unit:course_units(code, name), questions:exam_questions(count), topics:exam_topics(count)')
      .order('title')
    if (error) toast.error(errorMessage(error, 'Could not load question banks.'))
    setBanks((data as any) || [])
    setLoading(false)
  }, [supabase, toast])

  useEffect(() => {
    load()
  }, [load])

  // Deep links from Chela's page: ?bank=<id>&tab=chela
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const linkedBank = params.get('bank')
    const linkedTab = params.get('tab') as Tab | null
    if (linkedBank) setBankId(linkedBank)
    if (linkedTab && ['analytics', 'questions', 'chela', 'settings', 'papers'].includes(linkedTab)) setTab(linkedTab)
  }, [])

  const bank = banks.find((b) => b.id === bankId) || null

  if (bank) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button variant="ghost" size="sm" onClick={() => setBankId(null)} className="w-fit"><ArrowLeft className="h-4 w-4" /> All banks</Button>
          <div className="min-w-0 flex-1">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-black tracking-tight">
              {bank.title}
              {bank.is_published ? <Badge variant="success">Published</Badge> : <Badge variant="warning">Hidden</Badge>}
            </h1>
            <p className="text-sm text-text-secondary">{bank.course_unit ? `${bank.course_unit.code} students` : 'All students'} · {bank.questions?.[0]?.count || 0} questions · {bank.topics?.[0]?.count || 0} topics</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-border bg-surface p-1 sm:grid-cols-5" role="tablist">
          {([
            ['analytics', 'Analytics', BarChart3],
            ['questions', 'Questions', ListChecks],
            ['chela', 'Chela', Sparkles],
            ['settings', 'Settings', Settings2],
            ['papers', 'Past papers', FileText],
          ] as [Tab, string, typeof BarChart3][]).map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn('flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-semibold transition-colors sm:gap-2 sm:px-3 sm:text-sm',
                tab === id ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary')}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>

        {tab === 'analytics' && <BankAnalytics bank={bank} />}
        {tab === 'questions' && <BankQuestions bank={bank} onOpenChela={() => setTab('chela')} />}
        {tab === 'chela' && <BankChela bank={bank} />}
        {tab === 'settings' && <BankSettings bank={bank} units={units} onSaved={load} onDeleted={() => { setBankId(null); load() }} />}
        {tab === 'papers' && (units.length ? <PastPapers units={units} canUpload /> : <Card><EmptyState icon={FileText} title="No course units" description="Past papers are shared per course unit." /></Card>)}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
              <GraduationCap className="h-3.5 w-3.5" /> Exam Prep
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Question banks</h1>
            <p className="mt-1 text-sm text-text-secondary">Set the questions students practise, see how they are doing and which topics they are best in.</p>
          </div>
          <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New bank</Button>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2">{[0, 1].map((k) => <div key={k} className="h-32 animate-pulse rounded-2xl bg-surface-hover" />)}</div>
      ) : banks.length === 0 ? (
        <Card><EmptyState icon={ListChecks} title="No question banks yet" description="Create a bank (for example Huawei HCIA-Datacom), add topics and questions, then publish it." action={{ label: 'Create a bank', onClick: () => setCreateOpen(true) }} /></Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {banks.map((b) => (
            <li key={b.id}>
              <Card onClick={() => { setBankId(b.id); setTab('analytics') }} className="h-full">
                <div className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-base font-bold">{b.title}</p>
                    {b.is_published ? <Badge variant="success">Published</Badge> : <Badge variant="warning">Hidden</Badge>}
                  </div>
                  {b.description && <p className="mt-1 line-clamp-2 text-xs text-text-muted">{b.description}</p>}
                  <p className="mt-3 text-xs font-semibold text-text-secondary">
                    {b.topics?.[0]?.count || 0} topics · {b.questions?.[0]?.count || 0} questions · {b.course_unit ? b.course_unit.code : 'All students'}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <CreateBankModal isOpen={createOpen} onClose={() => setCreateOpen(false)} units={units} role={role} onCreated={(id) => { load(); setBankId(id); setTab('questions') }} />
    </div>
  )
}

function CreateBankModal({ isOpen, onClose, units, role, onCreated }: { isOpen: boolean; onClose: () => void; units: UnitOption[]; role: string; onCreated: (id: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [unitId, setUnitId] = useState(role === 'lecturer' ? units[0]?.id || '' : 'all')
  const [saving, setSaving] = useState(false)

  async function create() {
    if (!title.trim()) return toast.error('Give the bank a name.')
    setSaving(true)
    const { data, error } = await supabase.from('exam_banks').insert({ title: title.trim(), course_unit_id: unitId && unitId !== 'all' ? unitId : null }).select('id').single()
    setSaving(false)
    if (error || !data) return toast.error(errorMessage(error, 'Could not create the bank.'))
    setTitle('')
    onClose()
    onCreated(data.id)
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New question bank" description="It stays hidden from students until you publish it in Settings.">
      <div className="space-y-4">
        <Input label="Name" placeholder="e.g. Huawei HCIA-Datacom" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <Select
          label="Who can use it"
          value={unitId}
          onChange={setUnitId}
          searchable={units.length > 8}
          options={[...(role === 'lecturer' ? [] : [{ value: 'all', label: 'All students' }]), ...units.map((u) => ({ value: u.id, label: `${u.code} students only`, searchText: `${u.code} ${u.name}` }))]}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={create} loading={saving}>Create</Button>
        </div>
      </div>
    </Modal>
  )
}

function BankSettings({ bank, units, onSaved, onDeleted }: { bank: ExamBank; units: UnitOption[]; onSaved: () => void; onDeleted: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [form, setForm] = useState(bank)
  const [saving, setSaving] = useState(false)
  // datetime-local works in the viewer's own time zone.
  const toLocalInput = (value?: string | null) => {
    if (!value) return ''
    const date = new Date(value)
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  }
  const [examAt, setExamAt] = useState(toLocalInput(bank.exam_at))

  useEffect(() => {
    setForm(bank)
    setExamAt(toLocalInput(bank.exam_at))
  }, [bank])

  const set = <K extends keyof ExamBank>(key: K, value: ExamBank[K]) => setForm((f) => ({ ...f, [key]: value }))
  const num = (v: string, min: number, max: number, fallback: number) => Math.min(max, Math.max(min, Number(v) || fallback))

  async function save() {
    if (form.cooldown_max_minutes < form.cooldown_min_minutes) return toast.error('The longest cooldown must be at least the shortest.')
    setSaving(true)
    const { error } = await supabase.from('exam_banks').update({
      title: form.title.trim(),
      description: form.description?.trim() || null,
      course_unit_id: form.course_unit_id || null,
      is_published: form.is_published,
      max_questions: form.max_questions,
      default_questions: Math.min(form.default_questions, form.max_questions),
      pass_mark: form.pass_mark,
      seconds_per_question: form.seconds_per_question,
      cooldown_min_minutes: form.cooldown_min_minutes,
      cooldown_max_minutes: form.cooldown_max_minutes,
      exam_at: examAt ? new Date(examAt).toISOString() : null,
      exam_venue: form.exam_venue?.trim() || null,
      exam_duration_minutes: form.exam_duration_minutes || null,
      updated_at: new Date().toISOString(),
    }).eq('id', bank.id)
    setSaving(false)
    if (error) return toast.error(errorMessage(error, 'Could not save settings.'))
    toast.success('Settings saved')
    onSaved()
  }

  async function resetAll() {
    if (!window.confirm(`Delete every student's results in ${bank.title}? Questions stay. This cannot be undone.`)) return
    const { data, error } = await supabase.rpc('exam_reset_progress', { target_bank: bank.id, target_user: null })
    if (error) return toast.error(errorMessage(error, 'Could not reset progress.'))
    toast.success(`Removed ${data} test results`)
  }

  async function remove() {
    if (window.prompt(`Type DELETE to remove "${bank.title}" with all its topics, questions and results.`) !== 'DELETE') return
    const { error } = await supabase.from('exam_banks').delete().eq('id', bank.id)
    if (error) return toast.error(errorMessage(error, 'Could not delete the bank.'))
    toast.success('Bank deleted')
    onDeleted()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <div className="space-y-5 p-4 sm:p-5">
          <label className="flex items-start gap-3 rounded-xl border border-border p-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" checked={form.is_published} onChange={(e) => set('is_published', e.target.checked)} />
            <span className="text-sm"><span className="font-bold">Published</span><span className="block text-xs text-text-muted">Students can see this bank and take tests.</span></span>
          </label>
          <Input label="Name" value={form.title} onChange={(e) => set('title', e.target.value)} />
          <Textarea label="Description" rows={2} value={form.description || ''} onChange={(e) => set('description', e.target.value)} />
          <Select label="Who can use it" value={form.course_unit_id || 'all'} onChange={(v) => set('course_unit_id', v && v !== 'all' ? v : null)} searchable={units.length > 8}
            options={[{ value: 'all', label: 'All students' }, ...units.map((u) => ({ value: u.id, label: `${u.code} students only`, searchText: `${u.code} ${u.name}` }))]} />

          <div>
            <h3 className="text-sm font-bold">Tests</h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Input label="Most questions per test" type="number" min={1} max={MAX_TEST_QUESTIONS} value={form.max_questions} helperText={`Up to ${MAX_TEST_QUESTIONS}`}
                onChange={(e) => set('max_questions', num(e.target.value, 1, MAX_TEST_QUESTIONS, 40))} />
              <Input label="Suggested number" type="number" min={1} max={form.max_questions} value={form.default_questions}
                onChange={(e) => set('default_questions', num(e.target.value, 1, form.max_questions, 20))} />
              <Input label="Pass mark (%)" type="number" min={1} max={100} value={form.pass_mark} onChange={(e) => set('pass_mark', num(e.target.value, 1, 100, 70))} />
              <Input label="Seconds per question" type="number" min={15} max={600} value={form.seconds_per_question} helperText={`40 questions = ${Math.ceil((40 * form.seconds_per_question) / 60)} min`}
                onChange={(e) => set('seconds_per_question', num(e.target.value, 15, 600, 75))} />
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold">Exam date</h3>
            <p className="mt-0.5 text-xs text-text-muted">Students who can use this bank see a countdown to the exam on Exam Prep and their dashboard. Leave the date empty to hide it.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Input label="Exam date and time" type="datetime-local" value={examAt} onChange={(e) => setExamAt(e.target.value)} />
              <Input label="Length (minutes, optional)" type="number" min={5} max={600} value={form.exam_duration_minutes ?? ''}
                onChange={(e) => set('exam_duration_minutes', e.target.value ? num(e.target.value, 5, 600, 120) : null)} />
              <div className="sm:col-span-2">
                <Input label="Venue (optional)" placeholder="e.g. ICT Lab 2, Main Hall" value={form.exam_venue || ''} onChange={(e) => set('exam_venue', e.target.value)} />
              </div>
            </div>
            {examAt && (
              <button type="button" className="mt-2 text-xs font-semibold text-danger hover:underline" onClick={() => setExamAt('')}>
                Remove exam date
              </button>
            )}
          </div>

          <div>
            <h3 className="text-sm font-bold">Cooldown between tests</h3>
            <p className="mt-0.5 text-xs text-text-muted">
              Each student waits between the shortest and longest time after a test. It is longer for big tests, low scores and rushed answers (under 25 seconds per question).
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Input label="Shortest (minutes)" type="number" min={0} max={1440} value={form.cooldown_min_minutes} onChange={(e) => set('cooldown_min_minutes', num(e.target.value, 0, 1440, 30))} />
              <Input label="Longest (minutes)" type="number" min={0} max={1440} value={form.cooldown_max_minutes} onChange={(e) => set('cooldown_max_minutes', num(e.target.value, 0, 1440, 60))} />
            </div>
          </div>

          <div className="flex justify-end"><Button onClick={save} loading={saving}>Save settings</Button></div>
        </div>
      </Card>

      <Card className="h-fit border-danger/30">
        <div className="space-y-4 p-4 sm:p-5">
          <h3 className="text-sm font-bold text-danger">Reset</h3>
          <div>
            <p className="text-sm font-semibold">Reset all results</p>
            <p className="text-xs text-text-muted">Clears every student&apos;s tests, topic progress and cooldowns, for example at the start of a new semester. Questions stay.</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={resetAll}>Reset results</Button>
          </div>
          <div>
            <p className="text-sm font-semibold">Delete this bank</p>
            <p className="text-xs text-text-muted">Removes the bank, its topics, questions and all results.</p>
            <Button size="sm" variant="danger" className="mt-2" onClick={remove}><Trash2 className="h-4 w-4" /> Delete bank</Button>
          </div>
        </div>
      </Card>
    </div>
  )
}
