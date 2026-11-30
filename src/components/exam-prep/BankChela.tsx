'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SearchCheck, Check, CheckCheck, FileText, Loader2, Pencil, Plus, Quote, RefreshCw, Sparkles, Square, Trash2, Upload, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'
import { Modal } from '../ui/Modal'
import { EmptyState } from '../ui/EmptyState'
import { cn, formatRelativeTime } from '@/lib/utils'
import { extractText, SUPPORTED_MATERIAL_TYPES } from '@/lib/extract-text'
import { QuestionEditor } from './BankQuestions'
import { FactCheckProgress, FactCheckResult, useFactCheck } from './FactCheck'
import { KIND_LABELS, errorMessage, optionLetter, type ExamBank, type ExamQuestion, type ExamTopic } from '@/lib/exam-prep'

interface Material {
  id: string
  bank_id: string
  topic_id: string | null
  title: string
  kind: 'past_paper' | 'notes' | 'slides' | 'other'
  char_count: number
  file_name: string | null
  questions_generated: number
  last_generated_at: string | null
  created_at: string
}

interface Freshness {
  topic_id: string
  name: string
  active_questions: number
  pending_suggestions: number
  students: number
  avg_seen_percent: number | null
  students_seen_most: number
}

type Suggestion = ExamQuestion & { material_id: string | null; source_quote: string | null }

const KIND_NAMES: Record<Material['kind'], string> = { past_paper: 'Past paper', notes: 'Notes', slides: 'Slides', other: 'Other' }

