'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bot, CheckCircle2, ExternalLink, KeyRound, SearchCheck, Sparkles, Zap } from 'lucide-react'
import { useToast } from '@/hooks/useToast'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'
import { cn } from '@/lib/utils'
import { ChelaUsageReport } from './ChelaUsageReport'

interface Assistant {
  id: 'chela' | 'crimson' | 'factcheck'
  display_name: string
  enabled: boolean
  provider: 'nvidia' | 'gemini' | 'openrouter' | 'claude'
  model: string
  instructions: string
  allowed: string
  forbidden: string
  daily_limit: number
  max_reply_tokens: number
  temperature: number
  has_key: boolean
  key_hint: string | null
  keySource: 'saved' | 'shared' | 'environment' | 'none'
  usage_24h: number
  users_24h: number
}

const PROVIDERS = [
  { value: 'nvidia', label: 'NVIDIA (build.nvidia.com, free tier)' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'claude', label: 'Anthropic Claude' },
]

// Shown first in the picker when the provider offers them. Providers retire models often,
// so the picker always lists what the provider offers right now.
const RECOMMENDED: Record<string, string> = {
  'nvidia/nemotron-3.5-lightning-30b-a3b': 'fast, recommended',
  'mistralai/mistral-large-4-1t-a52b': 'strongest, slower',
  'z-ai/glm-5.3-flash': 'fast',
  'google/gemma-3-12b-it': 'light',
  'gemini-2.5-flash': 'recommended',
}

const ABOUT: Record<Assistant['id'], { role: string; icon: typeof Sparkles }> = {
  chela: { role: 'Study buddy for students in Exam Prep. Also turns past papers and notes into suggested questions for staff to review.', icon: Sparkles },
  crimson: { role: 'Data-entry assistant on the AI Entry page: turns pasted student lists into rows.', icon: Bot },
  factcheck: { role: 'Checks question answers against web sources with Google Search (Gemini only). Used by the Fact-check buttons and by Chela\u2019s autopilot.', icon: SearchCheck },
}

export function AiAssistantsSettings() {
  const toast = useToast()
  const [assistants, setAssistants] = useState<Assistant[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch('/api/ai-assistants')
    const data = await res.json().catch(() => ({}))
    if (!res.ok) toast.error(data.error || 'Could not load AI settings.')
    setAssistants(data.assistants || [])
    setLoading(false)
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-5 shadow-lg sm:p-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
          <Bot className="h-3.5 w-3.5" /> AI Assistants
        </div>
        <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Chela & Crimson</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-secondary">
          Choose the AI service each assistant uses, what it should and should not do, and how many messages a student gets a day.
          NVIDIA&apos;s hosted models are free to start with: create a key at{' '}
          <a href="https://build.nvidia.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">build.nvidia.com <ExternalLink className="h-3 w-3" /></a>.
        </p>
      </div>

      {loading ? (
        <div className="grid gap-6 xl:grid-cols-2">{[0, 1].map((k) => <div key={k} className="h-96 animate-pulse rounded-2xl bg-surface-hover" />)}</div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          {assistants.map((a) => <AssistantCard key={a.id} assistant={a} onSaved={load} />)}
        </div>
      )}

      <ChelaUsageReport />
    </div>
  )
}

