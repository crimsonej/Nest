// Fact-checker: Google Gemini with Google Search checks a question's marked answer against
// web sources (official vendor documentation first). It never changes anything itself; the
// result is stored on the question for staff to accept or reject.

import type { AssistantConfig } from './server'

export interface FactCheckInput {
  prompt: string
  options: { id: string; text: string }[]
  correct: string[]
  kind: string
  topic?: string
  bank?: string
}

export interface FactCheckResult {
  verdict: 'confirmed' | 'doubtful' | 'unverifiable'
  suggested: string[] | null
  note: string
  sources: { title: string; url: string }[]
}

const letter = (i: number) => String.fromCharCode(65 + i)

export async function factCheckQuestion(config: Pick<AssistantConfig, 'apiKey' | 'model' | 'instructions' | 'allowed' | 'forbidden'>, q: FactCheckInput): Promise<FactCheckResult> {
  if (!config.apiKey) throw new Error('The fact-checker has no Gemini key. Add one on AI Assistants.')

  // The marked answer is NOT shown to the model, so it can't just agree with it: it works the
  // answer out from sources and Nest compares the two.
  const system = [
    config.instructions,
    config.allowed ? `Sources to trust: ${config.allowed}` : '',
    config.forbidden ? `Rules: ${config.forbidden}` : '',
    'Search the web, then work out the correct answer yourself, as it would be marked in the course the question belongs to.',
    'Answer with only this JSON and nothing else: {"correct_letters":["A"],"confident":true,"reason":"one or two sentences citing what the sources say"}',
    'Set "confident" to false when reliable sources do not clearly settle the answer.',
  ].filter(Boolean).join('\n')

  const user = [
    q.bank ? `Course / bank: ${q.bank}` : '',
    q.topic ? `Topic: ${q.topic}` : '',
    `Question type: ${q.kind === 'multiple' ? 'multiple answers (select all that apply)' : q.kind === 'true_false' ? 'true or false' : 'single answer'}`,
    `Question: ${q.prompt}`,
    ...q.options.map((o, i) => `${letter(i)}. ${o.text}`),
  ].filter(Boolean).join('\n')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${config.model.replace(/^models\//, '')}:generateContent?key=${encodeURIComponent(config.apiKey)}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0 },
        }),
      }
    )
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const message = data.error?.message || `Gemini returned ${response.status}.`
      if (response.status === 429) throw new Error('Gemini’s free limit is used up for now. Try again later.')
      throw new Error(message)
    }
    const candidate = data.candidates?.[0] || {}
    const text: string = (candidate.content?.parts || []).map((p: { text?: string }) => p.text || '').join('')
    const chunks: { web?: { uri?: string; title?: string } }[] = candidate.groundingMetadata?.groundingChunks || []
    const sources = chunks
      .map((c) => ({ title: c.web?.title || 'Source', url: c.web?.uri || '' }))
      .filter((s) => s.url)
      .slice(0, 6)

    const match = text.match(/\{[\s\S]*\}/)
    let parsed: { correct_letters?: unknown; confident?: unknown; reason?: string } = {}
    try {
      parsed = match ? JSON.parse(match[0]) : {}
    } catch {
      parsed = {}
    }
    let letters = Array.isArray(parsed.correct_letters) ? parsed.correct_letters.map((l) => String(l).trim().toUpperCase().charAt(0)) : []
    // Sometimes Gemini answers in a sentence ("The correct answer is A.") instead of JSON.
    if (!letters.length) {
      const sentence = text.match(/correct answers?\s*(?:is|are)?\s*[:\-]?\s*\**\s*((?:[A-H]\b[\s,.*]*(?:and|&)?\s*)+)/i)
      if (sentence) letters = (sentence[1].match(/\b[A-H]\b/g) || []).map((l) => l.toUpperCase())
      if (!parsed.reason) parsed.reason = text.replace(/\s+/g, ' ').trim().slice(0, 400)
    }
    const found = Array.from(new Set(letters.map((l) => q.options[l.charCodeAt(0) - 65]?.id).filter((id): id is string => Boolean(id))))
    const same = found.length === q.correct.length && found.every((id) => q.correct.includes(id))
    const confident = parsed.confident !== false && found.length > 0
    const verdict: FactCheckResult['verdict'] = !found.length ? 'unverifiable' : same ? 'confirmed' : confident ? 'doubtful' : 'unverifiable'

    return {
      verdict,
      suggested: verdict === 'doubtful' ? found : null,
      note: String(parsed.reason || (text ? text.slice(0, 300) : 'No explanation was given.')).slice(0, 600),
      sources,
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Gemini took too long to check this question.')
    throw error
  } finally {
    clearTimeout(timer)
  }
}
