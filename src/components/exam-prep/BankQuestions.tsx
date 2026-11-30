'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { SearchCheck, AlertTriangle, ArrowDown, ArrowUp, Check, Eye, EyeOff, ImagePlus, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'
import { Modal } from '../ui/Modal'
import { EmptyState } from '../ui/EmptyState'
import { cn } from '@/lib/utils'
import { FactCheckProgress, FactCheckResult, useFactCheck } from './FactCheck'
import { KIND_LABELS, OPTION_IDS, TRUE_FALSE_OPTIONS, errorMessage, optionLetter, type ExamBank, type ExamQuestion, type ExamTopic, type QuestionKind } from '@/lib/exam-prep'

type Filter = 'all' | 'review' | 'off'
const REVIEW_TOPIC = '__review__'
const ALL_TOPICS = '__all__'

export function BankQuestions({ bank, onOpenChela }: { bank: ExamBank; onOpenChela?: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [topics, setTopics] = useState<ExamTopic[]>([])
  const [questions, setQuestions] = useState<ExamQuestion[]>([])
  const [loading, setLoading] = useState(true)
  const [topicId, setTopicId] = useState<string>(ALL_TOPICS)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [newTopic, setNewTopic] = useState('')
  const [editing, setEditing] = useState<Partial<ExamQuestion> | null>(null)
  const [pendingSuggestions, setPendingSuggestions] = useState(0)
  const [checkingId, setCheckingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [t, q] = await Promise.all([
      supabase.from('exam_topics').select('*').eq('bank_id', bank.id).order('position').order('name'),
      supabase.from('exam_questions').select('*').eq('bank_id', bank.id).order('created_at'),
    ])
    if (t.error || q.error) toast.error(errorMessage(t.error || q.error, 'Could not load the question bank.'))
    const topicList = (t.data as ExamTopic[]) || []
    setTopics(topicList)
    const all = (q.data as ExamQuestion[]) || []
    // Chela's pending suggestions are reviewed in the Chela tab.
    setPendingSuggestions(all.filter((x) => x.source === 'ai' && x.needs_review).length)
    setQuestions(all.filter((x) => !(x.source === 'ai' && x.needs_review)))
    setTopicId((current) => (current === ALL_TOPICS || current === REVIEW_TOPIC || topicList.some((t) => t.id === current) ? current : ALL_TOPICS))
    setLoading(false)
  }, [bank.id, supabase, toast])

  useEffect(() => {
    load()
  }, [load])

  const factCheck = useFactCheck(load)

  const counts = useMemo(() => {
    const map: Record<string, { total: number; on: number; review: number }> = {}
    for (const q of questions) {
      const entry = (map[q.topic_id] ||= { total: 0, on: 0, review: 0 })
      entry.total += 1
      if (q.is_active) entry.on += 1
      if (q.needs_review) entry.review += 1
    }
    return map
  }, [questions])
  const reviewCount = questions.filter((q) => q.needs_review).length
  const onCount = questions.filter((q) => q.is_active).length

  // In "All questions", list them in topic order so headings group them.
  const topicOrder = new Map(topics.map((t, i) => [t.id, i]))
  const ordered = topicId === ALL_TOPICS || topicId === REVIEW_TOPIC
    ? [...questions].sort((a, b) => (topicOrder.get(a.topic_id) ?? 0) - (topicOrder.get(b.topic_id) ?? 0))
    : questions

  const shown = ordered.filter((q) => {
    if (topicId === REVIEW_TOPIC) { if (!q.needs_review) return false } else if (topicId !== ALL_TOPICS && q.topic_id !== topicId) return false
    if (filter === 'review' && !q.needs_review) return false
    if (filter === 'off' && q.is_active) return false
    const term = search.trim().toLowerCase()
    return !term || q.prompt.toLowerCase().includes(term) || q.options.some((o) => o.text.toLowerCase().includes(term))
  })

  async function addTopic() {
    const name = newTopic.trim()
    if (!name) return
    const { data, error } = await supabase.from('exam_topics').insert({ bank_id: bank.id, name, position: topics.length }).select('*').single()
    if (error) return toast.error(errorMessage(error, 'Could not add the topic.'))
    setNewTopic('')
    setTopics((current) => [...current, data as ExamTopic])
    setTopicId((data as ExamTopic).id)
  }

  async function updateTopic(topic: ExamTopic, patch: Partial<ExamTopic>) {
    const { error } = await supabase.from('exam_topics').update(patch).eq('id', topic.id)
    if (error) return toast.error(errorMessage(error, 'Could not update the topic.'))
    setTopics((current) => current.map((t) => (t.id === topic.id ? { ...t, ...patch } : t)))
  }

  async function moveTopic(index: number, delta: number) {
    const target = index + delta
    if (target < 0 || target >= topics.length) return
    const next = [...topics]
    ;[next[index], next[target]] = [next[target], next[index]]
    setTopics(next.map((t, i) => ({ ...t, position: i })))
    await Promise.all(next.map((t, i) => supabase.from('exam_topics').update({ position: i }).eq('id', t.id)))
  }

  async function deleteTopic(topic: ExamTopic) {
    const n = counts[topic.id]?.total || 0
    if (!window.confirm(`Delete the topic "${topic.name}"${n ? ` and its ${n} questions` : ''}? Students' results for it are removed too.`)) return
    const { error } = await supabase.from('exam_topics').delete().eq('id', topic.id)
    if (error) return toast.error(errorMessage(error, 'Could not delete the topic.'))
    setTopicId(ALL_TOPICS)
    load()
  }

  async function patchQuestion(question: ExamQuestion, patch: Partial<ExamQuestion>, message?: string) {
    const { error } = await supabase.from('exam_questions').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', question.id)
    if (error) return toast.error(errorMessage(error, 'Could not update the question.'))
    setQuestions((current) => current.map((q) => (q.id === question.id ? { ...q, ...patch } : q)))
    if (message) toast.success(message)
  }

  async function deleteQuestion(question: ExamQuestion) {
    if (!window.confirm('Delete this question? Students’ past answers to it are removed from their stats.')) return
    const { error } = await supabase.from('exam_questions').delete().eq('id', question.id)
    if (error) return toast.error(errorMessage(error, 'Could not delete the question.'))
    setQuestions((current) => current.filter((q) => q.id !== question.id))
  }

  const currentTopic = topics.find((t) => t.id === topicId)

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      {/* Topics */}
      <Card className="order-last h-fit lg:order-none">
        <div className="p-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-text-muted">Topics</h3>
          <ul className="mt-3 space-y-1">
            <li>
              <button type="button" onClick={() => setTopicId(ALL_TOPICS)}
                className={cn('flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-left', topicId === ALL_TOPICS ? 'border-primary/50 bg-primary/5' : 'border-transparent hover:bg-surface-hover')}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">All questions</span>
                  <span className="block text-[11px] text-text-muted">{questions.length} total · {onCount} on · {topics.length} topics</span>
                </span>
              </button>
            </li>
            {topics.map((topic, index) => {
              const c = counts[topic.id] || { total: 0, on: 0, review: 0 }
              const active = topic.id === topicId
              return (
                <li key={topic.id} className={cn('group rounded-xl border transition-colors', active ? 'border-primary/50 bg-primary/5' : 'border-transparent hover:bg-surface-hover')}>
                  <button type="button" onClick={() => setTopicId(topic.id)} className="flex w-full items-start gap-2 px-3 py-2 text-left">
                    <span className="min-w-0 flex-1">
                      <span className={cn('line-clamp-2 block text-sm font-semibold leading-snug', !topic.is_active && 'text-text-muted line-through')}>{topic.name}</span>
                      <span className="block text-[11px] text-text-muted">{c.on} on · {c.total} total{c.review ? ` · ${c.review} to review` : ''}</span>
                    </span>
                  </button>
                  {active && (
                    <div className="flex items-center gap-0.5 px-2 pb-2">
                      <IconButton label="Move up" onClick={() => moveTopic(index, -1)} disabled={index === 0}><ArrowUp className="h-3.5 w-3.5" /></IconButton>
                      <IconButton label="Move down" onClick={() => moveTopic(index, 1)} disabled={index === topics.length - 1}><ArrowDown className="h-3.5 w-3.5" /></IconButton>
                      <IconButton label="Rename" onClick={() => { const name = window.prompt('Topic name', topic.name); if (name?.trim()) updateTopic(topic, { name: name.trim() }) }}><Pencil className="h-3.5 w-3.5" /></IconButton>
                      <IconButton label={topic.is_active ? 'Hide from students' : 'Show to students'} onClick={() => updateTopic(topic, { is_active: !topic.is_active })}>
                        {topic.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </IconButton>
                      <IconButton label="Delete topic" onClick={() => deleteTopic(topic)} danger><Trash2 className="h-3.5 w-3.5" /></IconButton>
                    </div>
                  )}
                </li>
              )
            })}
            {reviewCount > 0 && (
              <li>
                <button type="button" onClick={() => setTopicId(REVIEW_TOPIC)}
                  className={cn('flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold', topicId === REVIEW_TOPIC ? 'border-warning/60 bg-warning/10' : 'border-transparent hover:bg-surface-hover')}>
                  <AlertTriangle className="h-4 w-4 text-warning" /> Needs review ({reviewCount})
                </button>
              </li>
            )}
          </ul>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); addTopic() }}>
            <input value={newTopic} onChange={(e) => setNewTopic(e.target.value)} placeholder="New topic name" className="input min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-sm" aria-label="New topic name" />
            <Button type="submit" size="sm" disabled={!newTopic.trim()} aria-label="Add topic"><Plus className="h-4 w-4" /></Button>
          </form>
        </div>
      </Card>

      {/* Questions */}
      <div className="space-y-4">
        {/* Small screens: pick the topic from a dropdown instead of the long list. */}
        <div className="lg:hidden">
          <Select
            label="Topic"
            value={topicId}
            onChange={setTopicId}
            options={[
              { value: ALL_TOPICS, label: `All questions (${questions.length})` },
              ...topics.map((t) => ({ value: t.id, label: `${t.name} (${counts[t.id]?.total || 0})` })),
              ...(reviewCount ? [{ value: REVIEW_TOPIC, label: `Needs review (${reviewCount})` }] : []),
            ]}
          />
        </div>
        <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center">
          <div className="flex-1"><Input placeholder="Search questions…" value={search} onChange={(e) => setSearch(e.target.value)} icon={<Search className="h-4 w-4" />} aria-label="Search questions" /></div>
          <div className="flex self-start rounded-xl border border-border bg-surface p-1 text-xs font-semibold">
            {([['all', 'All'], ['review', 'To review'], ['off', 'Switched off']] as [Filter, string][]).map(([v, l]) => (
              <button key={v} type="button" onClick={() => setFilter(v)} className={cn('rounded-lg px-2.5 py-1.5', filter === v ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary')}>{l}</button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-text-secondary">
            Showing <span className="font-bold text-text-primary">{shown.length}</span> of {questions.length} questions
            {topicId === ALL_TOPICS ? ' in all topics' : topicId === REVIEW_TOPIC ? ' that need review' : currentTopic ? ` in ${currentTopic.name}` : ''}
          </p>
          <Button size="sm" onClick={() => setEditing({ topic_id: currentTopic?.id || topics[0]?.id, kind: 'single', is_active: true })} disabled={!topics.length}><Plus className="h-4 w-4" /> Add question</Button>
          <Button size="sm" variant="outline" disabled={!shown.length || factCheck.running}
            onClick={() => {
              const ids = shown.map((q) => q.id)
              if (ids.length > 15 && !window.confirm(`Fact-check ${ids.length} questions with Gemini and Google Search? This uses part of your Gemini allowance.`)) return
              factCheck.run(ids)
            }}>
            <SearchCheck className="h-4 w-4" /> Fact-check {shown.length > 1 ? `these ${shown.length}` : 'this'}
          </Button>
          {onOpenChela && <Button size="sm" variant="outline" onClick={onOpenChela}><Sparkles className="h-4 w-4" /> Create with Chela</Button>}
        </div>

        {pendingSuggestions > 0 && onOpenChela && (
          <button type="button" onClick={onOpenChela} className="flex w-full items-center gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-3 text-left text-sm hover:bg-primary/10">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <span className="flex-1"><span className="font-bold">{pendingSuggestions} Chela suggestion{pendingSuggestions === 1 ? '' : 's'}</span> waiting for your review. Students don&apos;t see them until you approve.</span>
            <span className="text-xs font-bold text-primary">Review →</span>
          </button>
        )}

        <FactCheckProgress progress={factCheck.progress} />

        {topicId === REVIEW_TOPIC && (
          <div className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="font-bold">What &ldquo;Needs review&rdquo; means</p>
            <p className="mt-1 text-text-secondary">
              These questions came from screenshots where the right answer wasn&apos;t shown (the student picked a wrong answer, or it was cut off), so the marked answer is a best guess.
              Students already get them. Check the green answer: if it&apos;s right, press <span className="font-semibold">Answer is right</span>; if not, press <span className="font-semibold">Edit</span> and tick the correct option.
            </p>
          </div>
        )}

        {loading ? (
          <div className="space-y-2">{[0, 1, 2].map((k) => <div key={k} className="h-24 animate-pulse rounded-2xl bg-surface-hover" />)}</div>
        ) : !topics.length ? (
          <Card><EmptyState icon={Plus} title="Add your first topic" description="Split the bank into topics (for example the chapters of the course), then add questions to each." /></Card>
        ) : shown.length === 0 ? (
          <Card><EmptyState icon={Search} title="No questions here" description={filter === 'all' ? 'Add questions by hand or draft some with AI.' : 'Nothing matches this filter.'} /></Card>
        ) : (
          <ol className="space-y-3">
            {shown.map((q, i) => (
              <li key={q.id}>
                {(topicId === ALL_TOPICS || topicId === REVIEW_TOPIC) && (i === 0 || shown[i - 1].topic_id !== q.topic_id) && (
                  <h4 className="mb-2 mt-4 flex items-baseline justify-between gap-2 border-b border-border pb-1.5 text-sm font-bold first:mt-0">
                    <span>{topics.find((t) => t.id === q.topic_id)?.name || 'Topic'}</span>
                    <span className="text-xs font-semibold text-text-muted">{shown.filter((x) => x.topic_id === q.topic_id).length} questions</span>
                  </h4>
                )}
                <Card className={cn(!q.is_active && 'opacity-70')}>
                  <div className="p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-text-muted">#{i + 1}</span>
                      <Badge variant="secondary">{KIND_LABELS[q.kind]}</Badge>
                      {!q.is_active && <Badge variant="danger">Off</Badge>}
                      {q.needs_review && <Badge variant="warning">Needs review</Badge>}
                      {q.source === 'ai' && <Badge variant="primary">AI</Badge>}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm font-semibold">{q.prompt}</p>
                    <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                      {q.options.map((o, oi) => (
                        <li key={o.id} className={cn('flex gap-2 rounded-lg px-2 py-1 text-xs', q.correct.includes(o.id) ? 'bg-success/10 font-semibold text-text-primary' : 'text-text-secondary')}>
                          <span className="font-bold">{optionLetter(oi)}.</span><span className="flex-1">{o.text}</span>
                          {q.correct.includes(o.id) && <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-label="Correct" />}
                        </li>
                      ))}
                    </ul>
                    <FactCheckResult question={q} busy={checkingId === q.id}
                      onUseSuggested={(ids) => patchQuestion(q, { correct: ids, needs_review: false, review_note: null, fact_status: 'confirmed', fact_suggested: null }, 'Answer updated to match the sources')} />
                    {q.needs_review && (
                      <p className="mt-2 rounded-lg bg-warning/10 px-2.5 py-1.5 text-xs text-text-secondary">
                        <span className="font-semibold">Why it needs checking:</span> {q.review_note || 'The marked answer has not been confirmed yet.'} If the green answer is right, press &ldquo;Answer is right&rdquo;.
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditing(q)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                      <Button size="sm" variant="ghost" disabled={factCheck.running} loading={checkingId === q.id}
                        onClick={async () => { setCheckingId(q.id); await factCheck.run([q.id]); setCheckingId(null) }}>
                        <SearchCheck className="h-3.5 w-3.5" /> Fact-check
                      </Button>
                      {q.needs_review && (
                        <Button size="sm" variant="success" onClick={() => patchQuestion(q, { needs_review: false, review_note: null, is_active: true }, 'Approved and switched on')}>
                          <Check className="h-3.5 w-3.5" /> Answer is right
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => patchQuestion(q, { is_active: !q.is_active })}>
                        {q.is_active ? <><EyeOff className="h-3.5 w-3.5" /> Switch off</> : <><Eye className="h-3.5 w-3.5" /> Switch on</>}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => deleteQuestion(q)} aria-label="Delete question"><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ol>
        )}
      </div>

      {editing && <QuestionEditor bank={bank} topics={topics} initial={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  )
}

function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label}
      className={cn('rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface disabled:opacity-30', danger ? 'hover:text-danger' : 'hover:text-text-primary')}>
      {children}
    </button>
  )
}

function validate(q: { prompt: string; kind: QuestionKind; options: { text: string }[]; correct: string[] }) {
  if (!q.prompt.trim()) return 'Write the question.'
  if (q.options.length < 2 || q.options.some((o) => !o.text.trim())) return 'Fill in every option (at least two).'
  if (!q.correct.length) return 'Mark the correct answer.'
  if (q.kind !== 'multiple' && q.correct.length !== 1) return 'Mark exactly one correct answer.'
  return null
}

export function QuestionEditor({ bank, topics, initial, onClose, onSaved }: { bank: ExamBank; topics: ExamTopic[]; initial: Partial<ExamQuestion>; onClose: () => void; onSaved: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const { user } = useAuth()
  const toast = useToast()
  const [topicId, setTopicId] = useState(initial.topic_id || topics[0]?.id || '')
  const [kind, setKind] = useState<QuestionKind>(initial.kind || 'single')
  const [prompt, setPrompt] = useState(initial.prompt || '')
  const [imageUrl, setImageUrl] = useState<string | null>(initial.image_url || null)
  const [options, setOptions] = useState(initial.options || OPTION_IDS.slice(0, 4).map((id) => ({ id, text: '' })))
  const [correct, setCorrect] = useState<string[]>(initial.correct || [])
  const [explanation, setExplanation] = useState(initial.explanation || '')
  const [active, setActive] = useState(initial.is_active ?? true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function changeKind(next: QuestionKind) {
    if (next === 'true_false') { setOptions(TRUE_FALSE_OPTIONS); setCorrect(correct.filter((c) => c === 'a' || c === 'b').slice(0, 1)) }
    else if (kind === 'true_false') { setOptions(OPTION_IDS.slice(0, 4).map((id) => ({ id, text: '' }))); setCorrect([]) }
    else if (next === 'single') setCorrect(correct.slice(0, 1))
    setKind(next)
  }

  function toggleCorrect(id: string) {
    setCorrect(kind === 'multiple' ? (correct.includes(id) ? correct.filter((c) => c !== id) : [...correct, id]) : [id])
  }

  async function uploadImage(file: File) {
    if (!user) return
    if (file.size > 5 * 1024 * 1024) return toast.error('Images must be 5 MB or smaller.')
    const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${file.name.split('.').pop() || 'png'}`
    const { error: upErr } = await supabase.storage.from('exam-media').upload(path, file, { contentType: file.type })
    if (upErr) return toast.error(errorMessage(upErr, 'Image upload failed.'))
    setImageUrl(supabase.storage.from('exam-media').getPublicUrl(path).data.publicUrl)
  }

  async function save() {
    const problem = validate({ prompt, kind, options, correct })
    if (problem) return setError(problem)
    setSaving(true)
    const row = {
      bank_id: bank.id, topic_id: topicId, kind, prompt: prompt.trim(), image_url: imageUrl,
      options: options.map((o) => ({ id: o.id, text: o.text.trim() })), correct,
      explanation: explanation.trim() || null, is_active: active, needs_review: false, review_note: null, updated_at: new Date().toISOString(),
    }
    const { error: saveErr } = initial.id
      ? await supabase.from('exam_questions').update(row).eq('id', initial.id)
      : await supabase.from('exam_questions').insert({ ...row, source: 'manual' })
    setSaving(false)
    if (saveErr) return setError(errorMessage(saveErr, 'Could not save.'))
    toast.success(initial.id ? 'Question saved' : 'Question added')
    onSaved()
    onClose()
  }

  return (
    <Modal isOpen onClose={onClose} title={initial.id ? 'Edit question' : 'New question'} size="lg">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Topic" value={topicId} onChange={setTopicId} options={topics.map((t) => ({ value: t.id, label: t.name }))} />
          <Select label="Type" value={kind} onChange={(v) => changeKind(v as QuestionKind)} options={(Object.keys(KIND_LABELS) as QuestionKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] }))} />
        </div>
        <Textarea label="Question" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={kind === 'multiple' ? 'Which of the following … ? Select all that apply.' : 'Type the question'} />
        {imageUrl ? (
          <div className="relative inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt="Question figure" className="max-h-48 rounded-xl border border-border bg-white object-contain" />
            <button type="button" onClick={() => setImageUrl(null)} className="absolute -right-2 -top-2 rounded-full bg-danger p-1 text-white" aria-label="Remove image"><X className="h-3.5 w-3.5" /></button>
          </div>
        ) : (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-text-muted hover:bg-surface-hover hover:text-primary">
            <ImagePlus className="h-3.5 w-3.5" /> Add a figure (topology, command output…)
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && uploadImage(e.target.files[0])} />
          </label>
        )}
        <div>
          <p className="label">Options: tick {kind === 'multiple' ? 'every correct option' : 'the correct option'}</p>
          <ul className="mt-2 space-y-2">
            {options.map((o, i) => (
              <li key={o.id} className="flex items-center gap-2">
                <button type="button" onClick={() => toggleCorrect(o.id)} aria-pressed={correct.includes(o.id)} aria-label={`Mark ${optionLetter(i)} correct`}
                  className={cn('flex h-9 w-9 shrink-0 items-center justify-center border-2 text-xs font-bold', kind === 'multiple' ? 'rounded-lg' : 'rounded-full',
                    correct.includes(o.id) ? 'border-success bg-success text-white' : 'border-border text-text-muted hover:border-success/60')}>
                  {correct.includes(o.id) ? <Check className="h-4 w-4" /> : optionLetter(i)}
                </button>
                {kind === 'true_false' ? (
                  <span className="flex-1 rounded-xl border border-border bg-surface-hover/50 px-3 py-2 text-sm">{o.text}</span>
                ) : (
                  <>
                    <input className="input min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-sm" value={o.text} placeholder={`Option ${optionLetter(i)}`}
                      onChange={(e) => setOptions(options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))} aria-label={`Option ${optionLetter(i)}`} />
                    <button type="button" disabled={options.length <= 2} onClick={() => { setOptions(options.filter((x) => x.id !== o.id)); setCorrect(correct.filter((c) => c !== o.id)) }}
                      className="rounded-lg p-2 text-text-muted hover:bg-surface-hover disabled:opacity-30" aria-label={`Remove option ${optionLetter(i)}`}><X className="h-4 w-4" /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {kind !== 'true_false' && options.length < OPTION_IDS.length && (
            <button type="button" onClick={() => { const used = new Set(options.map((o) => o.id)); const id = OPTION_IDS.find((x) => !used.has(x)); if (id) setOptions([...options, { id, text: '' }]) }}
              className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10"><Plus className="h-3.5 w-3.5" /> Add option</button>
          )}
        </div>
        <Textarea label="Explanation (optional, shown in results)" rows={2} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={active} onChange={(e) => setActive(e.target.checked)} /> Students can get this question</label>
        {error && <p className="text-sm font-semibold text-danger" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>Save</Button>
        </div>
      </div>
    </Modal>
  )
}
