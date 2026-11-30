'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileText, Search, Trash2, Upload, FileImage } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Card, CardContent } from '../ui/Card'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Modal } from '../ui/Modal'
import { EmptyState } from '../ui/EmptyState'
import { useToast } from '@/hooks/useToast'
import { errorMessage, studentError, formatFileSize, type PastPaper, type UnitOption } from '@/lib/exam-prep'
import { formatDate } from '@/lib/utils'

interface PastPapersProps {
  units: UnitOption[]
  canUpload: boolean
}

const BUCKET = 'past-papers'
const MAX_BYTES = 25 * 1024 * 1024

export function PastPapers({ units, canUpload }: PastPapersProps) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const [papers, setPapers] = useState<PastPaper[]>([])
  const [loading, setLoading] = useState(true)
  const [unitFilter, setUnitFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const unitIds = useMemo(() => units.map((unit) => unit.id), [units])

  const load = useCallback(async () => {
    if (unitIds.length === 0) {
      setPapers([])
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('past_papers')
      .select('*, course_unit:course_units(code, name)')
      .in('course_unit_id', unitIds)
      .order('year', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
    if (error) toast.error(canUpload ? errorMessage(error, 'Could not load past papers.') : 'Could not load past papers. Please refresh the page.')
    setPapers((data as PastPaper[]) || [])
    setLoading(false)
  }, [supabase, toast, unitIds])

  useEffect(() => {
    load()
  }, [load])

  const filtered = papers.filter((paper) => {
    if (unitFilter !== 'all' && paper.course_unit_id !== unitFilter) return false
    const query = search.trim().toLowerCase()
    if (!query) return true
    return [paper.title, paper.session_label, paper.year?.toString(), paper.course_unit?.code, paper.course_unit?.name]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query))
  })

  async function open(paper: PastPaper) {
    setBusyId(paper.id)
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(paper.file_path, 60 * 10)
    setBusyId(null)
    if (error || !data?.signedUrl) return toast.error(canUpload ? errorMessage(error, 'Could not open that file.') : 'Could not open that file. Please try again.')
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  async function remove(paper: PastPaper) {
    if (!window.confirm(`Delete "${paper.title}"? Students will no longer be able to download it.`)) return
    setBusyId(paper.id)
    const { error } = await supabase.from('past_papers').delete().eq('id', paper.id)
    if (!error) await supabase.storage.from(BUCKET).remove([paper.file_path])
    setBusyId(null)
    if (error) return toast.error(errorMessage(error, 'Could not delete the paper.'))
    toast.success('Paper deleted')
    setPapers((current) => current.filter((item) => item.id !== paper.id))
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <Input
                placeholder="Search by title, year or unit…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                icon={<Search className="h-4 w-4" />}
                aria-label="Search past papers"
              />
            </div>
            <Select
              value={unitFilter}
              onChange={setUnitFilter}
              options={[{ value: 'all', label: 'All course units' }, ...units.map((unit) => ({ value: unit.id, label: unit.code, searchText: unit.name }))]}
              className="sm:w-48"
              searchable={units.length > 8}
            />
            {canUpload && (
              <Button onClick={() => setUploadOpen(true)} disabled={units.length === 0}>
                <Upload className="h-4 w-4" /> Upload paper
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((key) => <div key={key} className="h-28 animate-pulse rounded-2xl bg-surface-hover" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileText}
            title={papers.length === 0 ? 'No past papers yet' : 'No papers match your search'}
            description={
              papers.length === 0
                ? canUpload
                  ? 'Upload past exam papers so students can practise with them.'
                  : 'Your lecturers have not uploaded past papers for your course units yet.'
                : 'Try a different search or course unit.'
            }
            action={canUpload && papers.length === 0 ? { label: 'Upload a paper', onClick: () => setUploadOpen(true) } : undefined}
          />
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((paper) => {
            const isImage = paper.mime_type?.startsWith('image/')
            const Icon = isImage ? FileImage : FileText
            return (
              <li key={paper.id}>
                <Card className="h-full">
                  <div className="flex h-full flex-col p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-bold">{paper.title}</p>
                        <p className="mt-0.5 text-xs text-text-muted">
                          {paper.course_unit?.code}
                          {paper.year ? ` · ${paper.year}` : ''}
                          {paper.session_label ? ` · ${paper.session_label}` : ''}
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 text-[11px] text-text-muted">
                      {[formatFileSize(paper.size_bytes), `Added ${formatDate(paper.created_at)}`].filter(Boolean).join(' · ')}
                    </p>
                    <div className="mt-auto flex gap-2 pt-3">
                      <Button size="sm" variant="outline" className="flex-1" onClick={() => open(paper)} loading={busyId === paper.id}>
                        <Download className="h-4 w-4" /> Open
                      </Button>
                      {canUpload && (
                        <Button size="sm" variant="ghost" onClick={() => remove(paper)} aria-label={`Delete ${paper.title}`} disabled={busyId === paper.id}>
                          <Trash2 className="h-4 w-4 text-danger" />
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      {canUpload && (
        <UploadPaperModal
          isOpen={uploadOpen}
          onClose={() => setUploadOpen(false)}
          units={units}
          defaultUnitId={unitFilter !== 'all' ? unitFilter : units[0]?.id}
          onUploaded={load}
        />
      )}
    </div>
  )
}

function UploadPaperModal({
  isOpen,
  onClose,
  units,
  defaultUnitId,
  onUploaded,
}: {
  isOpen: boolean
  onClose: () => void
  units: UnitOption[]
  defaultUnitId?: string
  onUploaded: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [unitId, setUnitId] = useState(defaultUnitId || '')
  const [title, setTitle] = useState('')
  const [year, setYear] = useState(String(new Date().getFullYear() - 1))
  const [session, setSession] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    if (isOpen) setUnitId(defaultUnitId || units[0]?.id || '')
  }, [isOpen, defaultUnitId, units])

  function pick(next: File | null) {
    if (next && next.size > MAX_BYTES) {
      toast.error('That file is larger than 25 MB.')
      return
    }
    setFile(next)
    if (next && !title) setTitle(next.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '))
  }

  async function upload() {
    if (!unitId || !file || !title.trim()) return toast.error('Choose a unit, a file and a title.')
    setUploading(true)
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)
    const path = `${unitId}/${Date.now()}-${safeName}`
    const { error: storageError } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
    if (storageError) {
      setUploading(false)
      return toast.error(errorMessage(storageError, 'Upload failed.'))
    }
    const { error } = await supabase.from('past_papers').insert({
      course_unit_id: unitId,
      title: title.trim(),
      year: year ? Number(year) : null,
      session_label: session.trim() || null,
      file_path: path,
      file_name: file.name,
      mime_type: file.type || null,
      size_bytes: file.size,
    })
    setUploading(false)
    if (error) {
      await supabase.storage.from(BUCKET).remove([path])
      return toast.error(errorMessage(error, 'Could not save the paper.'))
    }
    toast.success('Past paper uploaded')
    setTitle('')
    setSession('')
    setFile(null)
    onUploaded()
    onClose()
  }

  const currentYear = new Date().getFullYear()

  return (
    <Modal isOpen={isOpen} onClose={uploading ? () => {} : onClose} title="Upload a past paper" description="PDF or image, up to 25 MB. Only students enrolled in the unit can open it.">
      <div className="space-y-4">
        <Select
          label="Course unit"
          value={unitId}
          onChange={setUnitId}
          searchable={units.length > 8}
          options={units.map((unit) => ({ value: unit.id, label: `${unit.code} · ${unit.name}`, searchText: `${unit.code} ${unit.name}` }))}
        />
        <div>
          <span className="label">File</span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="mt-1 flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border px-4 py-6 text-sm text-text-secondary transition-colors hover:border-primary/50 hover:bg-surface-hover"
          >
            <Upload className="h-5 w-5 text-text-muted" />
            {file ? <span className="font-semibold text-text-primary">{file.name} · {formatFileSize(file.size)}</span> : 'Choose a PDF or image'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/*,.doc,.docx"
            className="hidden"
            onChange={(event) => pick(event.target.files?.[0] || null)}
          />
        </div>
        <Input label="Title" placeholder="e.g. Data Communication final exam" value={title} onChange={(event) => setTitle(event.target.value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Year"
            value={year}
            onChange={setYear}
            options={Array.from({ length: 15 }, (_, index) => String(currentYear - index)).map((value) => ({ value, label: value }))}
          />
          <Input label="Sitting (optional)" placeholder="e.g. Semester 2, Retake" value={session} onChange={(event) => setSession(event.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={uploading}>Cancel</Button>
          <Button onClick={upload} loading={uploading} disabled={!file}>Upload</Button>
        </div>
      </div>
    </Modal>
  )
}