/** Chela's workspace for a bank: study materials → suggested questions → staff review. */
export function BankChela({ bank }: { bank: ExamBank }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [topics, setTopics] = useState<ExamTopic[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [freshness, setFreshness] = useState<Freshness[]>([])
  const [loading, setLoading] = useState(true)
  const [addOpen, setAddOpen] = useState(false)
  const [generateFor, setGenerateFor] = useState<{ material?: Material; topicId?: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [t, m, s, f] = await Promise.all([
      supabase.from('exam_topics').select('*').eq('bank_id', bank.id).order('position'),
      supabase.from('exam_materials').select('id, bank_id, topic_id, title, kind, char_count, file_name, questions_generated, last_generated_at, created_at').eq('bank_id', bank.id).order('created_at', { ascending: false }),
      supabase.from('exam_questions').select('*').eq('bank_id', bank.id).eq('source', 'ai').eq('needs_review', true).order('created_at', { ascending: false }).limit(500),
      supabase.rpc('exam_bank_freshness', { target_bank: bank.id }),
    ])
    const err = t.error || m.error || s.error || f.error
    if (err) toast.error(errorMessage(err, 'Could not load Chela’s workspace.'))
    setTopics((t.data as ExamTopic[]) || [])
    setMaterials((m.data as Material[]) || [])
    setSuggestions((s.data as Suggestion[]) || [])
    setFreshness((f.data as Freshness[]) || [])
    setLoading(false)
  }, [bank.id, supabase, toast])

  useEffect(() => {
    load()
  }, [load])

  async function deleteMaterial(material: Material) {
    if (!window.confirm(`Remove "${material.title}"? Questions already made from it stay.`)) return
    const { error } = await supabase.from('exam_materials').delete().eq('id', material.id)
    if (error) return toast.error(errorMessage(error, 'Could not remove it.'))
    setMaterials((list) => list.filter((m) => m.id !== material.id))
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 via-secondary/5 to-transparent p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-secondary text-white"><Sparkles className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-black">Chela writes, you approve</h2>
            <p className="mt-0.5 text-sm text-text-secondary">
              Add past papers, notes or slides. Chela reads them and suggests new objective questions, each with the line from the material that proves the answer.
              Nothing reaches students until you approve it. Tests already give each student the questions they have seen least first.
            </p>
          </div>
        </div>
      </div>

      <FreshnessPanel rows={freshness} loading={loading} onGenerate={(topicId) => setGenerateFor({ topicId })} hasMaterials={materials.length > 0} />

      <Card>
        <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h3 className="text-base font-bold">Study materials</h3>
            <p className="text-xs text-text-muted">Only the text is kept. PDF (not scanned), Word .docx, text, or paste.</p>
          </div>
          <Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add material</Button>
        </div>
        {loading ? (
          <div className="space-y-2 p-4">{[0, 1].map((k) => <div key={k} className="h-14 animate-pulse rounded-xl bg-surface-hover" />)}</div>
        ) : materials.length === 0 ? (
          <EmptyState icon={FileText} title="No materials yet" description="Upload a past paper or lecture notes and Chela will turn them into questions for you to review." action={{ label: 'Add material', onClick: () => setAddOpen(true) }} />
        ) : (
          <ul className="divide-y divide-border">
            {materials.map((m) => (
              <li key={m.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
                    {m.title} <Badge variant="secondary">{KIND_NAMES[m.kind]}</Badge>
                  </p>
                  <p className="text-xs text-text-muted">
                    {Math.max(1, Math.round(m.char_count / 2500))} page{m.char_count > 3750 ? 's' : ''} of text
                    {m.topic_id ? ` · ${topics.find((t) => t.id === m.topic_id)?.name || 'topic'}` : ' · all topics'}
                    {` · ${m.questions_generated} questions made`}
                    {m.last_generated_at ? ` · last used ${formatRelativeTime(m.last_generated_at)}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => setGenerateFor({ material: m })}><Sparkles className="h-4 w-4" /> Make questions</Button>
                  <Button size="sm" variant="ghost" onClick={() => deleteMaterial(m)} aria-label={`Remove ${m.title}`}><Trash2 className="h-4 w-4 text-danger" /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SuggestionQueue bank={bank} topics={topics} materials={materials} suggestions={suggestions} loading={loading} onChanged={load} setSuggestions={setSuggestions} />

      {addOpen && <AddMaterialModal bank={bank} topics={topics} onClose={() => setAddOpen(false)} onAdded={(m) => { setMaterials((list) => [m, ...list]); setGenerateFor({ material: m }) }} />}
      {generateFor && (
        <GenerateModal
          bank={bank}
          topics={topics}
          materials={materials}
          initialMaterial={generateFor.material}
          initialTopicId={generateFor.topicId}
          onClose={() => setGenerateFor(null)}
          onFinished={load}
        />
      )}
    </div>
  )
}

function FreshnessPanel({ rows, loading, onGenerate, hasMaterials }: { rows: Freshness[]; loading: boolean; onGenerate: (topicId: string) => void; hasMaterials: boolean }) {
  if (loading && !rows.length) return null
  const anyStudents = rows.some((r) => r.students > 0)
  return (
    <Card>
      <div className="p-4 sm:p-5">
        <h3 className="text-base font-bold">How fresh is each topic?</h3>
        <p className="mt-0.5 text-xs text-text-muted">
          {anyStudents
            ? 'Average share of each topic’s questions that students have already seen. When it gets high, tests start repeating: add questions.'
            : 'Once students take tests, you’ll see here how much of each topic they have already seen.'}
        </p>
        <ul className="mt-4 space-y-3">
          {rows.map((r) => {
            const seen = r.avg_seen_percent ?? 0
            const stale = r.students > 0 && (seen >= 70 || r.active_questions < 15)
            return (
              <li key={r.topic_id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-semibold">{r.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-text-secondary">
                      {r.active_questions} questions{r.students ? ` · ${seen}% seen` : ''}{r.students_seen_most ? ` · ${r.students_seen_most} seen nearly all` : ''}{r.pending_suggestions ? ` · ${r.pending_suggestions} waiting` : ''}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-hover" role="presentation">
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${r.students ? Math.max(seen, 2) : 0}%` }} />
                  </div>
                  {stale && <p className="mt-1 text-[11px] font-semibold text-warning">{r.active_questions < 15 ? 'Few questions: tests will repeat soon.' : 'Students have seen most of these.'}</p>}
                </div>
                <Button size="sm" variant={stale ? 'primary' : 'outline'} onClick={() => onGenerate(r.topic_id)} title={hasMaterials ? undefined : 'Works best with a material added'}>
                  <Sparkles className="h-3.5 w-3.5" /> More for this topic
                </Button>
              </li>
            )
          })}
        </ul>
      </div>
    </Card>
  )
}

function AddMaterialModal({ bank, topics, onClose, onAdded }: { bank: ExamBank; topics: ExamTopic[]; onClose: () => void; onAdded: (m: Material) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<Material['kind']>('notes')
  const [topicId, setTopicId] = useState('')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [reading, setReading] = useState('')
  const [saving, setSaving] = useState(false)

  async function pick(file: File) {
    setReading('Reading file…')
    try {
      const extracted = await extractText(file, setReading)
      setText(extracted)
      setFileName(file.name)
      if (!title) setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '))
      if (/past|paper|exam|quiz|mock/i.test(file.name)) setKind('past_paper')
      else if (/slide|ppt|chapter|lecture/i.test(file.name)) setKind('slides')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file.')
    } finally {
      setReading('')
    }
  }

  async function save() {
    if (!title.trim() || text.trim().length < 100) return toast.error('Give it a title and at least a paragraph of text.')
    setSaving(true)
    const { data, error } = await supabase
      .from('exam_materials')
      .insert({ bank_id: bank.id, topic_id: topicId || null, title: title.trim(), kind, content: text.trim(), file_name: fileName })
      .select('id, bank_id, topic_id, title, kind, char_count, file_name, questions_generated, last_generated_at, created_at')
      .single()
    setSaving(false)
    if (error || !data) return toast.error(errorMessage(error, 'Could not save the material.'))
    toast.success('Material added')
    onAdded(data as Material)
    onClose()
  }

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title="Add study material" description="Chela uses only this text to write questions." size="lg">
      <div className="space-y-4">
        <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(reading)}
          className="flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border px-4 py-6 text-sm text-text-secondary transition-colors hover:border-primary/50 hover:bg-surface-hover">
          {reading ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Upload className="h-5 w-5 text-text-muted" />}
          {reading || (fileName ? <span className="font-semibold text-text-primary">{fileName} · {text.length.toLocaleString()} characters read</span> : 'Upload a PDF, Word or text file')}
          <span className="text-[11px] text-text-muted">Slides? Save them as PDF first. Scanned pages can&apos;t be read; paste their text instead.</span>
        </button>
        <input ref={fileRef} type="file" accept={SUPPORTED_MATERIAL_TYPES} className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <Textarea label="Or paste the text" rows={7} value={text} onChange={(e) => { setText(e.target.value); setFileName(null) }}
          helperText={`${text.length.toLocaleString()} characters`} placeholder="Paste notes, a past paper, or a chapter." />
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. HCIA past paper 2025, VLAN chapter notes" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Type" value={kind} onChange={(v) => setKind(v as Material['kind'])} options={Object.entries(KIND_NAMES).map(([value, label]) => ({ value, label }))} />
          <Select label="Topic" value={topicId} onChange={setTopicId} options={[{ value: '', label: 'Several topics (Chela sorts them)' }, ...topics.map((t) => ({ value: t.id, label: t.name }))]} />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={Boolean(reading)}>Save & make questions</Button>
        </div>
      </div>
    </Modal>
  )
}