function AssistantCard({ assistant, onSaved }: { assistant: Assistant; onSaved: () => void }) {
  const toast = useToast()
  const [form, setForm] = useState(assistant)
  const [apiKey, setApiKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const about = ABOUT[assistant.id]
  const Icon = about.icon

  const [liveModels, setLiveModels] = useState<string[] | null>(null)
  const [modelsFor, setModelsFor] = useState<{ provider: string; source: 'pasted' | 'saved' } | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)

  useEffect(() => setForm(assistant), [assistant])

  /** Lists the provider's current models using the pasted key, or the saved key when none is pasted. */
  const loadModels = useCallback(async (provider: string, pastedKey: string) => {
    setLoadingModels(true)
    const res = await fetch('/api/ai-assistants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'models', id: assistant.id, provider, ...(pastedKey ? { api_key: pastedKey } : {}) }),
    })
    const data = await res.json().catch(() => ({}))
    setLoadingModels(false)
    if (!res.ok) {
      setLiveModels(null)
      setModelsFor(null)
      setTestResult({ ok: false, text: data.error || 'Could not load the model list.' })
      return
    }
    const models: string[] = data.models || []
    setLiveModels(models)
    setModelsFor({ provider, source: data.source })
    setTestResult(pastedKey ? { ok: true, text: `Key works: ${models.length} models available. Pick one, then press Save key.` } : null)
    // Keep the chosen model if the provider still offers it; otherwise pick a recommended one.
    setForm((f) => (models.includes(f.model) ? f : { ...f, model: models.find((m) => RECOMMENDED[m]) || models[0] || f.model }))
  }, [assistant.id])

  // Reload when a key is pasted (after a short pause) or the AI service changes.
  useEffect(() => {
    const pasted = apiKey.trim()
    const canUseSaved = assistant.has_key && form.provider === assistant.provider
    if (pasted.length < 20 && !canUseSaved) {
      setLiveModels(null)
      setModelsFor(null)
      return
    }
    const timer = window.setTimeout(() => loadModels(form.provider, pasted.length >= 20 ? pasted : ''), pasted ? 700 : 0)
    return () => window.clearTimeout(timer)
  }, [apiKey, form.provider, assistant.has_key, assistant.provider, loadModels])
  const set = <K extends keyof Assistant>(key: K, value: Assistant[K]) => setForm((f) => ({ ...f, [key]: value }))

  async function save(extra: Record<string, unknown> = {}) {
    setSaving(true)
    const res = await fetch('/api/ai-assistants', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: form.id, enabled: form.enabled, provider: form.provider, model: form.model, instructions: form.instructions,
        allowed: form.allowed, forbidden: form.forbidden, daily_limit: Number(form.daily_limit),
        max_reply_tokens: Number(form.max_reply_tokens), temperature: Number(form.temperature),
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}), ...extra,
      }),
    })
    const data = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) {
      const message = data.error || `Could not save (error ${res.status}).`
      setTestResult({ ok: false, text: message })
      return toast.error(message)
    }
    const savedKey = Boolean(apiKey.trim())
    setApiKey('')
    setTestResult({ ok: true, text: savedKey ? 'Key saved. Press Test connection to check it works.' : 'Settings saved.' })
    toast.success(`${form.display_name} saved`)
    onSaved()
  }

  async function test() {
    setTesting(true)
    setTestResult(null)
    const res = await fetch('/api/ai-assistants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test', id: form.id }) })
    const data = await res.json().catch(() => ({}))
    setTesting(false)
    setTestResult(res.ok ? { ok: true, text: `Connected to ${data.provider} · ${data.model} · answered "${data.reply}" in ${(data.ms / 1000).toFixed(1)} s` } : { ok: false, text: data.error || 'The test failed.' })
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(assistant) || apiKey.trim().length > 0
  const isChela = assistant.id === 'chela'

  return (
    <Card>
      <div className="space-y-5 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-secondary text-white"><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-black">{assistant.display_name}</h2>
              {form.enabled ? <Badge variant="success">On</Badge> : <Badge variant="secondary">Off</Badge>}
              {!assistant.has_key && <Badge variant="warning">No key</Badge>}
            </div>
            <p className="text-xs text-text-muted">{about.role}</p>
            <p className="mt-1 text-xs text-text-secondary">Last 24 h: {assistant.usage_24h} requests from {assistant.users_24h} {assistant.users_24h === 1 ? 'person' : 'people'}</p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} /> On
          </label>
        </div>

        <section className="space-y-4 rounded-2xl border border-border p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold"><KeyRound className="h-4 w-4 text-primary" /> Connection</h3>
          <Select label="AI service" value={form.provider} onChange={(v) => {
            const provider = v as Assistant['provider']
            set('provider', provider)
            if (provider === 'nvidia' && !form.model.includes('/')) set('model', 'nvidia/nemotron-3.5-lightning-30b-a3b')
            if (provider === 'gemini' && form.model.includes('/')) set('model', 'gemini-2.5-flash')
          }} options={assistant.id === 'factcheck' ? PROVIDERS.filter((p) => p.value === 'gemini') : PROVIDERS} />
          {liveModels && modelsFor?.provider === form.provider && liveModels.length > 0 && (
            <Select
              label={`Model (${liveModels.length} available with ${modelsFor.source === 'pasted' ? 'the pasted' : 'your saved'} key)`}
              value={liveModels.includes(form.model) ? form.model : ''}
              placeholder="Choose a model"
              onChange={(v) => v && set('model', v)}
              searchable
              options={[
                ...liveModels.filter((m) => RECOMMENDED[m]).map((m) => ({ value: m, label: `${m} (${RECOMMENDED[m]})` })),
                ...liveModels.filter((m) => !RECOMMENDED[m]).map((m) => ({ value: m, label: m })),
              ]}
            />
          )}
          <Input label="Model ID" value={form.model} onChange={(e) => set('model', e.target.value)}
            helperText={liveModels ? 'Pick from the list above or type an ID.' : 'Paste a key below and the models it can use appear here.'} />
          {liveModels && modelsFor?.provider === form.provider && form.model && !liveModels.includes(form.model) && (
            <p className="rounded-xl bg-warning/10 px-3 py-2 text-xs font-semibold text-warning" role="alert">
              {form.provider} does not offer &ldquo;{form.model}&rdquo; with this key. Pick a model from the list above, then save.
            </p>
          )}
          {(apiKey.trim().length >= 20 || (assistant.has_key && form.provider === assistant.provider)) && (
            <button type="button" onClick={() => loadModels(form.provider, apiKey.trim().length >= 20 ? apiKey.trim() : '')} className="w-fit text-xs font-semibold text-primary hover:underline" disabled={loadingModels}>
              {loadingModels ? 'Loading models…' : 'Refresh model list'}
            </button>
          )}
          <Input label="API key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off"
            placeholder={assistant.has_key ? `${assistant.keySource === 'shared' ? `Using the other assistant's ${assistant.provider} key (${assistant.key_hint})` : assistant.keySource === 'environment' ? 'Using the server environment key' : `Saved (${assistant.key_hint})`}. Paste a key to use a different one.` : form.provider === 'nvidia' ? 'nvapi-…' : 'Paste the key'}
            helperText="Stored on the server only. It is never sent back to any browser." />
          <div className="flex flex-wrap items-center gap-2">
            {dirty && <Button size="sm" onClick={() => save()} loading={saving}><KeyRound className="h-4 w-4" /> Save{apiKey.trim() ? ' key' : ''}</Button>}
            <Button size="sm" variant="outline" onClick={test} loading={testing} disabled={dirty || !assistant.has_key} title={dirty ? 'Save first' : !assistant.has_key ? 'Save a key first' : undefined}><Zap className="h-4 w-4" /> Test connection</Button>
            {assistant.keySource === 'saved' && <Button size="sm" variant="ghost" onClick={() => save({ clear_key: true })}>Remove saved key</Button>}
          </div>
          {testResult && (
            <p className={cn('rounded-xl px-3 py-2 text-xs font-semibold', testResult.ok ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger')} role="status">
              {testResult.ok && <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />}{testResult.text}
            </p>
          )}
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-bold">Behaviour</h3>
          <Textarea label="Who it is and how it talks" rows={3} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} />
          <Textarea label="What it does" rows={4} value={form.allowed} onChange={(e) => set('allowed', e.target.value)} helperText="One per line or as sentences." />
          <Textarea label="What it must not do" rows={4} value={form.forbidden} onChange={(e) => set('forbidden', e.target.value)} helperText="It politely refuses these and steers back to studying." />
          <div className="grid gap-4 sm:grid-cols-3">
            {isChela ? (
              <div>
                <span className="block text-sm font-semibold text-text-primary">Messages per student</span>
                <p className="mt-2 rounded-xl border border-border bg-surface-hover/40 px-3 py-2.5 text-sm text-text-secondary">No limit</p>
              </div>
            ) : (
              <Input label="Requests per user / day" type="number" min={0} max={1000} value={form.daily_limit}
                onChange={(e) => set('daily_limit', Math.max(0, Math.min(1000, Number(e.target.value) || 0)))} helperText="Staff are not limited" />
            )}
            <Input label="Longest reply (tokens)" type="number" min={100} max={4000} value={form.max_reply_tokens}
              onChange={(e) => set('max_reply_tokens', Math.max(100, Math.min(4000, Number(e.target.value) || 700)))} />
            <Input label="Creativity (0–1.5)" type="number" min={0} max={1.5} step={0.1} value={form.temperature}
              onChange={(e) => set('temperature', Math.max(0, Math.min(1.5, Number(e.target.value) || 0)))} helperText="Lower = more focused" />
          </div>
        </section>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => { setForm(assistant); setApiKey('') }} disabled={!dirty}>Undo</Button>
          <Button onClick={() => save()} loading={saving} disabled={!dirty}>Save {assistant.display_name}</Button>
        </div>
      </div>
    </Card>
  )
}
