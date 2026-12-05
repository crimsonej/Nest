import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { chatComplete, getAssistantConfig, listModels, DEFAULT_MODELS, type AiProvider, type AssistantId } from '@/lib/ai/server'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

/**
 * Coordinator settings for the AI assistants (Chela, Crimson).
 * GET  -> settings, whether a key is set (never the key itself) and recent usage
 * PUT  -> save settings; `api_key` replaces the saved key, `clear_key` removes it
 * POST -> { action: 'test', id } sends a tiny request with the saved settings
 */

const IDS: AssistantId[] = ['chela', 'crimson', 'factcheck']
const PROVIDERS: AiProvider[] = ['nvidia', 'gemini', 'openrouter', 'claude']

async function requireCoordinator() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sign in first.' }, { status: 401 }) }
  const { data: allowed } = await supabase.rpc('is_coordinator_user')
  if (!allowed) return { error: NextResponse.json({ error: 'Only coordinators and admins can change AI settings.' }, { status: 403 }) }
  return { user }
}

export async function GET() {
  const auth = await requireCoordinator()
  if (auth.error) return auth.error
  const admin = createAdminClient()
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const assistants = await Promise.all(
    IDS.map(async (id) => {
      const config = await getAssistantConfig(id)
      if (!config) return null
      const { apiKey, ...rest } = config
      const { data: usage } = await admin.from('ai_usage').select('user_id').eq('assistant_id', id).gte('created_at', since).limit(5000)
      return {
        ...rest,
        has_key: Boolean(apiKey),
        key_hint: apiKey ? `…${apiKey.slice(-4)}` : null,
        usage_24h: usage?.length || 0,
        users_24h: new Set((usage || []).map((row) => row.user_id)).size,
      }
    })
  )
  return NextResponse.json({ assistants: assistants.filter(Boolean), default_models: DEFAULT_MODELS })
}

export async function PUT(request: Request) {
  const auth = await requireCoordinator()
  if (auth.error) return auth.error
  const body = await request.json().catch(() => ({}))
  const id = body.id as AssistantId
  if (!IDS.includes(id)) return NextResponse.json({ error: 'Unknown assistant.' }, { status: 400 })

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: auth.user.id }
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled
  if (PROVIDERS.includes(body.provider)) patch.provider = id === 'factcheck' ? 'gemini' : body.provider
  if (typeof body.model === 'string' && body.model.trim()) patch.model = body.model.trim().slice(0, 200)
  for (const field of ['instructions', 'allowed', 'forbidden'] as const) {
    if (typeof body[field] === 'string') patch[field] = body[field].slice(0, 6000)
  }
  if (Number.isFinite(body.daily_limit)) patch.daily_limit = Math.min(1000, Math.max(0, Math.round(body.daily_limit)))
  if (Number.isFinite(body.max_reply_tokens)) patch.max_reply_tokens = Math.min(4000, Math.max(100, Math.round(body.max_reply_tokens)))
  if (Number.isFinite(body.temperature)) patch.temperature = Math.min(1.5, Math.max(0, Number(body.temperature)))
  if (typeof body.autopilot_enabled === 'boolean') patch.autopilot_enabled = body.autopilot_enabled
  if (typeof body.autopilot_daily_insights === 'boolean') patch.autopilot_daily_insights = body.autopilot_daily_insights
  if (Number.isFinite(body.autopilot_max_per_run)) patch.autopilot_max_per_run = Math.min(40, Math.max(1, Math.round(body.autopilot_max_per_run)))

  const admin = createAdminClient()
  const { data: updated, error } = await admin.from('ai_assistants').update(patch).eq('id', id).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!updated?.length) {
    return NextResponse.json({ error: 'The server could not save settings. Check that SUPABASE_SERVICE_ROLE_KEY is set in Cloudflare Pages.' }, { status: 500 })
  }

  if (body.clear_key) {
    await admin.from('ai_assistant_secrets').delete().eq('assistant_id', id)
  } else if (typeof body.api_key === 'string' && body.api_key.trim()) {
    const { error: keyError } = await admin
      .from('ai_assistant_secrets')
      .upsert({ assistant_id: id, api_key: body.api_key.trim(), updated_at: new Date().toISOString() })
    if (keyError) return NextResponse.json({ error: keyError.message }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}

export async function POST(request: Request) {
  const auth = await requireCoordinator()
  if (auth.error) return auth.error
  const body = await request.json().catch(() => ({}))
  if (!['test', 'models', 'compare'].includes(body.action) || !IDS.includes(body.id)) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })

  const config = await getAssistantConfig(body.id)
  if (!config) return NextResponse.json({ error: 'Assistant not found.' }, { status: 404 })

  if (body.action === 'models') {
    // A key pasted on the page (not saved yet) wins over the saved one, for the provider chosen on the page.
    const provider: AiProvider = PROVIDERS.includes(body.provider) ? body.provider : config.provider
    const pastedKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
    const key = pastedKey || (provider === config.provider ? config.apiKey : null)
    if (!key) return NextResponse.json({ error: `Paste a ${provider} API key to see its models.` }, { status: 400 })
    try {
      const models = await listModels(provider, key)
      if (!models.length) return NextResponse.json({ error: `That ${provider} key works but offers no chat models.` }, { status: 502 })
      return NextResponse.json({ provider, models, source: pastedKey ? 'pasted' : 'saved' })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load models.'
      return NextResponse.json({ error: /401|403|unauthor|invalid|forbidden/i.test(message) ? `The ${provider} key was rejected. Check that you copied all of it.` : message }, { status: 502 })
    }
  }

  if (!config.apiKey) return NextResponse.json({ error: `No ${config.provider} API key is saved yet.` }, { status: 400 })

  // Compare models on the same study questions: speed and the actual answers (key stays on the server).
  if (body.action === 'compare') {
    const models: string[] = (Array.isArray(body.models) ? body.models : []).filter((m: unknown) => typeof m === 'string').slice(0, 6)
    const questions: string[] = (Array.isArray(body.questions) ? body.questions : []).filter((q: unknown) => typeof q === 'string').slice(0, 3)
    if (!models.length || !questions.length) return NextResponse.json({ error: 'Give models and questions.' }, { status: 400 })
    const noThinking = Boolean(body.no_thinking)
    const results = await Promise.all(
      models.flatMap((model) =>
        questions.map(async (question) => {
          const started = Date.now()
          try {
            const reply = await chatComplete(
              { ...config, model },
              [
                { role: 'system', content: 'You are Chela, a friendly study buddy for university networking students (Huawei HCIA-Datacom). Be accurate and brief.' },
                { role: 'user', content: question },
              ],
              { maxTokens: noThinking ? 600 : 4000, temperature: 0.3, timeoutMs: 60000, noThinking }
            )
            return { model, question, ms: Date.now() - started, reply: reply.slice(0, 700) }
          } catch (error) {
            return { model, question, ms: Date.now() - started, error: error instanceof Error ? error.message : 'failed' }
          }
        })
      )
    )
    return NextResponse.json({ noThinking, results })
  }

  const started = Date.now()
  try {
    const reply = await chatComplete(config, [{ role: 'user', content: 'Reply with the single word: ready' }], { maxTokens: 20, temperature: 0, timeoutMs: 25000 })
    return NextResponse.json({ success: true, reply: reply.trim().slice(0, 80), ms: Date.now() - started, provider: config.provider, model: config.model })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The test request failed.' }, { status: 502 })
  }
}
