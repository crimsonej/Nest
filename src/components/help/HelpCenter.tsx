'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  File as FileIcon,
  FlaskConical,
  LifeBuoy,
  Monitor,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
  Image as ImageIcon,
  X,
} from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Input } from '../ui/Input'
import { Textarea } from '../ui/Textarea'
import { Modal } from '../ui/Modal'
import { EmptyState } from '../ui/EmptyState'
import { cn } from '@/lib/utils'
import { formatFileSize } from '@/lib/exam-prep'
import {
  HELP_BUCKET,
  HELP_ICONS,
  HELP_MAX_FILE_BYTES,
  HELP_PLATFORMS,
  platformLabel,
  articleMatchesPlatform,
  type HelpArticle,
  type HelpFile,
  type HelpSection,
} from '@/lib/help'
import { HelpMarkdown } from './HelpMarkdown'
import { ChelaChat } from '../exam-prep/ChelaChat'

const ICONS: Record<string, typeof BookOpen> = {
  book: BookOpen,
  flask: FlaskConical,
  wrench: Wrench,
  monitor: Monitor,
  'life-buoy': LifeBuoy,
  file: FileIcon,
}

const ICON_LABELS: Record<string, string> = {
  book: 'Book',
  flask: 'Lab flask',
  wrench: 'Spanner',
  monitor: 'Computer',
  'life-buoy': 'Life buoy',
  file: 'Document',
}

type SectionForm = { id?: string; title: string; description: string; icon: string; sort_order: number; is_published: boolean }
type ArticleForm = { id?: string; section_id: string; title: string; summary: string; body: string; platforms: string[]; sort_order: number; is_published: boolean }

export function HelpCenter({ canEdit }: { canEdit: boolean }) {
  // useSearchParams needs a Suspense boundary on statically rendered pages.
  return (
    <Suspense fallback={null}>
      <HelpCenterInner canEdit={canEdit} />
    </Suspense>
  )
}

