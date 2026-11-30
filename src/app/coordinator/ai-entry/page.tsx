'use client'

import { useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { Bot, KeyRound, Sparkles, Send, ShieldCheck, CheckCircle2, AlertTriangle, FileSpreadsheet, RefreshCw, Wifi, Cpu, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { Badge } from '@/components/ui/Badge'
import { DataTable } from '@/components/ui/DataTable'
import { useEffect } from 'react'

const providers = [
  { value: 'gemini', label: 'Google Gemini (Default)' },
  { value: 'nvidia', label: 'NVIDIA AI' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'claude', label: 'Anthropic Claude' },
]

type ModelOption = { id: string; label: string; provider: string }

function readableRequestError(error: unknown, fallback: string) {
  if (error instanceof TypeError && error.message.toLowerCase().includes('fetch')) {
    return 'NEST could not reach the application server. Check that the development server is running, then try again.'
  }
  return error instanceof Error ? error.message : fallback
}

interface Message {
  id: string
  sender: 'user' | 'crimson'
  text: string
  timestamp: string
}

export default function AICoordinatorEntryPage() {
  const [provider, setProvider] = useState('gemini')
  const [apiKey, setApiKey] = useState('')
  const [savingFor, setSavingFor] = useState<'crimson' | 'chela' | null>(null)
  const [savedMessage, setSavedMessage] = useState('')
  const [models, setModels] = useState<ModelOption[]>([])
  const [model, setModel] = useState('')
  const [discovering, setDiscovering] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState('Server Gemini ready')
  const [connectionError, setConnectionError] = useState('')
  const [inputText, setInputText] = useState('')
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      sender: 'crimson',
      text: 'Greetings Coordinator! I am Crimson, your NEST AI Data Agent. Paste student list data, spreadsheets, or ask queries about Ndejje University rosters. I will validate reg numbers, prevent duplicate records, and present a live preview before committing changes.',
      timestamp: new Date().toLocaleTimeString(),
    },
  ])
  const [loading, setLoading] = useState(false)
  const [previewRows, setPreviewRows] = useState<any[]>([])
  const [summary, setSummary] = useState({ totalDetected: 0, newRecords: 0, duplicates: 0 })
  const [commitStatus, setCommitStatus] = useState('')
  const [committing, setCommitting] = useState(false)
  const [fileStatus, setFileStatus] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true

    async function checkConfiguredProvider() {
      try {
        const response = await fetch('/api/coordinator/ai-entry', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'configured', provider: 'gemini' }),
        })
        const data = await response.json()
        if (!active) return
        if (response.ok && data.models?.length) {
          setModels(data.models)
          setModel(data.models[0].id)
          setConnectionStatus(`Saved connection ready · ${data.provider} · ${data.models[0].id}`)
        } else if (!response.ok) {
          setConnectionStatus('Enter a provider key to connect')
        }
      } catch {
        if (active) setConnectionStatus('Enter a provider key to connect')
      }
    }

    checkConfiguredProvider()
    return () => { active = false }
  }, [])

  async function saveKeyFor(assistant: 'crimson' | 'chela') {
    setSavingFor(assistant)
    setSavedMessage('')
    setConnectionError('')
    try {
      const res = await fetch('/api/ai-assistants', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: assistant, provider, model, api_key: apiKey.trim(), enabled: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save the key.')
      setSavedMessage(`Saved for ${assistant === 'crimson' ? 'Crimson' : 'Chela'} (${provider} · ${model}). Change it any time under AI Assistants.`)
    } catch (error) {
      setConnectionError(readableRequestError(error, 'Could not save the key.'))
    } finally {
      setSavingFor(null)
    }
  }

  async function handleDiscoverModels() {
    if (!apiKey.trim()) {
      setConnectionError('Enter a provider key to discover available models.')
      return
    }
    setDiscovering(true)
    setConnectionError('')
    setConnectionStatus('Testing provider access...')
    try {
      const res = await fetch('/api/coordinator/ai-entry', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'models', provider, apiKey: apiKey.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Unable to discover models.')
      setModels(data.models || [])
      setModel(data.models?.[0]?.id || '')
      setConnectionStatus(`${data.models?.length || 0} usable model${data.models?.length === 1 ? '' : 's'} found`)
    } catch (error) {
      setModels([])
      setModel('')
      setConnectionStatus('Provider connection failed')
      setConnectionError(readableRequestError(error, 'Unable to discover models.'))
    } finally {
      setDiscovering(false)
    }
  }

  async function handleSendPrompt() {
    if (!inputText.trim()) return

    const userMsg: Message = {
      id: String(Date.now()),
      sender: 'user',
      text: inputText,
      timestamp: new Date().toLocaleTimeString(),
    }

    setMessages((prev) => [...prev, userMsg])
    const currentInput = inputText
    setInputText('')
    setLoading(true)

    try {
      const res = await fetch('/api/coordinator/ai-entry', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          prompt: currentInput,
          provider,
          apiKey,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to process AI query')

      setPreviewRows(data.rows || [])
      setSummary(data.summary || { totalDetected: 0, newRecords: 0, duplicates: 0 })

      const aiMsg: Message = {
        id: String(Date.now() + 1),
        sender: 'crimson',
        text: `I processed your input. Detected ${data.summary.totalDetected} records: ${data.summary.newRecords} new valid students ready to insert, and ${data.summary.duplicates} duplicate records flagged for skipping. Review the preview table below and click "Approve & Commit to DB" to write to the system.`,
        timestamp: new Date().toLocaleTimeString(),
      }
      setMessages((prev) => [...prev, aiMsg])
    } catch (err) {
      const errorMsg: Message = {
        id: String(Date.now() + 1),
        sender: 'crimson',
        text: `Error: ${readableRequestError(err, 'Unable to parse AI request.')}`,
        timestamp: new Date().toLocaleTimeString(),
      }
      setMessages((prev) => [...prev, errorMsg])
    } finally {
      setLoading(false)
    }
  }

  async function handleSpreadsheetUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setFileStatus(`Reading ${file.name}...`)
    setConnectionError('')

    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })
      const firstSheetName = workbook.SheetNames[0]
      if (!firstSheetName) throw new Error('The workbook does not contain a worksheet.')

      const worksheet = workbook.Sheets[firstSheetName]
      const csv = XLSX.utils.sheet_to_csv(worksheet, { blankrows: false })
      const rows = csv.split(/\r?\n/).filter((row) => row.trim())
      const maxRows = 1001
      const limitedCsv = rows.slice(0, maxRows).join('\n')

      if (rows.length > maxRows) {
        setFileStatus(`Loaded ${file.name}. First 1,000 data rows are ready; the rest were held back for a safe batch.`)
      } else {
        setFileStatus(`Loaded ${file.name}: ${Math.max(0, rows.length - 1)} data rows from “${firstSheetName}”.`)
      }
      setInputText(limitedCsv)
    } catch (error) {
      setFileStatus('Unable to read this spreadsheet.')
      setConnectionError(error instanceof Error ? error.message : 'Use a valid CSV or Excel workbook.')
    }
  }

  async function handleCommit() {
    setCommitting(true)
    setCommitStatus('')

    try {
      const res = await fetch('/api/coordinator/ai-entry', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'commit',
          rows: previewRows,
          provider,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Commit failed')

      setCommitStatus(data.message)
      setPreviewRows([])
      setSummary({ totalDetected: 0, newRecords: 0, duplicates: 0 })

      const aiMsg: Message = {
        id: String(Date.now()),
        sender: 'crimson',
        text: `Database write completed! ${data.committedCount} new student profiles have been added to the system and logged in the Security Audit Trail.`,
        timestamp: new Date().toLocaleTimeString(),
      }
      setMessages((prev) => [...prev, aiMsg])
    } catch (err) {
      setCommitStatus(`Error during DB write: ${readableRequestError(err, 'Write error')}`)
    } finally {
      setCommitting(false)
    }
  }

  const columns = [
    { key: 'full_name', header: 'Student Name' },
    { key: 'student_registration_number', header: 'Reg Number' },
    { key: 'email', header: 'Email' },
    { key: 'gender', header: 'Gender' },
    {
      key: 'status',
      header: 'Status',
      render: (row: any) => (
        <Badge variant={row.status === 'valid_new' ? 'success' : row.status === 'duplicate_skipped' ? 'warning' : 'danger'}>
          {row.status === 'valid_new' ? 'Valid New' : row.status === 'duplicate_skipped' ? 'Duplicate (Skip)' : 'Invalid Reg'}
        </Badge>
      ),
    },
    { key: 'notes', header: 'AI Validation Notes' },
  ]

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl border border-primary/15 bg-primary/[0.04] p-6 shadow-sm">
        <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Faculty Intelligence Engine</p>
            <h1 className="mt-1 text-3xl font-bold text-text-primary">Crimson AI Entry Agent</h1>
            <p className="text-xs text-text-muted mt-1">Ndejje University - Kampala Campus Data Management</p>
          </div>
          <div className="relative flex max-w-full items-center gap-2 rounded-full border border-primary/20 bg-surface px-4 py-2 text-xs font-semibold text-primary shadow-sm">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              {models.length > 0 && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />}
              <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${models.length ? 'bg-success' : 'bg-text-muted'}`} />
            </span>
            <span className="truncate">{models.length ? `Ready · ${model}` : 'Not connected'}</span>
          </div>
        </div>
        <div className="relative mt-6 grid gap-2 text-xs sm:grid-cols-3">
          {['Prepare data', 'Review preview', 'Approve changes'].map((step, index) => (
            <div key={step} className="flex items-center gap-2 rounded-xl border border-primary/10 bg-surface/70 px-3 py-2 text-text-secondary">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">{index + 1}</span>
              <span>{step}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_0.7fr]">
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm transition-shadow duration-300 hover:shadow-md space-y-4">
            <div className="flex items-center gap-3 border-b border-border pb-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-text-primary">AI Provider & Credentials</h2>
                <p className="text-xs text-text-muted">Uses the connection saved under <a href="/coordinator/ai-assistants" className="font-semibold text-primary hover:underline">AI Assistants</a>. You can also paste a key here for this session only.</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                options={providers}
                value={provider}
                onChange={(value) => {
                  setProvider(value)
                  setModels([])
                  setModel('')
                  setConnectionStatus('No provider connected')
                  setConnectionError('')
                }}
                label="AI Provider"
              />
              <Input
                label="Provider API Key"
                type="password"
                value={apiKey}
                placeholder="Used for this session only"
                onChange={(event) => setApiKey(event.target.value)}
                icon={<KeyRound className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-primary/15 bg-primary/[0.04] p-4 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <Select
                  options={models.map((item) => ({ value: item.id, label: item.label }))}
                  value={model}
                  onChange={setModel}
                  label="Usable model"
                  placeholder={models.length ? 'Choose a model' : 'Discover models first'}
                  disabled={!models.length}
                  searchable
                />
              </div>
              <Button variant="outline" onClick={handleDiscoverModels} loading={discovering} disabled={!apiKey.trim()}>
                <RefreshCw className="h-4 w-4" />
                Test & discover models
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ${connectionError ? 'bg-danger-light text-danger' : models.length ? 'bg-success-light text-success' : 'bg-surface-hover text-text-muted'}`}>
                {models.length ? <Wifi className="h-3.5 w-3.5 animate-pulse motion-reduce:animate-none" /> : <Cpu className="h-3.5 w-3.5" />}
                {connectionStatus}
              </span>
              <span className="inline-flex items-center gap-1 text-text-muted"><LockKeyhole className="h-3.5 w-3.5" />Not saved unless you press Save below</span>
              {connectionError && <span className="text-danger">{connectionError}</span>}
            </div>

            {apiKey.trim() && model && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-success/30 bg-success/5 p-3 text-xs">
                <span className="mr-auto font-semibold text-text-secondary">This key works. Save it so you don&apos;t have to paste it again:</span>
                <Button size="sm" variant="outline" onClick={() => saveKeyFor('crimson')} loading={savingFor === 'crimson'}>Save for Crimson</Button>
                <Button size="sm" variant="outline" onClick={() => saveKeyFor('chela')} loading={savingFor === 'chela'}>Save for Chela</Button>
              </div>
            )}
            {savedMessage && <p className="text-xs font-semibold text-success" role="status">{savedMessage}</p>}
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm transition-shadow duration-300 hover:shadow-md space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2.5">
                <Bot className="h-5 w-5 text-primary" />
                <h2 className="text-base font-semibold text-text-primary">Crimson AI Agent Workspace</h2>
              </div>
              <Badge variant={model ? 'success' : 'secondary'}>{model ? `Using ${model}` : 'Parser mode'}</Badge>
            </div>

            <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex animate-in fade-in-50 slide-in-from-bottom-2 gap-3 p-3.5 rounded-2xl text-sm motion-reduce:animate-none ${
                    msg.sender === 'user'
                      ? 'bg-primary/10 border border-primary/20 ml-8'
                      : 'bg-surface-hover/80 border border-border mr-8'
                  }`}
                >
                  <div className="shrink-0 mt-0.5">
                    {msg.sender === 'user' ? (
                      <div className="h-7 w-7 rounded-lg bg-primary text-white flex items-center justify-center font-bold text-xs">U</div>
                    ) : (
                      <div className="h-7 w-7 rounded-lg bg-warning/20 text-warning flex items-center justify-center">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between text-[11px] text-text-muted mb-1">
                      <span className="font-semibold">{msg.sender === 'user' ? 'You (Coordinator)' : 'Crimson Agent'}</span>
                      <span>{msg.timestamp}</span>
                    </div>
                    <p className="text-text-primary leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3 pt-2">
              <Textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Paste CSV rows, or load a spreadsheet for Crimson to validate..."
                className="min-h-[90px]"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.txt,.xlsx,.xls"
                    onChange={handleSpreadsheetUpload}
                    className="sr-only"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 mr-1" />
                    Load spreadsheet
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setInputText('Mariam Nansubuga, 26/2/250/D/2250, female, female@nest.edu\nJoshua Mugisha, 26/2/251/D/2251, male, male@nest.edu')}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 mr-1" />
                    Load Sample Roster
                  </Button>
                </div>

                <Button onClick={handleSendPrompt} loading={loading} disabled={!inputText.trim() || Boolean(apiKey && !model)}>
                  <Send className="h-4 w-4 mr-1.5" />
                  {model ? 'Ask Crimson & preview' : 'Parse & preview'}
                </Button>
              </div>
              {fileStatus && <p className="text-xs text-text-muted" role="status">{fileStatus}</p>}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <h2 className="text-base font-semibold text-text-primary border-b border-border pb-3 mb-4">Inspection Metrics</h2>
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
              <div className="rounded-xl border border-border bg-surface-hover p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">Total Detected</p>
                <p className="mt-1 text-2xl font-bold text-text-primary">{summary.totalDetected}</p>
              </div>
              <div className="rounded-xl border border-success/30 bg-success/5 p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-success">New Valid Records</p>
                <p className="mt-1 text-2xl font-bold text-success">{summary.newRecords}</p>
              </div>
              <div className="rounded-xl border border-warning/30 bg-warning/5 p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-warning">Duplicates Flagged</p>
                <p className="mt-1 text-2xl font-bold text-warning">{summary.duplicates}</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold text-text-primary border-b border-border pb-3">Security & Audit Policy</h2>
            <div className="space-y-2 text-xs text-text-secondary leading-relaxed">
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-success shrink-0 mt-0.5" />
                <span>Ndejje University reg number regex pattern (`26/2/222/D/2222`) is automatically enforced.</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
                <span>Duplicate emails and registration numbers are filtered out automatically to maintain database integrity.</span>
              </div>
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
                <span>All writes require explicit coordinator review and generate entries in `audit_logs`.</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {previewRows.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4 animate-in fade-in-50 slide-in-from-bottom-2 motion-reduce:animate-none">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border pb-3">
            <div>
              <h2 className="text-lg font-semibold text-text-primary">Staging Preview & Validation Roster</h2>
              <p className="text-xs text-text-muted">Review detected rows before approving database commit</p>
            </div>

            <Button variant="success" onClick={handleCommit} loading={committing} disabled={summary.newRecords === 0}>
              <Send className="h-4 w-4 mr-1.5" />
              Approve & Commit {summary.newRecords} Records to DB
            </Button>
          </div>

          {commitStatus && (
            <div className={`p-3.5 rounded-xl border text-sm ${commitStatus.includes('Error') ? 'border-danger/30 bg-danger/10 text-danger' : 'border-success/30 bg-success/10 text-success'}`}>
              {commitStatus}
            </div>
          )}

          <DataTable
            columns={columns}
            data={previewRows}
            keyExtractor={(row: any) => `${row.email}-${row.student_registration_number || Math.random()}`}
            loading={false}
            emptyMessage="No rows in preview stage"
          />

        </div>
      )}
    </div>
  )
}

