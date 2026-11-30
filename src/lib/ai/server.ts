// Server-only helpers for Nest's AI assistants (Chela, Crimson).
// Settings live in public.ai_assistants; the API key lives in public.ai_assistant_secrets,
// which only the service role can read. Environment variables are the fallback key.

import { createAdminClient } from '@/lib/supabase/admin'

export type AssistantId = 'chela' | 'crimson'
export type AiProvider = 'nvidia' | 'gemini' | 'openrouter' | 'claude'

export interface AssistantConfig {
  id: AssistantId
  display_name: string
  enabled: boolean
  provider: AiProvider
  model: string
  instructions: string
  allowed: string
  forbidden: string
  daily_limit: number
  max_reply_tokens: number
  temperature: number
  apiKey: string | null
  keySource: 'saved' | 'environment' | 'none'
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const ENV_KEYS: Record<AiProvider, string | undefined> = {
  nvidia: process.env.NVIDIA_API_KEY,
  gemini: process.env.GEMINI_API_KEY,
  openrouter: process.env.OPENROUTER_API_KEY,
  claude: process.env.ANTHROPIC_API_KEY,
}

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  nvidia: 'meta/llama-3.3-70b-instruct',
  gemini: 'gemini-2.5-flash',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  claude: 'claude-haiku-5-5',
}

export async function getAssistantConfig(id: AssistantId): Promise<AssistantConfig | null> {
  const admin = createAdminClient()
  const [{ data: row }, { data: secret }] = await Promise.all([
    admin.from('ai_assistants').select('*').eq('id', id).maybeSingle(),
    admin.from('ai_assistant_secrets').select('api_key').eq('assistant_id', id).maybeSingle(),
  ])
  if (!row) return null
  const provider = row.provider as AiProvider
  const saved = secret?.api_key?.trim() || null
  const env = ENV_KEYS[provider]?.trim() || null
  return {
    ...row,
    temperature: Number(row.temperature),
    provider,
    apiKey: saved || env,
    keySource: saved ? 'saved' : env ? 'environment' : 'none',
  } as AssistantConfig
}

/** Builds the system prompt from the coordinator's settings: what the assistant is, does and does not do. */
export function buildSystemPrompt(config: AssistantConfig, extra?: string) {
  return [
    config.instructions.trim(),
    config.allowed.trim() ? `You may:\n${config.allowed.trim()}` : '',
    config.forbidden.trim() ? `You must not:\n${config.forbidden.trim()}\nIf asked to do any of these, politely decline in one sentence and offer a study-related alternative.` : '',
    extra?.trim() || '',
  ].filter(Boolean).join('\n\n')
}

/** Sends a chat to the configured provider and returns the reply text. */
export async function chatComplete(
  config: Pick<AssistantConfig, 'provider' | 'model' | 'apiKey' | 'max_reply_tokens' | 'temperature'>,
  messages: ChatMessage[],
  options: { json?: boolean; maxTokens?: number; temperature?: number; timeoutMs?: number } = {}
): Promise<string> {
  if (!config.apiKey) throw new Error('No API key is set for this assistant yet.')
  const maxTokens = options.maxTokens ?? config.max_reply_tokens
  const temperature = options.temperature ?? config.temperature
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 45000)

  try {
    if (config.provider === 'gemini') {
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
      const contents = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${config.model.replace(/^models\//, '')}:generateContent?key=${encodeURIComponent(config.apiKey)}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
            contents,
            generationConfig: { maxOutputTokens: maxTokens, temperature, ...(options.json ? { responseMimeType: 'application/json' } : {}) },
          }),
        }
      )
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error?.message || `Gemini returned ${response.status}.`)
      return (data.candidates?.[0]?.content?.parts || []).map((part: { text?: string }) => part.text || '').join('')
    }

    if (config.provider === 'claude') {
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model,
          max_tokens: maxTokens,
          temperature,
          ...(system ? { system } : {}),
          messages: messages.filter((m) => m.role !== 'system'),
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error?.message || `Claude returned ${response.status}.`)
      return (data.content || []).map((block: { text?: string }) => block.text || '').join('')
    }

    // NVIDIA (build.nvidia.com) and OpenRouter speak the OpenAI chat format.
    const endpoint = config.provider === 'nvidia' ? 'https://integrate.api.nvidia.com/v1' : 'https://openrouter.ai/api/v1'
    const response = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        model: config.model,
        messages,
        max_tokens: maxTokens,
        temperature,
        stream: false,
        ...(options.json && config.provider === 'openrouter' ? { response_format: { type: 'json_object' } } : {}),
      }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const detail = data.error?.message || data.detail || data.title || ''
      if (response.status === 401 || response.status === 403) throw new Error(`The ${config.provider} API key was rejected. ${detail}`.trim())
      if (response.status === 404) throw new Error(`The model "${config.model}" was not found on ${config.provider}.`)
      if (response.status === 429) throw new Error('The AI service is busy (rate limit). Try again in a minute.')
      throw new Error(detail || `${config.provider} returned ${response.status}.`)
    }
    return data.choices?.[0]?.message?.content || ''
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The AI service took too long to answer. Try again.')
    if (error instanceof TypeError) throw new Error(`Could not reach ${config.provider}. Check the server's internet connection.`)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function extractJson(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1]
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  const candidate = fenced || (start >= 0 && end > start ? text.slice(start, end + 1) : text)
  return JSON.parse(candidate)
}

/** Number of requests this user made to the assistant in the last 24 hours. */
export async function usageToday(assistant: AssistantId, userId: string) {
  const admin = createAdminClient()
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count } = await admin
    .from('ai_usage')
    .select('id', { count: 'exact', head: true })
    .eq('assistant_id', assistant)
    .eq('user_id', userId)
    .neq('kind', 'limit')
    .gte('created_at', since)
  return count || 0
}

export async function recordUsage(assistant: AssistantId, userId: string, kind = 'chat', extra: { flagged?: boolean; excerpt?: string } = {}) {
  const admin = createAdminClient()
  await admin.from('ai_usage').insert({
    assistant_id: assistant,
    user_id: userId,
    kind,
    flagged: Boolean(extra.flagged),
    excerpt: extra.flagged && extra.excerpt ? extra.excerpt.slice(0, 400) : null,
  })
}