function GenerateModal({ bank, topics, materials, initialMaterial, initialTopicId, onClose, onFinished }: {
  bank: ExamBank; topics: ExamTopic[]; materials: Material[]; initialMaterial?: Material; initialTopicId?: string; onClose: () => void; onFinished: () => void
}) {
  const toast = useToast()
  const [materialId, setMaterialId] = useState(initialMaterial?.id || (initialTopicId ? materials.find((m) => m.topic_id === initialTopicId)?.id || materials[0]?.id || '' : materials[0]?.id || ''))
  const [topicId, setTopicId] = useState(initialTopicId || initialMaterial?.topic_id || '')
  const [perPart, setPerPart] = useState('8')
  const [difficulty, setDifficulty] = useState('mixed')
  const [notes, setNotes] = useState('')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<{ part: number; total: number; made: number; skipped: number; failed: number } | null>(null)
  const cancelRef = useRef(false)
  const material = materials.find((m) => m.id === materialId)
  const estimatedParts = material ? Math.max(1, Math.ceil(material.char_count / 7000)) : 1

  async function call(payload: Record<string, unknown>) {
    const res = await fetch('/api/exam-prep/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Chela could not write questions.')
    return data as { question_count: number; skipped_duplicates: number; chunks_total: number }
  }

  async function run() {
    if (!materialId && (!topicId || !notes.trim())) return toast.error('Choose a material, or pick a topic and paste some notes.')
    setRunning(true)
    cancelRef.current = false
    const base = { count: Number(perPart), difficulty, topic_id: topicId || undefined }
    const state = { part: 0, total: materialId ? estimatedParts : 1, made: 0, skipped: 0, failed: 0 }
    setProgress({ ...state })
    let lastError = ''
    try {
      if (!materialId) {
        const r = await call({ ...base, notes })
        state.made += r.question_count
        state.skipped += r.skipped_duplicates
        state.part = 1
      } else {
        for (let i = 0; i < state.total && !cancelRef.current; i++) {
          state.part = i + 1
          setProgress({ ...state })
          try {
            const r = await call({ ...base, material_id: materialId, chunk_index: i })
            state.total = r.chunks_total
            state.made += r.question_count
            state.skipped += r.skipped_duplicates
          } catch (e) {
            state.failed += 1
            lastError = e instanceof Error ? e.message : 'A part failed.'
            if (state.failed >= 3 || /api key|set up|rejected|not found on/i.test(lastError)) throw e
          }
          setProgress({ ...state })
        }
      }
      toast.success(`${state.made} new suggestions ready for review${state.skipped ? ` (${state.skipped} near-duplicates skipped)` : ''}`)
      if (state.failed) toast.info(`${state.failed} part${state.failed === 1 ? '' : 's'} failed: ${lastError}`)
      onFinished()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Generation stopped.')
      if (state.made) onFinished()
    } finally {
      setRunning(false)
    }
  }

  return (
    <Modal isOpen onClose={running ? () => {} : onClose} title="Make questions with Chela" description="Suggestions go to the review queue, switched off until you approve them." size="lg">
      <div className="space-y-4">
        <Select label="From" value={materialId} onChange={setMaterialId}
          options={[...materials.map((m) => ({ value: m.id, label: `${m.title} (${KIND_NAMES[m.kind]})` })), { value: '', label: 'Notes I paste here' }]} />
        {!materialId && (
          <Textarea label="Notes" rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={15000} placeholder="Paste the notes for this topic." />
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Select label="Topic" value={topicId} onChange={setTopicId} options={[{ value: '', label: 'Let Chela sort into topics' }, ...topics.map((t) => ({ value: t.id, label: t.name }))]} />
          <Select label={materialId ? 'Questions per part' : 'Questions'} value={perPart} onChange={setPerPart} options={['5', '8', '10', '15'].map((v) => ({ value: v, label: v }))} />
          <Select label="Difficulty" value={difficulty} onChange={setDifficulty} options={[{ value: 'mixed', label: 'Mixed' }, { value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} />
        </div>
        {material && (
          <p className="text-xs text-text-muted">
            &ldquo;{material.title}&rdquo; is read in about {estimatedParts} part{estimatedParts === 1 ? '' : 's'}, so expect up to ~{estimatedParts * Number(perPart)} suggestions. Near-duplicates of existing questions are skipped.
          </p>
        )}
        {progress && (
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-2">{running && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}Part {progress.part} of {progress.total}</span>
              <span>{progress.made} made{progress.skipped ? ` · ${progress.skipped} duplicates skipped` : ''}{progress.failed ? ` · ${progress.failed} failed` : ''}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-hover"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(progress.part / Math.max(progress.total, 1)) * 100}%` }} /></div>
          </div>
        )}
        <div className="flex justify-end gap-2">
          {running ? (
            <Button variant="outline" onClick={() => { cancelRef.current = true }}>Stop after this part</Button>
          ) : (
            <Button variant="outline" onClick={onClose}>Cancel</Button>
          )}
          <Button onClick={run} loading={running}>{!running && <Sparkles className="h-4 w-4" />}{running ? 'Chela is writing…' : 'Start'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function SuggestionQueue({ bank, topics, materials, suggestions, loading, onChanged, setSuggestions }: {
  bank: ExamBank; topics: ExamTopic[]; materials: Material[]; suggestions: Suggestion[]; loading: boolean; onChanged: () => void
  setSuggestions: React.Dispatch<React.SetStateAction<Suggestion[]>>
}) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [topicFilter, setTopicFilter] = useState('all')
  const [materialFilter, setMaterialFilter] = useState('all')
  const [editing, setEditing] = useState<Suggestion | null>(null)
  const [busy, setBusy] = useState(false)
  const factCheck = useFactCheck(onChanged)

  const shown = suggestions.filter((s) => (topicFilter === 'all' || s.topic_id === topicFilter) && (materialFilter === 'all' || (s.material_id || 'none') === materialFilter))
  const allShownSelected = shown.length > 0 && shown.every((s) => selected.has(s.id))

  function toggle(id: string) {
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function approve(ids: string[]) {
    if (!ids.length) return
    setBusy(true)
    const { error } = await supabase.from('exam_questions').update({ is_active: true, needs_review: false, review_note: null, updated_at: new Date().toISOString() }).in('id', ids)
    setBusy(false)
    if (error) return toast.error(errorMessage(error, 'Could not approve.'))
    setSuggestions((list) => list.filter((s) => !ids.includes(s.id)))
    setSelected(new Set())
    toast.success(`${ids.length} question${ids.length === 1 ? '' : 's'} added to the bank`)
  }

  async function reject(ids: string[]) {
    if (!ids.length) return
    if (ids.length > 1 && !window.confirm(`Reject and delete ${ids.length} suggestions?`)) return
    setBusy(true)
    const { error } = await supabase.from('exam_questions').delete().in('id', ids)
    setBusy(false)
    if (error) return toast.error(errorMessage(error, 'Could not reject.'))
    setSuggestions((list) => list.filter((s) => !ids.includes(s.id)))
    setSelected(new Set())
  }

  async function fixAnswer(s: Suggestion, ids: string[]) {
    const { error } = await supabase.from('exam_questions').update({ correct: ids, fact_status: 'confirmed', fact_suggested: null }).eq('id', s.id)
    if (error) return toast.error(errorMessage(error, 'Could not change the answer.'))
    setSuggestions((list) => list.map((x) => (x.id === s.id ? { ...x, correct: ids, fact_status: 'confirmed', fact_suggested: null } : x)))
    toast.success('Answer changed. Approve it when you are happy.')
  }

  async function moveTopic(s: Suggestion, topicId: string) {
    const { error } = await supabase.from('exam_questions').update({ topic_id: topicId }).eq('id', s.id)
    if (error) return toast.error(errorMessage(error, 'Could not move it.'))
    setSuggestions((list) => list.map((x) => (x.id === s.id ? { ...x, topic_id: topicId } : x)))
  }

  return (
    <Card>
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">Suggestions to review {suggestions.length > 0 && <Badge variant="warning" className="ml-1">{suggestions.length}</Badge>}</h3>
            <p className="text-xs text-text-muted">Check the green answer against the quote. Approve to add it to the bank, edit to fix it, or reject.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={onChanged}><RefreshCw className="h-4 w-4" /> Refresh</Button>
        </div>
        {suggestions.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select value={topicFilter} onChange={setTopicFilter} options={[{ value: 'all', label: 'All topics' }, ...topics.map((t) => ({ value: t.id, label: t.name }))]} className="sm:w-56" />
            <Select value={materialFilter} onChange={setMaterialFilter} options={[{ value: 'all', label: 'All sources' }, ...materials.map((m) => ({ value: m.id, label: m.title })), { value: 'none', label: 'Pasted notes' }]} className="sm:w-56" />
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <Button size="sm" variant="ghost" onClick={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((s) => s.id)))}>
                {allShownSelected ? <Square className="h-4 w-4" /> : <CheckCheck className="h-4 w-4" />} {allShownSelected ? 'Clear' : `Select all (${shown.length})`}
              </Button>
              <Button size="sm" variant="success" disabled={!selected.size || busy} onClick={() => approve(Array.from(selected))}><Check className="h-4 w-4" /> Approve {selected.size || ''}</Button>
              <Button size="sm" variant="outline" disabled={!selected.size || busy} onClick={() => reject(Array.from(selected))}><X className="h-4 w-4" /> Reject {selected.size || ''}</Button>
              <Button size="sm" variant="outline" disabled={factCheck.running || (!selected.size && !shown.length)}
                onClick={() => factCheck.run(selected.size ? Array.from(selected) : shown.filter((x) => !x.fact_status).map((x) => x.id))}>
                <SearchCheck className="h-4 w-4" /> Fact-check {selected.size ? selected.size : 'unchecked'}
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="px-4 pt-3 sm:px-5"><FactCheckProgress progress={factCheck.progress} /></div>

      {loading && !suggestions.length ? (
        <div className="space-y-2 p-4">{[0, 1].map((k) => <div key={k} className="h-28 animate-pulse rounded-xl bg-surface-hover" />)}</div>
      ) : shown.length === 0 ? (
        <EmptyState icon={Sparkles} title={suggestions.length ? 'Nothing matches the filters' : 'No suggestions waiting'} description={suggestions.length ? 'Change the filters above.' : 'Add a material and press "Make questions" to get suggestions from Chela.'} />
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((s) => (
            <li key={s.id} className={cn('flex gap-3 px-4 py-4 sm:px-5', selected.has(s.id) && 'bg-primary/5')}>
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]" checked={selected.has(s.id)} onChange={() => toggle(s.id)} aria-label="Select suggestion" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{KIND_LABELS[s.kind]}</Badge>
                  <select value={s.topic_id} onChange={(e) => moveTopic(s, e.target.value)} className="rounded-lg border border-border bg-surface px-2 py-1 text-xs font-semibold text-text-secondary" aria-label="Topic">
                    {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <span className="text-[11px] text-text-muted">{materials.find((m) => m.id === s.material_id)?.title || 'Pasted notes'}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm font-semibold">{s.prompt}</p>
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {s.options.map((o, i) => (
                    <li key={o.id} className={cn('flex gap-2 rounded-lg px-2 py-1 text-xs', s.correct.includes(o.id) ? 'bg-success/10 font-semibold text-text-primary' : 'text-text-secondary')}>
                      <span className="font-bold">{optionLetter(i)}.</span><span className="flex-1">{o.text}</span>
                      {s.correct.includes(o.id) && <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-label="Correct" />}
                    </li>
                  ))}
                </ul>
                {s.source_quote && (
                  <blockquote className="mt-2 flex gap-2 rounded-lg border-l-4 border-primary/50 bg-surface-hover px-3 py-2 text-xs text-text-secondary">
                    <Quote className="h-3.5 w-3.5 shrink-0 text-primary" /> <span>{s.source_quote}</span>
                  </blockquote>
                )}
                {s.explanation && <p className="mt-2 text-xs text-text-secondary"><span className="font-semibold text-text-primary">Why: </span>{s.explanation}</p>}
                <FactCheckResult question={s} busy={busy} onUseSuggested={(ids) => fixAnswer(s, ids)} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="success" onClick={() => approve([s.id])} disabled={busy}><Check className="h-3.5 w-3.5" /> Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(s)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                  <Button size="sm" variant="ghost" disabled={factCheck.running} onClick={() => factCheck.run([s.id])}><SearchCheck className="h-3.5 w-3.5" /> Fact-check</Button>
                  <Button size="sm" variant="ghost" onClick={() => reject([s.id])} disabled={busy}><X className="h-3.5 w-3.5" /> Reject</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <QuestionEditor
          bank={bank}
          topics={topics}
          initial={{ ...editing, is_active: true }}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setSuggestions((list) => list.filter((x) => x.id !== editing.id))
            onChanged()
          }}
        />
      )}
    </Card>
  )
}