function HelpCenterInner({ canEdit }: { canEdit: boolean }) {
  const searchParams = useSearchParams()
  const targetArticle = searchParams.get('article')
  const [chelaOpen, setChelaOpen] = useState(false)
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [sections, setSections] = useState<HelpSection[]>([])
  const [articles, setArticles] = useState<HelpArticle[]>([])
  const [loading, setLoading] = useState(true)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [platform, setPlatformState] = useState('all')
  const reduceMotion = useReducedMotion()
  // Remember the student's device between visits (only in this browser).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('nest-help-device')
      if (saved && (saved === 'all' || HELP_PLATFORMS.some((item) => item.id === saved))) setPlatformState(saved)
    } catch {}
  }, [])
  const setPlatform = useCallback((value: string) => {
    setPlatformState(value)
    try {
      window.localStorage.setItem('nest-help-device', value)
    } catch {}
  }, [])
  const [search, setSearch] = useState('')
  const [openArticle, setOpenArticle] = useState<string | null>(null)
  const [sectionForm, setSectionForm] = useState<SectionForm | null>(null)
  const [articleForm, setArticleForm] = useState<ArticleForm | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [sectionRes, articleRes] = await Promise.all([
      supabase.from('help_sections').select('*').order('sort_order').order('created_at'),
      supabase.from('help_articles').select('*, files:help_files(*)').order('sort_order').order('created_at'),
    ])
    if (sectionRes.error || articleRes.error) {
      toast.error(canEdit ? (sectionRes.error || articleRes.error)?.message || 'Could not load help.' : 'Could not load help. Please refresh the page.')
    }
    // The student view shows exactly what students see, even when a staff member opens it.
    const allSections = (sectionRes.data as HelpSection[]) || []
    const nextSections = canEdit ? allSections : allSections.filter((section) => section.is_published)
    const allArticles = (articleRes.data as HelpArticle[]) || []
    setSections(nextSections)
    setArticles(canEdit ? allArticles : allArticles.filter((article) => article.is_published && nextSections.some((section) => section.id === article.section_id)))
    setActiveId((current) => (current && nextSections.some((section) => section.id === current) ? current : nextSections[0]?.id || null))
    setLoading(false)
  }, [canEdit, supabase, toast])

  useEffect(() => {
    load()
  }, [load])

  const openById = useCallback(
    (id: string) => {
      const article = articles.find((item) => item.id === id)
      if (!article) return
      setSearch('')
      setPlatform('all')
      setActiveId(article.section_id)
      setOpenArticle(article.id)
      window.setTimeout(() => document.getElementById(`help-card-${article.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120)
    },
    [articles]
  )

  // ?article=<id> (used by Chela's links) opens that article in its section.
  useEffect(() => {
    if (targetArticle) openById(targetArticle)
  }, [targetArticle, openById])

  // Article titles mentioned in bold inside another article become links to it.
  const titleLinks = useMemo(() => {
    const map: Record<string, string> = {}
    const visible = articles.filter((article) => canEdit || article.is_published)
    // Short forms too: "Route A" for "Route A: classic install…", "Clean reinstall" for "Clean reinstall (when…)".
    for (const article of visible) {
      const short = article.title.split(/\s*[:(·]\s*/)[0].trim().toLowerCase()
      if (short.length >= 5 && !(short in map)) map[short] = article.id
    }
    for (const article of visible) map[article.title.toLowerCase()] = article.id
    return map
  }, [articles, canEdit])

  const active = sections.find((section) => section.id === activeId) || null
  const query = search.trim().toLowerCase()

  // Searching looks across every section; otherwise show the chosen section.
  const visibleArticles = articles.filter((article) => {
    if (!query && article.section_id !== activeId) return false
    // A device filter shows only articles written for that device.
    if (platform !== 'all' && !articleMatchesPlatform(article.platforms, platform)) return false
    if (!query) return true
    return [article.title, article.summary, article.body, ...(article.files || []).map((file) => file.file_name)]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query))
  })

  const sectionHasPlatforms = articles.some((article) => (query || article.section_id === activeId) && article.platforms.length > 0)

  async function download(file: HelpFile) {
    setBusy(`file-${file.id}`)
    const { data, error } = await supabase.storage.from(HELP_BUCKET).createSignedUrl(file.file_path, 60 * 10, { download: file.file_name })
    setBusy(null)
    if (error || !data?.signedUrl) return toast.error('Could not open that file. Please try again.')
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  async function saveSection() {
    if (!sectionForm) return
    if (!sectionForm.title.trim()) return toast.error('Give the section a name.')
    setBusy('section')
    const payload = {
      title: sectionForm.title.trim(),
      description: sectionForm.description.trim() || null,
      icon: sectionForm.icon,
      sort_order: sectionForm.sort_order,
      is_published: sectionForm.is_published,
      updated_at: new Date().toISOString(),
    }
    const { data, error } = sectionForm.id
      ? await supabase.from('help_sections').update(payload).eq('id', sectionForm.id).select('id').single()
      : await supabase.from('help_sections').insert(payload).select('id').single()
    setBusy(null)
    if (error) return toast.error(error.message || 'Could not save the section.')
    toast.success('Section saved')
    setSectionForm(null)
    if (data?.id) setActiveId(data.id)
    await load()
  }

  async function deleteSection(section: HelpSection) {
    const count = articles.filter((article) => article.section_id === section.id).length
    if (!window.confirm(`Delete "${section.title}"${count ? ` and its ${count} article${count === 1 ? '' : 's'}` : ''}? Attached files are deleted too. This cannot be undone.`)) return
    setBusy('section')
    const paths = articles.filter((article) => article.section_id === section.id).flatMap((article) => (article.files || []).map((file) => file.file_path))
    const { error } = await supabase.from('help_sections').delete().eq('id', section.id)
    if (!error && paths.length) await supabase.storage.from(HELP_BUCKET).remove(paths)
    setBusy(null)
    if (error) return toast.error(error.message || 'Could not delete the section.')
    toast.success('Section deleted')
    setSectionForm(null)
    await load()
  }

  async function saveArticle() {
    if (!articleForm) return
    if (!articleForm.title.trim()) return toast.error('Give the article a title.')
    setBusy('article')
    const payload = {
      section_id: articleForm.section_id,
      title: articleForm.title.trim(),
      summary: articleForm.summary.trim() || null,
      body: articleForm.body,
      platforms: articleForm.platforms,
      sort_order: articleForm.sort_order,
      is_published: articleForm.is_published,
      updated_at: new Date().toISOString(),
    }
    const { data, error } = articleForm.id
      ? await supabase.from('help_articles').update(payload).eq('id', articleForm.id).select('id').single()
      : await supabase.from('help_articles').insert(payload).select('id').single()
    setBusy(null)
    if (error) return toast.error(error.message || 'Could not save the article.')
    toast.success('Article saved')
    setArticleForm(null)
    if (data?.id) setOpenArticle(data.id)
    await load()
  }

  async function deleteArticle(article: HelpArticle) {
    if (!window.confirm(`Delete "${article.title}" and its attached files? This cannot be undone.`)) return
    setBusy('article')
    const paths = (article.files || []).map((file) => file.file_path)
    const { error } = await supabase.from('help_articles').delete().eq('id', article.id)
    if (!error && paths.length) await supabase.storage.from(HELP_BUCKET).remove(paths)
    setBusy(null)
    if (error) return toast.error(error.message || 'Could not delete the article.')
    toast.success('Article deleted')
    setArticleForm(null)
    await load()
  }

  async function togglePublished(article: HelpArticle) {
    setBusy(`publish-${article.id}`)
    const { error } = await supabase.from('help_articles').update({ is_published: !article.is_published }).eq('id', article.id)
    setBusy(null)
    if (error) return toast.error(error.message || 'Could not change the article.')
    await load()
  }

  async function uploadFiles(article: HelpArticle, files: FileList | null) {
    if (!files?.length) return
    setBusy(`upload-${article.id}`)
    let uploaded = 0
    for (const file of Array.from(files)) {
      if (file.size > HELP_MAX_FILE_BYTES) {
        toast.error(`${file.name} is larger than 50 MB.`)
        continue
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
      const path = `${article.id}/${Date.now()}-${safeName}`
      const { error: storageError } = await supabase.storage.from(HELP_BUCKET).upload(path, file, { contentType: file.type || undefined })
      if (storageError) {
        toast.error(`${file.name}: ${storageError.message}`)
        continue
      }
      const { error } = await supabase.from('help_files').insert({
        article_id: article.id,
        file_path: path,
        file_name: file.name,
        mime_type: file.type || null,
        size_bytes: file.size,
      })
      if (error) {
        await supabase.storage.from(HELP_BUCKET).remove([path])
        toast.error(`${file.name}: ${error.message}`)
        continue
      }
      uploaded += 1
    }
    setBusy(null)
    if (uploaded) toast.success(`${uploaded} file${uploaded === 1 ? '' : 's'} uploaded`)
    await load()
  }

  async function deleteFile(file: HelpFile) {
    if (!window.confirm(`Delete ${file.file_name}? Students will no longer be able to download it.`)) return
    setBusy(`file-${file.id}`)
    const { error } = await supabase.from('help_files').delete().eq('id', file.id)
    if (!error) await supabase.storage.from(HELP_BUCKET).remove([file.file_path])
    setBusy(null)
    if (error) return toast.error(error.message || 'Could not delete the file.')
    await load()
  }

  const newArticle = () =>
    active &&
    setArticleForm({
      section_id: active.id,
      title: '',
      summary: '',
      body: '',
      platforms: [],
      sort_order: (articles.filter((article) => article.section_id === active.id).reduce((max, article) => Math.max(max, article.sort_order), 0) || 0) + 10,
      is_published: true,
    })

  return (
    <div className="space-y-6 pb-24">
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
              <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" /> Help
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">How can we help?</h1>
            <p className="mt-1 text-sm text-text-secondary">Lab guides, set-up fixes and answers to common problems.</p>
          </div>
          {canEdit && (
            <Button onClick={() => setSectionForm({ title: '', description: '', icon: 'book', sort_order: (sections.at(-1)?.sort_order || 0) + 10, is_published: true })}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New section
            </Button>
          )}
        </div>
        <div className="mt-4">
          <Input
            placeholder="Search help, e.g. “error 40” or “Lab 3”"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            icon={<Search className="h-4 w-4" />}
            aria-label="Search help"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((key) => <div key={key} className="h-20 animate-pulse rounded-2xl bg-surface-hover" />)}
        </div>
      ) : sections.length === 0 ? (
        <Card>
          <EmptyState
            icon={LifeBuoy}
            title="Nothing here yet"
            description={canEdit ? 'Create a section, such as Lab guides, then add articles and files to it.' : 'Help articles will appear here soon.'}
            action={canEdit ? { label: 'New section', onClick: () => setSectionForm({ title: '', description: '', icon: 'book', sort_order: 10, is_published: true }) } : undefined}
          />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* Sections */}
          <nav aria-label="Help sections" className="min-w-0">
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
              {sections.map((section) => {
                const Icon = ICONS[section.icon] || BookOpen
                const count = articles.filter((article) => article.section_id === section.id && (canEdit || article.is_published)).length
                const selected = !query && section.id === activeId
                return (
                  <li key={section.id} className="shrink-0 lg:shrink">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(section.id)
                        setSearch('')
                      }}
                      aria-current={selected ? 'page' : undefined}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors',
                        selected ? 'border-primary/40 bg-primary/10 text-text-primary' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                      )}
                    >
                      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', selected ? 'bg-primary text-white' : 'bg-primary/10 text-primary')}>
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-bold lg:whitespace-normal">
                          {section.title}
                          {!section.is_published && <Badge variant="warning" className="text-[10px]">Hidden</Badge>}
                        </span>
                        <span className="block text-xs text-text-muted">{count} article{count === 1 ? '' : 's'}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>

          {/* Articles */}
          <section className="min-w-0 space-y-4" aria-live="polite">
            {query ? (
              <div>
                <h2 className="text-lg font-black">Results for “{search.trim()}”</h2>
                <p className="text-sm text-text-secondary">{visibleArticles.length} article{visibleArticles.length === 1 ? '' : 's'} across all sections</p>
              </div>
            ) : active ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 text-lg font-black">{active.title}</h2>
                  {active.description && <p className="mt-0.5 text-sm text-text-secondary">{active.description}</p>}
                </div>
                {canEdit && (
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setSectionForm({ id: active.id, title: active.title, description: active.description || '', icon: active.icon, sort_order: active.sort_order, is_published: active.is_published })}>
                      <Pencil className="h-4 w-4" aria-hidden="true" /> Edit section
                    </Button>
                    <Button size="sm" onClick={newArticle}>
                      <Plus className="h-4 w-4" aria-hidden="true" /> New article
                    </Button>
                  </div>
                )}
              </div>
            ) : null}

            {sectionHasPlatforms && (
              <div>
                <p className="mb-1.5 text-xs font-semibold text-text-muted">Show fixes for my device</p>
                <LayoutGroup id="help-device-filter">
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by device">
                    {[{ id: 'all', label: 'All devices' }, ...HELP_PLATFORMS].map((item) => {
                      const selected = platform === item.id
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setPlatform(item.id)}
                          whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                          className={cn(
                            'relative rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors duration-200',
                            selected ? 'border-primary text-white' : 'border-border bg-surface text-text-secondary hover:border-primary/40 hover:text-text-primary'
                          )}
                        >
                          {selected && (
                            <motion.span
                              layoutId="help-device-pill"
                              className="absolute inset-0 rounded-full bg-primary shadow-md shadow-primary/25"
                              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }}
                            />
                          )}
                          <span className="relative">{item.label}</span>
                        </motion.button>
                      )
                    })}
                  </div>
                </LayoutGroup>
                {platform !== 'all' && (
                  <motion.p
                    key={platform + visibleArticles.length}
                    initial={reduceMotion ? false : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-2 text-xs text-text-secondary"
                  >
                    Showing {visibleArticles.length} article{visibleArticles.length === 1 ? '' : 's'} for <strong className="text-text-primary">{HELP_PLATFORMS.find((item) => item.id === platform)?.label}</strong>
                    {' · '}
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setPlatform('all')}>Show all</button>
                  </motion.p>
                )}
                {platform.startsWith('windows-11') && titleLinks['find your exact windows version'] && (
                  <p className="mt-1 text-xs text-text-muted">
                    Not sure which Windows 11 you have?{' '}
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => { setPlatform('all'); openById(titleLinks['find your exact windows version']) }}>
                      Check your version
                    </button>
                  </p>
                )}
              </div>
            )}

            {visibleArticles.length === 0 ? (
              <Card>
                <EmptyState
                  icon={Search}
                  title={query ? 'No matching articles' : platform !== 'all' ? 'Nothing for this device yet' : 'No articles yet'}
                  description={query ? 'Try other words.' : canEdit ? 'Add an article with steps and files.' : 'Check back soon.'}
                  action={canEdit && !query && active ? { label: 'New article', onClick: newArticle } : undefined}
                />
              </Card>
            ) : (
              <motion.ul layout={!reduceMotion} className="space-y-3">
                <AnimatePresence initial={false}>
                {visibleArticles.map((article, index) => (
                  <ArticleCard
                    reduceMotion={Boolean(reduceMotion)}
                    index={index}
                    key={article.id}
                    article={article}
                    sectionTitle={query ? sections.find((section) => section.id === article.section_id)?.title : undefined}
                    open={openArticle === article.id}
                    onToggle={() => setOpenArticle((current) => (current === article.id ? null : article.id))}
                    canEdit={canEdit}
                    busy={busy}
                    onDownload={download}
                    onEdit={() =>
                      setArticleForm({
                        id: article.id,
                        section_id: article.section_id,
                        title: article.title,
                        summary: article.summary || '',
                        body: article.body,
                        platforms: article.platforms,
                        sort_order: article.sort_order,
                        is_published: article.is_published,
                      })
                    }
                    onTogglePublished={() => togglePublished(article)}
                    onUpload={(files) => uploadFiles(article, files)}
                    onDeleteFile={deleteFile}
                    titleLinks={titleLinks}
                    onOpenArticle={openById}
                  />
                ))}
                </AnimatePresence>
              </motion.ul>
            )}
          </section>
        </div>
      )}

      <ChelaChat open={chelaOpen} onOpenChange={setChelaOpen} topic="help" />

      {/* Section editor */}
      <Modal isOpen={!!sectionForm} onClose={() => setSectionForm(null)} title={sectionForm?.id ? 'Edit section' : 'New section'} size="md">
        {sectionForm && (
          <div className="space-y-4">
            <Input label="Name" value={sectionForm.title} onChange={(event) => setSectionForm({ ...sectionForm, title: event.target.value })} placeholder="e.g. Lab guides" />
            <Textarea label="Short description (optional)" rows={2} value={sectionForm.description} onChange={(event) => setSectionForm({ ...sectionForm, description: event.target.value })} />
            <div>
              <span className="block text-sm font-semibold text-text-primary">Icon</span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {HELP_ICONS.map((icon) => {
                  const Icon = ICONS[icon]
                  return (
                    <button
                      key={icon}
                      type="button"
                      onClick={() => setSectionForm({ ...sectionForm, icon })}
                      aria-pressed={sectionForm.icon === icon}
                      aria-label={ICON_LABELS[icon]}
                      className={cn('flex h-10 w-10 items-center justify-center rounded-xl border', sectionForm.icon === icon ? 'border-primary bg-primary text-white' : 'border-border text-text-secondary hover:bg-surface-hover')}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Position (lower shows first)" type="number" value={String(sectionForm.sort_order)} onChange={(event) => setSectionForm({ ...sectionForm, sort_order: Number(event.target.value) || 0 })} />
              <label className="flex items-center gap-2 self-end pb-3 text-sm text-text-primary">
                <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={sectionForm.is_published} onChange={(event) => setSectionForm({ ...sectionForm, is_published: event.target.checked })} />
                Students can see it
              </label>
            </div>
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
              {sectionForm.id ? (
                <Button variant="ghost" className="text-danger" onClick={() => { const section = sections.find((item) => item.id === sectionForm.id); if (section) deleteSection(section) }} disabled={busy === 'section'}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete section
                </Button>
              ) : <span />}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setSectionForm(null)}>Cancel</Button>
                <Button onClick={saveSection} loading={busy === 'section'}>Save</Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Article editor */}
      <Modal isOpen={!!articleForm} onClose={() => setArticleForm(null)} title={articleForm?.id ? 'Edit article' : 'New article'} size="lg">
        {articleForm && (
          <div className="space-y-4">
            <Input label="Title" value={articleForm.title} onChange={(event) => setArticleForm({ ...articleForm, title: event.target.value })} placeholder="e.g. Lab 3 · VLANs" />
            <Input label="One-line summary (optional)" value={articleForm.summary} onChange={(event) => setArticleForm({ ...articleForm, summary: event.target.value })} />
            <div>
              <Textarea label="Steps and notes" rows={12} value={articleForm.body} onChange={(event) => setArticleForm({ ...articleForm, body: event.target.value })} className="font-mono text-xs" />
              <p className="mt-1 text-xs text-text-muted">
                Formatting: <code>## Heading</code>, <code>1. step</code>, <code>- point</code>, <code>`command`</code>, <code>**bold**</code>, a line starting <code>&gt; </code> for a tip or <code>! </code> for a warning, <code>```</code> on its own line around a block of commands, and <code>![Caption](picture.png)</code> on its own line to show an attached picture there.
              </p>
            </div>
            <div>
              <span className="block text-sm font-semibold text-text-primary">Which devices is this for?</span>
              <p className="text-xs text-text-muted">Leave all unticked if it applies to everyone.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {HELP_PLATFORMS.map((item) => (
                  <label key={item.id} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm text-text-primary">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--color-primary)]"
                      checked={articleForm.platforms.includes(item.id)}
                      onChange={(event) =>
                        setArticleForm({
                          ...articleForm,
                          platforms: event.target.checked ? [...articleForm.platforms, item.id] : articleForm.platforms.filter((value) => value !== item.id),
                        })
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Position (lower shows first)" type="number" value={String(articleForm.sort_order)} onChange={(event) => setArticleForm({ ...articleForm, sort_order: Number(event.target.value) || 0 })} />
              <label className="flex items-center gap-2 self-end pb-3 text-sm text-text-primary">
                <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={articleForm.is_published} onChange={(event) => setArticleForm({ ...articleForm, is_published: event.target.checked })} />
                Students can see it
              </label>
            </div>
            {!articleForm.id && <p className="text-xs text-text-muted">You can attach files after saving.</p>}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
              {articleForm.id ? (
                <Button variant="ghost" className="text-danger" onClick={() => { const article = articles.find((item) => item.id === articleForm.id); if (article) deleteArticle(article) }} disabled={busy === 'article'}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete article
                </Button>
              ) : <span />}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setArticleForm(null)}>Cancel</Button>
                <Button onClick={saveArticle} loading={busy === 'article'}>Save</Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function ArticleCard({
  article,
  sectionTitle,
  open,
  onToggle,
  canEdit,
  busy,
  onDownload,
  onEdit,
  onTogglePublished,
  onUpload,
  onDeleteFile,
  titleLinks,
  onOpenArticle,
  reduceMotion,
  index,
}: {
  article: HelpArticle
  sectionTitle?: string
  open: boolean
  onToggle: () => void
  canEdit: boolean
  busy: string | null
  onDownload: (file: HelpFile) => void
  onEdit: () => void
  onTogglePublished: () => void
  onUpload: (files: FileList | null) => void
  onDeleteFile: (file: HelpFile) => void
  titleLinks: Record<string, string>
  onOpenArticle: (id: string) => void
  reduceMotion: boolean
  index: number
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const files = article.files || []
  const panelId = `help-article-${article.id}`
  const isImage = (file: HelpFile) => (file.mime_type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.file_name)
  const pictures = files.filter(isImage)
  const documents = files.filter((file) => !isImage(file))
  // Pictures are shown inside the article; only staff see them in the file list (to manage them).
  const listedFiles = canEdit ? files : documents
  const referenced = useMemo(
    () => new Set(Array.from(article.body.matchAll(/^\s*!\[[^\]]*\]\(([^)]+)\)\s*$/gm)).map((match) => match[1].trim().toLowerCase())),
    [article.body]
  )
  const [pictureUrls, setPictureUrls] = useState<Record<string, string | undefined>>({})
  const [zoom, setZoom] = useState<{ url: string; caption: string } | null>(null)
  const pictureKey = pictures.map((file) => file.id).join(',')

  // Signed links for the article's pictures, fetched when it is opened.
  useEffect(() => {
    if (!open || !pictures.length) return
    let cancelled = false
    setPictureUrls(Object.fromEntries(pictures.map((file) => [file.file_name.toLowerCase(), undefined])))
    createClient()
      .storage.from(HELP_BUCKET)
      .createSignedUrls(pictures.map((file) => file.file_path), 60 * 60)
      .then(({ data }) => {
        if (cancelled || !data) return
        const next: Record<string, string | undefined> = {}
        pictures.forEach((file, i) => {
          next[file.file_name.toLowerCase()] = data[i]?.signedUrl || undefined
        })
        setPictureUrls(next)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pictureKey])

  const gallery = pictures.filter((file) => !referenced.has(file.file_name.toLowerCase()))

  // Escape closes the enlarged picture.
  useEffect(() => {
    if (!zoom) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setZoom(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoom])

  return (
    <motion.li
      id={`help-card-${article.id}`}
      className="scroll-mt-24"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
      transition={{ duration: 0.25, ease: 'easeOut', delay: reduceMotion ? 0 : Math.min(index, 8) * 0.03 }}
    >
      <Card className={cn('overflow-hidden', !article.is_published && 'border-dashed opacity-80')}>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId} className="flex w-full items-start gap-3 px-4 py-4 text-left sm:px-5">
          <div className="min-w-0 flex-1">
            {sectionTitle && <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">{sectionTitle}</p>}
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-text-primary sm:text-base">
              {article.title}
              {!article.is_published && <Badge variant="warning" className="text-[10px]">Hidden from students</Badge>}
            </p>
            {article.summary && <p className="mt-0.5 text-xs text-text-secondary sm:text-sm">{article.summary}</p>}
            {(article.platforms.length > 0 || listedFiles.length > 0 || pictures.length > 0) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {article.platforms.map((item) => (
                  <Badge key={item} variant="secondary" className="text-[10px]">{platformLabel(item, true)}</Badge>
                ))}
                {pictures.length > 0 && (
                  <Badge variant="primary" className="text-[10px]">
                    <ImageIcon className="mr-0.5 h-3 w-3" aria-hidden="true" /> {pictures.length} picture{pictures.length === 1 ? '' : 's'}
                  </Badge>
                )}
                {documents.length > 0 && (
                  <Badge variant="primary" className="text-[10px]">
                    <Paperclip className="mr-0.5 h-3 w-3" aria-hidden="true" /> {documents.length} file{documents.length === 1 ? '' : 's'}
                  </Badge>
                )}
              </div>
            )}
          </div>
          <ChevronDown className={cn('mt-1 h-5 w-5 shrink-0 text-text-muted transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>

        <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="panel"
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.25, ease: [0.4, 0, 0.2, 1] }}
            className="overflow-hidden"
          >
          <div id={panelId} className="space-y-4 border-t border-border px-4 py-4 sm:px-5">
            {listedFiles.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted">Files</p>
                {canEdit && pictures.length > 0 && (
                  <p className="mb-2 text-xs text-text-muted">
                    Pictures show inside the article. To place one at a spot, put <code>![Caption]({pictures[0].file_name})</code> on its own line in the steps; any not placed appear under <em>Pictures</em> at the end.
                  </p>
                )}
                <ul className="grid gap-2 sm:grid-cols-2">
                  {listedFiles.map((file) => (
                    <li key={file.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-surface-hover/40 px-3 py-2">
                      <FileIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-text-primary">{file.file_name}</p>
                        {file.size_bytes ? <p className="text-[11px] text-text-muted">{formatFileSize(file.size_bytes)}</p> : null}
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => onDownload(file)} loading={busy === `file-${file.id}`} aria-label={`Download ${file.file_name}`}>
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      {canEdit && (
                        <Button size="sm" variant="ghost" onClick={() => onDeleteFile(file)} aria-label={`Delete ${file.file_name}`}>
                          <Trash2 className="h-4 w-4 text-danger" aria-hidden="true" />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {article.body.trim() ? (
              <HelpMarkdown text={article.body} links={titleLinks} onOpen={onOpenArticle} images={pictureUrls} onZoom={setZoom} />
            ) : files.length === 0 ? (
              <p className="text-sm text-text-muted">No steps or files yet.</p>
            ) : null}

            {gallery.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted">Pictures</p>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {gallery.map((file) => {
                    const url = pictureUrls[file.file_name.toLowerCase()]
                    const caption = file.file_name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
                    return (
                      <li key={file.id}>
                        {url ? (
                          <button type="button" onClick={() => setZoom({ url, caption })} className="block w-full overflow-hidden rounded-xl border border-border bg-surface-hover/30" aria-label={`Enlarge picture: ${caption}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url} alt={caption} loading="lazy" className="aspect-video w-full object-cover transition-transform duration-300 hover:scale-105" />
                          </button>
                        ) : (
                          <div className="aspect-video animate-pulse rounded-xl bg-surface-hover" aria-hidden="true" />
                        )}
                        <p className="mt-1 truncate text-[11px] text-text-muted">{caption}</p>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            <p className="text-[11px] text-text-muted">Updated {new Date(article.updated_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</p>

            {canEdit && (
              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                <Button size="sm" variant="outline" onClick={onEdit}>
                  <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
                </Button>
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} loading={busy === `upload-${article.id}`}>
                  <Upload className="h-4 w-4" aria-hidden="true" /> Attach files
                </Button>
                <Button size="sm" variant="ghost" onClick={onTogglePublished} loading={busy === `publish-${article.id}`}>
                  {article.is_published ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  {article.is_published ? 'Hide from students' : 'Show to students'}
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    onUpload(event.target.files)
                    event.target.value = ''
                  }}
                />
              </div>
            )}
          </div>
          </motion.div>
        )}
        </AnimatePresence>
      </Card>
      {typeof document !== 'undefined' && createPortal(
      <AnimatePresence>
        {zoom && (
          <motion.div
            className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-black/85 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setZoom(null)}
            role="dialog"
            aria-modal="true"
            aria-label={zoom.caption || 'Picture'}
          >
            <button type="button" onClick={() => setZoom(null)} className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Close picture">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <motion.img
              src={zoom.url}
              alt={zoom.caption}
              initial={reduceMotion ? false : { scale: 0.92 }}
              animate={{ scale: 1 }}
              exit={reduceMotion ? undefined : { scale: 0.95 }}
              className="max-h-[85vh] max-w-full rounded-xl bg-white object-contain"
              onClick={(event) => event.stopPropagation()}
            />
            {zoom.caption && <p className="mt-3 max-w-2xl text-center text-sm text-white/85">{zoom.caption}</p>}
          </motion.div>
        )}
      </AnimatePresence>,
      document.body
      )}
    </motion.li>
  )
}
